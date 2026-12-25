import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createSidecarHandlers, startStandaloneServer } from '../src/main.js';

const ROOT_ID = '11111111-1111-4111-8111-111111111111';
const CHILD_ID = '22222222-2222-4222-8222-222222222222';
const MISSING_ID = '33333333-3333-4333-8333-333333333333';
const SECRET_MARKER = 'TOP_SECRET_NEVER_PERSIST_IN_CACHE_XYZ987';

async function createFixtureBrain(tmpRoot) {
  const appDataDir = path.join(tmpRoot, 'appdata');
  const pluginDataDir = path.join(tmpRoot, 'plugin_data');
  const publicDir = path.join(tmpRoot, 'public');
  const insightsHtmlPath = path.join(tmpRoot, 'insights.html');

  await fs.mkdir(publicDir, { recursive: true });
  await fs.writeFile(
    path.join(publicDir, 'index.html'),
    '<!doctype html><html><head><script src="/preload.js"></script><link rel="stylesheet" href="/styles.css"></head><body><div id="root">sidecar</div><script defer src="/app.js"></script></body></html>',
    'utf-8'
  );
  await fs.writeFile(path.join(publicDir, 'app.js'), '(function(){console.log("ok");})();', 'utf-8');
  await fs.writeFile(path.join(publicDir, 'styles.css'), 'body{margin:0;}', 'utf-8');
  await fs.writeFile(path.join(tmpRoot, 'outside-secret.txt'), 'forbidden', 'utf-8');
  await fs.writeFile(
    insightsHtmlPath,
    '<!doctype html><html><body><div id="root">insights</div></body></html>',
    'utf-8'
  );

  const now = new Date();
  const iso = (offsetSec) => new Date(now.getTime() - offsetSec * 1000).toISOString();

  const rootLogsDir = path.join(appDataDir, 'brain', ROOT_ID, '.system_generated', 'logs');
  await fs.mkdir(rootLogsDir, { recursive: true });

  const rootRows = [
    {
      step_index: 0,
      type: 'USER_INPUT',
      created_at: iso(120),
      content: `Inspect repo and check secret ${SECRET_MARKER}`,
    },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: iso(115),
      model: 'gemini-4-neon-xhigh',
      input_tokens: 1500,
      cache_read_tokens: 500,
      output_tokens: 240,
      thinking: `Thinking carefully about ${SECRET_MARKER} and file reading.`,
      content: 'Let me inspect the source file and delegate a helper.',
      tool_calls: [
        { name: 'read_file', args: { Path: 'c:/Users/Demo/Projects/demo-app/src/index.js' } },
        { name: 'run_command', args: { CommandLine: 'node --version' } },
        { name: 'invoke_subagent', args: { type: 'explorer', prompt: 'Check tests' } },
      ],
    },
    {
      step_index: 2,
      type: 'GENERIC',
      created_at: iso(114),
      content: `Created At: ${iso(115)}\nCompleted At: ${iso(114)}\nexport const ok = true;`,
    },
    {
      step_index: 3,
      type: 'GENERIC',
      created_at: iso(113),
      exit_code: 0,
      content: `Created At: ${iso(114)}\nCompleted At: ${iso(113)}\nCommand exited with code 0\nv24.15.0`,
    },
    {
      step_index: 4,
      type: 'GENERIC',
      created_at: iso(112),
      content: `Created At: ${iso(113)}\nCompleted At: ${iso(112)}\nCreated the following subagent:\n{"conversationId": "${CHILD_ID}"}`,
    },
    {
      step_index: 5,
      type: 'CHECKPOINT',
      created_at: iso(100),
      input_tokens: 900,
      cache_read_tokens: 1200,
      output_tokens: 150,
      content: '# Resuming from a compaction\nSummary of prior steps.',
    },
    {
      step_index: 6,
      type: 'PLANNER_RESPONSE',
      created_at: iso(90),
      model: 'gemini-4-neon-xhigh',
      input_tokens: 400,
      cache_read_tokens: 800,
      output_tokens: 180,
      thinking: 'Summarizing final result after compaction.',
      content: 'All checks passed cleanly.',
      tool_calls: [],
    },
  ];

  const rootJsonl = rootRows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await fs.writeFile(path.join(rootLogsDir, 'transcript.jsonl'), rootJsonl, 'utf-8');
  await fs.writeFile(path.join(rootLogsDir, 'transcript_full.jsonl'), rootJsonl, 'utf-8');

  const childLogsDir = path.join(appDataDir, 'brain', CHILD_ID, '.system_generated', 'logs');
  await fs.mkdir(childLogsDir, { recursive: true });
  const childRows = [
    {
      step_index: 0,
      type: 'USER_INPUT',
      created_at: iso(113),
      content: 'Check tests in demo-app',
    },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: iso(110),
      model: 'gemini-4-hydrogen-high',
      input_tokens: 600,
      cache_read_tokens: 200,
      output_tokens: 120,
      thinking: 'Checking tests.',
      content: 'Tests look good.',
      tool_calls: [],
    },
  ];
  const childJsonl = childRows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await fs.writeFile(path.join(childLogsDir, 'transcript.jsonl'), childJsonl, 'utf-8');
  await fs.writeFile(path.join(childLogsDir, 'transcript_full.jsonl'), childJsonl, 'utf-8');

  return { appDataDir, pluginDataDir, publicDir, insightsHtmlPath };
}

