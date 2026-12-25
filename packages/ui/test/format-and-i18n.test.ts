import { describe, expect, it } from 'vitest';
import { CATEGORY_ORDER, DEFAULT_SETTINGS } from '../src/constants';
import {
  formatCost,
  formatDuration,
  formatPercent,
  formatSignedTokens,
  formatTokens,
  getStatusLevel,
} from '../src/format';
import { DICTIONARIES } from '../src/i18n';

describe('formatters & i18n', () => {
  it('maintains exact 7 unified category order', () => {
    expect(CATEGORY_ORDER).toEqual([
      'baseline',
      'user',
      'thinking',
      'assistant',
      'toolCalls',
      'toolResults',
      'system',
    ]);
  });

  it('has complete category labels in both zh and en', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const cat of CATEGORY_ORDER) {
        expect(DICTIONARIES[lang].categories[cat].length).toBeGreaterThan(0);
      }
    }
  });

  it('formats USD and CNY costs cleanly', () => {
    expect(formatCost(0, 'USD')).toBe('$0.00');
    expect(formatCost(0.7132, 'USD')).toBe('$0.713');
    expect(formatCost(1, 'CNY', 7.25)).toBe('¥7.250');
    expect(formatCost(14.82, 'USD')).toBe('$14.82');
    expect(formatCost(14.82, 'CNY', 7.25)).toBe('¥107.45');
    expect(formatCost(0.0025, 'USD')).toBe('$0.0025');
  });

  it('formats tokens and signed deltas compactly', () => {
    expect(formatTokens(850)).toBe('850');
    expect(formatTokens(42_800)).toBe('42.8K');
    expect(formatTokens(1_240_000)).toBe('1.24M');
    expect(formatSignedTokens(82_400)).toBe('+82.4K');
    expect(formatSignedTokens(-129_000)).toBe('-129.0K');
  });

  it('formats durations, percentages, and status thresholds', () => {
    expect(formatDuration(450)).toBe('450ms');
    expect(formatDuration(3_240)).toBe('3.24s');
    expect(formatDuration(138_000)).toBe('2m 18s');
    expect(formatPercent(0.8675, true)).toBe('86.8%');
    expect(getStatusLevel(40)).toBe('ok');
    expect(getStatusLevel(72)).toBe('warn');
    expect(getStatusLevel(90)).toBe('danger');
  });

  it('defaults to zh language and USD currency', () => {
    expect(DEFAULT_SETTINGS.language).toBe('zh');
    expect(DEFAULT_SETTINGS.currency).toBe('USD');
    expect(DEFAULT_SETTINGS.usdToCny).toBe(7.25);
  });
});
