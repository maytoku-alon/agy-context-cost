/**
 * Fast CJK-aware + code-aware token estimator.
 * - CJK ideographs / kana / hangul / fullwidth punctuation: ~1.5 chars / token
 * - Code syntax punctuation: ~3.2 chars / token
 * - ASCII prose / identifiers / whitespace: ~4.0 chars / token
 */

function isCjkCodePoint(code) {
  return (
    (code >= 0x4e00 && code <= 0x9fff) || // CJK Unified Ideographs
    (code >= 0x3400 && code <= 0x4dbf) || // CJK Extension A
    (code >= 0x3000 && code <= 0x30ff) || // CJK Symbols, Hiragana, Katakana
    (code >= 0xac00 && code <= 0xd7af) || // Hangul Syllables
    (code >= 0xff00 && code <= 0xffef) || // Halfwidth & Fullwidth Forms
    (code >= 0x2e80 && code <= 0x2eff) || // CJK Radicals Supplement
    (code >= 0xf900 && code <= 0xfaff) // CJK Compatibility Ideographs
  );
}

function isCodePunct(code) {
  switch (code) {
    case 33: // !
    case 34: // "
    case 35: // #
    case 36: // $
    case 37: // %
    case 38: // &
    case 39: // '
    case 40: // (
    case 41: // )
    case 42: // *
    case 43: // +
    case 44: // ,
    case 45: // -
    case 46: // .
    case 47: // /
    case 58: // :
    case 59: // ;
    case 60: // <
    case 61: // =
    case 62: // >
    case 63: // ?
    case 64: // @
    case 91: // [
    case 92: // \
    case 93: // ]
    case 94: // ^
    case 96: // `
    case 123: // {
    case 124: // |
    case 125: // }
    case 126: // ~
      return true;
    default:
      return false;
  }
}

/**
 * Estimate token count for arbitrary string or JSON-serializable input.
 * @param {unknown} input
 * @returns {number}
 */
export function estimateTokens(input) {
  if (input == null) return 0;
  let text;
  if (typeof input === 'string') {
    text = input;
  } else {
    try {
      text = JSON.stringify(input);
    } catch {
      text = String(input);
    }
  }
  const len = text.length;
  if (len === 0) return 0;

  let cjk = 0;
  let punct = 0;
  let other = 0;

  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x2e80 && isCjkCodePoint(code)) {
      cjk++;
    } else if (code < 127 && isCodePunct(code)) {
      punct++;
    } else {
      other++;
    }
  }

  const raw = cjk / 1.5 + punct / 3.2 + other / 4.0;
  return Math.max(1, Math.ceil(raw));
}

/**
 * Estimate token count for an array of Antigravity tool_calls entries.
 * @param {Array<{ name?: string, args?: unknown }> | null | undefined} toolCalls
 * @returns {number}
 */
export function estimateToolCallsTokens(toolCalls) {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return 0;
  let total = 0;
  for (const tc of toolCalls) {
    if (!tc || typeof tc !== 'object') continue;
    // Small structural overhead per function call envelope (~6 tokens)
    total += 6;
    if (typeof tc.name === 'string') {
      total += estimateTokens(tc.name);
    }
    if (tc.args !== undefined) {
      total += estimateTokens(tc.args);
    }
  }
  return total;
}

/**
 * Estimate tokens for a single tool call object.
 * @param {{ name?: string, args?: unknown } | null | undefined} tc
 * @returns {number}
 */
export function estimateSingleToolCallTokens(tc) {
  if (!tc || typeof tc !== 'object') return 0;
  let total = 6;
  if (typeof tc.name === 'string') total += estimateTokens(tc.name);
  if (tc.args !== undefined) total += estimateTokens(tc.args);
  return total;
}
