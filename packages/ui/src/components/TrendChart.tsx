import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatCost, formatTokens } from '../format';
import { getDict } from '../i18n';
import type { CurrencyCode, DailyTrendPoint, LanguageCode } from '../types';
import { Card } from './Card';

interface TrendChartProps {
  data: DailyTrendPoint[];
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  selectedDate?: string | null;
  onSelectDate?: (date: string) => void;
}

const DEFAULT_W = 640;
const H = 224;
const PAD = { top: 18, right: 50, bottom: 28, left: 54 };
const PH = H - PAD.top - PAD.bottom;

export const TrendChart: React.FC<TrendChartProps> = ({
  data,
  lang,
  currency,
  usdToCny,
  selectedDate,
  onSelectDate,
}) => {
  const dict = getDict(lang);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(DEFAULT_W);
  const [metric, setMetric] = useState<'both' | 'cost' | 'tokens'>('both');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = (w?: number) => {
      const next = w && w > 0 ? w : el.getBoundingClientRect().width;
      if (next > 0) setMeasuredWidth(next);
    };
    update();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect?.width;
        if (w && w > 0) setMeasuredWidth(w);
      });
      ro.observe(el);
    }
    const onResize = () => update();
    window.addEventListener('resize', onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [data.length]);

  const chartW = Math.max(520, Math.min(1640, Math.round(measuredWidth || DEFAULT_W)));
  const plotW = chartW - PAD.left - PAD.right;

  const maxCost = useMemo(() => Math.max(0.001, ...data.map((d) => d.costUsd)), [data]);
  const maxTokens = useMemo(() => Math.max(1000, ...data.map((d) => d.tokens)), [data]);

  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.max(4, Math.min(32, slotW * 0.52));

  const xTickIndices = useMemo(() => {
    const count = data.length;
    if (count === 0) return new Set<number>();
    if (count === 1) return new Set<number>([0]);
    const MIN_TICK_GAP = 64; // clears 5-char "MM-DD" labels cleanly
    const stride = Math.max(1, Math.ceil(MIN_TICK_GAP / slotW));
    const chosen: number[] = [];
    for (let i = 0; i < count; i += stride) {
      chosen.push(i);
    }
    const lastIdx = count - 1;
    const prevIdx = chosen[chosen.length - 1];
    if (prevIdx !== lastIdx) {
      if ((lastIdx - prevIdx) * slotW >= MIN_TICK_GAP) {
        chosen.push(lastIdx);
      } else if (chosen.length > 1) {
        chosen[chosen.length - 1] = lastIdx;
      }
    }
    return new Set<number>(chosen);
  }, [data.length, slotW]);

  const tokenLinePath = useMemo(() => {
    if (data.length === 0) return '';
    return data
      .map((d, i) => {
        const cx = PAD.left + (i + 0.5) * slotW;
        const y = PAD.top + PH - (d.tokens / maxTokens) * PH;
        return `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [data, slotW, maxTokens]);

  const hovered = hoverIdx !== null ? data[hoverIdx] ?? null : null;
  const hoverXRatio = hoverIdx !== null && data.length > 0 ? (hoverIdx + 0.5) / data.length : 0.5;

  return (
    <Card
      title={dict.dailyTrendTitle}
      actions={
        <div className="agy-segmented">
          <button
            type="button"
            className={`agy-segmented-btn ${metric === 'both' ? 'active' : ''}`}
            onClick={() => setMetric('both')}
          >
            {dict.metricBoth}
          </button>
          <button
            type="button"
            className={`agy-segmented-btn ${metric === 'cost' ? 'active' : ''}`}
            onClick={() => setMetric('cost')}
          >
            {dict.metricCost}
          </button>
          <button
            type="button"
            className={`agy-segmented-btn ${metric === 'tokens' ? 'active' : ''}`}
            onClick={() => setMetric('tokens')}
          >
            {dict.metricTokens}
          </button>
        </div>
      }
      testId="daily-trend-card"
    >
      {data.length === 0 ? (
        <div className="agy-state-box" style={{ padding: '28px 12px' }}>
          <div className="agy-state-desc">{dict.noData}</div>
        </div>
      ) : (
        <div ref={wrapRef} className="agy-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            className="agy-svg"
            viewBox={`0 0 ${chartW} ${H}`}
            role="img"
            aria-label={dict.dailyTrendTitle}
          >
            {/* Gridlines & Y axes */}
            {[0, 0.5, 1].map((f, idx) => {
              const y = PAD.top + PH * (1 - f);
              return (
                <g key={idx}>
                  <line
                    x1={PAD.left}
                    x2={chartW - PAD.right}
                    y1={y}
                    y2={y}
                    stroke="var(--agy-border-subtle)"
                    strokeDasharray="3 3"
                  />
                  {metric !== 'tokens' && (
                    <text
                      x={PAD.left - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="11"
                      fill="var(--agy-fg-muted)"
                      className="tabular"
                    >
                      {formatCost(maxCost * f, currency, usdToCny)}
                    </text>
                  )}
                  {metric !== 'cost' && (
                    <text
                      x={chartW - PAD.right + 7}
                      y={y + 3.5}
                      textAnchor="start"
                      fontSize="11"
                      fill="var(--cat-tool-results)"
                      className="tabular"
                    >
                      {formatTokens(maxTokens * f)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Cost bars */}
            {metric !== 'tokens' &&
              data.map((d, i) => {
                const cx = PAD.left + (i + 0.5) * slotW;
                const h = Math.max(d.costUsd > 0 ? 2 : 0, (d.costUsd / maxCost) * PH);
                const y = PAD.top + PH - h;
                const isSelected = selectedDate === d.date;
                const isHovered = hoverIdx === i;
                return (
                  <rect
                    key={`bar-${d.date}`}
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={h}
                    rx={3}
                    fill={isSelected ? 'var(--cat-tool-calls)' : 'var(--agy-accent)'}
                    opacity={isHovered || isSelected ? 1 : 0.78}
                  />
                );
              })}

            {/* Token line & dots */}
            {metric !== 'cost' && tokenLinePath && (
              <>
                <path
                  d={tokenLinePath}
                  fill="none"
                  stroke="var(--cat-tool-results)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {data.map((d, i) => {
                  const cx = PAD.left + (i + 0.5) * slotW;
                  const y = PAD.top + PH - (d.tokens / maxTokens) * PH;
                  const isHovered = hoverIdx === i;
                  return (
                    <circle
                      key={`dot-${d.date}`}
                      cx={cx}
                      cy={y}
                      r={isHovered ? 4 : 2.5}
                      fill="var(--cat-tool-results)"
                      stroke="var(--agy-surface)"
                      strokeWidth={1.2}
                    />
                  );
                })}
              </>
            )}

            {/* Hit areas & X labels */}
            {data.map((d, i) => {
              const cx = PAD.left + (i + 0.5) * slotW;
              const showLabel = xTickIndices.has(i);
              const labelStr = (d.date || '').slice(5, 10);
              const halfW = labelStr.length * 3.8;
              const textAnchor =
                cx - halfW < PAD.left
                  ? 'start'
                  : cx + halfW > chartW - PAD.right
                    ? 'end'
                    : 'middle';
              const tickX =
                textAnchor === 'start'
                  ? PAD.left
                  : textAnchor === 'end'
                    ? chartW - PAD.right
                    : cx;
              return (
                <g
                  key={`hit-${d.date}`}
                  style={{ cursor: onSelectDate ? 'pointer' : 'default' }}
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => onSelectDate?.(d.date)}
                >
                  <rect
                    x={PAD.left + i * slotW}
                    y={PAD.top}
                    width={slotW}
                    height={PH}
                    fill={hoverIdx === i ? 'var(--agy-hover)' : 'transparent'}
                  />
                  {showLabel && (
                    <text
                      x={tickX}
                      y={H - 7}
                      textAnchor={textAnchor}
                      fontSize="11"
                      fill="var(--agy-fg-muted)"
                      className="tabular"
                      data-testid={`trend-xtick-${i}`}
                    >
                      {labelStr}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hovered && (
            <div
              className="agy-tooltip"
              style={{
                top: 8,
                left: hoverXRatio > 0.55 ? 8 : undefined,
                right: hoverXRatio <= 0.55 ? 8 : undefined,
              }}
            >
              <div className="agy-tooltip-title">
                <span className="tabular">{hovered.date}</span>
                <span className="agy-badge tabular">{hovered.sessions}</span>
              </div>
              <div className="agy-tooltip-row">
                <span>{dict.costColumn}</span>
                <strong className="tabular">
                  {formatCost(hovered.costUsd, currency, usdToCny)}
                </strong>
              </div>
              <div className="agy-tooltip-row">
                <span>Token</span>
                <strong className="tabular">{formatTokens(hovered.tokens)}</strong>
              </div>
              <div className="agy-tooltip-row">
                <span>{dict.cacheRead}</span>
                <strong className="tabular">{formatTokens(hovered.cacheReadTokens)}</strong>
              </div>
            </div>
          )}

          <div className="agy-chart-footer">
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              {metric !== 'tokens' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span className="agy-swatch" style={{ backgroundColor: 'var(--agy-accent)' }} />
                  {dict.metricCost}
                </span>
              )}
              {metric !== 'cost' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span
                    className="agy-swatch"
                    style={{ backgroundColor: 'var(--cat-tool-results)' }}
                  />
                  {dict.metricTokens}
                </span>
              )}
            </div>
            <span className="tabular">{data.length}d</span>
          </div>
        </div>
      )}
    </Card>
  );
};
