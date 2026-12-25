import React, { useEffect, useMemo, useState } from 'react';
import {
  formatCost,
  formatPercent,
  formatTokens,
  getStatusLevel,
  shortModelName,
} from '../format';
import { getDict } from '../i18n';
import { CloseIcon } from '../icons';
import type {
  BrowserScope,
  CurrencyCode,
  FleetNode,
  LanguageCode,
  SessionAnalysis,
  StepContentResponse,
} from '../types';
import { ActivityCards } from './ActivityCards';
import { Card } from './Card';
import { ContextBrowser } from './ContextBrowser';
import { ContextStackedBar } from './ContextStackedBar';
import { ContextTimelineChart } from './ContextTimelineChart';
import { CostAndBudgetCard } from './CostAndBudgetCard';
import { FleetTreeCard } from './FleetTreeCard';
import { TimingBreakdownCard } from './TimingBreakdownCard';

interface SessionDetailDrawerProps {
  conversationId: string | null;
  rootConversationId?: string | null;
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onClose: () => void;
  onFetchDetail: (
    conversationId: string,
    scope: BrowserScope,
    stepIndex?: number | null,
  ) => Promise<SessionAnalysis>;
  onLoadStep: (conversationId: string, stepIndex: number) => Promise<StepContentResponse>;
}

function flattenAllMembers(root: FleetNode | null): FleetNode[] {
  if (!root) return [];
  const out: FleetNode[] = [root];
  const walk = (nodes: FleetNode[]) => {
    for (const n of nodes) {
      out.push(n);
      if (n.children && n.children.length > 0) walk(n.children);
    }
  };
  walk(root.children || []);
  return out;
}

