import type { CurrencyCode, LanguageCode } from './types';
import { getDict } from './i18n';

export function formatCost(
  usd: number,
  currency: CurrencyCode,
  usdToCny = 7.25,
): string {
  const safeUsd = Number.isFinite(usd) ? usd : 0;
  const value = currency === 'CNY' ? safeUsd * (usdToCny || 7.25) : safeUsd;
  const symbol = currency === 'CNY' ? '¥' : '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs === 0) return `${symbol}0.00`;
  if (abs < 0.0001) return `${sign}${symbol}<0.0001`;
  if (abs < 0.01) return `${sign}${symbol}${abs.toFixed(4)}`;
  if (abs < 10) return `${sign}${symbol}${abs.toFixed(3)}`;
  if (abs < 1000) return `${sign}${symbol}${abs.toFixed(2)}`;
  return `${sign}${symbol}${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatTokens(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(2)}K`;
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}

export function formatSignedTokens(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  if (safe > 0) return `+${formatTokens(safe)}`;
  return formatTokens(safe);
}

export function formatExactInt(n: number): string {
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  return safe.toLocaleString('en-US');
}

export function formatPercent(ratioOrPercent: number, isRatio = false): string {
  const safe = Number.isFinite(ratioOrPercent) ? ratioOrPercent : 0;
  const pct = isRatio ? safe * 100 : safe;
  if (pct === 0) return '0%';
  if (pct < 0.1 && pct > 0) return '<0.1%';
  if (pct >= 100) return `${pct.toFixed(0)}%`;
  return `${pct.toFixed(1)}%`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(secs < 10 ? 2 : 1)}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = Math.round(secs % 60);
  if (mins < 60) return `${mins}m ${remSecs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export function formatRelativeTime(iso: string | undefined, lang: LanguageCode): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  const dict = getDict(lang);
  if (diffSec < 45) return dict.justNow;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return dict.minutesAgo.replace('{n}', String(mins));
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return dict.hoursAgo.replace('{n}', String(hrs));
  const days = Math.floor(hrs / 24);
  if (days < 30) return dict.daysAgo.replace('{n}', String(days));
  return iso.slice(0, 10);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getStatusLevel(percent: number): 'ok' | 'warn' | 'danger' {
  if (percent >= 85) return 'danger';
  if (percent >= 65) return 'warn';
  return 'ok';
}

export function shortModelName(model: string | undefined): string {
  if (!model) return 'unknown';
  return model.replace(/^models\//, '');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): boolean {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
