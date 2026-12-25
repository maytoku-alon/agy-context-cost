import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolvePaths } from './paths.js';
import { DEFAULT_USD_TO_CNY } from './pricing.js';

export const VALID_INSIGHTS_RANGES = Object.freeze(['today', '7d', '30d', 'all']);
export const VALID_DEFAULT_RANGES = Object.freeze(['last', 'today', '7d', '30d', 'all']);
export const VALID_HEATMAP_RANGES = Object.freeze(['auto', '3m', '6m', '1y']);

const INSIGHTS_RANGE_SET = new Set(VALID_INSIGHTS_RANGES);
const DEFAULT_RANGE_SET = new Set(VALID_DEFAULT_RANGES);
const HEATMAP_RANGE_SET = new Set(VALID_HEATMAP_RANGES);

export const DEFAULT_SETTINGS = Object.freeze({
  currency: 'USD',
  usdToCny: DEFAULT_USD_TO_CNY,
  language: 'zh',
  dailyBudgetUsd: 10,
  monthlyBudgetUsd: 100,
  defaultRange: 'last',
  lastViewedRange: 'all',
  heatmapRange: 'auto',
  customPrices: Object.freeze({}),
  customContextWindows: Object.freeze({}),
  projectAliases: Object.freeze({}),
});

/**
 * Pure helper to resolve the effective Global Insights time range from an explicit argument and settings.
 * 1. If `explicitRange` is a valid fixed range ('today' | '7d' | '30d' | 'all'), return it.
 * 2. Else if `settings.defaultRange` is a fixed range ('today' | '7d' | '30d' | 'all'), return it.
 * 3. Else (`defaultRange === 'last'` or unset), return valid `settings.lastViewedRange` or fallback `'all'`.
 * @param {{ defaultRange?: string, lastViewedRange?: string } | null | undefined} settings
 * @param {string | null | undefined} [explicitRange]
 * @returns {'today' | '7d' | '30d' | 'all'}
 */
export function resolveEffectiveRange(settings, explicitRange) {
  if (typeof explicitRange === 'string' && INSIGHTS_RANGE_SET.has(explicitRange)) {
    return /** @type {'today' | '7d' | '30d' | 'all'} */ (explicitRange);
  }
  const def = settings?.defaultRange;
  if (typeof def === 'string' && INSIGHTS_RANGE_SET.has(def)) {
    return /** @type {'today' | '7d' | '30d' | 'all'} */ (def);
  }
  const last = settings?.lastViewedRange;
  if (typeof last === 'string' && INSIGHTS_RANGE_SET.has(last)) {
    return /** @type {'today' | '7d' | '30d' | 'all'} */ (last);
  }
  return 'all';
}

function sanitizeCustomPriceEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const out = {};
  const numericFields = [
    'inputPerM',
    'inputLongPerM',
    'cacheReadPerM',
    'outputPerM',
    'outputLongPerM',
  ];
  for (const field of numericFields) {
    if (entry[field] !== undefined && entry[field] !== null && entry[field] !== '') {
      const n = Number(entry[field]);
      if (Number.isFinite(n) && n >= 0 && n <= 10_000) {
        out[field] = n;
      }
    }
  }
  if (entry.contextWindow !== undefined && entry.contextWindow !== null && entry.contextWindow !== '') {
    const cw = Number(entry.contextWindow);
    if (Number.isFinite(cw) && cw >= 1024 && cw <= 100_000_000) {
      out.contextWindow = Math.round(cw);
    }
  }
  if (typeof entry.label === 'string' && entry.label.trim()) {
    out.label = entry.label.trim().slice(0, 80);
  }
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeCustomPricesMap(raw, base = {}) {
  if (raw === undefined) return { ...base };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const result = {};
  for (const [key, val] of Object.entries(raw)) {
    const k = String(key || '').trim().slice(0, 120);
    if (!k || val === null) continue;
    const clean = sanitizeCustomPriceEntry(val);
    if (clean) result[k] = clean;
  }
  return result;
}

function sanitizeContextWindowsMap(raw, base = {}) {
  if (raw === undefined) return { ...base };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const result = {};
  for (const [key, val] of Object.entries(raw)) {
    const k = String(key || '').trim().slice(0, 120);
    if (!k || val === null) continue;
    const n = Number(val);
    if (Number.isFinite(n) && n >= 1024 && n <= 100_000_000) {
      result[k] = Math.round(n);
    }
  }
  return result;
}

function sanitizeProjectAliasesMap(raw, base = {}) {
  if (raw === undefined) return { ...base };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const result = {};
  for (const [key, val] of Object.entries(raw)) {
    const k = String(key || '').trim().slice(0, 160);
    if (!k || val === null) continue;
    if (typeof val === 'string' && val.trim()) {
      result[k] = val.trim().slice(0, 120);
    }
  }
  return result;
}

/**
 * Validate and normalize a settings object (partial or complete) onto a base settings object.
 * @param {Record<string, any>} input
 * @param {Record<string, any>} [base]
 */
