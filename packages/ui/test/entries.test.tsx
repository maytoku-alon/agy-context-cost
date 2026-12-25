import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_INSIGHTS, DEMO_SESSION } from '../src/demoData';
import { GlobalInsightsApp } from '../src/entries/global-insights';
import { SidecarApp, SidecarErrorBoundary } from '../src/entries/sidecar';
import { detectThemeFromColor, installSidecarThemeSync } from '../src/hostTheme';

describe('Entry apps end-to-end interactions', () => {
  const originalSearch = window.location.search;

  beforeEach(() => {
    window.history.replaceState({}, '', '/?preview=demo');
  });

  afterEach(() => {
    window.history.replaceState({}, '', originalSearch || '/');
  });

  it('SidecarApp toggles currency ($/¥), language (中/EN), tabs, and jumps timeline click to Tab 2 step snapshot', () => {
    render(<SidecarApp />);

    expect(screen.getByTestId('sidecar-root')).toBeInTheDocument();
    expect(screen.getByTestId('session-cost-val')).toHaveTextContent('$0.713');

    // Toggle currency to CNY
    fireEvent.click(screen.getByTestId('currency-toggle'));
    expect(screen.getByTestId('session-cost-val')).toHaveTextContent('¥5.171');

    // Toggle language to EN
    fireEvent.click(screen.getByTestId('language-toggle'));
    expect(screen.getByTestId('tab-context')).toHaveTextContent('Context & Timeline');

    // Click compaction bar #12 on timeline -> jumps to Tab 2 in Step Snapshot mode
    fireEvent.click(screen.getByTestId('timeline-bar-3'));
    expect(screen.getByTestId('panel-browser')).toBeInTheDocument();
    expect(screen.getByTestId('scope-step')).toHaveTextContent('#12');

    // Switch to Tab 3 (Cost & Fleet)
    fireEvent.click(screen.getByTestId('tab-cost'));
    expect(screen.getByTestId('budget-card')).toBeInTheDocument();
    expect(screen.getByTestId('fleet-tree-card')).toBeInTheDocument();
  });

  it('GlobalInsightsApp cross-filters by heatmap date, opens session detail drawer, and toggles currency/language', async () => {
    render(<GlobalInsightsApp />);

    expect(screen.getByTestId('insights-root')).toBeInTheDocument();
    expect(screen.getByTestId('range-all')).toHaveClass('active');
    expect(screen.getByTestId('kpi-total-cost')).toHaveTextContent('$14.82');

    // Toggle currency
    fireEvent.click(screen.getByTestId('insights-currency-toggle'));
    expect(screen.getByTestId('kpi-total-cost')).toHaveTextContent('¥107.45');

    // Click a date cell on heatmap -> activates date filter banner
    fireEvent.click(screen.getByTestId('heatmap-cell-2026-12-25'));
    await waitFor(() => {
      expect(screen.getByTestId('date-filter-banner')).toHaveTextContent('2026-12-25');
    });

    // Clear date filter
    fireEvent.click(screen.getByTestId('clear-date-filter-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('date-filter-banner')).not.toBeInTheDocument();
    });

    // Expand inline Fleet member list -> click child worker -> opens detail drawer focused on child with back-to-root button
    fireEvent.click(screen.getByTestId(`fleet-expand-toggle-${DEMO_SESSION.conversationId}`));
    fireEvent.click(screen.getByTestId('inline-fleet-row-worker-ui-eng'));
    await waitFor(() => {
      expect(screen.getByTestId('session-detail-drawer')).toBeInTheDocument();
      expect(screen.getByTestId('drawer-member-banner')).toBeInTheDocument();
      expect(screen.getByTestId('drawer-fleet-strip')).toBeInTheDocument();
    });

    // Click back to root inside drawer -> switches back to Root session cleanly
    fireEvent.click(screen.getByTestId('drawer-back-to-root'));
    await waitFor(() => {
      expect(screen.queryByTestId('drawer-member-banner')).not.toBeInTheDocument();
    });
  });

  it('syncs sidecar data-theme dynamically on theme-change postMessage and initial --background luminance', () => {
    expect(detectThemeFromColor('#18181b')).toBe('dark');
    expect(detectThemeFromColor('#ffffff')).toBe('light');
    expect(detectThemeFromColor('rgb(20, 22, 26)')).toBe('dark');
    expect(detectThemeFromColor('rgb(245, 246, 248)')).toBe('light');

    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.setProperty('--background', '#1e1e1e');
    const cleanup = installSidecarThemeSync(null);
    expect(document.documentElement.dataset.theme).toBe('dark');

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'theme-change',
          payload: { cssVariables: { '--background': '#ffffff', '--foreground': '#111111' } },
        },
      }),
    );
    expect(document.documentElement.dataset.theme).toBe('light');

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'theme-change',
          payload: { cssVariables: { '--background': '#18181b', '--foreground': '#fafafa' } },
        },
      }),
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    cleanup();
    document.documentElement.style.removeProperty('--background');
    document.documentElement.style.removeProperty('--foreground');
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders readable diagnostic card inside SidecarErrorBoundary instead of blank screen on render crash', () => {
    const Boom: React.FC = () => {
      throw new Error('simulated crash');
    };
    const origError = console.error;
    console.error = () => {};
    try {
      render(
        <SidecarErrorBoundary>
          <Boom />
        </SidecarErrorBoundary>,
      );
      expect(screen.getByTestId('sidecar-error-boundary')).toBeInTheDocument();
      expect(screen.getByText('simulated crash')).toBeInTheDocument();
    } finally {
      console.error = origError;
    }
  });

  it('shows recent historical sessions quick-pick on HTTP 404 and allows pinning & returning to active session', async () => {
    window.history.replaceState({}, '', '/?conversationId=00000000-0000-0000-0000-000000000000');
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/settings')) {
        return new Response(JSON.stringify({ settings: DEMO_SESSION.settings }), { status: 200 });
      }
      if (url.startsWith('/api/insights')) {
        return new Response(JSON.stringify(DEMO_INSIGHTS), { status: 200 });
      }
      if (url.startsWith('/api/session')) {
        if (url.includes(DEMO_SESSION.conversationId)) {
          return new Response(JSON.stringify(DEMO_SESSION), { status: 200 });
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      }
      return new Response('{}', { status: 200 });
    });
    const origFetch = window.fetch;
    window.fetch = mockFetch as unknown as typeof fetch;

    try {
      render(<SidecarApp />);

      // Empty state should show recent historical sessions quick-pick
      await waitFor(() => {
        expect(screen.getByTestId('empty-session-state')).toBeInTheDocument();
        expect(screen.getByTestId('recent-sessions-list')).toBeInTheDocument();
      });

      // Clicking a historical session pins & loads it with the return-to-active banner
      fireEvent.click(screen.getByTestId(`recent-session-${DEMO_SESSION.conversationId}`));
      await waitFor(() => {
        expect(screen.getByTestId('pinned-session-banner')).toBeInTheDocument();
        expect(screen.getByTestId('session-summary-card')).toBeInTheDocument();
        expect(screen.getByTestId('sidecar-session-switcher')).toHaveValue(
          DEMO_SESSION.conversationId,
        );
      });

      // Clicking "返回跟随当前会话" unpins back to following active conversation
      fireEvent.click(screen.getByTestId('unpin-session-btn'));
      await waitFor(() => {
        expect(screen.queryByTestId('pinned-session-banner')).not.toBeInTheDocument();
        expect(screen.getByTestId('empty-session-state')).toBeInTheDocument();
      });
    } finally {
      window.fetch = origFetch;
    }
  });

  it('GlobalInsightsApp loads server-resolved range without flicker, silently persists range & heatmapRange, and adapts layout', async () => {
    window.history.replaceState({}, '', '/insights.html?preview=1');
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true, writable: true });

    const insightCalls: string[] = [];
    const settingsPatches: Array<Record<string, unknown>> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/settings') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            settings: {
              ...DEMO_INSIGHTS.settings,
              defaultRange: 'last',
              lastViewedRange: '7d',
              heatmapRange: 'auto',
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/settings') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        settingsPatches.push(body);
        return new Response(
          JSON.stringify({ settings: { ...DEMO_INSIGHTS.settings, ...body } }),
          { status: 200 },
        );
      }
      if (url.startsWith('/api/insights')) {
        insightCalls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const effective = parsed.searchParams.get('range') || '7d';
        return new Response(
          JSON.stringify({
            ...DEMO_INSIGHTS,
            range: effective,
            heatmap: {
              ...DEMO_INSIGHTS.heatmapMeta,
              days: DEMO_INSIGHTS.heatmap,
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    const origFetch = window.fetch;
    window.fetch = mockFetch as unknown as typeof fetch;

    try {
      render(<GlobalInsightsApp />);

      // Initial call omits ?range= and adopts server-resolved '7d'
      await waitFor(() => {
        expect(screen.getByTestId('range-7d')).toHaveClass('active');
        expect(screen.getByTestId('trend-heatmap-row')).toHaveAttribute(
          'data-layout',
          'side-by-side',
        );
      });
      expect(insightCalls[0]).toBe('/api/insights');

      // Clicking 30d calls /api/insights?range=30d and silently persists lastViewedRange: '30d'
      fireEvent.click(screen.getByTestId('range-30d'));
      await waitFor(() => {
        expect(screen.getByTestId('range-30d')).toHaveClass('active');
        expect(settingsPatches.some((p) => p.lastViewedRange === '30d')).toBe(true);
      });
      const countAfterRangeClick = insightCalls.length;

      // Clicking heatmap '1y' slices 53 weeks instantaneously (0ms, NO insights refetch!), expands to full-width, and persists heatmapRange
      fireEvent.click(screen.getByTestId('heatmap-range-1y'));
      await waitFor(() => {
        expect(screen.getByTestId('heatmap-scroll-container')).toHaveAttribute(
          'data-visible-weeks',
          '53',
        );
        expect(screen.getByTestId('trend-heatmap-row')).toHaveAttribute(
          'data-layout',
          'full-width',
        );
        expect(settingsPatches.some((p) => p.heatmapRange === '1y')).toBe(true);
      });
      expect(insightCalls.length).toBe(countAfterRangeClick);
    } finally {
      window.fetch = origFetch;
    }
  });
});
