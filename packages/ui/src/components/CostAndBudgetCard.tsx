import React, { useState } from 'react';
import {
  formatCost,
  formatPercent,
  formatTokens,
  getStatusLevel,
  shortModelName,
} from '../format';
import { getDict } from '../i18n';
import { ChevronDownIcon, ChevronRightIcon, DownloadIcon } from '../icons';
import type {
  BudgetStatus,
  CurrencyCode,
  LanguageCode,
  ModelCostSummary,
  TurnCostRow,
} from '../types';
import { Card } from './Card';

interface CostAndBudgetCardProps {
  budget: BudgetStatus;
  turnCosts: TurnCostRow[];
  modelSummary: ModelCostSummary[];
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onOpenSettings?: () => void;
  onExport?: (format: 'json' | 'csv') => void;
}

export const CostAndBudgetCard: React.FC<CostAndBudgetCardProps> = ({
  budget,
  turnCosts,
  modelSummary,
  lang,
  currency,
  usdToCny,
  onOpenSettings,
  onExport,
}) => {
  const dict = getDict(lang);
  const [expandedTurns, setExpandedTurns] = useState<Record<number, boolean>>({});

  const toggleTurn = (turnIdx: number) => {
    setExpandedTurns((prev) => ({ ...prev, [turnIdx]: !prev[turnIdx] }));
  };

  const dailyPct = Math.min(100, Math.max(0, budget.dailyPercent || 0));
  const monthlyPct = Math.min(100, Math.max(0, budget.monthlyPercent || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Global Daily & Monthly Budgets */}
      <Card
        title={dict.globalBudgets}
        actions={
          onOpenSettings && (
            <button type="button" className="agy-btn agy-btn-sm" onClick={onOpenSettings}>
              {dict.editBudgets}
            </button>
          )
        }
        testId="budget-card"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div className="agy-occupancy-row">
              <span className="agy-occupancy-label">{dict.dailyBudget}</span>
              <span className="agy-occupancy-value tabular">
                {formatCost(budget.todayUsd, currency, usdToCny)} /{' '}
                {formatCost(budget.dailyBudgetUsd, currency, usdToCny)} ·{' '}
                {formatPercent(budget.dailyPercent)}
              </span>
            </div>
            <div className="agy-progress-track">
              <div
                className={`agy-progress-fill status-${getStatusLevel(budget.dailyPercent)}`}
                style={{ width: `${dailyPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="agy-occupancy-row">
              <span className="agy-occupancy-label">{dict.monthlyBudget}</span>
              <span className="agy-occupancy-value tabular">
                {formatCost(budget.monthUsd, currency, usdToCny)} /{' '}
                {formatCost(budget.monthlyBudgetUsd, currency, usdToCny)} ·{' '}
                {formatPercent(budget.monthlyPercent)}
              </span>
            </div>
            <div className="agy-progress-track">
              <div
                className={`agy-progress-fill status-${getStatusLevel(budget.monthlyPercent)}`}
                style={{ width: `${monthlyPct}%` }}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Per-Model Summary */}
      {modelSummary.length > 0 && (
        <Card title={dict.costByModel} testId="model-summary-card">
          <div className="agy-rank-list">
            {modelSummary.map((m) => (
              <div key={m.model} className="agy-rank-item">
                <div className="agy-rank-top">
                  <span className="mono truncate" style={{ fontWeight: 500 }}>
                    {shortModelName(m.model)}
                  </span>
                  <span className="tabular" style={{ flexShrink: 0, fontWeight: 600 }}>
                    {formatCost(m.costUsd, currency, usdToCny)}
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
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span>
                    {m.calls} {dict.callsUnit} · {formatTokens(m.totalTokens)} tok
                  </span>
                  {m.cacheSavingsUsd > 0 && (
                    <span style={{ color: 'var(--agy-ok)' }}>
                      {dict.savedColumn} {formatCost(m.cacheSavingsUsd, currency, usdToCny)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Expandable Turn -> Step Cost Table */}
      <Card
        title={dict.costByTurn}
        actions={
          onExport && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="agy-btn agy-btn-sm"
                onClick={() => onExport('json')}
                data-testid="export-json-btn"
              >
                <DownloadIcon size={12} />
                JSON
              </button>
              <button
                type="button"
                className="agy-btn agy-btn-sm"
                onClick={() => onExport('csv')}
                data-testid="export-csv-btn"
              >
                <DownloadIcon size={12} />
                CSV
              </button>
            </div>
          )
        }
        testId="turn-cost-table-card"
      >
        {turnCosts.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--agy-fg-muted)' }}>{dict.noData}</div>
        ) : (
          <div className="agy-turn-table" data-testid="turn-cost-list">
            <div className="agy-turn-header" aria-hidden="true">
              <span>{dict.turnColumn}</span>
              <span className="agy-turn-col-metric num">{dict.uncachedInput}</span>
              <span className="agy-turn-col-metric num">{dict.cacheRead}</span>
              <span className="agy-turn-col-metric num">{dict.outputTokens}</span>
              <span className="num">{dict.costColumn}</span>
            </div>

            {turnCosts.map((turn) => {
              const isOpen = !!expandedTurns[turn.turnIndex];
              return (
                <div key={turn.turnIndex} className="agy-turn-group">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    className="agy-turn-row"
                    onClick={() => toggleTurn(turn.turnIndex)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleTurn(turn.turnIndex);
                      }
                    }}
                    data-testid={`turn-row-${turn.turnIndex}`}
                  >
                    <div className="agy-turn-primary">
                      <span className="agy-turn-chevron">
                        {isOpen ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
                      </span>
                      <span className="agy-turn-label truncate" title={turn.label}>
                        {turn.label || `${dict.turnLabel} #${turn.turnIndex}`}
                      </span>
                      <span className="agy-badge tabular" style={{ flexShrink: 0 }}>
                        {turn.stepCount} {dict.stepsUnit}
                      </span>
                    </div>

                    <span className="agy-turn-col-metric num tabular">
                      {formatTokens(turn.uncachedInputTokens)}
                    </span>
                    <span className="agy-turn-col-metric num tabular">
                      {formatTokens(turn.cacheReadTokens)}
                    </span>
                    <span className="agy-turn-col-metric num tabular">
                      {formatTokens(turn.outputTokens)}
                    </span>

                    <div className="agy-turn-cost num tabular">
                      <div style={{ fontWeight: 600 }}>
                        {formatCost(turn.costUsd, currency, usdToCny)}
                      </div>
                      {turn.cacheSavingsUsd > 0 && (
                        <div style={{ fontSize: 10.5, color: 'var(--agy-ok)', fontWeight: 400 }}>
                          -{formatCost(turn.cacheSavingsUsd, currency, usdToCny)}
                        </div>
                      )}
                    </div>

                    {/* Compact token subline visible only on narrow sidecar panes */}
                    <div className="agy-turn-mobile-meta tabular">
                      <span>
                        {dict.uncachedInput} {formatTokens(turn.uncachedInputTokens)}
                      </span>
                      <span>
                        {dict.cacheRead} {formatTokens(turn.cacheReadTokens)}
                      </span>
                      <span>
                        {dict.outputTokens} {formatTokens(turn.outputTokens)}
                      </span>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="agy-substep-list">
                      {turn.steps.map((step) => (
                        <div
                          key={`${turn.turnIndex}-${step.stepIndex}`}
                          className="agy-turn-row substep"
                          data-testid={`step-cost-row-${step.stepIndex}`}
                        >
                          <div className="agy-turn-primary" style={{ paddingLeft: 18 }}>
                            <span className="mono tabular" style={{ flexShrink: 0 }}>
                              #{step.stepIndex}
                            </span>
                            <span
                              className="mono truncate"
                              style={{ color: 'var(--agy-fg-muted)', fontSize: 11 }}
                              title={step.model}
                            >
                              {shortModelName(step.model)}
                            </span>
                            {step.isCompaction && (
                              <span className="agy-badge agy-badge-danger" style={{ fontSize: 10 }}>
                                {dict.flagCompaction}
                              </span>
                            )}
                            {step.tierOver200k && (
                              <span className="agy-badge agy-badge-warn" style={{ fontSize: 10 }}>
                                {dict.over200kBadge}
                              </span>
                            )}
                          </div>

                          <span className="agy-turn-col-metric num tabular">
                            {formatTokens(step.uncachedInputTokens)}
                          </span>
                          <span className="agy-turn-col-metric num tabular">
                            {formatTokens(step.cacheReadTokens)}
                          </span>
                          <span className="agy-turn-col-metric num tabular">
                            {formatTokens(step.outputTokens)}
                          </span>
                          <div className="agy-turn-cost num tabular">
                            {formatCost(step.costUsd, currency, usdToCny)}
                          </div>

                          <div className="agy-turn-mobile-meta tabular" style={{ paddingLeft: 18 }}>
                            <span>
                              {dict.uncachedInput} {formatTokens(step.uncachedInputTokens)}
                            </span>
                            <span>
                              {dict.cacheRead} {formatTokens(step.cacheReadTokens)}
                            </span>
                            <span>
                              {dict.outputTokens} {formatTokens(step.outputTokens)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};
