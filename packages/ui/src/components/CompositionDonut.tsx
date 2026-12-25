import React, { useState } from 'react';
import { CATEGORY_ORDER, categoryColor } from '../constants';
import { formatPercent, formatTokens } from '../format';
import { getDict } from '../i18n';
import type { CategoryBreakdown, CategoryKey, LanguageCode } from '../types';
import { Card } from './Card';

interface CompositionDonutProps {
  composition: CategoryBreakdown;
  lang: LanguageCode;
}

const SIZE = 156;
const R = 56;
const STROKE = 20;
const CIRC = 2 * Math.PI * R;

export const CompositionDonut: React.FC<CompositionDonutProps> = ({ composition, lang }) => {
  const dict = getDict(lang);
  const [hovered, setHovered] = useState<CategoryKey | null>(null);

  const total = CATEGORY_ORDER.reduce((s, k) => s + Math.max(0, composition[k] || 0), 0);

  let offset = 0;
  const slices = CATEGORY_ORDER.map((key) => {
    const val = Math.max(0, composition[key] || 0);
    const ratio = total > 0 ? val / total : 0;
    const length = ratio * CIRC;
    const slice = {
      key,
      val,
      pct: ratio * 100,
      dashArray: `${Math.max(0, length - 1.5)} ${CIRC}`,
      dashOffset: -offset,
    };
    offset += length;
    return slice;
  });

  const activeSlice = hovered ? slices.find((s) => s.key === hovered) : null;

  return (
    <Card title={dict.compositionDonutTitle} testId="composition-donut-card">
      <div className="agy-donut-layout">
        <div className="agy-donut-svg-wrap">
          <svg
            className="agy-svg"
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            role="img"
            aria-label={dict.compositionDonutTitle}
          >
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              fill="none"
              stroke="var(--agy-surface-subtle)"
              strokeWidth={STROKE}
            />

            {total > 0 &&
              slices.map((s) =>
                s.val > 0 ? (
                  <circle
                    key={s.key}
                    cx={SIZE / 2}
                    cy={SIZE / 2}
                    r={R}
                    fill="none"
                    stroke={categoryColor(s.key)}
                    strokeWidth={hovered === s.key ? STROKE + 3 : STROKE}
                    strokeDasharray={s.dashArray}
                    strokeDashoffset={s.dashOffset}
                    transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                    opacity={hovered && hovered !== s.key ? 0.35 : 0.95}
                    style={{ cursor: 'pointer', transition: 'stroke-width 120ms ease, opacity 120ms ease' }}
                    onMouseEnter={() => setHovered(s.key)}
                    onMouseLeave={() => setHovered(null)}
                  />
                ) : null,
              )}

            <text
              x={SIZE / 2}
              y={SIZE / 2 - 3}
              textAnchor="middle"
              fontSize="16"
              fontWeight="650"
              fill="var(--agy-fg)"
              className="tabular"
            >
              {activeSlice ? formatPercent(activeSlice.pct) : formatTokens(total)}
            </text>
            <text
              x={SIZE / 2}
              y={SIZE / 2 + 14}
              textAnchor="middle"
              fontSize="10.5"
              fill="var(--agy-fg-muted)"
            >
              {activeSlice ? dict.categories[activeSlice.key] : 'Tokens'}
            </text>
          </svg>
        </div>

        <div className="agy-donut-legend">
          {slices.map((s) => (
            <div
              key={s.key}
              className={`agy-legend-item ${hovered === s.key ? 'active' : ''}`}
              onMouseEnter={() => setHovered(s.key)}
              onMouseLeave={() => setHovered(null)}
            >
              <span className="agy-legend-left">
                <span className="agy-swatch" style={{ backgroundColor: categoryColor(s.key) }} />
                <span className="agy-legend-name">{dict.categories[s.key]}</span>
              </span>
              <span className="agy-legend-val tabular">
                {formatTokens(s.val)}{' '}
                <span style={{ color: 'var(--agy-fg-muted)', fontWeight: 400 }}>
                  {formatPercent(s.pct)}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
};
