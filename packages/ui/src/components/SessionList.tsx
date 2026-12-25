import React, { useMemo, useState } from 'react';
import {
  formatCost,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  shortModelName,
} from '../format';
import { getDict } from '../i18n';
import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from '../icons';
import type { CurrencyCode, FleetNode, LanguageCode, RootSessionCardItem } from '../types';
import { Card } from './Card';
import { ContextStackedBar } from './ContextStackedBar';

interface SessionListProps {
  sessions: RootSessionCardItem[];
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onSelectSession: (session: RootSessionCardItem) => void;
  onSelectMember?: (memberConversationId: string, rootConversationId: string) => void;
}

type SortKey = 'recent' | 'cost' | 'tokens' | 'context';

function flattenChildren(
  children: FleetNode[],
  depth = 1,
): Array<{ node: FleetNode; depth: number }> {
  const result: Array<{ node: FleetNode; depth: number }> = [];
  for (const child of children) {
    result.push({ node: child, depth });
    if (child.children && child.children.length > 0) {
      result.push(...flattenChildren(child.children, depth + 1));
    }
  }
  return result;
}

export const SessionList: React.FC<SessionListProps> = ({
  sessions,
  lang,
  currency,
  usdToCny,
  onSelectSession,
  onSelectMember,
}) => {
  const dict = getDict(lang);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('recent');
  const [groupByProject, setGroupByProject] = useState(false);
  const [expandedFleets, setExpandedFleets] = useState<Record<string, boolean>>({});

  const toggleFleetExpand = (rootId: string) => {
    setExpandedFleets((prev) => ({ ...prev, [rootId]: !prev[rootId] }));
  };

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sessions.filter((s) => {
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.swarmTitle && s.swarmTitle.toLowerCase().includes(q)) ||
        s.projectName.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        s.conversationId.toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      if (sortBy === 'cost') return b.totalCostUsd - a.totalCostUsd;
      if (sortBy === 'tokens') return b.totalTokens - a.totalTokens;
      if (sortBy === 'context') return b.contextPercent - a.contextPercent;
      return Date.parse(b.updatedAt || '0') - Date.parse(a.updatedAt || '0');
    });
    return list;
  }, [sessions, search, sortBy]);

  const grouped = useMemo(() => {
    if (!groupByProject) return null;
    const map = new Map<
      string,
      { label: string; totalCostUsd: number; items: RootSessionCardItem[] }
    >();
    for (const s of filteredAndSorted) {
      const key = s.projectName || dict.ungrouped;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(s);
        existing.totalCostUsd += s.totalCostUsd;
      } else {
        map.set(key, { label: key, totalCostUsd: s.totalCostUsd, items: [s] });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalCostUsd - a.totalCostUsd);
  }, [filteredAndSorted, groupByProject, dict.ungrouped]);

  const renderCard = (session: RootSessionCardItem) => {
    const flatChildren = session.fleet?.children ? flattenChildren(session.fleet.children) : [];
    const childCount = Math.max(session.subagentCount, flatChildren.length);
    const hasFleet = childCount > 0;
    const isExpanded = !!expandedFleets[session.rootConversationId];
    const fleetTotalCost = Math.max(
      0,
      session.fleet?.rollupCostUsd ?? session.totalCostUsd,
    );
    const rootOwnCost = session.fleet?.ownCostUsd ?? session.ownCostUsd ?? session.totalCostUsd;
    const rootOwnTokens = session.fleet?.ownTokens ?? session.ownTokens ?? session.totalTokens;
    const rootSharePct = fleetTotalCost > 0 ? (rootOwnCost / fleetTotalCost) * 100 : 100;

    return (
      <div
        key={session.rootConversationId}
        role="button"
        tabIndex={0}
        className="agy-session-card"
        onClick={() => onSelectSession(session)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectSession(session);
          }
        }}
        data-testid={`session-card-${session.rootConversationId}`}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            width: '100%',
          }}
        >
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div
              style={{ fontWeight: 600, fontSize: 14, color: 'var(--agy-fg)' }}
              className="truncate"
              title={session.title}
            >
              {session.title || session.rootConversationId.slice(0, 8)}
            </div>
            <div className="agy-session-meta">
              <span className="agy-badge">{session.projectName || dict.ungrouped}</span>
              {session.swarmTitle && (
                <span
                  className="agy-badge agy-badge-accent truncate"
                  style={{ maxWidth: 200 }}
                  title={`Swarm: ${session.swarmTitle}`}
                  data-testid="swarm-title-badge"
                >
                  Swarm: {session.swarmTitle}
                </span>
              )}
              <span className="agy-badge mono" style={{ fontSize: 11 }}>
                {shortModelName(session.model)}
              </span>
              <span className="agy-badge tabular">
                {session.turns} {dict.turnsUnit} · {session.steps} {dict.stepsUnit}
              </span>
              {hasFleet && (
                <button
                  type="button"
                  className="agy-fleet-toggle-btn tabular"
                  aria-expanded={isExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFleetExpand(session.rootConversationId);
                  }}
                  data-testid={`fleet-expand-toggle-${session.rootConversationId}`}
                >
                  <span>
                    +{childCount} {dict.subagentsCount}
                  </span>
                  {isExpanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                </button>
              )}
            </div>
          </div>

          <div style={{ textAlign: 'right', flexShrink: 0 }} className="tabular">
            <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--agy-fg)' }}>
              {formatCost(session.totalCostUsd, currency, usdToCny)}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--agy-fg-muted)' }}>
              {formatRelativeTime(session.updatedAt, lang)}
            </div>
          </div>
        </div>

        <ContextStackedBar breakdown={session.breakdown} lang={lang} compact showLegend={false} />

        <div
          className="tabular"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 12,
            color: 'var(--agy-fg-secondary)',
            width: '100%',
            flexWrap: 'wrap',
          }}
        >
          <span>
            Token: <strong>{formatTokens(session.totalTokens)}</strong>
          </span>
          <span>
            {dict.activeContext}:{' '}
            <strong>
              {formatTokens(session.usedContextTokens)} ({formatPercent(session.contextPercent)})
            </strong>
          </span>
          <span>
            {dict.cacheHitRate}:{' '}
            <strong style={{ color: 'var(--agy-ok)' }}>
              {formatPercent(session.cacheHitRate, session.cacheHitRate <= 1)}
            </strong>
          </span>
        </div>

        {/* Inline Expandable Agent Fleet Member List (dsh-context style) */}
        {hasFleet && isExpanded && (
          <div
            className="agy-inline-fleet"
            onClick={(e) => e.stopPropagation()}
            data-testid={`inline-fleet-list-${session.rootConversationId}`}
          >
            <div className="agy-inline-fleet-header">
              <span>
                {dict.fleetMembersTitle} ({1 + flatChildren.length})
              </span>
              <span className="tabular">
                {dict.fleetRollupTotal}: {formatCost(fleetTotalCost, currency, usdToCny)}
              </span>
            </div>

            {/* Row 0: Root / Coordinator */}
            <button
              type="button"
              className="agy-inline-fleet-row is-root"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSession(session);
              }}
              data-testid={`inline-fleet-row-${session.rootConversationId}`}
            >
              <div className="agy-inline-fleet-member">
                <div className="agy-inline-fleet-top">
                  <span className="agy-badge agy-badge-accent" style={{ fontSize: 10.5 }}>
                    {session.fleet?.role === 'coordinator'
                      ? `${dict.fleetRootLabel} · coordinator`
                      : dict.fleetRootLabel}
                  </span>
                  <span
                    className="truncate"
                    style={{ fontWeight: 600, fontSize: 12 }}
                    title={session.title}
                  >
                    {session.title}
                  </span>
                </div>
                <div className="agy-inline-fleet-sub tabular">
                  <span>{formatTokens(rootOwnTokens)} tok</span>
                  <span>
                    {dict.activeContext} {formatPercent(session.contextPercent)}
                  </span>
                </div>
              </div>

              <div className="agy-share-wrap">
                <div className="agy-share-track">
                  <div
                    className="agy-share-fill"
                    style={{
                      width: `${Math.max(2, Math.min(100, rootSharePct))}%`,
                      backgroundColor: 'var(--agy-accent)',
                    }}
                  />
                </div>
                <span
                  className="tabular"
                  style={{ fontSize: 10.5, color: 'var(--agy-fg-muted)', textAlign: 'right' }}
                >
                  {formatPercent(rootSharePct)}
                </span>
              </div>

              <div className="agy-inline-fleet-cost tabular">
                <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                  {formatCost(rootOwnCost, currency, usdToCny)}
                </div>
              </div>
            </button>

            {/* Child rows: subagents & swarm workers */}
            {flatChildren.map(({ node: child, depth }) => {
              const childSharePct =
                fleetTotalCost > 0 ? (child.ownCostUsd / fleetTotalCost) * 100 : 0;
              return (
                <button
                  key={child.conversationId}
                  type="button"
                  className="agy-inline-fleet-row"
                  style={{ paddingLeft: 9 + Math.min(3, depth - 1) * 14 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onSelectMember) {
                      onSelectMember(child.conversationId, session.rootConversationId);
                    } else {
                      onSelectSession(session);
                    }
                  }}
                  data-testid={`inline-fleet-row-${child.conversationId}`}
                >
                  <div className="agy-inline-fleet-member">
                    <div className="agy-inline-fleet-top">
                      <span
                        className="agy-badge mono"
                        style={{ fontSize: 10.5, flexShrink: 0 }}
                      >
                        {child.role || dict.subagentBadge}
                      </span>
                      <span
                        className="truncate"
                        style={{ fontSize: 12, color: 'var(--agy-fg-secondary)' }}
                        title={child.title}
                      >
                        {child.title || child.conversationId.slice(0, 8)}
                      </span>
                    </div>
                    <div className="agy-inline-fleet-sub tabular">
                      <span>{formatTokens(child.ownTokens)} tok</span>
                      <span>
                        {child.steps} {dict.stepsUnit}
                      </span>
                      {child.model && <span className="mono">{shortModelName(child.model)}</span>}
                    </div>
                  </div>

                  <div className="agy-share-wrap">
                    <div className="agy-share-track">
                      <div
                        className="agy-share-fill"
                        style={{
                          width: `${Math.max(child.ownCostUsd > 0 ? 2 : 0, Math.min(100, childSharePct))}%`,
                          backgroundColor: 'var(--cat-thinking)',
                        }}
                      />
                    </div>
                    <span
                      className="tabular"
                      style={{ fontSize: 10.5, color: 'var(--agy-fg-muted)', textAlign: 'right' }}
                    >
                      {formatPercent(childSharePct)}
                    </span>
                  </div>

                  <div className="agy-inline-fleet-cost tabular">
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                      {formatCost(child.ownCostUsd, currency, usdToCny)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <Card
      title={dict.sessionListTitle}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="agy-search-wrap" style={{ minWidth: 200 }}>
            <SearchIcon size={14} />
            <input
              type="text"
              className="agy-input"
              placeholder={dict.searchSessions}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="session-search-input"
            />
          </div>

          <select
            className="agy-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort sessions"
            data-testid="session-sort-select"
          >
            <option value="recent">{dict.sortRecent}</option>
            <option value="cost">{dict.sortCost}</option>
            <option value="tokens">{dict.sortTokens}</option>
            <option value="context">{dict.sortContext}</option>
          </select>

          <button
            type="button"
            className={`agy-btn ${groupByProject ? 'agy-btn-primary' : ''}`}
            onClick={() => setGroupByProject((v) => !v)}
            data-testid="session-group-toggle"
          >
            {dict.groupByProject}
          </button>
        </div>
      }
      testId="session-list-card"
    >
      {filteredAndSorted.length === 0 ? (
        <div className="agy-state-box" style={{ padding: '28px 16px' }}>
          <div className="agy-state-desc">{dict.noData}</div>
        </div>
      ) : grouped ? (
        <div>
          {grouped.map((g) => (
            <div key={g.label}>
              <div className="agy-project-group-header">
                <span>
                  {g.label} ({g.items.length})
                </span>
                <span className="tabular">
                  {formatCost(g.totalCostUsd, currency, usdToCny)}
                </span>
              </div>
              <div className="agy-session-grid">{g.items.map(renderCard)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="agy-session-grid">{filteredAndSorted.map(renderCard)}</div>
      )}
    </Card>
  );
};
