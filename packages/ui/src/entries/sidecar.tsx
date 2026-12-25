import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../theme.css';
import {
  normalizeGlobalInsights,
  normalizePricingTable,
  normalizeSessionAnalysis,
  normalizeSettings,
  normalizeStepContent,
} from '../adapters';
import { ActivityCards } from '../components/ActivityCards';
import { Card } from '../components/Card';
import { ContextBrowser } from '../components/ContextBrowser';
import { ContextStackedBar } from '../components/ContextStackedBar';
import { ContextTimelineChart } from '../components/ContextTimelineChart';
import { CostAndBudgetCard } from '../components/CostAndBudgetCard';
import { FleetTreeCard } from '../components/FleetTreeCard';
import { SettingsDrawer } from '../components/SettingsDrawer';
import { TimingBreakdownCard } from '../components/TimingBreakdownCard';
import { DEFAULT_SETTINGS } from '../constants';
import { DEMO_INSIGHTS, DEMO_SESSION, DEMO_STEP_CONTENT } from '../demoData';
import {
  formatCost,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  getStatusLevel,
  shortModelName,
  triggerFileDownload,
} from '../format';
import { installSidecarThemeSync, syncThemeFromRootCssVar } from '../hostTheme';
import { getDict } from '../i18n';
import { RefreshIcon, SettingsIcon } from '../icons';
import type {
  BrowserScope,
  CurrencyCode,
  LanguageCode,
  ModelPriceRule,
  RootSessionCardItem,
  SessionAnalysis,
  Settings,
  StepContentResponse,
} from '../types';

type TabKey = 'context' | 'browser' | 'cost';

function getSearchParams(): URLSearchParams {
  const raw =
    (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' &&
      window.__ANTIGRAVITY_SIDECAR_SEARCH__) ||
    window.location.search;
  return new URLSearchParams(raw);
}

function resolveConversationId(): string {
  return window.sidecar?.conversationId || getSearchParams().get('conversationId') || '';
}

function getFetcher(): typeof fetch {
  if (window.sidecar?.fetch) {
    return window.sidecar.fetch.bind(window.sidecar);
  }
  return window.fetch.bind(window);
}

