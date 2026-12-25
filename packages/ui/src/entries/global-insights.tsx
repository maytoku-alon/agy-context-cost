import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import '../theme.css';
import {
  normalizeGlobalInsights,
  normalizePricingTable,
  normalizeSessionAnalysis,
  normalizeSettings,
  normalizeStepContent,
  resolveEffectiveRange,
} from '../adapters';
import { ActivityHeatmap, sliceHeatmapWeeks } from '../components/ActivityHeatmap';
import { Card, KpiCard } from '../components/Card';
import { CompositionDonut } from '../components/CompositionDonut';
import { SessionDetailDrawer } from '../components/SessionDetailDrawer';
import { SessionList } from '../components/SessionList';
import { SettingsDrawer } from '../components/SettingsDrawer';
import { TrendChart } from '../components/TrendChart';
import { DEFAULT_SETTINGS } from '../constants';
import { DEMO_INSIGHTS, DEMO_SESSION, DEMO_STEP_CONTENT } from '../demoData';
import {
  copyTextToClipboard,
  formatCost,
  formatDuration,
  formatPercent,
  formatTokens,
  shortModelName,
  triggerFileDownload,
} from '../format';
import { getDict } from '../i18n';
import { CloseIcon, DownloadIcon, RefreshIcon, SettingsIcon } from '../icons';
import type {
  BrowserScope,
  CurrencyCode,
  GlobalInsightsResponse,
  HeatmapRange,
  InsightsRange,
  LanguageCode,
  ModelPriceRule,
  SessionAnalysis,
  Settings,
  StepContentResponse,
} from '../types';

function getParams(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

function detectPreviewMode(): { mode: 'mcp' | 'http' | 'demo'; apiBase: string } {
  const params = getParams();
  const preview = params.get('preview');
  const apiBase = (params.get('apiBase') || '').replace(/\/+$/, '');
  if (preview === 'demo') return { mode: 'demo', apiBase: '' };
  if (preview === '1' || preview === 'http' || apiBase) {
    return { mode: 'http', apiBase };
  }
  // If opened directly outside an iframe host (e.g. standalone browser), prefer HTTP bridge if http(s), else demo
  if (window.parent === window) {
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      return { mode: 'http', apiBase: '' };
    }
    return { mode: 'demo', apiBase: '' };
  }
  return { mode: 'mcp', apiBase: '' };
}

function extractToolPayload(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result;
  const r = result as Record<string, unknown>;
  if (r.structuredContent && typeof r.structuredContent === 'object') {
    return r.structuredContent;
  }
  if (Array.isArray(r.content)) {
    const textBlock = r.content.find(
      (b) => b && typeof b === 'object' && (b as Record<string, unknown>).type === 'text',
    ) as { text?: string } | undefined;
    if (textBlock?.text) {
      try {
        return JSON.parse(textBlock.text);
      } catch {
        return { text: textBlock.text };
      }
    }
  }
  return r;
}