export const SessionDetailDrawer: React.FC<SessionDetailDrawerProps> = ({
  conversationId,
  rootConversationId,
  lang,
  currency,
  usdToCny,
  onClose,
  onFetchDetail,
  onLoadStep,
}) => {
  const dict = getDict(lang);
  const [activeConvId, setActiveConvId] = useState<string | null>(conversationId);
  const [detail, setDetail] = useState<SessionAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'context' | 'browser' | 'cost'>('context');
  const [scope, setScope] = useState<BrowserScope>('active');
  const [stepIndex, setStepIndex] = useState<number | null>(null);

  useEffect(() => {
    setActiveConvId(conversationId);
    setTab('context');
    setScope('active');
    setStepIndex(null);
  }, [conversationId]);

  useEffect(() => {
    if (!activeConvId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    onFetchDetail(activeConvId, scope, stepIndex)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeConvId, scope, stepIndex, onFetchDetail]);

  const fleetMembers = useMemo(() => flattenAllMembers(detail?.fleet ?? null), [detail?.fleet]);

  if (!conversationId) return null;

  const effectiveRootId =
    detail?.fleet?.conversationId || detail?.rootConversationId || rootConversationId || conversationId;
  const isViewingChild = Boolean(activeConvId && effectiveRootId && activeConvId !== effectiveRootId);
  const activeMember = fleetMembers.find((m) => m.conversationId === activeConvId);

  const occ = detail?.occupancy;
  const occPct = Math.min(100, Math.max(0, occ?.percent ?? 0));

  const switchMember = (targetId: string) => {
    if (!targetId || targetId === activeConvId) return;
    setActiveConvId(targetId);
    setScope('active');
    setStepIndex(null);
  };

  return (
    <div
      className="agy-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={dict.sessionDetailTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="session-detail-drawer"
    >
      <div className="agy-drawer-panel wide">
        <div className="agy-drawer-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="agy-card-title truncate" style={{ fontSize: 16 }}>
              {detail?.title || dict.sessionDetailTitle}
            </h2>
            {detail && (
              <div className="agy-session-meta">
                {activeMember?.role && (
                  <span className="agy-badge agy-badge-accent mono" style={{ fontSize: 11 }}>
                    {activeMember.role}
                  </span>
                )}
                <span className="agy-badge mono" style={{ fontSize: 11 }}>
                  {shortModelName(detail.model)}
                </span>
                {detail.projectName && <span className="agy-badge">{detail.projectName}</span>}
              </div>
            )}
          </div>
          <button
            type="button"
            className="agy-btn agy-btn-icon"
            onClick={onClose}
            aria-label={dict.close}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="agy-drawer-body">
          {/* Back-to-root banner when inspecting a child worker / subagent */}
          {isViewingChild && (
            <div className="agy-pinned-banner" data-testid="drawer-member-banner">
              <span>
                {dict.inspectingMember}:{' '}
                <strong>
                  {activeMember?.role
                    ? `[${activeMember.role}] `
                    : ''}
                  {detail?.title || activeConvId?.slice(0, 8)}
                </strong>
              </span>
              <button
                type="button"
                className="agy-btn agy-btn-sm"
                onClick={() => switchMember(effectiveRootId)}
                data-testid="drawer-back-to-root"
              >
                {dict.backToRoot}
              </button>
            </div>
          )}

          {/* Fleet Member Quick-Switch Strip when multi-agent Fleet */}
          {fleetMembers.length > 1 && detail?.fleet && (
            <div className="agy-fleet-summary" style={{ marginBottom: 0 }} data-testid="drawer-fleet-strip">
              <div className="agy-fleet-summary-top tabular">
                <span style={{ fontWeight: 600, color: 'var(--agy-fg)' }}>
                  {dict.fleetAgentsTotal.replace('{n}', String(fleetMembers.length))}
                  {detail.fleet.swarmTitle ? ` · ${detail.fleet.swarmTitle}` : ''}
                </span>
                <span style={{ fontWeight: 600 }}>
                  {dict.fleetRollupTotal}:{' '}
                  {formatCost(detail.fleet.rollupCostUsd, currency, usdToCny)} ·{' '}
                  {formatTokens(detail.fleet.rollupTokens)}
                </span>
              </div>

              <div className="agy-member-pill-strip">
                {fleetMembers.map((m, idx) => {
                  const isActive = m.conversationId === activeConvId;
                  const label =
                    idx === 0
                      ? m.role === 'coordinator'
                        ? `${dict.fleetRootLabel} (coordinator)`
                        : dict.fleetRootLabel
                      : m.role || m.title.slice(0, 14) || m.conversationId.slice(0, 6);
                  return (
                    <button
                      key={m.conversationId}
                      type="button"
                      className={`agy-member-pill tabular ${isActive ? 'active' : ''}`}
                      onClick={() => switchMember(m.conversationId)}
                      data-testid={`drawer-member-pill-${m.conversationId}`}
                    >
                      <span>{label}</span>
                      <span style={{ opacity: 0.78 }}>
                        {formatCost(m.ownCostUsd, currency, usdToCny)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {loading && !detail ? (
            <div className="agy-state-box">
              <div className="agy-state-desc">{dict.loading}</div>
            </div>
          ) : error && !detail ? (
            <div className="agy-state-box">
              <div className="agy-state-title">{dict.errorTitle}</div>
              <div className="agy-state-desc">{error}</div>
            </div>
          ) : detail ? (
            <>
              {/* Quick Summary */}
              <div className="agy-card">
                <div className="agy-occupancy-block">
                  <div className="agy-occupancy-row">
                    <span className="agy-occupancy-label">{dict.activeContext}</span>
                    <span className="agy-occupancy-value tabular">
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

                <div className="agy-metrics-grid">
                  <div className="agy-mini-stat">
                    <div className="agy-mini-stat-label">{dict.sessionCost}</div>
                    <div className="agy-mini-stat-value tabular">
                      {formatCost(detail.cost.totalCostUsd, currency, usdToCny)}
                    </div>
                  </div>
                  <div className="agy-mini-stat">
                    <div className="agy-mini-stat-label">{dict.kpiTotalTokens}</div>
                    <div className="agy-mini-stat-value tabular">
                      {formatTokens(detail.cost.totalTokens)}
                    </div>
                  </div>
                  <div className="agy-mini-stat">
                    <div className="agy-mini-stat-label">{dict.cacheHitRate}</div>
                    <div className="agy-mini-stat-value tabular" style={{ color: 'var(--agy-ok)' }}>
                      {formatPercent(detail.cost.cacheHitRate, detail.cost.cacheHitRate <= 1)}
                    </div>
                  </div>
                  <div className="agy-mini-stat">
                    <div className="agy-mini-stat-label">{dict.cacheSavings}</div>
                    <div className="agy-mini-stat-value tabular" style={{ color: 'var(--agy-ok)' }}>
                      {formatCost(detail.cost.cacheSavingsUsd, currency, usdToCny)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="agy-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'context'}
                  className={`agy-tab ${tab === 'context' ? 'active' : ''}`}
                  onClick={() => setTab('context')}
                >
                  {dict.tabContext}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'browser'}
                  className={`agy-tab ${tab === 'browser' ? 'active' : ''}`}
                  onClick={() => setTab('browser')}
                >
                  {dict.tabBrowser}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'cost'}
                  className={`agy-tab ${tab === 'cost' ? 'active' : ''}`}
                  onClick={() => setTab('cost')}
                >
                  {dict.tabCostFleet}
                </button>
              </div>

              {tab === 'context' && (
                <>
                  <Card title={dict.contextComposition}>
                    <ContextStackedBar
                      breakdown={detail.occupancy.breakdown}
                      lang={lang}
                      showLegend
                      showEstimatedNote
                    />
                  </Card>
                  <Card title={dict.contextTimeline}>
                    <ContextTimelineChart
                      steps={detail.timeline.steps}
                      turns={detail.timeline.turns}
                      lang={lang}
                      currency={currency}
                      usdToCny={usdToCny}
                      onSelectStep={(idx) => {
                        setScope('step');
                        setStepIndex(idx);
                        setTab('browser');
                      }}
                    />
                  </Card>
                  <TimingBreakdownCard timing={detail.timing} lang={lang} />
                </>
              )}

              {tab === 'browser' && (
                <>
                  <ContextBrowser
                    browser={detail.browser}
                    scope={scope}
                    selectedStepIndex={stepIndex}
                    lang={lang}
                    onScopeChange={(nextScope, nextStep) => {
                      setScope(nextScope);
                      setStepIndex(nextStep ?? null);
                    }}
                    onLoadStep={(idx) => onLoadStep(detail.conversationId, idx)}
                  />
                  <ActivityCards
                    files={detail.fileActivity}
                    commands={detail.commandActivity}
                    lang={lang}
                  />
                </>
              )}

              {tab === 'cost' && (
                <>
                  <CostAndBudgetCard
                    budget={detail.budget}
                    turnCosts={detail.turnCosts}
                    modelSummary={detail.modelSummary}
                    lang={lang}
                    currency={currency}
                    usdToCny={usdToCny}
                  />
                  <FleetTreeCard
                    fleet={detail.fleet}
                    currentConversationId={detail.conversationId}
                    lang={lang}
                    currency={currency}
                    usdToCny={usdToCny}
                    onSelectNode={switchMember}
                    onJumpConversation={switchMember}
                  />
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
