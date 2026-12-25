/**
 * Tiered API-equivalent pricing engine (Section 5.3 of approved design spec).
 * All built-in rates are USD per 1,000,000 tokens and fully editable via settings.customPrices.
 */

export const LONG_CONTEXT_THRESHOLD = 200_000;
export const DEFAULT_USD_TO_CNY = 7.25;

/** @type {ReadonlyArray<Readonly<{
 *   id: string,
 *   pattern: string,
 *   label: string,
 *   contextWindow: number,
 *   inputPerM: number,
 *   inputLongPerM: number,
 *   cacheReadPerM: number,
 *   outputPerM: number,
 *   outputLongPerM: number
 * }>>} */
export const DEFAULT_MODEL_PRICING = Object.freeze([
  Object.freeze({
    id: 'gemini-4-neon',
    pattern: 'gemini-4-neon*',
    label: 'Gemini 4 Neon',
    contextWindow: 1_000_000,
    inputPerM: 2.0,
    inputLongPerM: 4.0,
    cacheReadPerM: 0.2,
    outputPerM: 12.0,
    outputLongPerM: 18.0,
  }),
  Object.freeze({
    id: 'gemini-4-carbon',
    pattern: 'gemini-4-carbon*',
    label: 'Gemini 4 Carbon',
    contextWindow: 1_000_000,
    inputPerM: 1.25,
    inputLongPerM: 2.5,
    cacheReadPerM: 0.125,
    outputPerM: 10.0,
    outputLongPerM: 15.0,
  }),
  Object.freeze({
    id: 'gemini-4-helium',
    pattern: 'gemini-4-helium*',
    label: 'Gemini 4 Helium',
    contextWindow: 1_000_000,
    inputPerM: 1.25,
    inputLongPerM: 2.5,
    cacheReadPerM: 0.125,
    outputPerM: 10.0,
    outputLongPerM: 15.0,
  }),
  Object.freeze({
    id: 'gemini-4-hydrogen',
    pattern: 'gemini-4-hydrogen*',
    label: 'Gemini 4 Hydrogen',
    contextWindow: 1_000_000,
    inputPerM: 0.3,
    inputLongPerM: 0.6,
    cacheReadPerM: 0.03,
    outputPerM: 2.5,
    outputLongPerM: 3.75,
  }),
  Object.freeze({
    id: 'gemini-2.5-pro',
    pattern: 'gemini-2.5-pro*',
    label: 'Gemini 2.5 Pro',
    contextWindow: 1_048_576,
    inputPerM: 1.25,
    inputLongPerM: 2.5,
    cacheReadPerM: 0.125,
    outputPerM: 10.0,
    outputLongPerM: 15.0,
  }),
  Object.freeze({
    id: 'gemini-3-pro',
    pattern: 'gemini-3*pro*',
    label: 'Gemini 3 Pro',
    contextWindow: 1_048_576,
    inputPerM: 1.25,
    inputLongPerM: 2.5,
    cacheReadPerM: 0.125,
    outputPerM: 10.0,
    outputLongPerM: 15.0,
  }),
  Object.freeze({
    id: 'gemini-2.5-flash',
    pattern: 'gemini-2.5-flash*',
    label: 'Gemini 2.5 Flash',
    contextWindow: 1_048_576,
    inputPerM: 0.3,
    inputLongPerM: 0.6,
    cacheReadPerM: 0.03,
    outputPerM: 2.5,
    outputLongPerM: 3.75,
  }),
  Object.freeze({
    id: 'gemini-3-flash',
    pattern: 'gemini-3*flash*',
    label: 'Gemini 3 Flash',
    contextWindow: 1_048_576,
    inputPerM: 0.3,
    inputLongPerM: 0.6,
    cacheReadPerM: 0.03,
    outputPerM: 2.5,
    outputLongPerM: 3.75,
  }),
  Object.freeze({
    id: 'claude-opus',
    pattern: 'claude-opus-*',
    label: 'Claude Opus',
    contextWindow: 1_000_000,
    inputPerM: 15.0,
    inputLongPerM: 15.0,
    cacheReadPerM: 1.5,
    outputPerM: 75.0,
    outputLongPerM: 75.0,
  }),
  Object.freeze({
    id: 'claude-sonnet',
    pattern: 'claude-sonnet-*',
    label: 'Claude Sonnet',
    contextWindow: 1_000_000,
    inputPerM: 3.0,
    inputLongPerM: 6.0,
    cacheReadPerM: 0.3,
    outputPerM: 15.0,
    outputLongPerM: 22.5,
  }),
  Object.freeze({
    id: 'gpt-oss-120b',
    pattern: 'gpt-oss-120b*',
    label: 'GPT-OSS 120B',
    contextWindow: 128_000,
    inputPerM: 2.5,
    inputLongPerM: 2.5,
    cacheReadPerM: 1.25,
    outputPerM: 10.0,
    outputLongPerM: 10.0,
  }),
  Object.freeze({
    id: 'gpt-4o',
    pattern: 'gpt-4o*',
    label: 'GPT-4o',
    contextWindow: 128_000,
    inputPerM: 2.5,
    inputLongPerM: 2.5,
    cacheReadPerM: 1.25,
    outputPerM: 10.0,
    outputLongPerM: 10.0,
  }),
  Object.freeze({
    id: 'gpt-5',
    pattern: 'gpt-5*',
    label: 'GPT-5',
    contextWindow: 128_000,
    inputPerM: 2.5,
    inputLongPerM: 2.5,
    cacheReadPerM: 1.25,
    outputPerM: 10.0,
    outputLongPerM: 10.0,
  }),
]);