function getUrlThemeOverride(): 'dark' | 'light' | null {
  const theme = getSearchParams().get('theme');
  return theme === 'dark' || theme === 'light' ? theme : null;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class SidecarErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[agy-context-meter] Sidecar render error:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="agy-shell" data-testid="sidecar-error-boundary">
          <div className="agy-sidecar-shell">
            <section className="agy-card">
              <h2 className="agy-card-title" style={{ color: 'var(--agy-danger)', marginBottom: 8 }}>
                面板渲染异常 / Panel Render Error
              </h2>
              <p className="agy-card-subtitle" style={{ marginBottom: 12 }}>
                {this.state.error.message || String(this.state.error)}
              </p>
              <button
                type="button"
                className="agy-btn agy-btn-primary"
                onClick={() => {
                  this.setState({ error: null });
                  window.location.reload();
                }}
              >
                重新加载 / Reload
              </button>
            </section>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const SidecarApp: React.FC = () => {
  const isDemo = getSearchParams().get('preview') === 'demo';

  const [session, setSession] = useState<SessionAnalysis | null>(isDemo ? DEMO_SESSION : null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [pricingTable, setPricingTable] = useState<ModelPriceRule[] | undefined>(
    isDemo ? DEMO_SESSION.defaultPricing : undefined,
  );
  const [pinnedConversationId, setPinnedConversationId] = useState<string | null>(null);
  const [recentSessions, setRecentSessions] = useState<RootSessionCardItem[]>(
    isDemo ? DEMO_INSIGHTS.sessions : [],
  );
  const [loading, setLoading] = useState(!isDemo);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('context');
  const [scope, setScope] = useState<BrowserScope>('active');
  const [stepIndex, setStepIndex] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const etagRef = useRef<string>('');
  const convIdRef = useRef<string>(resolveConversationId());
  const inFlightRef = useRef<boolean>(false);
  const lastRecentLoadRef = useRef<number>(0);

  const lang: LanguageCode = settings.language;
  const currency: CurrencyCode = settings.currency;
  const dict = getDict(lang);

  useEffect(() => {
    const cleanupTheme = installSidecarThemeSync(getUrlThemeOverride());
    const urlLang = getSearchParams().get('lang');
    if (urlLang === 'en' || urlLang === 'zh') {
      setSettings((prev) => ({ ...prev, language: urlLang }));
    }
    return cleanupTheme;
  }, []);

  const loadSettings = useCallback(async () => {
    if (isDemo) return;
    try {
      const res = await getFetcher()('/api/settings');
      if (res.ok) {
        const json = await res.json();
        setSettings(normalizeSettings(json?.settings ?? json));
        const table = normalizePricingTable(json?.pricingTable);
        if (table) setPricingTable(table);
      }
    } catch {
      // keep defaults
    }
  }, [isDemo]);

  const loadRecentSessions = useCallback(
    async (opts?: { force?: boolean }) => {
      if (isDemo) {
        setRecentSessions(DEMO_INSIGHTS.sessions);
        return;
      }
      const now = Date.now();
      if (!opts?.force && now - lastRecentLoadRef.current < 30_000) {
        return;
      }
      lastRecentLoadRef.current = now;
      try {
        const res = await getFetcher()('/api/insights?range=all');
        if (res.ok) {
          const json = await res.json();
          const norm = normalizeGlobalInsights(json);
          const sorted = [...norm.sessions].sort(
            (a, b) => Date.parse(b.updatedAt || '0') - Date.parse(a.updatedAt || '0'),
          );
          setRecentSessions(sorted);
        }
      } catch {
        // non-fatal helper
      }
    },
    [isDemo],
  );

  const fetchSession = useCallback(
    async (opts?: { force?: boolean; manual?: boolean }) => {
      if (isDemo) return;
      if (inFlightRef.current && !opts?.force) return;
      inFlightRef.current = true;
      if (opts?.manual) setRefreshing(true);

      const targetConv = pinnedConversationId || resolveConversationId();
      if (targetConv !== convIdRef.current) {
        convIdRef.current = targetConv;
        etagRef.current = '';
      }

      try {
        const q = new URLSearchParams();
        if (targetConv) q.set('conversationId', targetConv);
        if (!opts?.force && etagRef.current) q.set('etag', etagRef.current);
        q.set('scope', scope);
        if (scope === 'step' && stepIndex !== null) {
          q.set('stepIndex', String(stepIndex));
        }

        const res = await getFetcher()(`/api/session?${q.toString()}`);
        if (res.status === 304) {
          setError(null);
          return;
        }
        if (res.status === 404) {
          setSession(null);
          setError(null);
          void loadRecentSessions();
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json();
        if (json?.unchanged) {
          if (json.etag) etagRef.current = String(json.etag);
          setError(null);
          return;
        }
        const normalized = normalizeSessionAnalysis(json);
        if (normalized.etag) etagRef.current = normalized.etag;
        setSession(normalized);
        if (normalized.settings) {
          setSettings(normalized.settings);
        } else if (normalized.currency || normalized.language || normalized.usdToCny) {
          setSettings((prev) => ({
            ...prev,
            currency: normalized.currency ?? prev.currency,
            language: normalized.language ?? prev.language,
            usdToCny: normalized.usdToCny ?? prev.usdToCny,
          }));
        }
        if (normalized.defaultPricing) {
          setPricingTable(normalized.defaultPricing);
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
        inFlightRef.current = false;
      }
    },
    [isDemo, loadRecentSessions, pinnedConversationId, scope, stepIndex],
  );

  // Initial settings & recent sessions load
  useEffect(() => {
    void loadSettings();
    void loadRecentSessions();
  }, [loadSettings, loadRecentSessions]);

  // Refetch immediately when scope / stepIndex changes
  useEffect(() => {
    etagRef.current = '';
    void fetchSession({ force: true });
  }, [fetchSession]);

  // Polling: 1500ms visible, 15000ms hidden
  useEffect(() => {
    if (isDemo) return;
    let timerId: number | undefined;
    let disposed = false;

    const scheduleNext = () => {
      if (disposed) return;
      const delay = document.visibilityState === 'hidden' ? 15_000 : 1_500;
      timerId = window.setTimeout(async () => {
        await fetchSession();
        scheduleNext();
      }, delay);
    };

    const handleVisibility = () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      if (document.visibilityState === 'visible') {
        void fetchSession().then(scheduleNext);
      } else {
        scheduleNext();
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchSession, isDemo]);

  const persistSettings = useCallback(
    async (next: Settings) => {
      setSettings(next);
      if (isDemo) return;
      const res = await getFetcher()('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (res.ok) {
        const json = await res.json();
        setSettings(normalizeSettings(json?.settings ?? json));
        const table = normalizePricingTable(json?.pricingTable);
        if (table) setPricingTable(table);
      }
      etagRef.current = '';
      await fetchSession({ force: true });
    },
    [fetchSession, isDemo],
  );

  const handleToggleCurrency = () => {
    const nextCurrency: CurrencyCode = currency === 'USD' ? 'CNY' : 'USD';
    void persistSettings({ ...settings, currency: nextCurrency });
  };

  const handleToggleLanguage = () => {
    const nextLang: LanguageCode = lang === 'zh' ? 'en' : 'zh';
    void persistSettings({ ...settings, language: nextLang });
  };

  const handleSelectPinnedSession = useCallback((nextId: string | null) => {
    etagRef.current = '';
    setScope('active');
    setStepIndex(null);
    setPinnedConversationId(nextId);
  }, []);

  const handleLoadStep = useCallback(
    async (targetStep: number): Promise<StepContentResponse> => {
      if (isDemo) return { ...DEMO_STEP_CONTENT, stepIndex: targetStep };
      const conv = session?.conversationId || pinnedConversationId || resolveConversationId();
      const q = new URLSearchParams({
        conversationId: conv,
        stepIndex: String(targetStep),
      });
      const res = await getFetcher()(`/api/step?${q.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return normalizeStepContent(await res.json());
    },
    [isDemo, pinnedConversationId, session?.conversationId],
  );

  const handleExport = useCallback(
    async (format: 'json' | 'csv') => {
      if (isDemo && session) {
        const content =
          format === 'json'
            ? JSON.stringify(session, null, 2)
            : `conversationId,title,totalCostUsd,totalTokens\n${session.conversationId},"${session.title}",${session.cost.totalCostUsd},${session.cost.totalTokens}\n`;
        triggerFileDownload(
          `agy-session-${session.conversationId.slice(0, 8)}.${format}`,
          content,
          format === 'json' ? 'application/json' : 'text/csv',
        );
        return;
      }
      const conv = session?.conversationId || pinnedConversationId || resolveConversationId();
      const q = new URLSearchParams({ conversationId: conv, format });
      const res = await getFetcher()(`/api/export?${q.toString()}`);
      if (!res.ok) return;
      const text = await res.text();
      triggerFileDownload(
        `agy-session-${(conv || 'current').slice(0, 8)}.${format}`,
        text,
        format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8',
      );
    },
    [isDemo, session],
  );

  const handleOpenFile = window.sidecar?.ui?.toggleAuxPane
    ? (filePath: string) => {
        const normalized = filePath.replace(/\\/g, '/');
        const uri = normalized.startsWith('file://')
          ? normalized
          : `file:///${normalized.replace(/^\/+/, '')}`;
        window.sidecar?.ui?.toggleAuxPane?.({ tabType: 'fileView', uri });
      }
    : undefined;

  const handleJumpConversation = window.sidecar?.ui?.toggleConversation
    ? (targetId: string) => {
        window.sidecar?.ui?.toggleConversation?.(targetId);
      }
    : undefined;

  const occ = session?.occupancy;
  const occPct = Math.min(100, Math.max(0, occ?.percent ?? 0));

  return (
    <div className="agy-shell" data-testid="sidecar-root">
      <div className="agy-sidecar-shell">
        {/* Header Bar */}
        <header className="agy-topbar">
          <div className="agy-topbar-left">
            <h1 className="agy-topbar-title">{dict.appTitle}</h1>
            <span className="agy-live-pill" data-testid="live-indicator">
              <span className="agy-live-dot" />
              {dict.live}
            </span>
          </div>

          <div className="agy-topbar-actions">
            <button
              type="button"
              className="agy-btn agy-btn-sm tabular"
              onClick={handleToggleCurrency}
              title="USD / CNY"
              data-testid="currency-toggle"
            >
              {currency === 'USD' ? '$' : '¥'}
            </button>
            <button
              type="button"
              className="agy-btn agy-btn-sm"
              onClick={handleToggleLanguage}
              title="简体中文 / English"
              data-testid="language-toggle"
            >
              {lang === 'zh' ? '中' : 'EN'}
            </button>
            <button
              type="button"
              className="agy-btn agy-btn-icon agy-btn-sm"
              onClick={() => {
                void fetchSession({ force: true, manual: true });
                void loadRecentSessions({ force: true });
              }}
              disabled={refreshing}
              title={dict.refresh}
              aria-label={dict.refresh}
              data-testid="refresh-btn"
            >
              <RefreshIcon size={14} />
            </button>
            <button
              type="button"
              className="agy-btn agy-btn-icon agy-btn-sm"
              onClick={() => setSettingsOpen(true)}
              title={dict.settings}
              aria-label={dict.settings}
              data-testid="open-settings-btn"
            >
              <SettingsIcon size={14} />
            </button>
          </div>
        </header>

        {/* Pinned Historical Session Banner */}
        {pinnedConversationId && (
          <div className="agy-pinned-banner" data-testid="pinned-session-banner">
            <span>{dict.viewingHistorical}</span>
            <button
              type="button"
              className="agy-btn agy-btn-sm"
              onClick={() => handleSelectPinnedSession(null)}
              data-testid="unpin-session-btn"
            >
              {dict.returnToActive}
            </button>
          </div>
        )}

        {/* Body */}
        {loading && !session ? (
          <div className="agy-state-box">
            <div className="agy-state-desc">{dict.loading}</div>
          </div>
        ) : error && !session ? (
          <div className="agy-state-box">
            <h2 className="agy-state-title">{dict.errorTitle}</h2>
            <p className="agy-state-desc">{error}</p>
            <button
              type="button"
              className="agy-btn agy-btn-primary"
              onClick={() => void fetchSession({ force: true, manual: true })}
            >
              {dict.retry}
            </button>
          </div>
        ) : !session ? (
          <div className="agy-state-box" data-testid="empty-session-state">
            <h2 className="agy-state-title">{dict.noSessionTitle}</h2>
            <p className="agy-state-desc">{dict.noSessionDesc}</p>

            {recentSessions.length > 0 && (
              <div className="agy-recent-list" data-testid="recent-sessions-list">
                <div className="agy-recent-heading">{dict.recentSessionsTitle}</div>
                {recentSessions.slice(0, 8).map((item) => (
                  <button
                    key={item.conversationId}
                    type="button"
                    className="agy-recent-item"
                    onClick={() => handleSelectPinnedSession(item.conversationId)}
                    data-testid={`recent-session-${item.conversationId}`}
                  >
                    <div className="agy-recent-item-main">
                      <span className="agy-recent-item-title truncate" title={item.title}>
                        {item.title || item.conversationId.slice(0, 8)}
                      </span>
                      <span className="agy-recent-item-meta tabular">
                        <span className="mono">{shortModelName(item.model)}</span>
                        <span>
                          {item.turns} {dict.turnsUnit} · {item.steps} {dict.stepsUnit}
                        </span>
                        <span>{formatRelativeTime(item.updatedAt, lang)}</span>
                      </span>
                    </div>
                    <div className="agy-recent-item-right tabular">
                      <div>{formatCost(item.totalCostUsd, currency, settings.usdToCny)}</div>
                      <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--agy-fg-muted)' }}>
                        {formatTokens(item.totalTokens)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Current Session Summary Hero Card */}
            <section className="agy-card" data-testid="session-summary-card">
              {recentSessions.length > 0 && (
                <div className="agy-session-switcher-row">
                  <select
                    className="agy-select agy-session-switcher"
                    aria-label={dict.switchSessionLabel}
                    value={pinnedConversationId ?? ''}
                    onChange={(e) => handleSelectPinnedSession(e.target.value || null)}
                    data-testid="sidecar-session-switcher"
                  >
                    <option value="">● {dict.followActiveOption}</option>
                    {recentSessions.slice(0, 15).map((item) => {
                      const titleClean = (item.title || item.conversationId.slice(0, 8)).slice(0, 38);
                      return (
                        <option key={item.conversationId} value={item.conversationId}>
                          {titleClean} ({formatCost(item.totalCostUsd, currency, settings.usdToCny)})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="agy-summary-top">
                <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                  <h2 className="agy-session-title" title={session.title}>
                    {session.title}
                  </h2>
                  <div className="agy-session-meta">
                    <span className="agy-badge mono" style={{ fontSize: 11 }}>
                      {shortModelName(session.model)}
                    </span>
                    {session.projectName && (
                      <span
                        className="agy-badge agy-project-badge"
                        title={session.projectName}
                        data-testid="session-project-badge"
                      >
                        <span>{session.projectName}</span>
                      </span>
                    )}
                    {session.occupancy.compactionCount > 0 && (
                      <span className="agy-badge agy-badge-warn tabular">
                        {session.occupancy.compactionCount} {dict.compactions}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Active Context Occupancy Bar */}
              <div className="agy-occupancy-block">
                <div className="agy-occupancy-row">
                  <span className="agy-occupancy-label">{dict.activeContext}</span>
                  <span className="agy-occupancy-value tabular" data-testid="occupancy-value">
                    {formatTokens(occ?.usedTokens ?? 0)} / {formatTokens(occ?.maxTokens ?? 0)} ·{' '}
                    {formatPercent(occ?.percent ?? 0)}
                  </span>
                </div>
                <div className="agy-progress-track">
                  <div
                    className={`agy-progress-fill status-${getStatusLevel(occ?.percent ?? 0)}`}
                    style={{ width: `${occPct}%` }}
                  />
                </div>
              </div>

              {/* 4 Key Metrics */}
              <div className="agy-metrics-grid">
                <div className="agy-mini-stat">
                  <div className="agy-mini-stat-label">{dict.sessionCost}</div>
                  <div className="agy-mini-stat-value tabular" data-testid="session-cost-val">
                    {formatCost(session.cost.totalCostUsd, currency, settings.usdToCny)}
                  </div>
                </div>

                <div className="agy-mini-stat">
                  <div className="agy-mini-stat-label">{dict.todayGlobalCost}</div>
                  <div className="agy-mini-stat-value tabular" data-testid="today-cost-val">
                    {formatCost(session.budget.todayUsd, currency, settings.usdToCny)}
                  </div>
                </div>

                <div className="agy-mini-stat">
                  <div className="agy-mini-stat-label">{dict.cacheHitRate}</div>
                  <div
                    className="agy-mini-stat-value tabular"
                    style={{ color: 'var(--agy-ok)' }}
                    data-testid="cache-hit-val"
                  >
                    {formatPercent(session.cost.cacheHitRate, session.cost.cacheHitRate <= 1)}
                  </div>
                </div>

                <div className="agy-mini-stat">
                  <div className="agy-mini-stat-label">{dict.cacheSavings}</div>
                  <div
                    className="agy-mini-stat-value tabular"
                    style={{ color: 'var(--agy-ok)' }}
                    data-testid="cache-savings-val"
                  >
                    {formatCost(session.cost.cacheSavingsUsd, currency, settings.usdToCny)}
                  </div>
                </div>
              </div>
            </section>

            {/* 3 Spacious Tabs */}
            <nav className="agy-tabs" role="tablist" aria-label="Views">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'context'}
                className={`agy-tab ${activeTab === 'context' ? 'active' : ''}`}
                onClick={() => setActiveTab('context')}
                data-testid="tab-context"
              >
                {dict.tabContext}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'browser'}
                className={`agy-tab ${activeTab === 'browser' ? 'active' : ''}`}
                onClick={() => setActiveTab('browser')}
                data-testid="tab-browser"
              >
                {dict.tabBrowser}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'cost'}
                className={`agy-tab ${activeTab === 'cost' ? 'active' : ''}`}
                onClick={() => setActiveTab('cost')}
                data-testid="tab-cost"
              >
                {dict.tabCostFleet}
              </button>
            </nav>

            {/* Tab 1: Context & Timeline */}
            {activeTab === 'context' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="panel-context">
                <Card title={dict.contextComposition}>
                  <ContextStackedBar
                    breakdown={session.occupancy.breakdown}
                    lang={lang}
                    showLegend
                    showEstimatedNote
                  />
                </Card>

                <Card title={dict.contextTimeline}>
                  <ContextTimelineChart
                    steps={session.timeline.steps}
                    turns={session.timeline.turns}
                    lang={lang}
                    currency={currency}
                    usdToCny={settings.usdToCny}
                    onSelectStep={(targetStep) => {
                      setScope('step');
                      setStepIndex(targetStep);
                      setActiveTab('browser');
                    }}
                  />
                </Card>

                <TimingBreakdownCard timing={session.timing} lang={lang} />
              </div>
            )}

            {/* Tab 2: Browser & Activity */}
            {activeTab === 'browser' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="panel-browser">
                <ContextBrowser
                  browser={session.browser}
                  scope={scope}
                  selectedStepIndex={stepIndex}
                  lang={lang}
                  onScopeChange={(nextScope, nextStep) => {
                    setScope(nextScope);
                    setStepIndex(nextStep ?? null);
                  }}
                  onLoadStep={handleLoadStep}
                />
                <ActivityCards
                  files={session.fileActivity}
                  commands={session.commandActivity}
                  lang={lang}
                  onOpenFile={handleOpenFile}
                />
              </div>
            )}

            {/* Tab 3: Cost & Fleet */}
            {activeTab === 'cost' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="panel-cost">
                <CostAndBudgetCard
                  budget={session.budget}
                  turnCosts={session.turnCosts}
                  modelSummary={session.modelSummary}
                  lang={lang}
                  currency={currency}
                  usdToCny={settings.usdToCny}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onExport={(fmt) => void handleExport(fmt)}
                />
                <FleetTreeCard
                  fleet={session.fleet}
                  currentConversationId={session.conversationId}
                  lang={lang}
                  currency={currency}
                  usdToCny={settings.usdToCny}
                  onJumpConversation={handleJumpConversation}
                />
              </div>
            )}
          </>
        )}
      </div>

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        defaultPricing={pricingTable ?? session?.defaultPricing}
        discoveredProjects={
          session?.projectId
            ? [{ projectId: session.projectId, label: session.projectName || session.projectId }]
            : []
        }
        onClose={() => setSettingsOpen(false)}
        onSave={persistSettings}
      />
    </div>
  );
};

function renderFatalBootFallback(rootEl: HTMLElement, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const safeMsg = msg.replace(/[<>&"']/g, (ch) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch] || ch,
  );
  rootEl.innerHTML = `<div style="min-height:100vh;padding:18px 16px;font-family:var(--font-family,system-ui,sans-serif);background:var(--background,#f5f6f8);color:var(--foreground,#17191c);"><div style="padding:16px;border-radius:12px;border:1px solid var(--border,rgba(127,127,127,0.2));background:var(--card,#fff);"><h2 style="margin:0 0 8px;font-size:14px;color:#dc2626;">AGY Context &amp; Cost 初始化失败</h2><pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;opacity:0.85;">${safeMsg}</pre></div></div>`;
}

if (typeof document !== 'undefined') {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    // Sync host theme early before first paint
    const earlyTheme = getUrlThemeOverride();
    if (earlyTheme) {
      document.documentElement.dataset.theme = earlyTheme;
    } else {
      syncThemeFromRootCssVar();
    }

    const showIfUnmounted = (err: unknown) => {
      if (!rootEl.querySelector('[data-testid="sidecar-root"], [data-testid="sidecar-error-boundary"]')) {
        renderFatalBootFallback(rootEl, err);
      }
    };
    window.addEventListener('error', (event) => {
      showIfUnmounted(event.error ?? event.message ?? 'Unknown runtime error');
    });
    window.addEventListener('unhandledrejection', (event) => {
      showIfUnmounted(event.reason ?? 'Unhandled promise rejection');
    });

    try {
      createRoot(rootEl).render(
        <SidecarErrorBoundary>
          <SidecarApp />
        </SidecarErrorBoundary>,
      );
    } catch (err) {
      renderFatalBootFallback(rootEl, err);
    }
  }
}
