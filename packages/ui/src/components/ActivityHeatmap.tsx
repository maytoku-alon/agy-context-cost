import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatCost, formatTokens } from '../format';
import { getDict } from '../i18n';
import type {
  CurrencyCode,
  HeatmapCell,
  HeatmapMeta,
  HeatmapRange,
  LanguageCode,
} from '../types';
import { Card } from './Card';

export type HeatmapWeekColumn = Array<HeatmapCell | null>;

export interface SlicedHeatmapResult {
  weeks: HeatmapWeekColumn[];
  visibleWeeks: number;
  totalWeeks: number;
  activeSpanWeeks: number;
  activeDaysInSlice: number;
  startDate: string | null;
  endDate: string | null;
}

function getCellDayOfWeekMon(cell: HeatmapCell, fallbackIdx: number): number {
  if (typeof cell.dayOfWeekMon === 'number' && cell.dayOfWeekMon >= 0 && cell.dayOfWeekMon <= 6) {
    return cell.dayOfWeekMon;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(cell.date)) {
    const dt = new Date(`${cell.date}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime())) {
      return (dt.getUTCDay() + 6) % 7;
    }
  }
  return fallbackIdx % 7;
}

function isCellActive(cell: HeatmapCell | null): boolean {
  if (!cell) return false;
  return cell.level > 0 || cell.costUsd > 0 || cell.tokens > 0 || (cell.steps ?? 0) > 0;
}

function groupIntoCalendarWeeks(cells: HeatmapCell[]): HeatmapWeekColumn[] {
  if (!cells || cells.length === 0) return [];

  const allHaveWeekIndex = cells.every(
    (c) => typeof c.weekIndex === 'number' && Number.isFinite(c.weekIndex) && c.weekIndex >= 0,
  );

  if (allHaveWeekIndex) {
    const map = new Map<number, HeatmapWeekColumn>();
    cells.forEach((cell, idx) => {
      const wi = cell.weekIndex as number;
      let col = map.get(wi);
      if (!col) {
        col = [null, null, null, null, null, null, null];
        map.set(wi, col);
      }
      const row = getCellDayOfWeekMon(cell, idx);
      col[row] = cell;
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([, col]) => col);
  }

  // Fallback for shorter / unindexed arrays: align sequentially onto Mon(0)..Sun(6) columns
  const cols: HeatmapWeekColumn[] = [];
  let current: HeatmapWeekColumn | null = null;
  let lastRow = -1;
  cells.forEach((cell, idx) => {
    const row = getCellDayOfWeekMon(cell, idx);
    if (!current || row <= lastRow) {
      current = [null, null, null, null, null, null, null];
      cols.push(current);
    }
    current[row] = cell;
    lastRow = row;
  });
  return cols;
}

/**
 * Pure helper shared by ActivityHeatmap & GlobalInsightsApp.
 * Groups cells into Mon-Sun calendar columns and slices cleanly by HeatmapRange.
 */
export function sliceHeatmapWeeks(
  cells: HeatmapCell[],
  mode: HeatmapRange = 'auto',
): SlicedHeatmapResult {
  const allWeeks = groupIntoCalendarWeeks(cells);
  const totalWeeks = allWeeks.length;
  if (totalWeeks === 0) {
    return {
      weeks: [],
      visibleWeeks: 0,
      totalWeeks: 0,
      activeSpanWeeks: 0,
      activeDaysInSlice: 0,
      startDate: null,
      endDate: null,
    };
  }

  let firstActiveCol = -1;
  for (let w = 0; w < totalWeeks; w++) {
    if (allWeeks[w].some((c) => isCellActive(c))) {
      firstActiveCol = w;
      break;
    }
  }
  const activeSpanWeeks = firstActiveCol === -1 ? 0 : totalWeeks - firstActiveCol;

  let visibleCount: number;
  if (mode === '3m') {
    visibleCount = Math.min(totalWeeks, 13);
  } else if (mode === '6m') {
    visibleCount = Math.min(totalWeeks, 26);
  } else if (mode === '1y') {
    visibleCount = Math.min(totalWeeks, 53);
  } else {
    // 'auto' smart adaptive span
    if (activeSpanWeeks === 0) {
      visibleCount = Math.min(totalWeeks, 8);
    } else if (activeSpanWeeks <= 2) {
      visibleCount = Math.min(totalWeeks, Math.max(4, activeSpanWeeks + 2));
    } else {
      visibleCount = Math.min(totalWeeks, Math.max(8, activeSpanWeeks + 1));
    }
  }

  const weeks = allWeeks.slice(Math.max(0, totalWeeks - visibleCount));

  let startDate: string | null = null;
  let endDate: string | null = null;
  let activeDaysInSlice = 0;
  for (const col of weeks) {
    for (const c of col) {
      if (!c) continue;
      if (!startDate) startDate = c.date;
      endDate = c.date;
      if (isCellActive(c)) activeDaysInSlice += 1;
    }
  }

  return {
    weeks,
    visibleWeeks: weeks.length,
    totalWeeks,
    activeSpanWeeks,
    activeDaysInSlice,
    startDate,
    endDate,
  };
}

interface ActivityHeatmapProps {
  cells: HeatmapCell[];
  heatmapMeta?: HeatmapMeta;
  heatmapRange?: HeatmapRange;
  onHeatmapRangeChange?: (mode: HeatmapRange) => void;
  selectedDate: string | null;
  lang: LanguageCode;
  currency: CurrencyCode;
  usdToCny: number;
  onToggleDate: (date: string) => void;
}

const CELL_SIZE = 15;
const CELL_GAP = 4;
const PITCH = CELL_SIZE + CELL_GAP; // 19px per week column (matches neededWidth = 36 + weeks * 19)
const LEFT_PAD = 30;
const TOP_PAD = 22;
const MIN_MONTH_LABEL_GAP = 34;

export const ActivityHeatmap: React.FC<ActivityHeatmapProps> = ({
  cells,
  heatmapRange = 'auto',
  onHeatmapRangeChange,
  selectedDate,
  lang,
  currency,
  usdToCny,
  onToggleDate,
}) => {
  const dict = getDict(lang);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState<{ cell: HeatmapCell; col: number; row: number } | null>(
    null,
  );

  const sliced = useMemo(() => sliceHeatmapWeeks(cells, heatmapRange), [cells, heatmapRange]);
  const { weeks, visibleWeeks, activeDaysInSlice, startDate, endDate } = sliced;

  // Auto-scroll horizontal container to the rightmost (latest) week on narrow viewports / mode changes
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [heatmapRange, visibleWeeks]);

  // Compute real calendar month headers with >= 34px minimum horizontal separation
  const monthLabels = useMemo(() => {
    const out: Array<{ col: number; x: number; label: string }> = [];
    let lastMonthKey = '';
    let lastLabelX = -999;

    weeks.forEach((week, col) => {
      const validCells = week.filter((c): c is HeatmapCell => c !== null);
      if (validCells.length === 0) return;

      // Prefer the cell that is the 1st of a month within this week, else the week's first valid cell
      const firstOfMonth = validCells.find((c) => c.date.slice(8, 10) === '01');
      const anchorCell = firstOfMonth ?? validCells[0];
      const monthKey = anchorCell.date.slice(0, 7);
      const monthNum = Number(anchorCell.date.slice(5, 7));
      if (!Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) return;

      if (monthKey !== lastMonthKey) {
        const colX = LEFT_PAD + col * PITCH;
        if (colX - lastLabelX >= MIN_MONTH_LABEL_GAP) {
          out.push({
            col,
            x: colX,
            label: dict.monthsShort[monthNum - 1] ?? `${monthNum}`,
          });
          lastLabelX = colX;
        }
        lastMonthKey = monthKey;
      }
    });

    return out;
  }, [weeks, dict.monthsShort]);

  const numCols = Math.max(1, visibleWeeks);
  const svgW = LEFT_PAD + numCols * PITCH + 6;
  const svgH = TOP_PAD + 7 * PITCH + 4;

  const shortDate = (iso: string | null) => (iso ? iso.slice(5) : '—');
  const subtitle =
    activeDaysInSlice > 0
      ? dict.heatmapSubtitleSpan
          .replace('{weeks}', String(visibleWeeks))
          .replace('{start}', shortDate(startDate))
          .replace('{end}', shortDate(endDate))
          .replace('{days}', String(activeDaysInSlice))
      : dict.heatmapSubtitleEmpty
          .replace('{start}', shortDate(startDate))
          .replace('{end}', shortDate(endDate));

  const hoverRatio = hovered && numCols > 1 ? hovered.col / (numCols - 1) : 0.5;
  const hoveredWeekday = hovered
    ? dict.weekdaysFull[hovered.row] ?? dict.weekdaysShort[hovered.row] ?? ''
    : '';

  const rangeOptions: Array<[HeatmapRange, string]> = [
    ['auto', dict.heatmapRangeAuto],
    ['3m', dict.heatmapRange3m],
    ['6m', dict.heatmapRange6m],
    ['1y', dict.heatmapRange1y],
  ];

  return (
    <Card
      title={dict.heatmapTitle}
      subtitle={subtitle}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {onHeatmapRangeChange && (
            <div className="agy-segmented" role="group" aria-label={dict.defaultHeatmapLabel}>
              {rangeOptions.map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  className={`agy-segmented-btn ${heatmapRange === modeKey ? 'active' : ''}`}
                  onClick={() => onHeatmapRangeChange(modeKey)}
                  data-testid={`heatmap-range-${modeKey}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {selectedDate && (
            <button
              type="button"
              className="agy-btn agy-btn-sm"
              onClick={() => onToggleDate(selectedDate)}
              data-testid="heatmap-clear-btn"
            >
              {selectedDate} ×
            </button>
          )}
        </div>
      }
      testId="activity-heatmap-card"
    >
      <div className="agy-chart-wrap" onMouseLeave={() => setHovered(null)}>
        <div
          ref={scrollRef}
          className="agy-heatmap-scroll"
          data-testid="heatmap-scroll-container"
          data-visible-weeks={visibleWeeks}
        >
          <svg
            className="agy-svg"
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{
              width: '100%',
              minWidth: `${svgW}px`,
              maxWidth: `${Math.round(svgW * 1.35)}px`,
              height: 'auto',
            }}
            role="img"
            aria-label={dict.heatmapTitle}
          >
            {/* Left weekday axis labels strictly on Mon (0), Wed (2), Fri (4) */}
            {[0, 2, 4].map((row) => (
              <text
                key={`wd-${row}`}
                x={LEFT_PAD - 6}
                y={TOP_PAD + row * PITCH + CELL_SIZE * 0.76}
                textAnchor="end"
                fontSize="10"
                fill="var(--agy-fg-muted)"
                data-testid={`heatmap-weekday-${row}`}
              >
                {dict.weekdaysShort[row]}
              </text>
            ))}

            {/* Top real calendar month labels */}
            {monthLabels.map((m) => (
              <text
                key={`m-${m.col}-${m.label}`}
                x={m.x}
                y={13}
                fontSize="10"
                fill="var(--agy-fg-muted)"
                data-testid={`heatmap-month-label-${m.col}`}
              >
                {m.label}
              </text>
            ))}

            {/* Contribution grid cells (7 rows Mon..Sun x N week columns) */}
            {weeks.map((week, col) => {
              const colX = LEFT_PAD + col * PITCH;
              return (
                <g key={`wk-${col}`}>
                  {week.map((cell, row) => {
                    if (!cell) return null;
                    const y = TOP_PAD + row * PITCH;
                    const isSelected = selectedDate === cell.date;
                    const level = Math.max(0, Math.min(4, cell.level));
                    return (
                      <rect
                        key={cell.date}
                        x={colX}
                        y={y}
                        width={CELL_SIZE}
                        height={CELL_SIZE}
                        rx={3}
                        fill={`var(--heat-${level})`}
                        stroke={
                          isSelected
                            ? 'var(--agy-fg)'
                            : level === 0
                              ? 'var(--heat-border)'
                              : 'transparent'
                        }
                        strokeWidth={isSelected ? 2 : 1}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHovered({ cell, col, row })}
                        onClick={() => onToggleDate(cell.date)}
                        data-testid={`heatmap-cell-${cell.date}`}
                        aria-label={`${cell.date}: ${formatCost(cell.costUsd, currency, usdToCny)}`}
                      />
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>

        {hovered && (
          <div
            className="agy-tooltip"
            style={{
              top: 6,
              left: hoverRatio > 0.55 ? 8 : undefined,
              right: hoverRatio <= 0.55 ? 8 : undefined,
            }}
            data-testid="heatmap-tooltip"
          >
            <div className="agy-tooltip-title">
              <span className="tabular">
                {hovered.cell.date} ({hoveredWeekday})
              </span>
              <span className="agy-badge tabular">{hovered.cell.sessions}</span>
            </div>
            <div className="agy-tooltip-row">
              <span>{dict.costColumn}</span>
              <strong className="tabular">
                {formatCost(hovered.cell.costUsd, currency, usdToCny)}
              </strong>
            </div>
            <div className="agy-tooltip-row">
              <span>Token</span>
              <strong className="tabular">{formatTokens(hovered.cell.tokens)}</strong>
            </div>
          </div>
        )}

        <div className="agy-heatmap-footer">
          <span>
            {hovered
              ? `${hovered.cell.date} (${hoveredWeekday}) · ${formatCost(hovered.cell.costUsd, currency, usdToCny)} · ${formatTokens(hovered.cell.tokens)}`
              : dict.heatmapHint}
          </span>
          <span className="agy-heatmap-scale">
            <span>{dict.heatmapLess}</span>
            {[0, 1, 2, 3, 4].map((lv) => (
              <span
                key={lv}
                className="agy-heat-dot"
                style={{ backgroundColor: `var(--heat-${lv})` }}
              />
            ))}
            <span>{dict.heatmapMore}</span>
          </span>
        </div>
      </div>
    </Card>
  );
};
