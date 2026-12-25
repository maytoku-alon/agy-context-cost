import React from 'react';
import { formatDuration, formatPercent } from '../format';
import { getDict } from '../i18n';
import type { LanguageCode, TimingBreakdown } from '../types';
import { Card } from './Card';

interface TimingBreakdownCardProps {
  timing: TimingBreakdown;
  lang: LanguageCode;
}

export const TimingBreakdownCard: React.FC<TimingBreakdownCardProps> = ({ timing, lang }) => {
  const dict = getDict(lang);
  const sum = Math.max(0, timing.modelMs) + Math.max(0, timing.toolMs);
  const modelPct = sum > 0 ? (timing.modelMs / sum) * 100 : 0;
  const toolPct = sum > 0 ? (timing.toolMs / sum) * 100 : 0;

  return (
    <Card
      title={dict.timingBreakdown}
      actions={
        <span className="agy-badge tabular">
          {timing.turns} {dict.turnsUnit} · {timing.llmCalls} {dict.stepsUnit}
        </span>
      }
      testId="timing-breakdown-card"
    >
      <div className="agy-stacked-bar" style={{ height: 10, marginBottom: 12 }}>
        {sum > 0 ? (
          <>
            <div
              className="agy-stacked-seg"
              style={{ width: `${modelPct}%`, backgroundColor: 'var(--cat-thinking)' }}
              title={`${dict.modelTime}: ${formatDuration(timing.modelMs)}`}
            />
            <div
              className="agy-stacked-seg"
              style={{ width: `${toolPct}%`, backgroundColor: 'var(--cat-tool-results)' }}
              title={`${dict.toolTime}: ${formatDuration(timing.toolMs)}`}
            />
          </>
        ) : (
          <div style={{ width: '100%', background: 'var(--agy-surface-subtle)' }} />
        )}
      </div>

      <div className="agy-metrics-grid">
        <div className="agy-mini-stat">
          <div className="agy-mini-stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="agy-swatch" style={{ backgroundColor: 'var(--cat-thinking)' }} />
            <span>{dict.modelTime}</span>
          </div>
          <div className="agy-mini-stat-value tabular">{formatDuration(timing.modelMs)}</div>
          <div className="agy-mini-stat-sub tabular" style={{ color: 'var(--agy-fg-muted)' }}>
            {formatPercent(modelPct)} · {dict.avgModelLatency} {formatDuration(timing.avgModelMs)}
          </div>
        </div>

        <div className="agy-mini-stat">
          <div className="agy-mini-stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="agy-swatch" style={{ backgroundColor: 'var(--cat-tool-results)' }} />
            <span>{dict.toolTime}</span>
          </div>
          <div className="agy-mini-stat-value tabular">{formatDuration(timing.toolMs)}</div>
          <div className="agy-mini-stat-sub tabular" style={{ color: 'var(--agy-fg-muted)' }}>
            {formatPercent(toolPct)} · {timing.toolCalls} {dict.callsUnit} ({dict.avgToolLatency}{' '}
            {formatDuration(timing.avgToolMs)})
          </div>
        </div>
      </div>
    </Card>
  );
};
