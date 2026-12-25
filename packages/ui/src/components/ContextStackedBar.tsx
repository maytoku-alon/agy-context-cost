import React, { useState } from 'react';
import { CATEGORY_ORDER, categoryColor } from '../constants';
import { formatPercent, formatTokens } from '../format';
import { getDict } from '../i18n';
import { InfoIcon } from '../icons';
import type { CategoryBreakdown, CategoryKey, LanguageCode } from '../types';

interface ContextStackedBarProps {
  breakdown: CategoryBreakdown;
  lang: LanguageCode;
  compact?: boolean;
  showLegend?: boolean;
  showEstimatedNote?: boolean;
  onCategoryClick?: (cat: CategoryKey) => void;
}

export const ContextStackedBar: React.FC<ContextStackedBarProps> = ({
  breakdown,
  lang,
  compact = false,
  showLegend = !compact,
  showEstimatedNote = false,
  onCategoryClick,
}) => {
  const dict = getDict(lang);
  const [hovered, setHovered] = useState<CategoryKey | null>(null);

  const total = CATEGORY_ORDER.reduce((sum, key) => sum + Math.max(0, breakdown[key] || 0), 0);

  return (
    <div style={{ minWidth: 0 }}>
      <div
        className={`agy-stacked-bar ${compact ? 'compact' : ''}`}
        role="img"
        aria-label={dict.contextComposition}
        data-testid={compact ? 'mini-stacked-bar' : 'context-stacked-bar'}
      >
        {total > 0 ? (
          CATEGORY_ORDER.map((key) => {
            const value = Math.max(0, breakdown[key] || 0);
            if (value <= 0) return null;
            const pct = (value / total) * 100;
            const dimmed = hovered !== null && hovered !== key;
            return (
              <div
                key={key}
                className={`agy-stacked-seg ${dimmed ? 'dimmed' : ''}`}
                style={{
                  width: `${pct}%`,
                  backgroundColor: categoryColor(key),
                  cursor: onCategoryClick ? 'pointer' : 'default',
                }}
                title={`${dict.categories[key]}: ${formatTokens(value)} (${formatPercent(pct)})`}
                onMouseEnter={() => setHovered(key)}
                onMouseLeave={() => setHovered(null)}
                onClick={onCategoryClick ? () => onCategoryClick(key) : undefined}
              />
            );
          })
        ) : (
          <div style={{ width: '100%', background: 'var(--agy-surface-subtle)' }} />
        )}
      </div>

      {showLegend && (
        <div className="agy-legend-grid" data-testid="context-legend">
          {CATEGORY_ORDER.map((key) => {
            const value = Math.max(0, breakdown[key] || 0);
            const pct = total > 0 ? (value / total) * 100 : 0;
            const isActive = hovered === key;
            return (
              <div
                key={key}
                className={`agy-legend-item ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setHovered(key)}
                onMouseLeave={() => setHovered(null)}
                onClick={onCategoryClick ? () => onCategoryClick(key) : undefined}
                style={{ cursor: onCategoryClick ? 'pointer' : 'default' }}
              >
                <span className="agy-legend-left">
                  <span className="agy-swatch" style={{ backgroundColor: categoryColor(key) }} />
                  <span className="agy-legend-name">{dict.categories[key]}</span>
                </span>
                <span className="agy-legend-val tabular">
                  {formatTokens(value)}{' '}
                  <span style={{ color: 'var(--agy-fg-muted)', fontWeight: 400 }}>
                    {formatPercent(pct)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {showEstimatedNote && (
        <div
          className="agy-chart-footer"
          style={{ marginTop: 10 }}
          title={dict.estimatedAlignedTip}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              color: 'var(--agy-fg-muted)',
            }}
          >
            <InfoIcon size={13} />
            <span>{dict.estimatedAlignedBadge}</span>
          </span>
          <span className="tabular" style={{ color: 'var(--agy-fg-secondary)' }}>
            {formatTokens(total)} tokens
          </span>
        </div>
      )}
    </div>
  );
};