export const FALLBACK_MODEL_PRICING = Object.freeze({
  id: 'fallback',
  pattern: '*',
  label: 'Fallback Default',
  contextWindow: 200_000,
  inputPerM: 1.0,
  inputLongPerM: 2.0,
  cacheReadPerM: 0.1,
  outputPerM: 5.0,
  outputLongPerM: 7.5,
});

/**
 * Case-insensitive glob wildcard matcher supporting `*`.
 * @param {string} modelName
 * @param {string} pattern
 * @returns {boolean}
 */
export function matchesModelPattern(modelName, pattern) {
  if (!modelName || !pattern) return false;
  const normalizedModel = String(modelName).trim().toLowerCase();
  const normalizedPattern = String(pattern).trim().toLowerCase();
  if (normalizedPattern === '*') return true;
  if (!normalizedPattern.includes('*')) {
    return normalizedModel === normalizedPattern;
  }
  const escaped = normalizedPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(normalizedModel);
}

function patternSpecificity(pattern) {
  const clean = String(pattern || '').trim();
  const hasWildcard = clean.includes('*');
  const literalLen = clean.replace(/\*/g, '').length;
  return (hasWildcard ? 0 : 1000) + literalLen;
}

function findMatchingCustomEntry(modelName, map) {
  if (!map || typeof map !== 'object') return null;
  const entries = Object.entries(map)
    .filter(([k, v]) => k && v != null)
    .sort(([a], [b]) => patternSpecificity(b) - patternSpecificity(a));

  for (const [pattern, value] of entries) {
    if (matchesModelPattern(modelName, pattern)) {
      return { pattern, value };
    }
  }
  return null;
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Resolve effective pricing and context window for a model name.
 * Custom prices and custom context windows from settings override built-in rules cleanly.
 * @param {string} modelName
 * @param {{ customPrices?: Record<string, any>, customContextWindows?: Record<string, number> }} [settings]
 */
export function resolveModelPricing(modelName, settings = {}) {
  const safeName = typeof modelName === 'string' && modelName.trim() ? modelName.trim() : 'unknown';

  // 1. Find built-in rule (or fallback)
  let base = FALLBACK_MODEL_PRICING;
  let isFallback = true;
  for (const entry of DEFAULT_MODEL_PRICING) {
    if (matchesModelPattern(safeName, entry.pattern)) {
      base = entry;
      isFallback = false;
      break;
    }
  }

  // 2. Apply matching customPrices override (exact match preferred over wildcard)
  const customMatch = findMatchingCustomEntry(safeName, settings?.customPrices);
  let resolved = {
    id: base.id,
    pattern: base.pattern,
    label: base.label,
    contextWindow: base.contextWindow,
    inputPerM: base.inputPerM,
    inputLongPerM: base.inputLongPerM,
    cacheReadPerM: base.cacheReadPerM,
    outputPerM: base.outputPerM,
    outputLongPerM: base.outputLongPerM,
    isFallback,
    isCustom: false,
  };

  if (customMatch && typeof customMatch.value === 'object') {
    const cv = customMatch.value;
    const inputPerM = finiteOr(cv.inputPerM, resolved.inputPerM);
    const outputPerM = finiteOr(cv.outputPerM, resolved.outputPerM);
    resolved = {
      id: cv.id || customMatch.pattern,
      pattern: customMatch.pattern,
      label: typeof cv.label === 'string' && cv.label.trim() ? cv.label.trim() : (isFallback ? customMatch.pattern : resolved.label),
      contextWindow:
        typeof cv.contextWindow === 'number' && Number.isFinite(cv.contextWindow) && cv.contextWindow > 0
          ? Math.round(cv.contextWindow)
          : resolved.contextWindow,
      inputPerM,
      inputLongPerM: finiteOr(cv.inputLongPerM, cv.inputPerM !== undefined && isFallback ? inputPerM : resolved.inputLongPerM),
      cacheReadPerM: finiteOr(cv.cacheReadPerM, resolved.cacheReadPerM),
      outputPerM,
      outputLongPerM: finiteOr(cv.outputLongPerM, cv.outputPerM !== undefined && isFallback ? outputPerM : resolved.outputLongPerM),
      isFallback: false,
      isCustom: true,
    };
  }

  // 3. Apply customContextWindows override if configured
  const cwMatch = findMatchingCustomEntry(safeName, settings?.customContextWindows);
  if (cwMatch && typeof cwMatch.value === 'number' && Number.isFinite(cwMatch.value) && cwMatch.value > 0) {
    resolved.contextWindow = Math.round(cwMatch.value);
  }

  return resolved;
}

/**
 * Calculate API-equivalent cost and cache savings for a single billed LLM / compaction step.
 * @param {{ model?: string, inputTokens?: number, cacheReadTokens?: number, outputTokens?: number }} step
 * @param {{ customPrices?: Record<string, any>, customContextWindows?: Record<string, number>, usdToCny?: number }} [settings]
 */
export function calculateStepCost(step, settings = {}) {
  const inputTokens = Math.max(0, Number(step?.inputTokens) || 0);
  const cacheReadTokens = Math.max(0, Number(step?.cacheReadTokens) || 0);
  const outputTokens = Math.max(0, Number(step?.outputTokens) || 0);
  const promptTokens = inputTokens + cacheReadTokens;

  const pricing = resolveModelPricing(step?.model || 'unknown', settings);
  const isLongContext = promptTokens > LONG_CONTEXT_THRESHOLD;

  const effectiveInputPerM = isLongContext ? pricing.inputLongPerM : pricing.inputPerM;
  const effectiveOutputPerM = isLongContext ? pricing.outputLongPerM : pricing.outputPerM;
  const effectiveCacheReadPerM = pricing.cacheReadPerM;

  const inputCostUsd = (inputTokens / 1_000_000) * effectiveInputPerM;
  const cacheReadCostUsd = (cacheReadTokens / 1_000_000) * effectiveCacheReadPerM;
  const outputCostUsd = (outputTokens / 1_000_000) * effectiveOutputPerM;
  const totalCostUsd = inputCostUsd + cacheReadCostUsd + outputCostUsd;
  const cacheSavingsUsd = Math.max(
    0,
    (cacheReadTokens / 1_000_000) * (effectiveInputPerM - effectiveCacheReadPerM),
  );

  const rate =
    typeof settings?.usdToCny === 'number' && Number.isFinite(settings.usdToCny) && settings.usdToCny > 0
      ? settings.usdToCny
      : DEFAULT_USD_TO_CNY;

  return {
    promptTokens,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    totalTokens: promptTokens + outputTokens,
    isLongContext,
    effectiveInputPerM,
    effectiveOutputPerM,
    effectiveCacheReadPerM,
    inputCostUsd,
    cacheReadCostUsd,
    outputCostUsd,
    totalCostUsd,
    cacheSavingsUsd,
    totalCostCny: totalCostUsd * rate,
    cacheSavingsCny: cacheSavingsUsd * rate,
    pricing,
  };
}

/**
 * Convert a USD amount to both USD & CNY plus active display currency value.
 * @param {number} usd
 * @param {{ currency?: 'USD' | 'CNY', usdToCny?: number }} [settings]
 */
export function convertCurrency(usd, settings = {}) {
  const safeUsd = Number.isFinite(usd) ? usd : 0;
  const rate =
    typeof settings?.usdToCny === 'number' && Number.isFinite(settings.usdToCny) && settings.usdToCny > 0
      ? settings.usdToCny
      : DEFAULT_USD_TO_CNY;
  const cny = safeUsd * rate;
  const currency = settings?.currency === 'CNY' ? 'CNY' : 'USD';
  return {
    usd: safeUsd,
    cny,
    currency,
    symbol: currency === 'CNY' ? '¥' : '$',
    displayAmount: currency === 'CNY' ? cny : safeUsd,
  };
}

/**
 * Return the merged effective pricing table (built-in rules with overrides applied + extra custom patterns + fallback)
 * for rendering and editing in the Settings UI.
 * @param {{ customPrices?: Record<string, any>, customContextWindows?: Record<string, number> }} [settings]
 */
export function getEffectivePricingTable(settings = {}) {
  const customPrices = settings?.customPrices && typeof settings.customPrices === 'object' ? settings.customPrices : {};
  const customCw =
    settings?.customContextWindows && typeof settings.customContextWindows === 'object'
      ? settings.customContextWindows
      : {};

  const seenPatterns = new Set();
  const rows = [];

  for (const base of DEFAULT_MODEL_PRICING) {
    seenPatterns.add(base.pattern.toLowerCase());
    const override = customPrices[base.pattern] || customPrices[base.id] || null;
    const cwOverride = customCw[base.pattern] ?? customCw[base.id];
    const isOverridden = Boolean(override || cwOverride !== undefined);
    rows.push({
      ...base,
      ...(override
        ? {
            label: typeof override.label === 'string' && override.label.trim() ? override.label.trim() : base.label,
            contextWindow:
              typeof override.contextWindow === 'number' && override.contextWindow > 0
                ? Math.round(override.contextWindow)
                : base.contextWindow,
            inputPerM: finiteOr(override.inputPerM, base.inputPerM),
            inputLongPerM: finiteOr(override.inputLongPerM, base.inputLongPerM),
            cacheReadPerM: finiteOr(override.cacheReadPerM, base.cacheReadPerM),
            outputPerM: finiteOr(override.outputPerM, base.outputPerM),
            outputLongPerM: finiteOr(override.outputLongPerM, base.outputLongPerM),
          }
        : {}),
      ...(typeof cwOverride === 'number' && cwOverride > 0 ? { contextWindow: Math.round(cwOverride) } : {}),
      isBuiltIn: true,
      isOverridden,
      isCustom: false,
    });
  }

  for (const [pattern, val] of Object.entries(customPrices)) {
    if (!pattern || !val || typeof val !== 'object') continue;
    const low = pattern.toLowerCase();
    if (seenPatterns.has(low) || low === '*' || low === 'fallback') continue;
    const alreadyMatchedId = DEFAULT_MODEL_PRICING.some((b) => b.id.toLowerCase() === low);
    if (alreadyMatchedId) continue;

    const inputPerM = finiteOr(val.inputPerM, FALLBACK_MODEL_PRICING.inputPerM);
    const outputPerM = finiteOr(val.outputPerM, FALLBACK_MODEL_PRICING.outputPerM);
    rows.push({
      id: pattern,
      pattern,
      label: typeof val.label === 'string' && val.label.trim() ? val.label.trim() : pattern,
      contextWindow:
        typeof val.contextWindow === 'number' && val.contextWindow > 0
          ? Math.round(val.contextWindow)
          : FALLBACK_MODEL_PRICING.contextWindow,
      inputPerM,
      inputLongPerM: finiteOr(val.inputLongPerM, inputPerM),
      cacheReadPerM: finiteOr(val.cacheReadPerM, FALLBACK_MODEL_PRICING.cacheReadPerM),
      outputPerM,
      outputLongPerM: finiteOr(val.outputLongPerM, outputPerM),
      isBuiltIn: false,
      isOverridden: false,
      isCustom: true,
    });
  }

  const fbOverride = customPrices['*'] || customPrices.fallback || null;
  rows.push({
    ...FALLBACK_MODEL_PRICING,
    ...(fbOverride
      ? {
          contextWindow:
            typeof fbOverride.contextWindow === 'number' && fbOverride.contextWindow > 0
              ? Math.round(fbOverride.contextWindow)
              : FALLBACK_MODEL_PRICING.contextWindow,
          inputPerM: finiteOr(fbOverride.inputPerM, FALLBACK_MODEL_PRICING.inputPerM),
          inputLongPerM: finiteOr(fbOverride.inputLongPerM, FALLBACK_MODEL_PRICING.inputLongPerM),
          cacheReadPerM: finiteOr(fbOverride.cacheReadPerM, FALLBACK_MODEL_PRICING.cacheReadPerM),
          outputPerM: finiteOr(fbOverride.outputPerM, FALLBACK_MODEL_PRICING.outputPerM),
          outputLongPerM: finiteOr(fbOverride.outputLongPerM, FALLBACK_MODEL_PRICING.outputLongPerM),
        }
      : {}),
    isBuiltIn: true,
    isFallback: true,
    isOverridden: Boolean(fbOverride),
    isCustom: false,
  });

  return rows;
}
