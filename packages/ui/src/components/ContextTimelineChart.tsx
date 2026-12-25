import React, { useMemo, useState } from 'react';
import { CATEGORY_ORDER, categoryColor } from '../constants';
import { formatCost, formatSignedTokens, formatTokens, shortModelName } from '../format';
import { getDict } from '../i18n';
import type {
  CurrencyCode,
  LanguageCode,
  TimelineGranularity,
  TimelineMode,
  TimelinePoint,
} from '../types';

interface ContextTimelineChartProps {
  steps: TimelinePoint[];
  turns: TimelinePoint[];
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onSelectStep?: (stepIndex: number) => void;
}

const CHART_W = 540;
const CHART_H = 196;
const PAD = { top: 20, right: 12, bottom: 26, left: 46 };
const PLOT_W = CHART_W - PAD.left - PAD.right;
const PLOT_H = CHART_H - PAD.top - PAD.bottom;

export const ContextTimelineChart: React.FC<ContextTimelineChartProps> = ({
  steps,
  turns,
  lang,
  currency,
  usdToCny,
  onSelectStep,
}) => {
  const dict = getDict(lang);
  const [granularity, setGranularity] = useState<TimelineGranularity>('step');
  const [mode, setMode] = useState<TimelineMode>('total');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = granularity === 'step' ? steps : turns;

  const scale = useMemo(() => {
    if (points.length === 0) {
      return { maxTotal: 1, maxPos: 1, maxNeg: 0, zeroY: PAD.top + PLOT_H };
    }
    if (mode === 'total') {
      const maxTotal = Math.max(1, ...points.map((p) => p.promptTokens));
      return { maxTotal, maxPos: maxTotal, maxNeg: 0, zeroY: PAD.top + PLOT_H };
    }
    const maxPos = Math.max(1, ...points.map((p) => Math.max(0, p.deltaTokens)));
    const maxNeg = Math.max(0, ...points.map((p) => Math.max(0, -p.deltaTokens)));
    const span = maxPos + maxNeg || 1;
    const zeroY = PAD.top + (maxPos / span) * PLOT_H;
    return { maxTotal: span, maxPos, maxNeg, zeroY };
  }, [points, mode]);

  const barMetrics = useMemo(() => {
    const count = Math.max(1, points.length);
    const slotW = PLOT_W / count;
    const barW = Math.max(3, Math.min(28, slotW * 0.72));
    return { slotW, barW };
  }, [points.length]);

  const xTickIndices = useMemo(() => {
    const count = points.length;
    if (count === 0) return new Set<number>();
    if (count === 1) return new Set<number>([0]);

    const MIN_TICK_GAP = 58; // SVG units; comfortably clears 5-char labels like "#379" / "T12"
    const stride = Math.max(1, Math.ceil(MIN_TICK_GAP / barMetrics.slotW));
    const chosen: number[] = [];

    for (let i = 0; i < count; i += stride) {
      chosen.push(i);
    }

    const lastIdx = count - 1;
    const prevIdx = chosen[chosen.length - 1];
    if (prevIdx !== lastIdx) {
      if ((lastIdx - prevIdx) * barMetrics.slotW >= MIN_TICK_GAP) {
        chosen.push(lastIdx);
      } else if (chosen.length > 1) {
        // Swap penultimate tick for the final tick so the endpoint stays labeled without overlap
        chosen[chosen.length - 1] = lastIdx;
      }
    }
    return new Set<number>(chosen);
  }, [points.length, barMetrics.slotW]);

  const formatAxisTick = (pt: TimelinePoint): string => {
    const raw = granularity === 'turn' ? `T${pt.turnIndex}` : `#${pt.stepIndex}`;
    return raw.length > 8 ? raw.slice(0, 8) : raw;
  };

  const hoveredPoint = hoverIdx !== null ? points[hoverIdx] ?? null : null;
  const hoverXRatio =
    hoverIdx !== null && points.length > 0 ? (hoverIdx + 0.5) / points.length : 0.5;

  const yTicks = useMemo(() => {
    if (mode === 'total') {
      return [0, 0.5, 1].map((f) => ({
        y: PAD.top + PLOT_H * (1 - f),
        label: formatTokens(scale.maxTotal * f),
      }));
    }
    const ticks: Array<{ y: number; label: string }> = [
      { y: PAD.top, label: `+${formatTokens(scale.maxPos)}` },
      { y: scale.zeroY, label: '0' },
    ];
    if (scale.maxNeg > 0) {
      ticks.push({ y: PAD.top + PLOT_H, label: `-${formatTokens(scale.maxNeg)}` });
    }
    return ticks;
  }, [mode, scale]);

  return (
    <div data-testid="context-timeline">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 12,
          flexWrap: 'wrap',
        }}
      >
        <div className="agy-segmented" role="group" aria-label="Granularity">
          <button
            type="button"
            className={`agy-segmented-btn ${granularity === 'step' ? 'active' : ''}`}
            onClick={() => {
              setGranularity('step');
              setHoverIdx(null);
            }}
            data-testid="timeline-granularity-step"
          >
            {dict.byStep}
          </button>
          <button
            type="button"
            className={`agy-segmented-btn ${granularity === 'turn' ? 'active' : ''}`}
            onClick={() => {
              setGranularity('turn');
              setHoverIdx(null);
            }}
            data-testid="timeline-granularity-turn"
          >
            {dict.byTurn}
          </button>
        </div>

        <div className="agy-segmented" role="group" aria-label="Chart mode">
          <button
            type="button"
            className={`agy-segmented-btn ${mode === 'total' ? 'active' : ''}`}
            onClick={() => setMode('total')}
            data-testid="timeline-mode-total"
          >
            {dict.modeTotal}
          </button>
          <button
            type="button"
            className={`agy-segmented-btn ${mode === 'delta' ? 'active' : ''}`}
            onClick={() => setMode('delta')}
            data-testid="timeline-mode-delta"
          >
            {dict.modeDelta}
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="agy-state-box" style={{ padding: '24px 12px' }}>
          <div className="agy-state-desc">{dict.noData}</div>
        </div>
      ) : (
        <div className="agy-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            className="agy-svg"
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            role="img"
            aria-label={dict.contextTimeline}
          >
            {/* Horizontal grid lines */}
            {yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={PAD.left}
                  x2={CHART_W - PAD.right}
                  y1={tick.y}
                  y2={tick.y}
                  stroke={
                    mode === 'delta' && tick.label === '0'
                      ? 'var(--agy-fg-muted)'
                      : 'var(--agy-border-subtle)'
                  }
                  strokeWidth={mode === 'delta' && tick.label === '0' ? 1.1 : 1}
                  strokeDasharray={mode === 'delta' && tick.label === '0' ? undefined : '3 3'}
                />
                <text
                  x={PAD.left - 6}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--agy-fg-muted)"
                  className="tabular"
                >
                  {tick.label}
                </text>
              </g>
            ))}

            {/* Bars */}
            {points.map((pt, i) => {
              const cx = PAD.left + (i + 0.5) * barMetrics.slotW;
              const x = cx - barMetrics.barW / 2;
              const isHovered = hoverIdx === i;

              let topY = scale.zeroY;
              const segments: React.ReactNode[] = [];

              if (mode === 'total') {
                const totalH = (Math.max(0, pt.promptTokens) / scale.maxTotal) * PLOT_H;
                const catSum = CATEGORY_ORDER.reduce(
                  (s, k) => s + Math.max(0, pt.breakdown[k] || 0),
                  0,
                );
                let cursorY = PAD.top + PLOT_H;
                if (catSum > 0 && totalH > 0) {
                  for (const key of CATEGORY_ORDER) {
                    const val = Math.max(0, pt.breakdown[key] || 0);
                    if (val <= 0) continue;
                    const segH = (val / catSum) * totalH;
                    cursorY -= segH;
                    segments.push(
                      <rect
                        key={key}
                        x={x}
                        y={cursorY}
                        width={barMetrics.barW}
                        height={Math.max(0.8, segH)}
                        fill={categoryColor(key)}
                        opacity={hoverIdx !== null && !isHovered ? 0.55 : 0.94}
                      />,
                    );
                  }
                } else if (totalH > 0) {
                  cursorY -= totalH;
                  segments.push(
                    <rect
                      key="fallback"
                      x={x}
                      y={cursorY}
                      width={barMetrics.barW}
                      height={totalH}
                      rx={2}
                      fill="var(--agy-accent)"
                    />,
                  );
                }
                topY = cursorY;
              } else {
                const span = scale.maxPos + scale.maxNeg || 1;
                const delta = pt.deltaTokens;
                const h = Math.max(1.5, (Math.abs(delta) / span) * PLOT_H);
                const y = delta >= 0 ? scale.zeroY - h : scale.zeroY;
                topY = Math.min(y, scale.zeroY - 6);
                segments.push(
                  <rect
                    key="delta"
                    x={x}
                    y={y}
                    width={barMetrics.barW}
                    height={h}
                    rx={2}
                    fill={
                      pt.flags.compaction
                        ? 'var(--cat-system)'
                        : delta >= 0
                          ? 'var(--agy-accent)'
                          : 'var(--agy-ok)'
                    }
                    opacity={hoverIdx !== null && !isHovered ? 0.5 : 0.92}
                  />,
                );
              }

              // Event flag markers above the bar
              const markerY = Math.max(8, topY - 8);
              const showXLabel = xTickIndices.has(i);
              const tickText = showXLabel ? formatAxisTick(pt) : '';
              const tickHalfW = tickText.length * 3.5;
              const textAnchor =
                cx - tickHalfW < PAD.left
                  ? 'start'
                  : cx + tickHalfW > CHART_W - PAD.right
                    ? 'end'
                    : 'middle';
              const tickX =
                textAnchor === 'start'
                  ? PAD.left
                  : textAnchor === 'end'
                    ? CHART_W - PAD.right
                    : cx;

              return (
                <g
                  key={`${pt.stepIndex}-${i}`}
                  style={{ cursor: onSelectStep ? 'pointer' : 'default' }}
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => onSelectStep?.(pt.stepIndex)}
                  data-testid={`timeline-bar-${i}`}
                >
                  {/* Full-height invisible hit target */}
                  <rect
                    x={PAD.left + i * barMetrics.slotW}
                    y={PAD.top}
                    width={barMetrics.slotW}
                    height={PLOT_H}
                    fill={isHovered ? 'var(--agy-hover)' : 'transparent'}
                  />
                  {segments}

                  {pt.flags.compaction && (
                    <polygon
                      points={`${cx},${markerY - 4} ${cx + 4},${markerY} ${cx},${markerY + 4} ${cx - 4},${markerY}`}
                      fill="var(--cat-system)"
                    />
                  )}
                  {pt.flags.error && (
                    <circle
                      cx={pt.flags.compaction ? cx + 6 : cx}
                      cy={markerY}
                      r={3.2}
                      fill="var(--agy-danger)"
                    />
                  )}
                  {pt.flags.modelSwitch && (
                    <circle
                      cx={cx}
                      cy={markerY - (pt.flags.compaction || pt.flags.error ? 7 : 0)}
                      r={3}
                      fill="none"
                      stroke="var(--cat-thinking)"
                      strokeWidth={1.6}
                    />
                  )}

                  {showXLabel && (
                    <text
                      x={tickX}
                      y={CHART_H - 6}
                      textAnchor={textAnchor}
                      fontSize="10"
                      fill="var(--agy-fg-muted)"
                      className="tabular"
                      data-testid={`timeline-xtick-${i}`}
                    >
                      {tickText}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Smart clamped hover tooltip */}
          {hoveredPoint && (
            <div
              className="agy-tooltip"
              style={{
                top: 8,
                left: hoverXRatio > 0.55 ? 8 : undefined,
                right: hoverXRatio <= 0.55 ? 8 : undefined,
              }}
              data-testid="timeline-tooltip"
            >
              <div className="agy-tooltip-title">
                <span>
                  {granularity === 'step'
                    ? `${dict.stepLabel} #${hoveredPoint.stepIndex}`
                    : `${dict.turnLabel} T${hoveredPoint.turnIndex}`}
                </span>
                <span className="agy-badge" style={{ fontSize: 10.5 }}>
                  {shortModelName(hoveredPoint.model)}
                </span>
              </div>
              {granularity === 'turn' &&
                hoveredPoint.label &&
                hoveredPoint.label !== `T${hoveredPoint.turnIndex}` &&
                hoveredPoint.label !== `Turn ${hoveredPoint.turnIndex}` && (
                  <div
                    className="agy-entry-snippet"
                    style={{ marginBottom: 6, fontSize: 11.5 }}
                    data-testid="timeline-tooltip-prompt"
                  >
                    {hoveredPoint.label}
                  </div>
                )}
              <div className="agy-tooltip-row">
                <span>{dict.modeTotal}</span>
                <strong className="tabular">{formatTokens(hoveredPoint.promptTokens)}</strong>
              </div>
              <div className="agy-tooltip-row">
                <span>{dict.modeDelta}</span>
                <strong
                  className="tabular"
                  style={{
                    color:
                      hoveredPoint.deltaTokens < 0
                        ? 'var(--agy-ok)'
                        : hoveredPoint.deltaTokens > 0
                          ? 'var(--agy-accent)'
                          : 'var(--agy-fg)',
                  }}
                >
                  {formatSignedTokens(hoveredPoint.deltaTokens)}
                </strong>
              </div>
              <div className="agy-tooltip-row">
                <span>{dict.costColumn}</span>
                <strong className="tabular">
                  {formatCost(hoveredPoint.costUsd, currency, usdToCny)}
                </strong>
              </div>

              {(hoveredPoint.flags.compaction ||
                hoveredPoint.flags.error ||
                hoveredPoint.flags.modelSwitch) && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                  {hoveredPoint.flags.compaction && (
                    <span className="agy-badge agy-badge-danger">{dict.flagCompaction}</span>
                  )}
                  {hoveredPoint.flags.error && (
                    <span className="agy-badge agy-badge-danger">{dict.flagError}</span>
                  )}
                  {hoveredPoint.flags.modelSwitch && (
                    <span className="agy-badge agy-badge-accent">{dict.flagModelSwitch}</span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="agy-chart-footer">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    background: 'var(--cat-system)',
                    transform: 'rotate(45deg)',
                    display: 'inline-block',
                  }}
                />
                {dict.flagCompaction}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: 'var(--agy-danger)',
                    display: 'inline-block',
                  }}
                />
                {dict.flagError}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    border: '1.5px solid var(--cat-thinking)',
                    display: 'inline-block',
                  }}
                />
                {dict.flagModelSwitch}
              </span>
            </div>
            {onSelectStep && <span>{dict.clickBarToInspect}</span>}
          </div>
        </div>
      )}
    </div>
  );
};
