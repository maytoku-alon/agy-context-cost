import React from 'react';
import { formatCost, formatPercent, formatTokens, shortModelName } from '../format';
import { getDict } from '../i18n';
import { ExternalIcon, TreeIcon } from '../icons';
import type { CurrencyCode, FleetNode, LanguageCode } from '../types';
import { Card } from './Card';

interface FleetTreeCardProps {
  fleet: FleetNode | null;
  currentConversationId?: string;
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onJumpConversation?: (conversationId: string) => void;
  onSelectNode?: (conversationId: string) => void;
}

function countAgents(node: FleetNode): number {
  return 1 + (node.children || []).reduce((sum, c) => sum + countAgents(c), 0);
}

const FleetNodeView: React.FC<{
  node: FleetNode;
  fleetTotalCostUsd: number;
  currentConversationId?: string;
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onJumpConversation?: (conversationId: string) => void;
  onSelectNode?: (conversationId: string) => void;
  depth?: number;
}> = ({
  node,
  fleetTotalCostUsd,
  currentConversationId,
  lang,
  currency,
  usdToCny,
  onJumpConversation,
  onSelectNode,
  depth = 0,
}) => {
  const dict = getDict(lang);
  const isCurrent = node.isCurrent || node.conversationId === currentConversationId;
  const hasChildren = node.children && node.children.length > 0;
  const clickable = Boolean(onSelectNode && !isCurrent);
  const sharePct = fleetTotalCostUsd > 0 ? (node.ownCostUsd / fleetTotalCostUsd) * 100 : 0;

  return (
    <div className="agy-fleet-node">
      <div
        className={`agy-fleet-card ${isCurrent ? 'current' : ''} ${clickable ? 'clickable' : ''}`}
        role={clickable ? 'button' : undefined}
        tabIndex={clickable ? 0 : undefined}
        onClick={clickable ? () => onSelectNode?.(node.conversationId) : undefined}
        onKeyDown={
          clickable
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectNode?.(node.conversationId);
                }
              }
            : undefined
        }
        data-testid={`fleet-node-${node.conversationId}`}
      >
        <div style={{ minWidth: 0, flex: '1 1 180px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }} className="truncate">
              {node.title || node.conversationId.slice(0, 8)}
            </span>
            {isCurrent && (
              <span className="agy-badge agy-badge-accent">{dict.currentBadge}</span>
            )}
            {node.role && (
              <span className="agy-badge mono" style={{ fontSize: 11 }}>
                {node.role}
              </span>
            )}
            {!node.role && depth > 0 && (
              <span className="agy-badge">{dict.subagentBadge}</span>
            )}
          </div>
          <div
            className="tabular"
            style={{
              fontSize: 11.5,
              color: 'var(--agy-fg-muted)',
              marginTop: 3,
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            {node.model && <span className="mono">{shortModelName(node.model)}</span>}
            <span>
              {node.turns} {dict.turnsUnit} · {node.steps} {dict.stepsUnit}
            </span>
            <span>
              {dict.fleetSelf}: {formatTokens(node.ownTokens)} /{' '}
              {formatCost(node.ownCostUsd, currency, usdToCny)}
              {fleetTotalCostUsd > 0 ? ` (${formatPercent(sharePct)})` : ''}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div style={{ textAlign: 'right' }} className="tabular">
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              {formatCost(hasChildren ? node.rollupCostUsd : node.ownCostUsd, currency, usdToCny)}
            </div>
            <div style={{ fontSize: 11, color: 'var(--agy-fg-muted)' }}>
              {hasChildren ? `${dict.fleetSubtree} · ` : ''}
              {formatTokens(hasChildren ? node.rollupTokens : node.ownTokens)}
            </div>
          </div>

          {onJumpConversation && !isCurrent && (
            <button
              type="button"
              className="agy-btn agy-btn-sm"
              onClick={(e) => {
                e.stopPropagation();
                onJumpConversation(node.conversationId);
              }}
              title={dict.jumpToConversation}
              data-testid={`fleet-jump-${node.conversationId}`}
            >
              <ExternalIcon size={12} />
            </button>
          )}
        </div>
      </div>

      {hasChildren && (
        <div className="agy-fleet-children">
          {node.children.map((child) => (
            <FleetNodeView
              key={child.conversationId}
              node={child}
              fleetTotalCostUsd={fleetTotalCostUsd}
              currentConversationId={currentConversationId}
              lang={lang}
              currency={currency}
              usdToCny={usdToCny}
              onJumpConversation={onJumpConversation}
              onSelectNode={onSelectNode}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const FleetTreeCard: React.FC<FleetTreeCardProps> = ({
  fleet,
  currentConversationId,
  lang,
  currency,
  usdToCny,
  onJumpConversation,
  onSelectNode,
}) => {
  const dict = getDict(lang);

  const agentCount = fleet ? Math.max(fleet.agentCount ?? 0, countAgents(fleet)) : 0;
  const totalCost = fleet?.rollupCostUsd ?? 0;
  const rootCost = fleet?.ownCostUsd ?? 0;
  const subCost = Math.max(0, totalCost - rootCost);
  const rootPct = totalCost > 0 ? (rootCost / totalCost) * 100 : 100;
  const subPct = totalCost > 0 ? (subCost / totalCost) * 100 : 0;

  return (
    <Card
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <TreeIcon size={15} />
          {dict.fleetTree}
        </span>
      }
      actions={
        fleet && (
          <span className="agy-badge agy-badge-accent tabular">
            {dict.fleetRollupTotal}: {formatCost(fleet.rollupCostUsd, currency, usdToCny)}
          </span>
        )
      }
      testId="fleet-tree-card"
    >
      {!fleet ? (
        <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>{dict.noFleetChildren}</div>
      ) : (
        <>
          {/* Fleet Summary Strip when multiple agents exist */}
          {agentCount > 1 && (
            <div className="agy-fleet-summary" data-testid="fleet-summary-strip">
              <div className="agy-fleet-summary-top tabular">
                <span style={{ fontWeight: 600, color: 'var(--agy-fg)' }}>
                  {dict.fleetAgentsTotal.replace('{n}', String(agentCount))}
                  {fleet.swarmTitle ? ` · ${fleet.swarmTitle}` : ''}
                </span>
                <span style={{ color: 'var(--agy-fg-secondary)' }}>
                  {formatTokens(fleet.rollupTokens)} tok
                  {(fleet.rollupCacheSavingsUsd ?? 0) > 0 && (
                    <span style={{ color: 'var(--agy-ok)', marginLeft: 8 }}>
                      {dict.cacheSavings}{' '}
                      {formatCost(fleet.rollupCacheSavingsUsd ?? 0, currency, usdToCny)}
                    </span>
                  )}
                </span>
              </div>

              <div className="agy-stacked-bar compact" style={{ height: 8 }}>
                <div
                  className="agy-stacked-seg"
                  style={{ width: `${rootPct}%`, backgroundColor: 'var(--agy-accent)' }}
                  title={`${dict.fleetRootLabel}: ${formatCost(rootCost, currency, usdToCny)} (${formatPercent(rootPct)})`}
                />
                {subCost > 0 && (
                  <div
                    className="agy-stacked-seg"
                    style={{ width: `${subPct}%`, backgroundColor: 'var(--cat-thinking)' }}
                    title={`${dict.fleetSubagentsLabel}: ${formatCost(subCost, currency, usdToCny)} (${formatPercent(subPct)})`}
                  />
                )}
              </div>

              <div className="agy-fleet-split-legend tabular">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="agy-swatch" style={{ backgroundColor: 'var(--agy-accent)' }} />
                  {dict.fleetRootLabel}:{' '}
                  <strong>{formatCost(rootCost, currency, usdToCny)}</strong> (
                  {formatPercent(rootPct)})
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="agy-swatch" style={{ backgroundColor: 'var(--cat-thinking)' }} />
                  {dict.fleetSubagentsLabel} ({agentCount - 1}):{' '}
                  <strong>{formatCost(subCost, currency, usdToCny)}</strong> (
                  {formatPercent(subPct)})
                </span>
              </div>
            </div>
          )}

          <FleetNodeView
            node={fleet}
            fleetTotalCostUsd={totalCost}
            currentConversationId={currentConversationId}
            lang={lang}
            currency={currency}
            usdToCny={usdToCny}
            onJumpConversation={onJumpConversation}
            onSelectNode={onSelectNode}
          />
        </>
      )}
    </Card>
  );
};
