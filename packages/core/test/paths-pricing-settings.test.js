import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_MODEL_PRICING,
  DEFAULT_SETTINGS,
  LONG_CONTEXT_THRESHOLD,
  assertConfinedPath,
  assertValidConversationId,
  calculateStepCost,
  convertCurrency,
  estimateTokens,
  estimateToolCallsTokens,
  extractAppDataFromExecutableDataDir,
  getEffectivePricingTable,
  isValidConversationId,
  loadSettings,
  resolveAppDataDir,
  resolveBrainRoot,
  resolveConversationDir,
  resolveEffectiveRange,
  resolveModelPricing,
  resolvePaths,
  saveSettings,
  validateSettings,
} from '../src/index.js';

describe('paths & security confinement', () => {
  it('validates strict UUIDs and rejects path traversal / non-UUIDs', () => {
    const valid = '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0';
    assert.equal(isValidConversationId(valid), true);
    assert.equal(assertValidConversationId(valid), valid);

    for (const bad of [
      '',
      '../etc/passwd',
      '..\\..\\Windows',
      'not-a-uuid',
      '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0/../other',
      '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0\0',
      null,
      123,
    ]) {
      assert.equal(isValidConversationId(bad), false);
      assert.throws(() => assertValidConversationId(bad), (err) => err.code === 'EINVALID_ID');
    }
  });

  it('confines conversation paths strictly under brainRoot', () => {
    const brainRoot = path.join(os.tmpdir(), 'agy-test-brain');
    const id = '11a5e645-f6a0-42d2-9e30-9b7c54a08675';
    const convDir = resolveConversationDir(brainRoot, id);
    assert.equal(convDir, path.resolve(brainRoot, id));

    assert.throws(
      () => assertConfinedPath(brainRoot, path.join(brainRoot, '..', 'escape')),
      (err) => err.code === 'EPATH_TRAVERSAL',
    );
  });

  it('resolves explicit overrides cleanly', () => {
    const appDataDir = path.join(os.tmpdir(), 'custom-agy-app');
    const pluginDataDir = path.join(os.tmpdir(), 'custom-plugin-data');
    const p = resolvePaths({ appDataDir, pluginDataDir });
    assert.equal(p.appDataDir, path.resolve(appDataDir));
    assert.equal(p.brainRoot, path.join(path.resolve(appDataDir), 'brain'));
    assert.equal(p.pluginDataDir, path.resolve(pluginDataDir));
    assert.equal(p.settingsPath, path.join(path.resolve(pluginDataDir), 'settings.json'));
  });

  it('derives <appData> from ANTIGRAVITY_EXECUTABLE_DATA_DIR (sidecar_data / plugin_data) and guards against non-existent brain/', async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-execdata-'));
    const envKeys = [
      'AGY_METER_APP_DATA_DIR',
      'ANTIGRAVITY_SIDECAR_APP_DATA_DIR',
      'ANTIGRAVITY_APP_DATA_DIR',
      'ANTIGRAVITY_EXECUTABLE_DATA_DIR',
    ];
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

    try {
      const fakeAppData = path.join(tmpRoot, 'antigravity');
      const fakeBrain = path.join(fakeAppData, 'brain');
      const fakeSidecarData = path.join(fakeAppData, 'sidecar_data', 'agy-context-meter', 'panel', 'data');
      const fakePluginData = path.join(fakeAppData, 'plugin_data', 'agy-context-meter');
      await fsp.mkdir(fakeBrain, { recursive: true });
      await fsp.mkdir(fakeSidecarData, { recursive: true });

      assert.equal(extractAppDataFromExecutableDataDir(fakeSidecarData), path.resolve(fakeAppData));
      assert.equal(extractAppDataFromExecutableDataDir(fakePluginData), path.resolve(fakeAppData));
      assert.equal(extractAppDataFromExecutableDataDir(fakeAppData), null);

      // Clear higher-priority env vars and set ONLY ANTIGRAVITY_EXECUTABLE_DATA_DIR (exact live sidecar env!)
      for (const k of envKeys) delete process.env[k];
      process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = fakeSidecarData;

      assert.equal(resolveAppDataDir(), path.resolve(fakeAppData));
      assert.equal(resolveBrainRoot(), path.resolve(fakeBrain));
      const resolved = resolvePaths();
      assert.equal(resolved.appDataDir, path.resolve(fakeAppData));
      assert.equal(resolved.brainRoot, path.resolve(fakeBrain));

      // Leaf sidecar_data path accidentally placed in ANTIGRAVITY_SIDECAR_APP_DATA_DIR must be ignored
      process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR = fakeSidecarData;
      assert.equal(resolveAppDataDir(), path.resolve(fakeAppData));

      // Non-leaf ANTIGRAVITY_SIDECAR_APP_DATA_DIR with brain/ wins over ANTIGRAVITY_EXECUTABLE_DATA_DIR
      const otherAppData = path.join(tmpRoot, 'other-agy');
      await fsp.mkdir(path.join(otherAppData, 'brain'), { recursive: true });
      process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR = otherAppData;
      assert.equal(resolveAppDataDir(), path.resolve(otherAppData));

      // AGY_METER_APP_DATA_DIR wins over ANTIGRAVITY_SIDECAR_APP_DATA_DIR
      process.env.AGY_METER_APP_DATA_DIR = fakeAppData;
      assert.equal(resolveAppDataDir(), path.resolve(fakeAppData));

      // Safety guard: env-derived dir WITHOUT brain/ falls back to ~/.gemini/antigravity when real brain exists
      for (const k of envKeys) delete process.env[k];
      const noBrainApp = path.join(tmpRoot, 'empty-app');
      const noBrainSidecar = path.join(noBrainApp, 'sidecar_data', 'agy-context-meter', 'panel', 'data');
      await fsp.mkdir(noBrainSidecar, { recursive: true });
      process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = noBrainSidecar;
      const defaultApp = path.join(os.homedir(), '.gemini', 'antigravity');
      const defaultHasBrain = await fsp
        .access(path.join(defaultApp, 'brain'))
        .then(() => true)
        .catch(() => false);
      assert.equal(resolveAppDataDir(), defaultHasBrain ? defaultApp : path.resolve(noBrainApp));
    } finally {
      for (const k of envKeys) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('tokenizer (CJK + code aware)', () => {
  it('estimates empty as 0, ASCII ~4 chars/tok, CJK ~1.5 chars/tok', () => {
    assert.equal(estimateTokens(''), 0);
    assert.equal(estimateTokens(null), 0);

    const ascii = 'a'.repeat(400);
    assert.equal(estimateTokens(ascii), 100);

    const cjk = '上下文计量器测试样本'.repeat(15); // 150 CJK chars -> 100 tokens
    assert.equal(estimateTokens(cjk), 100);

    const code = 'function sum(a, b) { return (a + b) * [1, 2, 3].length; }';
    const codeTok = estimateTokens(code);
    assert.ok(codeTok >= 14 && codeTok <= 22, `Expected code tokens ~15-18, got ${codeTok}`);
  });

  it('estimates tool calls array cleanly', () => {
    assert.equal(estimateToolCallsTokens([]), 0);
    const tok = estimateToolCallsTokens([
      { name: 'read_file', args: { Path: '"C:/Users/demo/app.js"' } },
    ]);
    assert.ok(tok > 10);
  });
});

describe('pricing (Section 5.3 tiered table + >200K + cacheSavings + overrides)', () => {
  it('matches all built-in model families and fallback accurately', () => {
    assert.ok(DEFAULT_MODEL_PRICING.length >= 13);

    const neon = resolveModelPricing('gemini-4-neon-xhigh');
    assert.equal(neon.inputPerM, 2.0);
    assert.equal(neon.inputLongPerM, 4.0);
    assert.equal(neon.cacheReadPerM, 0.2);
    assert.equal(neon.outputPerM, 12.0);
    assert.equal(neon.outputLongPerM, 18.0);
    assert.equal(neon.contextWindow, 1_000_000);
    assert.equal(neon.isFallback, false);

    const hydro = resolveModelPricing('gemini-4-hydrogen-tiered-high');
    assert.equal(hydro.inputPerM, 0.3);
    assert.equal(hydro.inputLongPerM, 0.6);
    assert.equal(hydro.cacheReadPerM, 0.03);
    assert.equal(hydro.outputPerM, 2.5);
    assert.equal(hydro.outputLongPerM, 3.75);

    const carbon = resolveModelPricing('gemini-4-carbon-high');
    assert.equal(carbon.inputPerM, 1.25);

    const helium = resolveModelPricing('gemini-4-helium-preview');
    assert.equal(helium.inputPerM, 1.25);

    const g3pro = resolveModelPricing('gemini-3.5-pro-preview');
    assert.equal(g3pro.contextWindow, 1_048_576);
    assert.equal(g3pro.inputPerM, 1.25);

    const g25flash = resolveModelPricing('gemini-2.5-flash-001');
    assert.equal(g25flash.inputPerM, 0.3);

    const opus = resolveModelPricing('claude-opus-4-5');
    assert.equal(opus.inputPerM, 15.0);
    assert.equal(opus.outputPerM, 75.0);

    const sonnet = resolveModelPricing('claude-sonnet-4-5');
    assert.equal(sonnet.inputPerM, 3.0);
    assert.equal(sonnet.inputLongPerM, 6.0);

    const gpt = resolveModelPricing('gpt-5-mini');
    assert.equal(gpt.contextWindow, 128_000);
    assert.equal(gpt.cacheReadPerM, 1.25);

    const unknown = resolveModelPricing('mystery-model-99');
    assert.equal(unknown.isFallback, true);
    assert.equal(unknown.contextWindow, 200_000);
    assert.equal(unknown.inputPerM, 1.0);
    assert.equal(unknown.inputLongPerM, 2.0);
  });

  it('applies <=200K vs >200K tiered pricing and exact cacheSavings formula', () => {
    // Standard tier: promptTokens = 100k + 100k = 200,000 (NOT strictly > 200K)
    const std = calculateStepCost({
      model: 'gemini-4-neon-xhigh',
      inputTokens: 100_000,
      cacheReadTokens: 100_000,
      outputTokens: 10_000,
    });
    assert.equal(std.promptTokens, LONG_CONTEXT_THRESHOLD);
    assert.equal(std.isLongContext, false);
    // input: 0.1 * 2 = 0.2, cache: 0.1 * 0.2 = 0.02, output: 0.01 * 12 = 0.12 => 0.34
    assert.ok(Math.abs(std.totalCostUsd - 0.34) < 1e-9);
    // cacheSavings = 0.1 * (2.0 - 0.2) = 0.18
    assert.ok(Math.abs(std.cacheSavingsUsd - 0.18) < 1e-9);

    // Long-context tier: promptTokens = 200,001 (> 200K)
    const long = calculateStepCost({
      model: 'gemini-4-neon-xhigh',
      inputTokens: 100_001,
      cacheReadTokens: 100_000,
      outputTokens: 10_000,
    });
    assert.equal(long.isLongContext, true);
    assert.equal(long.effectiveInputPerM, 4.0);
    assert.equal(long.effectiveOutputPerM, 18.0);
    // cacheSavings = 0.1 * (4.0 - 0.2) = 0.38
    assert.ok(Math.abs(long.cacheSavingsUsd - 0.38) < 1e-9);
  });

  it('merges custom model overrides and converts USD <-> CNY', () => {
    const settings = {
      currency: 'CNY',
      usdToCny: 7.5,
      customPrices: {
        'gemini-4-neon*': { inputPerM: 5.0 },
        'my-custom-llm*': { inputPerM: 1.5, outputPerM: 6.0, cacheReadPerM: 0.15, contextWindow: 512_000 },
      },
      customContextWindows: {
        'gemini-4-neon-xhigh': 2_000_000,
      },
    };
    const neon = resolveModelPricing('gemini-4-neon-xhigh', settings);
    assert.equal(neon.inputPerM, 5.0);
    assert.equal(neon.outputPerM, 12.0); // inherited from built-in!
    assert.equal(neon.contextWindow, 2_000_000);

    const custom = resolveModelPricing('my-custom-llm-v2', settings);
    assert.equal(custom.inputPerM, 1.5);
    assert.equal(custom.inputLongPerM, 1.5);
    assert.equal(custom.contextWindow, 512_000);
    assert.equal(custom.isCustom, true);

    const table = getEffectivePricingTable(settings);
    assert.ok(table.some((r) => r.pattern === 'my-custom-llm*' && r.isCustom));
    assert.ok(table.some((r) => r.pattern === 'gemini-4-neon*' && r.isOverridden && r.inputPerM === 5.0));

    const conv = convertCurrency(2.0, settings);
    assert.equal(conv.usd, 2.0);
    assert.equal(conv.cny, 15.0);
    assert.equal(conv.symbol, '¥');
    assert.equal(conv.displayAmount, 15.0);
  });
});

describe('settings atomic persistence & validation', () => {
  it('returns defaults when missing, saves atomically, and rejects invalid values safely', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-settings-'));
    try {
      const initial = await loadSettings({ pluginDataDir: tmpDir });
      assert.deepEqual(initial, {
        ...DEFAULT_SETTINGS,
        customPrices: {},
        customContextWindows: {},
        projectAliases: {},
      });

      const saved = await saveSettings(
        {
          currency: 'CNY',
          usdToCny: 7.3,
          language: 'en',
          dailyBudgetUsd: 25,
          monthlyBudgetUsd: 300,
          customPrices: { 'gemini-4-neon*': { inputPerM: 2.5, outputPerM: 14 } },
          projectAliases: { 'proj-1': 'My Main Repo' },
        },
        { pluginDataDir: tmpDir },
      );
      assert.equal(saved.currency, 'CNY');
      assert.equal(saved.usdToCny, 7.3);
      assert.equal(saved.language, 'en');
      assert.equal(saved.dailyBudgetUsd, 25);
      assert.equal(saved.projectAliases['proj-1'], 'My Main Repo');

      const reloaded = await loadSettings({ pluginDataDir: tmpDir });
      assert.deepEqual(reloaded, saved);

      // Corrupt JSON falls back cleanly to defaults
      await fsp.writeFile(path.join(tmpDir, 'settings.json'), '{broken json', 'utf8');
      const recovered = await loadSettings({ pluginDataDir: tmpDir });
      assert.equal(recovered.currency, 'USD');
      assert.equal(recovered.language, 'zh');

      // Validation rejects nonsense inputs
      const validated = validateSettings({
        currency: 'EUR',
        usdToCny: -5,
        dailyBudgetUsd: -1,
        language: 'fr',
        defaultRange: '1y',
        lastViewedRange: 'last',
        heatmapRange: '2y',
      });
      assert.equal(validated.currency, 'USD');
      assert.equal(validated.usdToCny, 7.25);
      assert.equal(validated.dailyBudgetUsd, 10);
      assert.equal(validated.language, 'zh');
      assert.equal(validated.defaultRange, 'last');
      assert.equal(validated.lastViewedRange, 'all');
      assert.equal(validated.heatmapRange, 'auto');

      // Legacy settings.json without new fields upgrades cleanly on load
      await fsp.writeFile(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({ currency: 'CNY', usdToCny: 7.4, language: 'en', dailyBudgetUsd: 15, monthlyBudgetUsd: 120 }),
        'utf8',
      );
      const upgraded = await loadSettings({ pluginDataDir: tmpDir });
      assert.equal(upgraded.currency, 'CNY');
      assert.equal(upgraded.defaultRange, 'last');
      assert.equal(upgraded.lastViewedRange, 'all');
      assert.equal(upgraded.heatmapRange, 'auto');

      // Saving new range & heatmap preferences persists cleanly across partial updates
      const savedRange = await saveSettings(
        { defaultRange: '7d', lastViewedRange: '30d', heatmapRange: '6m' },
        { pluginDataDir: tmpDir },
      );
      assert.equal(savedRange.defaultRange, '7d');
      assert.equal(savedRange.lastViewedRange, '30d');
      assert.equal(savedRange.heatmapRange, '6m');
      const partialUpdate = await saveSettings({ lastViewedRange: 'today' }, { pluginDataDir: tmpDir });
      assert.equal(partialUpdate.defaultRange, '7d');
      assert.equal(partialUpdate.lastViewedRange, 'today');
      assert.equal(partialUpdate.heatmapRange, '6m');
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('resolveEffectiveRange honors explicit > fixed defaultRange > lastViewedRange > all', () => {
    assert.equal(resolveEffectiveRange({ defaultRange: 'today', lastViewedRange: '30d' }, '7d'), '7d');
    assert.equal(resolveEffectiveRange({ defaultRange: 'today', lastViewedRange: '30d' }, undefined), 'today');
    assert.equal(resolveEffectiveRange({ defaultRange: '7d', lastViewedRange: 'today' }, ''), '7d');
    assert.equal(resolveEffectiveRange({ defaultRange: '30d', lastViewedRange: 'today' }, 'bogus'), '30d');
    assert.equal(resolveEffectiveRange({ defaultRange: 'all', lastViewedRange: 'today' }, null), 'all');
    assert.equal(resolveEffectiveRange({ defaultRange: 'last', lastViewedRange: '7d' }), '7d');
    assert.equal(resolveEffectiveRange({ defaultRange: 'last', lastViewedRange: 'today' }, undefined), 'today');
    assert.equal(resolveEffectiveRange({ defaultRange: 'last', lastViewedRange: '30d' }, 'invalid'), '30d');
    assert.equal(resolveEffectiveRange({ defaultRange: 'last', lastViewedRange: 'bad' }), 'all');
    assert.equal(resolveEffectiveRange({}), 'all');
    assert.equal(resolveEffectiveRange(null), 'all');
  });
});