function rawHttpRequest(port, reqPath, headers = {}) {
  return new Promise((resolveReq, rejectReq) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method: 'GET', headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolveReq({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          })
        );
      }
    );
    req.on('error', rejectReq);
    req.end();
  });
}

describe('Sidecar HTTP server & routes', () => {
  let tmpRoot;
  let fixture;
  let running;

  before(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sidecar-test-'));
    fixture = await createFixtureBrain(tmpRoot);
    running = await startStandaloneServer({
      port: 0,
      appDataDir: fixture.appDataDir,
      pluginDataDir: fixture.pluginDataDir,
      publicDir: fixture.publicDir,
      insightsHtmlPath: fixture.insightsHtmlPath,
      disableLs: true,
    });
  });

  after(async () => {
    if (running) await running.close();
    if (tmpRoot) await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('serves GET /api/health with security headers', async () => {
    const res = await fetch(`${running.url}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.mode, 'standalone');
    assert.equal(json.conversationsCount, 2);
  });

  it('analyzes GET /api/session, supports ETag unchanged short-circuit, and 3 browser scopes', async () => {
    const res1 = await fetch(`${running.url}/api/session?conversationId=${ROOT_ID}&scope=active`);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('cache-control'), 'no-store');
    const s1 = await res1.json();
    assert.equal(s1.unchanged, false);
    assert.equal(s1.conversationId, ROOT_ID);
    assert.ok(typeof s1.etag === 'string' && s1.etag.length > 4);
    assert.equal(s1.activeContext.promptTokens, 1200);
    assert.equal(s1.browser.scope, 'active');
    assert.equal(s1.browser.totalTokens, s1.activeContext.promptTokens);
    assert.equal(s1.fleet.subagentCount, 1);
    assert.ok(Array.isArray(s1.pricingTable) && s1.pricingTable.length > 0);

    // ETag unchanged short-circuit
    const res2 = await fetch(
      `${running.url}/api/session?conversationId=${ROOT_ID}&scope=active&etag=${encodeURIComponent(s1.etag)}`
    );
    assert.equal(res2.status, 200);
    const s2 = await res2.json();
    assert.equal(s2.unchanged, true);
    assert.equal(s2.etag, s1.etag);

    // Scope switching: all & step snapshot
    const resAll = await fetch(`${running.url}/api/session?conversationId=${ROOT_ID}&scope=all`);
    assert.equal(resAll.status, 200);
    const sAll = await resAll.json();
    assert.equal(sAll.browser.scope, 'all');
    assert.notEqual(sAll.etag, s1.etag);

    const resStep = await fetch(
      `${running.url}/api/session?conversationId=${ROOT_ID}&scope=step&stepIndex=1`
    );
    assert.equal(resStep.status, 200);
    const sStep = await resStep.json();
    assert.equal(sStep.browser.scope, 'step');
    assert.equal(sStep.browser.stepIndex, 1);
    assert.equal(sStep.browser.totalTokens, 2000);
  });

  it('validates conversationId and stepIndex strictly', async () => {
    const badConv = await fetch(`${running.url}/api/session?conversationId=..%2Fevil`);
    assert.equal(badConv.status, 400);

    const notUuid = await fetch(`${running.url}/api/session?conversationId=not-a-uuid`);
    assert.equal(notUuid.status, 400);

    const missing = await fetch(`${running.url}/api/session?conversationId=${MISSING_ID}`);
    assert.equal(missing.status, 404);

    const badStep = await fetch(`${running.url}/api/step?conversationId=${ROOT_ID}&stepIndex=-5`);
    assert.equal(badStep.status, 400);

    const missingStepParam = await fetch(`${running.url}/api/step?conversationId=${ROOT_ID}`);
    assert.equal(missingStepParam.status, 400);
  });

  it('reads single step content lazily via GET /api/step', async () => {
    const res = await fetch(`${running.url}/api/step?conversationId=${ROOT_ID}&stepIndex=1`);
    assert.equal(res.status, 200);
    const step = await res.json();
    assert.equal(step.conversationId, ROOT_ID);
    assert.equal(step.stepIndex, 1);
    assert.equal(step.type, 'PLANNER_RESPONSE');
    assert.ok(step.thinking.includes(SECRET_MARKER));
    assert.equal(step.truncated, false);

    const missingStep = await fetch(`${running.url}/api/step?conversationId=${ROOT_ID}&stepIndex=999`);
    assert.equal(missingStep.status, 404);
  });

  it('reads and updates settings via GET/POST /api/settings and invalidates session ETag', async () => {
    const beforeSession = await (
      await fetch(`${running.url}/api/session?conversationId=${ROOT_ID}`)
    ).json();

    const getRes = await fetch(`${running.url}/api/settings`);
    assert.equal(getRes.status, 200);
    const initial = await getRes.json();
    assert.equal(initial.settings.currency, 'USD');

    const postRes = await fetch(`${running.url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currency: 'CNY',
        usdToCny: 7.3,
        dailyBudgetUsd: 25,
        customPrices: {
          'my-custom-model*': {
            inputPerM: 1.5,
            inputOver200kPerM: 3.0,
            cacheReadPerM: 0.15,
            outputPerM: 6.0,
            outputOver200kPerM: 9.0,
          },
        },
      }),
    });
    assert.equal(postRes.status, 200);
    const saved = await postRes.json();
    assert.equal(saved.settings.currency, 'CNY');
    assert.equal(saved.settings.usdToCny, 7.3);
    assert.equal(saved.settings.dailyBudgetUsd, 25);
    assert.equal(saved.settings.customPrices['my-custom-model*'].inputLongPerM, 3.0);
    // defaultPricing must remain immutable built-in defaults (not mutated by customPrices)
    assert.equal(
      saved.defaultPricing.some((r) => r.pattern === 'my-custom-model*'),
      false
    );

    // ETag must change after settings update
    const afterSession = await (
      await fetch(
        `${running.url}/api/session?conversationId=${ROOT_ID}&etag=${encodeURIComponent(beforeSession.etag)}`
      )
    ).json();
    assert.equal(afterSession.unchanged, false);
    assert.notEqual(afterSession.etag, beforeSession.etag);

    // Malformed JSON returns 400
    const badJson = await fetch(`${running.url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJson.status, 400);
  });

  it('exports session and global insights as JSON and CSV via GET /api/export', async () => {
    const jsonRes = await fetch(`${running.url}/api/export?conversationId=${ROOT_ID}&format=json`);
    assert.equal(jsonRes.status, 200);
    assert.ok(jsonRes.headers.get('content-disposition')?.includes('attachment'));
    const jsonData = await jsonRes.json();
    assert.equal(jsonData.conversationId, ROOT_ID);

    const csvRes = await fetch(`${running.url}/api/export?format=csv&range=all`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
    const csv = await csvRes.text();
    assert.ok(csv.startsWith('conversationId,rootConversationId,parentConversationId,isSubagent,'));
    assert.ok(csv.includes(ROOT_ID));
    assert.ok(csv.includes(CHILD_ID));

    const badFmt = await fetch(`${running.url}/api/export?format=xml`);
    assert.equal(badFmt.status, 400);
  });

  it('serves GET /api/insights with KPIs, 53-week Mon-Sun heatmap, root-rolled-up sessions, and settings-resolved default range', async () => {
    const res = await fetch(`${running.url}/api/insights?range=all`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.kpis.totalConversations, 2);
    assert.equal(data.kpis.activeSessions, 1);
    assert.equal(data.heatmap.totalWeeks, 53);
    assert.ok(
      data.heatmap.days.length >= 365 && data.heatmap.days.length <= 371,
      `Expected 365..371 heatmap days, got ${data.heatmap.days.length}`
    );
    assert.equal(data.heatmap.days[0].dayOfWeekMon, 0);
    assert.ok(data.heatmap.activeDays >= 1);
    assert.ok(data.heatmap.activeSpanWeeks >= 1 && data.heatmap.activeSpanWeeks <= 53);
    assert.equal(data.sessions.length, 1);
    assert.equal(data.sessions[0].conversationId, ROOT_ID);
    assert.equal(data.sessions[0].children.length, 1);
    assert.equal(data.sessions[0].children[0].conversationId, CHILD_ID);

    // Omitted range resolves via settings (defaultRange='last' -> lastViewedRange)
    await fetch(`${running.url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultRange: 'last', lastViewedRange: '7d', heatmapRange: '3m' }),
    });
    const lastRes = await (await fetch(`${running.url}/api/insights`)).json();
    assert.equal(lastRes.range, '7d');
    assert.equal(lastRes.settings.heatmapRange, '3m');

    // Fixed defaultRange overrides lastViewedRange when range is omitted
    await fetch(`${running.url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultRange: '30d', lastViewedRange: 'today', heatmapRange: '1y' }),
    });
    const fixedRes = await (await fetch(`${running.url}/api/insights`)).json();
    assert.equal(fixedRes.range, '30d');
    assert.equal(fixedRes.settings.heatmapRange, '1y');

    // Explicit range overrides fixed defaultRange
    const explicitRes = await (await fetch(`${running.url}/api/insights?range=today`)).json();
    assert.equal(explicitRes.range, 'today');

    const badRange = await fetch(`${running.url}/api/insights?range=forever`);
    assert.equal(badRange.status, 400);
  });

  it('serves static files, /preload.js stub, /insights.html, and blocks traversal & non-loopback hosts', async () => {
    const idx = await fetch(`${running.url}/`);
    assert.equal(idx.status, 200);
    assert.ok((await idx.text()).includes('/preload.js'));

    const preload = await fetch(`${running.url}/preload.js`);
    assert.equal(preload.status, 200);
    assert.ok((await preload.text()).includes('window.sidecar'));

    const appAsset = await fetch(`${running.url}/app.js`);
    assert.equal(appAsset.status, 200);
    assert.ok(appAsset.headers.get('content-type')?.includes('application/javascript'));
    assert.ok((await appAsset.text()).includes('console.log'));

    const cssAsset = await fetch(`${running.url}/styles.css`);
    assert.equal(cssAsset.status, 200);
    assert.ok(cssAsset.headers.get('content-type')?.includes('text/css'));
    assert.ok((await cssAsset.text()).includes('margin:0'));

    const insightsPage = await fetch(`${running.url}/insights.html`);
    assert.equal(insightsPage.status, 200);
    assert.ok((await insightsPage.text()).includes('insights'));

    const favicon = await fetch(`${running.url}/favicon.ico`);
    assert.equal(favicon.status, 204);
    assert.equal(favicon.headers.get('cache-control'), 'no-store');

    const traversal = await rawHttpRequest(running.port, '/../outside-secret.txt', {
      Host: `127.0.0.1:${running.port}`,
    });
    assert.equal(traversal.status, 404);

    const evilHost = await rawHttpRequest(running.port, '/api/health', {
      Host: 'evil.example.com:80',
    });
    assert.equal(evilHost.status, 403);
  });

  it('never writes raw conversation text into pluginDataDir cache', async () => {
    const scanDir = async (dir) => {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          await scanDir(p);
        } else {
          const text = await fs.readFile(p, 'utf-8');
          assert.equal(
            text.includes(SECRET_MARKER),
            false,
            `Raw conversation text leaked into ${p}`
          );
        }
      }
    };
    await scanDir(fixture.pluginDataDir);
  });

  it('derives real appDataDir when ANTIGRAVITY_EXECUTABLE_DATA_DIR points to sidecar_data/.../data', async () => {
    const nestedTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-exec-data-dir-'));
    const envKeys = [
      'AGY_METER_APP_DATA_DIR',
      'ANTIGRAVITY_SIDECAR_APP_DATA_DIR',
      'ANTIGRAVITY_APP_DATA_DIR',
      'ANTIGRAVITY_EXECUTABLE_DATA_DIR',
    ];
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

    try {
      const antigravityRoot = path.join(nestedTmp, 'antigravity');
      const brainConvLogs = path.join(
        antigravityRoot,
        'brain',
        ROOT_ID,
        '.system_generated',
        'logs'
      );
      const execDataDir = path.join(
        antigravityRoot,
        'sidecar_data',
        'agy-context-meter',
        'panel',
        'data'
      );
      const pluginDataDir = path.join(nestedTmp, 'plugin_data');

      await fs.mkdir(brainConvLogs, { recursive: true });
      await fs.mkdir(execDataDir, { recursive: true });
      const row = JSON.stringify({
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: new Date().toISOString(),
        model: 'gemini-4-neon-xhigh',
        input_tokens: 1000,
        cache_read_tokens: 2000,
        output_tokens: 150,
        content: 'Recovered via sidecar_data ancestor extraction.',
      });
      await fs.writeFile(path.join(brainConvLogs, 'transcript.jsonl'), row + '\n', 'utf-8');
      await fs.writeFile(path.join(brainConvLogs, 'transcript_full.jsonl'), row + '\n', 'utf-8');

      for (const k of envKeys) delete process.env[k];
      process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = execDataDir;

      const handlers = createSidecarHandlers({
        pluginDataDir,
        disableLs: true,
        mode: 'sidecar',
      });

      const healthRes = await handlers.health();
      assert.equal(healthRes.status, 200);
      assert.ok(
        healthRes.body.conversationsCount > 0,
        `Expected conversationsCount > 0, got ${healthRes.body.conversationsCount}`
      );

      const sessionRes = await handlers.session({ conversationId: ROOT_ID });
      assert.equal(sessionRes.status, 200);
      assert.equal(sessionRes.body.conversationId, ROOT_ID);
      assert.equal(sessionRes.body.activeContext.promptTokens, 3000);
    } finally {
      for (const k of envKeys) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
      await fs.rm(nestedTmp, { recursive: true, force: true });
    }
  });
});
