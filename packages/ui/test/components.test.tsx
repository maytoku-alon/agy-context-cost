import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActivityHeatmap, sliceHeatmapWeeks } from '../src/components/ActivityHeatmap';
import { ContextBrowser } from '../src/components/ContextBrowser';
import { ContextStackedBar } from '../src/components/ContextStackedBar';
import { ContextTimelineChart } from '../src/components/ContextTimelineChart';
import { CostAndBudgetCard } from '../src/components/CostAndBudgetCard';
import { SessionList } from '../src/components/SessionList';
import { SettingsDrawer } from '../src/components/SettingsDrawer';
import { DEFAULT_SETTINGS } from '../src/constants';
import { DEMO_INSIGHTS, DEMO_SESSION, DEMO_STEP_CONTENT } from '../src/demoData';

describe('AGY Context Meter shared UI components', () => {
  it('renders 7-category ContextStackedBar with aligned tooltip note', () => {
    render(
      <ContextStackedBar
        breakdown={DEMO_SESSION.occupancy.breakdown}
        lang="zh"
        showLegend
        showEstimatedNote
      />,
    );
    expect(screen.getByTestId('context-stacked-bar')).toBeInTheDocument();
    expect(screen.getByText('估算拆解 · 对齐实测总量')).toBeInTheDocument();
    expect(screen.getByText('系统基线')).toBeInTheDocument();
    expect(screen.getByText('工具返回')).toBeInTheDocument();
  });

  it('switches Timeline Step/Turn and Total/Delta and invokes step selection on bar click', () => {
    const onSelectStep = vi.fn();
    render(
      <ContextTimelineChart
        steps={DEMO_SESSION.timeline.steps}
        turns={DEMO_SESSION.timeline.turns}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
        onSelectStep={onSelectStep}
      />,
    );

    fireEvent.click(screen.getByTestId('timeline-mode-delta'));
    fireEvent.click(screen.getByTestId('timeline-granularity-turn'));
    fireEvent.click(screen.getByTestId('timeline-granularity-step'));
    fireEvent.click(screen.getByTestId('timeline-bar-3'));

    expect(onSelectStep).toHaveBeenCalledWith(12);
  });

  it('renders concise T1/T2 X-axis ticks for long Chinese Turn labels while showing full prompt in hover tooltip', () => {
    const longPrompt1 = '1. Wifi 可以 2. 系统日志报错你可以修 3. 注册表可以修改不要影响系统启动';
    const longPrompt2 = '请帮我排查为什么 Electron 侧边栏加载脚本会白屏以及怎么改 IIFE';
    const longTurns = [
      { ...DEMO_SESSION.timeline.turns[0], turnIndex: 1, label: longPrompt1 },
      { ...DEMO_SESSION.timeline.turns[1], turnIndex: 2, label: longPrompt2 },
      { ...DEMO_SESSION.timeline.turns[2], turnIndex: 3, label: '继续完善测试与发布脚本' },
    ];

    render(
      <ContextTimelineChart
        steps={DEMO_SESSION.timeline.steps}
        turns={longTurns}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
      />,
    );

    fireEvent.click(screen.getByTestId('timeline-granularity-turn'));

    // X-axis SVG ticks must be short T1/T2/T3 labels, NEVER the raw long Chinese prompt
    expect(screen.getByTestId('timeline-xtick-0')).toHaveTextContent('T1');
    expect(screen.getByTestId('timeline-xtick-1')).toHaveTextContent('T2');
    expect(screen.getByTestId('timeline-xtick-2')).toHaveTextContent('T3');
    const svgEl = screen.getByRole('img', { name: '上下文演进时间线' });
    expect(svgEl.textContent).not.toContain('Wifi 可以');
    expect(svgEl.textContent).not.toContain('Electron 侧边栏');

    // Hovering bar 0 displays the full prompt preview cleanly inside the tooltip
    fireEvent.mouseEnter(screen.getByTestId('timeline-bar-0'));
    expect(screen.getByTestId('timeline-tooltip-prompt')).toHaveTextContent(longPrompt1);
  });

  it('dynamically strides X-axis ticks for 40+ turns/steps without rendering overcrowded adjacent ticks', () => {
    const manyTurns = Array.from({ length: 40 }, (_, i) => ({
      ...DEMO_SESSION.timeline.turns[0],
      index: i,
      stepIndex: i * 3 + 1,
      turnIndex: i + 1,
      label: `第 ${i + 1} 轮超长用户输入测试内容避免横轴重叠`,
    }));

    render(
      <ContextTimelineChart
        steps={manyTurns}
        turns={manyTurns}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
      />,
    );

    fireEvent.click(screen.getByTestId('timeline-granularity-turn'));
    const ticks = screen.getAllByTestId(/^timeline-xtick-/);
    expect(ticks.length).toBeLessThanOrEqual(9);
    for (const t of ticks) {
      expect(t.textContent?.length ?? 0).toBeLessThanOrEqual(8);
      expect(t.textContent).toMatch(/^T\d+$/);
    }
  });

  it('supports 3-mode ContextBrowser scope switch and lazy step expansion', async () => {
    const onScopeChange = vi.fn();
    const onLoadStep = vi.fn().mockResolvedValue(DEMO_STEP_CONTENT);

    render(
      <ContextBrowser
        browser={DEMO_SESSION.browser}
        scope="active"
        selectedStepIndex={null}
        lang="zh"
        onScopeChange={onScopeChange}
        onLoadStep={onLoadStep}
      />,
    );

    fireEvent.click(screen.getByTestId('scope-all'));
    expect(onScopeChange).toHaveBeenCalledWith('all', null);

    // Expand toolResults accordion and click entry to lazy load step #18
    const accBtn = screen.getByTestId('accordion-toolResults').querySelector('button')!;
    fireEvent.click(accBtn);

    const entryBtn = screen.getByTestId('entry-e-2').querySelector('button')!;
    fireEvent.click(entryBtn);

    await waitFor(() => {
      expect(onLoadStep).toHaveBeenCalledWith(18);
      expect(screen.getByTestId('step-viewer-18')).toBeInTheDocument();
    });
  });

  it('expands Turn rows into per-Step cost rows in CostAndBudgetCard', () => {
    render(
      <CostAndBudgetCard
        budget={DEMO_SESSION.budget}
        turnCosts={DEMO_SESSION.turnCosts}
        modelSummary={DEMO_SESSION.modelSummary}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
      />,
    );

    expect(screen.queryByTestId('step-cost-row-10')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('turn-row-2'));
    expect(screen.getByTestId('step-cost-row-10')).toBeInTheDocument();
    expect(screen.getByTestId('step-cost-row-12')).toBeInTheDocument();
    expect(screen.getByText('>200K 阶梯')).toBeInTheDocument();
  });

  it('toggles date cross-filter when clicking an ActivityHeatmap cell', () => {
    const onToggleDate = vi.fn();
    render(
      <ActivityHeatmap
        cells={DEMO_INSIGHTS.heatmap}
        selectedDate={null}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
        onToggleDate={onToggleDate}
      />,
    );

    const targetDate = DEMO_INSIGHTS.heatmap[DEMO_INSIGHTS.heatmap.length - 1].date;
    fireEvent.click(screen.getByTestId(`heatmap-cell-${targetDate}`));
    expect(onToggleDate).toHaveBeenCalledWith(targetDate);
  });

  it('filters and groups root sessions in SessionList', () => {
    const onSelect = vi.fn();
    render(
      <SessionList
        sessions={DEMO_INSIGHTS.sessions}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
        onSelectSession={onSelect}
      />,
    );

    expect(screen.getByText(/\+2 个子 Agent/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('session-group-toggle'));
    expect(screen.getByText(/Projects\/agy-context-meter \(2\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('session-search-input'), {
      target: { value: '流式索引' },
    });
    expect(screen.queryByTestId(`session-card-${DEMO_SESSION.conversationId}`)).not.toBeInTheDocument();
    expect(screen.getByTestId('session-card-conv-demo-2')).toBeInTheDocument();
  });

  it('expands inline DSH-style Fleet member list without triggering root card click and selects child member cleanly', () => {
    const onSelectSession = vi.fn();
    const onSelectMember = vi.fn();

    render(
      <SessionList
        sessions={DEMO_INSIGHTS.sessions}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
        onSelectSession={onSelectSession}
        onSelectMember={onSelectMember}
      />,
    );

    const rootId = DEMO_SESSION.conversationId;
    expect(screen.getByTestId('swarm-title-badge')).toHaveTextContent(
      'Swarm: AGY Context & Cost Meter plugin',
    );
    expect(screen.queryByTestId(`inline-fleet-list-${rootId}`)).not.toBeInTheDocument();

    // Clicking "+2 个子 Agent" expands inline Fleet list and does NOT trigger root card selection
    fireEvent.click(screen.getByTestId(`fleet-expand-toggle-${rootId}`));
    expect(onSelectSession).not.toHaveBeenCalled();
    expect(screen.getByTestId(`inline-fleet-list-${rootId}`)).toBeInTheDocument();
    expect(screen.getByTestId(`inline-fleet-row-${rootId}`)).toBeInTheDocument();
    expect(screen.getByTestId('inline-fleet-row-worker-core-eng')).toBeInTheDocument();
    expect(screen.getByTestId('inline-fleet-row-worker-ui-eng')).toBeInTheDocument();

    // Clicking child row invokes onSelectMember(childId, rootId) without triggering onSelectSession
    fireEvent.click(screen.getByTestId('inline-fleet-row-worker-ui-eng'));
    expect(onSelectMember).toHaveBeenCalledWith('worker-ui-eng', rootId);
    expect(onSelectSession).not.toHaveBeenCalled();
  });

  it('adds custom model and persists updated budgets in SettingsDrawer', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <SettingsDrawer
        open
        settings={DEFAULT_SETTINGS}
        onClose={onClose}
        onSave={onSave}
      />,
    );

    fireEvent.change(screen.getByTestId('settings-daily-budget'), {
      target: { value: '25' },
    });
    fireEvent.change(screen.getByTestId('settings-new-model-input'), {
      target: { value: 'my-custom-llm-*' },
    });
    fireEvent.click(screen.getByTestId('settings-add-model-btn'));
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.dailyBudgetUsd).toBe(25);
      expect(saved.customPrices['my-custom-llm-*']).toBeDefined();
    });
  });

  it('preserves existing pricing overrides when reopening SettingsDrawer and editing another field, and resets cleanly', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const overriddenSettings = {
      ...DEFAULT_SETTINGS,
      customPrices: {
        'gemini-4-neon*': {
          pattern: 'gemini-4-neon*',
          label: 'Gemini 4 Neon',
          contextWindow: 1_000_000,
          inputPerM: 2.75,
          inputLongPerM: 4.0,
          cacheReadPerM: 0.2,
          outputPerM: 12.0,
          outputLongPerM: 18.0,
        },
      },
    };
    // Simulate server returning already-overridden pricingTable as defaultPricing
    const serverPricingTable = [
      {
        id: 'gemini-4-neon',
        pattern: 'gemini-4-neon*',
        label: 'Gemini 4 Neon',
        contextWindow: 1_000_000,
        inputPerM: 2.75,
        inputLongPerM: 4.0,
        cacheReadPerM: 0.2,
        outputPerM: 12.0,
        outputLongPerM: 18.0,
        isBuiltIn: true,
        isOverridden: true,
      },
    ];

    const { rerender } = render(
      <SettingsDrawer
        open
        settings={overriddenSettings}
        defaultPricing={serverPricingTable}
        onClose={onClose}
        onSave={onSave}
      />,
    );

    // Edit only dailyBudgetUsd and save -> gemini-4-neon* override MUST survive
    fireEvent.change(screen.getByTestId('settings-daily-budget'), {
      target: { value: '42' },
    });
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.dailyBudgetUsd).toBe(42);
      expect(saved.customPrices['gemini-4-neon*']?.inputPerM).toBe(2.75);
    });

    // Reopen and click Reset -> must revert to immutable default (inputPerM=2.0) and clear customPrices
    onSave.mockClear();
    rerender(
      <SettingsDrawer
        open
        settings={overriddenSettings}
        defaultPricing={serverPricingTable}
        onClose={onClose}
        onSave={onSave}
      />,
    );
    fireEvent.click(screen.getByText('重置默认'));
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.dailyBudgetUsd).toBe(10);
      expect(saved.customPrices).toEqual({});
    });
  });

  it('renders GitHub-style Mon/Wed/Fri weekday labels, non-overlapping month headers (>=34px gap), and slices 4 heatmap modes accurately', () => {
    // 1. Unit-test sliceHeatmapWeeks across all modes & auto thresholds
    const make53WeekCells = (activeWeeksFromEnd: number) => {
      const end = new Date('2026-12-25T12:00:00Z'); // Fri -> dayOfWeekMon = 4
      const totalDays = 52 * 7 + 5; // 369 days
      const start = new Date(end.getTime() - (totalDays - 1) * 86400_000);
      const firstActiveWeek = activeWeeksFromEnd > 0 ? 53 - activeWeeksFromEnd : 999;
      return Array.from({ length: totalDays }, (_, i) => {
        const d = new Date(start.getTime() + i * 86400_000);
        const wi = Math.floor(i / 7);
        const active = wi >= firstActiveWeek && i % 7 === 0;
        return {
          date: d.toISOString().slice(0, 10),
          weekday: d.getUTCDay(),
          dayOfWeekMon: i % 7,
          weekIndex: wi,
          costUsd: active ? 1.25 : 0,
          tokens: active ? 50_000 : 0,
          steps: active ? 5 : 0,
          sessions: active ? 1 : 0,
          level: (active ? 2 : 0) as 0 | 2,
        };
      });
    };

    expect(sliceHeatmapWeeks(make53WeekCells(0), 'auto').visibleWeeks).toBe(8);
    expect(sliceHeatmapWeeks(make53WeekCells(1), 'auto').visibleWeeks).toBe(4);
    expect(sliceHeatmapWeeks(make53WeekCells(2), 'auto').visibleWeeks).toBe(4);
    expect(sliceHeatmapWeeks(make53WeekCells(5), 'auto').visibleWeeks).toBe(8);
    expect(sliceHeatmapWeeks(make53WeekCells(12), 'auto').visibleWeeks).toBe(13);
    expect(sliceHeatmapWeeks(make53WeekCells(53), 'auto').visibleWeeks).toBe(53);

    const fullYear = make53WeekCells(7);
    expect(sliceHeatmapWeeks(fullYear, '3m').visibleWeeks).toBe(13);
    expect(sliceHeatmapWeeks(fullYear, '6m').visibleWeeks).toBe(26);
    expect(sliceHeatmapWeeks(fullYear, '1y').visibleWeeks).toBe(53);

    // 2. Render ActivityHeatmap in '1y' mode -> verify Mon/Wed/Fri axis & >=34px month header gap
    const onRangeChange = vi.fn();
    render(
      <ActivityHeatmap
        cells={fullYear}
        heatmapRange="1y"
        onHeatmapRangeChange={onRangeChange}
        selectedDate={null}
        lang="zh"
        currency="USD"
        usdToCny={7.25}
        onToggleDate={vi.fn()}
      />,
    );

    expect(screen.getByTestId('heatmap-scroll-container')).toHaveAttribute(
      'data-visible-weeks',
      '53',
    );
    expect(screen.getByTestId('heatmap-weekday-0')).toHaveTextContent('一');
    expect(screen.getByTestId('heatmap-weekday-2')).toHaveTextContent('三');
    expect(screen.getByTestId('heatmap-weekday-4')).toHaveTextContent('五');
    expect(screen.queryByTestId('heatmap-weekday-6')).not.toBeInTheDocument();

    const monthNodes = screen.getAllByTestId(/^heatmap-month-label-/);
    expect(monthNodes.length).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < monthNodes.length; i++) {
      const prevX = Number(monthNodes[i - 1].getAttribute('x'));
      const currX = Number(monthNodes[i].getAttribute('x'));
      expect(currX - prevX).toBeGreaterThanOrEqual(34);
    }

    fireEvent.click(screen.getByTestId('heatmap-range-3m'));
    expect(onRangeChange).toHaveBeenCalledWith('3m');
  });

  it('persists defaultRange & heatmapRange in SettingsDrawer, displays remembered hint for last, and resets cleanly', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SettingsDrawer
        open
        settings={{ ...DEFAULT_SETTINGS, defaultRange: 'last', lastViewedRange: '7d', heatmapRange: 'auto' }}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    expect(screen.getByTestId('settings-remembered-hint')).toHaveTextContent('7天');

    fireEvent.change(screen.getByTestId('settings-default-range'), { target: { value: '30d' } });
    expect(screen.queryByTestId('settings-remembered-hint')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('settings-heatmap-range-6m'));
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.defaultRange).toBe('30d');
      expect(saved.heatmapRange).toBe('6m');
    });

    onSave.mockClear();
    fireEvent.click(screen.getByText('重置默认'));
    fireEvent.click(screen.getByTestId('settings-save-btn'));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.defaultRange).toBe('last');
      expect(saved.lastViewedRange).toBe('all');
      expect(saved.heatmapRange).toBe('auto');
    });
  });
});