export function validateSettings(input, base = DEFAULT_SETTINGS) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const b = base && typeof base === 'object' ? base : DEFAULT_SETTINGS;

  const currency =
    src.currency === 'USD' || src.currency === 'CNY'
      ? src.currency
      : b.currency === 'CNY'
        ? 'CNY'
        : 'USD';

  const rawRate = src.usdToCny !== undefined ? Number(src.usdToCny) : Number(b.usdToCny);
  const usdToCny = Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 1000 ? rawRate : DEFAULT_USD_TO_CNY;

  const language =
    src.language === 'zh' || src.language === 'en'
      ? src.language
      : b.language === 'en'
        ? 'en'
        : 'zh';

  const rawDaily = src.dailyBudgetUsd !== undefined ? Number(src.dailyBudgetUsd) : Number(b.dailyBudgetUsd);
  const dailyBudgetUsd =
    Number.isFinite(rawDaily) && rawDaily >= 0 && rawDaily <= 1_000_000 ? rawDaily : DEFAULT_SETTINGS.dailyBudgetUsd;

  const rawMonthly =
    src.monthlyBudgetUsd !== undefined ? Number(src.monthlyBudgetUsd) : Number(b.monthlyBudgetUsd);
  const monthlyBudgetUsd =
    Number.isFinite(rawMonthly) && rawMonthly >= 0 && rawMonthly <= 10_000_000
      ? rawMonthly
      : DEFAULT_SETTINGS.monthlyBudgetUsd;

  const defaultRange = DEFAULT_RANGE_SET.has(src.defaultRange)
    ? src.defaultRange
    : DEFAULT_RANGE_SET.has(b.defaultRange)
      ? b.defaultRange
      : DEFAULT_SETTINGS.defaultRange;

  const lastViewedRange = INSIGHTS_RANGE_SET.has(src.lastViewedRange)
    ? src.lastViewedRange
    : INSIGHTS_RANGE_SET.has(b.lastViewedRange)
      ? b.lastViewedRange
      : DEFAULT_SETTINGS.lastViewedRange;

  const heatmapRange = HEATMAP_RANGE_SET.has(src.heatmapRange)
    ? src.heatmapRange
    : HEATMAP_RANGE_SET.has(b.heatmapRange)
      ? b.heatmapRange
      : DEFAULT_SETTINGS.heatmapRange;

  return {
    currency,
    usdToCny,
    language,
    dailyBudgetUsd,
    monthlyBudgetUsd,
    defaultRange,
    lastViewedRange,
    heatmapRange,
    customPrices: sanitizeCustomPricesMap(src.customPrices, b.customPrices || {}),
    customContextWindows: sanitizeContextWindowsMap(src.customContextWindows, b.customContextWindows || {}),
    projectAliases: sanitizeProjectAliasesMap(src.projectAliases, b.projectAliases || {}),
  };
}

/**
 * Atomic JSON write: writes temp file in the same directory then renames over target.
 * Includes brief retry on Windows EPERM/EBUSY/EACCES rename races.
 * @param {string} targetPath
 * @param {unknown} data
 */
export async function atomicWriteJson(targetPath, data) {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.${rand}.tmp`);
  const payload = JSON.stringify(data, null, 2) + '\n';

  await fs.writeFile(tmpPath, payload, 'utf8');
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await fs.rename(tmpPath, targetPath);
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY')) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        continue;
      }
      break;
    }
  }
  await fs.unlink(tmpPath).catch(() => {});
  throw lastErr;
}

/**
 * Load settings from <pluginDataDir>/settings.json, returning validated defaults on missing/corrupt file.
 * @param {{ appDataDir?: string, pluginDataDir?: string }} [opts]
 */
export async function loadSettings(opts = {}) {
  const { settingsPath } = resolvePaths(opts);
  try {
    const raw = await fs.readFile(settingsPath, 'utf8');
    const parsed = JSON.parse(raw);
    return validateSettings(parsed, DEFAULT_SETTINGS);
  } catch {
    return validateSettings({}, DEFAULT_SETTINGS);
  }
}

/**
 * Save settings atomically to <pluginDataDir>/settings.json.
 * By default merges patch onto existing settings; set `opts.replace = true` to replace from defaults.
 * @param {Record<string, any>} patch
 * @param {{ appDataDir?: string, pluginDataDir?: string, replace?: boolean }} [opts]
 */
export async function saveSettings(patch, opts = {}) {
  const { settingsPath } = resolvePaths(opts);
  const base = opts.replace ? DEFAULT_SETTINGS : await loadSettings(opts);
  const next = validateSettings(patch, base);
  await atomicWriteJson(settingsPath, next);
  return next;
}

/**
 * Compute a short deterministic hash of settings for ETag invalidation.
 * @param {Record<string, any>} settings
 * @returns {string}
 */
export function hashSettings(settings) {
  return crypto.createHash('sha1').update(JSON.stringify(settings || DEFAULT_SETTINGS)).digest('hex').slice(0, 12);
}