export const GlobalInsightsApp: React.FC = () => {
  const env = detectPreviewMode();
  const appRef = useRef<App | null>(null);
  const mcpConnectedRef = useRef<boolean>(false);
  const userPickedRangeRef = useRef<boolean>(false);
  const userPickedHeatmapRef = useRef<boolean>(false);
  const trendRowRef = useRef<HTMLDivElement | null>(null);

  const [insights, setInsights] = useState<GlobalInsightsResponse | null>(
    env.mode === 'demo' ? DEMO_INSIGHTS : null,
  );
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [pricingTable, setPricingTable] = useState<ModelPriceRule[] | undefined>(
    env.mode === 'demo' ? DEMO_INSIGHTS.defaultPricing : undefined,
  );
  const [range, setRange] = useState<InsightsRange>('all');
  const [heatmapRange, setHeatmapRange] = useState<HeatmapRange>(DEFAULT_SETTINGS.heatmapRange);
  const [rowWidth, setRowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<'tools' | 'commands'>('tools');
  const [loading, setLoading] = useState(env.mode !== 'demo');
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<{
    conversationId: string;
    rootConversationId?: string;
  } | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const lang: LanguageCode = settings.language;
  const currency: CurrencyCode = settings.currency;
  const dict = getDict(lang);

  // Apply explicit URL theme/lang overrides (useful for visual QA)
  useEffect(() => {
    const p = getParams();
    const theme = p.get('theme');
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    const urlLang = p.get('lang');
    if (urlLang === 'en' || urlLang === 'zh') {
      setSettings((prev) => ({ ...prev, language: urlLang }));
    }
  }, []);

  const callTool = useCallback(
    async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
      if (env.mode === 'demo') {
        if (name === 'get_insights') {
          const targetDate = typeof args.date === 'string' ? args.date : null;
          const resolvedRange = resolveEffectiveRange(settings, args.range);
          const base = { ...DEMO_INSIGHTS, range: resolvedRange, selectedDate: targetDate };
          if (targetDate) {
            const filtered = DEMO_INSIGHTS.sessions.filter(
              (s) => !s.dates || s.dates.includes(targetDate),
            );
            return { ...base, sessions: filtered };
          }
          return base;
        }
        if (name === 'get_session_detail') {
          const targetId = typeof args.conversationId === 'string' ? args.conversationId : '';
          const child = DEMO_SESSION.fleet?.children.find((c) => c.conversationId === targetId);
          if (child) {
            return {
              ...DEMO_SESSION,
              conversationId: child.conversationId,
              title: child.title,
              model: child.model || DEMO_SESSION.model,
            };
          }
          return DEMO_SESSION;
        }
        if (name === 'get_step_content') return DEMO_STEP_CONTENT;
        if (name === 'get_settings') return settings;
        if (name === 'save_settings') {
          const patch =
            args.settings && typeof args.settings === 'object'
              ? (args.settings as Partial<Settings>)
              : (args as Partial<Settings>);
          return { ...settings, ...patch };
        }
        if (name === 'export_insights') {
          return {
            format: args.format || 'json',
            filename: `agy-insights.${args.format || 'json'}`,
            content:
              args.format === 'csv'
                ? 'conversationId,rootConversationId,parentConversationId,isSubagent,totalCostUsd\n'
                : JSON.stringify(DEMO_INSIGHTS, null, 2),
          };
        }
        return {};
      }

      if (env.mode === 'http') {
        const base = env.apiBase;
        if (name === 'get_insights') {
          const q = new URLSearchParams();
          if (args.range) q.set('range', String(args.range));
          if (args.date) q.set('date', String(args.date));
          const qs = q.toString();
          const res = await fetch(`${base}/api/insights${qs ? `?${qs}` : ''}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        }
        if (name === 'get_session_detail') {
          const q = new URLSearchParams({
            conversationId: String(args.conversationId || ''),
            scope: String(args.scope || 'active'),
          });
          if (args.stepIndex != null) q.set('stepIndex', String(args.stepIndex));
          const res = await fetch(`${base}/api/session?${q.toString()}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        }
        if (name === 'get_step_content') {
          const q = new URLSearchParams({
            conversationId: String(args.conversationId || ''),
            stepIndex: String(args.stepIndex ?? 0),
          });
          const res = await fetch(`${base}/api/step?${q.toString()}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        }
        if (name === 'get_settings') {
          const res = await fetch(`${base}/api/settings`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        }
        if (name === 'save_settings') {
          const res = await fetch(`${base}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(args.settings ?? args),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        }
        if (name === 'export_insights') {
          const fmt = String(args.format || 'json');
          const q = new URLSearchParams({ format: fmt });
          if (args.range) q.set('range', String(args.range));
          if (args.date) q.set('date', String(args.date));
          const res = await fetch(`${base}/api/export?${q.toString()}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const content = await res.text();
          return { format: fmt, filename: `agy-insights.${fmt}`, content };
        }
      }

      // Official MCP App server tool invocation
      const app = appRef.current;
      if (!app) throw new Error('MCP App not connected');
      const result = await app.callServerTool({ name, arguments: args });
      return extractToolPayload(result);
    },
    [env.mode, env.apiBase, settings],
  );

  const loadSettings = useCallback(async () => {
    if (env.mode === 'demo') return;
    try {
      const payload = (await callTool('get_settings', {})) as Record<string, unknown>;
      if (payload && typeof payload === 'object') {
        const normSettings = normalizeSettings(payload.settings ?? payload);
        setSettings(normSettings);
        if (!userPickedHeatmapRef.current) {
          setHeatmapRange(normSettings.heatmapRange);
        }
        const table = normalizePricingTable(payload.pricingTable);
        if (table) setPricingTable(table);
      }
    } catch {
      // keep defaults
    }
  }, [callTool, env.mode]);

  const loadInsights = useCallback(
    async (explicitRange?: InsightsRange, targetDate: string | null = null) => {
      setLoading(true);
      setError(null);
      try {
        const toolArgs: Record<string, unknown> = {};
        if (explicitRange) toolArgs.range = explicitRange;
        if (targetDate) toolArgs.date = targetDate;

        const payload = await callTool('get_insights', toolArgs);
        const norm = normalizeGlobalInsights(payload);
        setInsights(norm);

        // Adopt server-resolved range when loading initial / default view
        if (!explicitRange && !userPickedRangeRef.current) {
          setRange(norm.range);
        } else if (explicitRange) {
          setRange(explicitRange);
        }

        if (norm.settings) {
          const hasFullSettings =
            payload &&
            typeof payload === 'object' &&
            'settings' in (payload as Record<string, unknown>);
          setSettings((prev) => ({
            ...prev,
            currency: norm.settings!.currency ?? prev.currency,
            usdToCny: norm.settings!.usdToCny ?? prev.usdToCny,
            language: norm.settings!.language ?? prev.language,
            ...(hasFullSettings
              ? {
                  dailyBudgetUsd: norm.settings!.dailyBudgetUsd,
                  monthlyBudgetUsd: norm.settings!.monthlyBudgetUsd,
                  defaultRange: norm.settings!.defaultRange,
                  lastViewedRange: norm.settings!.lastViewedRange,
                  heatmapRange: norm.settings!.heatmapRange,
                  customPrices:
                    Object.keys(norm.settings!.customPrices || {}).length > 0
                      ? norm.settings!.customPrices
                      : prev.customPrices,
                  projectAliases:
                    Object.keys(norm.settings!.projectAliases || {}).length > 0
                      ? norm.settings!.projectAliases
                      : prev.projectAliases,
                }
              : {}),
          }));
          if (hasFullSettings && !userPickedHeatmapRef.current) {
            setHeatmapRange(norm.settings.heatmapRange);
          }
        }
        if (norm.defaultPricing) setPricingTable(norm.defaultPricing);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [callTool],
  );

  // Measure Row 2 container width via ResizeObserver (fallback window.innerWidth)
  useEffect(() => {
    const el = trendRowRef.current;
    const measure = () => {
      const w = el?.getBoundingClientRect().width;
      setRowWidth(w && w > 0 ? w : window.innerWidth);
    };
    measure();

    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect?.width;
        if (width && width > 0) setRowWidth(width);
      });
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [Boolean(insights)]);

  // MCP App lifecycle — register ALL handlers BEFORE app.connect()!
  useEffect(() => {
    if (env.mode !== 'mcp') {
      void loadSettings();
      // Omit range on initial load so server resolves effective range from settings.json (zero flicker)
      void loadInsights(undefined, null);
      return;
    }

    let cancelled = false;
    const app = new App({ name: 'agy-context-meter', version: '0.1.0' }, {});
    appRef.current = app;

    app.ontoolinput = () => {
      if (!cancelled) setLoading(true);
    };

    app.ontoolresult = (result) => {
      if (cancelled) return;
      const payload = extractToolPayload(result);
      if (payload && typeof payload === 'object') {
        const obj = payload as Record<string, unknown>;
        if (obj.kpis) {
          const norm = normalizeGlobalInsights(obj);
          setInsights(norm);
          if (!userPickedRangeRef.current) {
            setRange(norm.range);
          }
          if (norm.settings && 'settings' in obj) {
            setSettings(norm.settings);
            if (!userPickedHeatmapRef.current) {
              setHeatmapRange(norm.settings.heatmapRange);
            }
          }
        }
      }
      if (mcpConnectedRef.current && !userPickedRangeRef.current) {
        void loadInsights(undefined, null);
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    app
      .connect()
      .then(() => {
        if (cancelled) return;
        mcpConnectedRef.current = true;
        const ctx = app.getHostContext();
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        void loadSettings();
        // Omit range so server resolves effective range from settings.json in 1 round trip
        void loadInsights(undefined, null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [env.mode]);

  const handleRangeChange = (nextRange: InsightsRange) => {
    userPickedRangeRef.current = true;
    setRange(nextRange);
    setSelectedDate(null);
    void loadInsights(nextRange, null);
    // Fire-and-forget silent persistence of lastViewedRange (without overwriting defaultRange or refetching)
    setSettings((prev) => ({ ...prev, lastViewedRange: nextRange }));
    void callTool('save_settings', { lastViewedRange: nextRange }).catch(() => {});
  };

  const handleHeatmapRangeChange = (nextMode: HeatmapRange) => {
    userPickedHeatmapRef.current = true;
    setHeatmapRange(nextMode);
    // 0ms instant frontend slice; fire-and-forget persist heatmapRange (no get_insights refetch!)
    setSettings((prev) => ({ ...prev, heatmapRange: nextMode }));
    void callTool('save_settings', { heatmapRange: nextMode }).catch(() => {});
  };

  const handleToggleDate = (date: string) => {
    const nextDate = selectedDate === date ? null : date;
    setSelectedDate(nextDate);
    void loadInsights(range, nextDate);
  };

  const handleSaveSettings = useCallback(
    async (next: Settings, opts?: { applyDefaultRange?: boolean }) => {
      setSettings(next);
      setHeatmapRange(next.heatmapRange);
      const res = (await callTool('save_settings', { settings: next })) as Record<string, unknown>;
      const normalized = normalizeSettings(
        res && typeof res === 'object' && 'settings' in res ? res.settings : res,
      );
      setSettings(normalized);
      setHeatmapRange(normalized.heatmapRange);
      const table = normalizePricingTable(res?.pricingTable);
      if (table) setPricingTable(table);

      const targetRange =
        opts?.applyDefaultRange && normalized.defaultRange !== 'last'
          ? normalized.defaultRange
          : range;
      if (targetRange !== range) {
        setRange(targetRange);
        setSelectedDate(null);
        await loadInsights(targetRange, null);
      } else {
        await loadInsights(range, selectedDate);
      }
    },
    [callTool, loadInsights, range, selectedDate],
  );

  const handleToggleCurrency = () => {
    const next: Settings = { ...settings, currency: currency === 'USD' ? 'CNY' : 'USD' };
    void handleSaveSettings(next);
  };

  const handleToggleLanguage = () => {
    const next: Settings = { ...settings, language: lang === 'zh' ? 'en' : 'zh' };
    void handleSaveSettings(next);
  };

  const handleExport = async (format: 'json' | 'csv') => {
    try {
      const payload = (await callTool('export_insights', {
        format,
        range,
        ...(selectedDate ? { date: selectedDate } : {}),
      })) as Record<string, unknown>;
      const content =
        typeof payload?.content === 'string'
          ? payload.content
          : typeof payload?.data === 'string'
            ? payload.data
            : JSON.stringify(payload, null, 2);
      const filename =
        typeof payload?.filename === 'string' ? payload.filename : `agy-insights-${range}.${format}`;
      const ok = triggerFileDownload(
        filename,
        content,
        format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8',
      );
      if (!ok) {
        await copyTextToClipboard(content);
      }
      setExportNotice(format.toUpperCase());
      setTimeout(() => setExportNotice(null), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFetchDetail = useCallback(
    async (
      convId: string,
      detailScope: BrowserScope,
      detailStep?: number | null,
    ): Promise<SessionAnalysis> => {
      const res = await callTool('get_session_detail', {
        conversationId: convId,
        scope: detailScope,
        ...(detailScope === 'step' && detailStep != null ? { stepIndex: detailStep } : {}),
      });
      return normalizeSessionAnalysis(res);
    },
    [callTool],
  );

  const handleLoadStep = useCallback(
    async (convId: string, stepIdx: number): Promise<StepContentResponse> => {
      const res = await callTool('get_step_content', {
        conversationId: convId,
        stepIndex: stepIdx,
      });
      return normalizeStepContent(res);
    },
    [callTool],
  );

  const kpis = insights?.kpis;
  const activityList = activityTab === 'tools' ? insights?.topTools ?? [] : insights?.topCommands ?? [];

  // Resolution-aware side-by-side vs full-width stacked layout for Row 2 (Trend + Heatmap)
  const visibleHeatmapWeeks = useMemo(
    () => sliceHeatmapWeeks(insights?.heatmap ?? [], heatmapRange).visibleWeeks,
    [insights?.heatmap, heatmapRange],
  );
  const sideSlotInnerWidth = (rowWidth - 18) * (5 / 12) - 40;
  const neededHeatmapWidth = 36 + Math.max(4, visibleHeatmapWeeks) * 19;
  const isTrendHeatmapSideBySide = rowWidth > 1080 && neededHeatmapWidth <= sideSlotInnerWidth;

  return (
    <div className="agy-shell" data-testid="insights-root">
      <div className="agy-insights-shell">
        {/* Top Bar */}
        <header className="agy-topbar">
          <div className="agy-topbar-left" style={{ flexWrap: 'wrap' }}>
            <h1 className="agy-topbar-title">{dict.insightsTitle}</h1>
            {selectedDate && (
              <span className="agy-filter-banner" data-testid="date-filter-banner">
                <span>
                  {dict.filteredByDate}: <strong className="tabular">{selectedDate}</strong>
                </span>
                <button
                  type="button"
                  className="agy-btn agy-btn-ghost agy-btn-icon agy-btn-sm"
                  style={{ width: 20, height: 20 }}
                  onClick={() => handleToggleDate(selectedDate)}
                  aria-label={dict.clearDateFilter}
                  data-testid="clear-date-filter-btn"
                >
                  <CloseIcon size={12} />
                </button>
              </span>
            )}
          </div>

          <div className="agy-topbar-actions">
            <div className="agy-segmented" role="group" aria-label="Time range">
              {(['today', '7d', '30d', 'all'] as InsightsRange[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`agy-segmented-btn ${range === r ? 'active' : ''}`}
                  onClick={() => handleRangeChange(r)}
                  data-testid={`range-${r}`}
                >
                  {r === 'today'
                    ? dict.rangeToday
                    : r === '7d'
                      ? dict.range7d
                      : r === '30d'
                        ? dict.range30d
                        : dict.rangeAll}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="agy-btn tabular"
              onClick={handleToggleCurrency}
              data-testid="insights-currency-toggle"
            >
              {currency === 'USD' ? '$ USD' : '¥ CNY'}
            </button>

            <button
              type="button"
              className="agy-btn"
              onClick={handleToggleLanguage}
              data-testid="insights-language-toggle"
            >
              {lang === 'zh' ? '中 / EN' : 'EN / 中'}
            </button>

            <button
              type="button"
              className="agy-btn"
              onClick={() => void handleExport('json')}
              data-testid="insights-export-json"
            >
              <DownloadIcon size={13} />
              JSON
            </button>
            <button
              type="button"
              className="agy-btn"
              onClick={() => void handleExport('csv')}
              data-testid="insights-export-csv"
            >
              <DownloadIcon size={13} />
              CSV
            </button>

            <button
              type="button"
              className="agy-btn agy-btn-icon"
              onClick={() => void loadInsights(range, selectedDate)}
              title={dict.refresh}
              aria-label={dict.refresh}
            >
              <RefreshIcon size={14} />
            </button>

            <button
              type="button"
              className="agy-btn"
              onClick={() => setSettingsOpen(true)}
              data-testid="insights-settings-btn"
            >
              <SettingsIcon size={14} />
              {dict.settings}
            </button>
          </div>
        </header>

        {exportNotice && (
          <div className="agy-badge agy-badge-ok" style={{ alignSelf: 'flex-end' }}>
            {dict.saved}: {exportNotice}
          </div>
        )}

        {loading && !insights ? (
          <div className="agy-state-box">
            <div className="agy-state-desc">{dict.loading}</div>
          </div>
        ) : error && !insights ? (
          <div className="agy-state-box">
            <h2 className="agy-state-title">{dict.errorTitle}</h2>
            <p className="agy-state-desc">{error}</p>
            <button
              type="button"
              className="agy-btn agy-btn-primary"
              onClick={() => void loadInsights(range, selectedDate)}
            >
              {dict.retry}
            </button>
          </div>
        ) : insights && kpis ? (
          <>
            {/* Row 1: 4 Spacious KPI Cards */}
            <div className="agy-kpi-grid" data-testid="insights-kpi-grid">
              <KpiCard
                label={dict.kpiTotalCost}
                value={formatCost(kpis.totalCostUsd, currency, settings.usdToCny)}
                sub={
                  <span style={{ color: 'var(--agy-ok)' }}>
                    {dict.cacheSavings} {formatCost(kpis.cacheSavingsUsd, currency, settings.usdToCny)}
                  </span>
                }
                testId="kpi-total-cost"
              />
              <KpiCard
                label={dict.kpiTotalTokens}
                value={formatTokens(kpis.totalTokens)}
                sub={
                  <span>
                    {dict.uncachedInput} {formatTokens(kpis.uncachedInputTokens)} · {dict.outputTokens}{' '}
                    {formatTokens(kpis.outputTokens)}
                  </span>
                }
                testId="kpi-total-tokens"
              />
              <KpiCard
                label={dict.kpiAvgCacheHit}
                value={formatPercent(kpis.avgCacheHitRate, kpis.avgCacheHitRate <= 1)}
                accent="ok"
                sub={
                  <span>
                    {dict.cacheRead} {formatTokens(kpis.cacheReadTokens)}
                  </span>
                }
                testId="kpi-cache-hit"
              />
              <KpiCard
                label={dict.kpiActiveSessions}
                value={`${kpis.activeSessions}`}
                sub={
                  <span>
                    {kpis.totalTurns} {dict.turnsUnit} · {kpis.totalToolCalls} {dict.toolsTab} ·{' '}
                    {kpis.totalCommands} {dict.commandsTab}
                  </span>
                }
                testId="kpi-active-sessions"
              />
            </div>

            {/* Row 2: Resolution-Aware Adaptive Daily Trend + GitHub Activity Heatmap */}
            <div
              ref={trendRowRef}
              className="agy-grid-12"
              data-testid="trend-heatmap-row"
              data-layout={isTrendHeatmapSideBySide ? 'side-by-side' : 'full-width'}
            >
              <div className={isTrendHeatmapSideBySide ? 'agy-col-7' : 'agy-col-12'}>
                <TrendChart
                  data={insights.dailyTrend}
                  lang={lang}
                  currency={currency}
                  usdToCny={settings.usdToCny}
                  selectedDate={selectedDate}
                  onSelectDate={handleToggleDate}
                />
              </div>
              <div className={isTrendHeatmapSideBySide ? 'agy-col-5' : 'agy-col-12'}>
                <ActivityHeatmap
                  cells={insights.heatmap}
                  heatmapMeta={insights.heatmapMeta}
                  heatmapRange={heatmapRange}
                  onHeatmapRangeChange={handleHeatmapRangeChange}
                  selectedDate={selectedDate}
                  lang={lang}
                  currency={currency}
                  usdToCny={settings.usdToCny}
                  onToggleDate={handleToggleDate}
                />
              </div>
            </div>

            {/* Row 3: Model Ranking (4 cols) + 7-Cat Donut (4 cols) + Top Tools/Commands (4 cols) */}
            <div className="agy-grid-12">
              <div className="agy-col-4">
                <Card title={dict.modelRankingTitle} testId="model-ranking-card">
                  {insights.modelRanking.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>{dict.noData}</div>
                  ) : (
                    <div className="agy-rank-list">
                      {insights.modelRanking.slice(0, 8).map((m) => (
                        <div key={m.model} className="agy-rank-item">
                          <div className="agy-rank-top">
                            <span className="mono truncate" style={{ fontWeight: 500 }}>
                              {shortModelName(m.model)}
                            </span>
                            <span className="tabular" style={{ fontWeight: 600, flexShrink: 0 }}>
                              {formatCost(m.costUsd, currency, settings.usdToCny)}
                            </span>
                          </div>
                          <div className="agy-rank-track">
                            <div
                              className="agy-rank-fill"
                              style={{ width: `${Math.max(2, Math.min(100, m.sharePercent))}%` }}
                            />
                          </div>
                          <div
                            className="tabular"
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: 11.5,
                              color: 'var(--agy-fg-muted)',
                            }}
                          >
                            <span>
                              {m.calls} {dict.callsUnit} · {formatTokens(m.totalTokens)}
                            </span>
                            <span>{formatPercent(m.sharePercent)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              <div className="agy-col-4">
                <CompositionDonut composition={insights.composition} lang={lang} />
              </div>

              <div className="agy-col-4">
                <Card
                  title={dict.topActivityTitle}
                  actions={
                    <div className="agy-segmented">
                      <button
                        type="button"
                        className={`agy-segmented-btn ${activityTab === 'tools' ? 'active' : ''}`}
                        onClick={() => setActivityTab('tools')}
                      >
                        {dict.toolsTab}
                      </button>
                      <button
                        type="button"
                        className={`agy-segmented-btn ${activityTab === 'commands' ? 'active' : ''}`}
                        onClick={() => setActivityTab('commands')}
                      >
                        {dict.commandsTab}
                      </button>
                    </div>
                  }
                  testId="top-tools-card"
                >
                  {activityList.length === 0 ? (
                    activityTab === 'commands' && insights.commandSummary && insights.commandSummary.total > 0 ? (
                      <div className="agy-metrics-grid">
                        <div className="agy-mini-stat">
                          <div className="agy-mini-stat-label">{dict.commandsTab}</div>
                          <div className="agy-mini-stat-value tabular">
                            {insights.commandSummary.total}
                          </div>
                        </div>
                        <div className="agy-mini-stat">
                          <div className="agy-mini-stat-label">OK</div>
                          <div
                            className="agy-mini-stat-value tabular"
                            style={{ color: 'var(--agy-ok)' }}
                          >
                            {insights.commandSummary.succeeded}
                          </div>
                        </div>
                        <div className="agy-mini-stat">
                          <div className="agy-mini-stat-label">{dict.flagError}</div>
                          <div
                            className="agy-mini-stat-value tabular"
                            style={{
                              color:
                                insights.commandSummary.failed > 0
                                  ? 'var(--agy-danger)'
                                  : 'var(--agy-fg)',
                            }}
                          >
                            {insights.commandSummary.failed}
                          </div>
                        </div>
                        <div className="agy-mini-stat">
                          <div className="agy-mini-stat-label">{dict.toolTime}</div>
                          <div className="agy-mini-stat-value tabular">
                            {formatDuration(insights.commandSummary.totalDurationMs)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>{dict.noData}</div>
                    )
                  ) : (
                    <div className="agy-rank-list">
                      {activityList.slice(0, 8).map((item, idx) => (
                        <div key={`${item.name}-${idx}`} className="agy-rank-item">
                          <div className="agy-rank-top">
                            <span className="mono truncate" title={item.name}>
                              {item.name}
                            </span>
                            <span className="tabular" style={{ fontWeight: 600, flexShrink: 0 }}>
                              {item.count}
                            </span>
                          </div>
                          <div className="agy-rank-track">
                            <div
                              className="agy-rank-fill"
                              style={{
                                width: `${Math.max(3, Math.min(100, item.sharePercent))}%`,
                                backgroundColor:
                                  activityTab === 'tools'
                                    ? 'var(--cat-tool-calls)'
                                    : 'var(--cat-tool-results)',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>

            {/* Row 4: Root-Rolled-Up Session List */}
            <SessionList
              sessions={insights.sessions}
              lang={lang}
              currency={currency}
              usdToCny={settings.usdToCny}
              onSelectSession={(s) =>
                setDetailTarget({
                  conversationId: s.rootConversationId,
                  rootConversationId: s.rootConversationId,
                })
              }
              onSelectMember={(memberId, rootId) =>
                setDetailTarget({
                  conversationId: memberId,
                  rootConversationId: rootId,
                })
              }
            />
          </>
        ) : null}
      </div>

      {/* Slide-over Fleet & Context Detail Drawer */}
      <SessionDetailDrawer
        conversationId={detailTarget?.conversationId ?? null}
        rootConversationId={detailTarget?.rootConversationId ?? null}
        lang={lang}
        currency={currency}
        usdToCny={settings.usdToCny}
        onClose={() => setDetailTarget(null)}
        onFetchDetail={handleFetchDetail}
        onLoadStep={handleLoadStep}
      />

      {/* Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        defaultPricing={pricingTable ?? insights?.defaultPricing}
        discoveredProjects={insights?.projects}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => handleSaveSettings(next, { applyDefaultRange: true })}
      />
    </div>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<GlobalInsightsApp />);
}
