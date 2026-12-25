import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizeGlobalInsights,
  normalizePricingTable,
  normalizeSessionAnalysis,
  normalizeStepContent,
  resolveEffectiveRange,
} from '../src/adapters';
import { CATEGORY_ORDER } from '../src/constants';

describe('CONTRACT.md reconciliation (packages/core exact shapes)', () => {
  it('maps core getSessionDetail response cleanly with 1:1 category alignment', () => {
    const coreSessionPayload = {
      unchanged: false,
      etag: 'etag-abc',
      generatedAt: '2026-12-25T15:00:00Z',
      analyzerVersion: 1,
      conversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
      title: 'Real Contract Session',
      projectId: 'proj-1',
      projectName: 'Projects/agy-context-meter',
      runState: 'RUN_STATE_RUNNING',
      archived: false,
      parentConversationId: null,
      rootConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
      isSubagent: false,
      swarmRole: 'coordinator',
      currency: 'USD',
      usdToCny: 7.25,
      language: 'zh',
      primaryModel: 'gemini-4-neon-xhigh',
      primaryModelLabel: 'Gemini 4 Neon',
      modelsUsed: ['gemini-4-neon-xhigh'],
      turnCount: 2,
      stepCount: 3,
      compactionCount: 1,
      activeContext: {
        promptTokens: 100_000,
        contextWindow: 1_000_000,
        occupancyPercent: 10,
        categories: {
          baseline: 15_000,
          user: 5_000,
          thinking: 20_000,
          assistant: 10_000,
          toolCalls: 10_000,
          toolResults: 35_000,
          system: 5_000,
        },
        latestStepIndex: 12,
        segmentIndex: 1,
        compactionCount: 1,
        isAlignedEstimate: true,
      },
      timeline: {
        steps: [
          {
            index: 0,
            stepIndex: 12,
            turnIndex: 2,
            timestamp: '2026-12-25T14:55:00Z',
            kind: 'compaction',
            model: 'gemini-4-neon-xhigh',
            promptTokens: 100_000,
            inputTokens: 20_000,
            cacheReadTokens: 80_000,
            outputTokens: 2_500,
            deltaTokens: -120_000,
            categories: {
              baseline: 15_000,
              user: 5_000,
              thinking: 20_000,
              assistant: 10_000,
              toolCalls: 10_000,
              toolResults: 35_000,
              system: 5_000,
            },
            costUsd: 0.086,
            cacheSavingsUsd: 0.144,
            isLongContext: false,
            segmentIndex: 1,
            events: {
              compaction: true,
              postCompaction: false,
              error: false,
              modelSwitch: false,
              subagent: true,
            },
          },
        ],
        turns: [
          {
            turnIndex: 2,
            label: 'Turn 2',
            startStepIndex: 10,
            endStepIndex: 12,
            timestamp: '2026-12-25T14:55:00Z',
            stepCount: 2,
            models: ['gemini-4-neon-xhigh'],
            promptTokens: 100_000,
            peakPromptTokens: 220_000,
            deltaTokens: -120_000,
            categories: {
              baseline: 15_000,
              user: 5_000,
              thinking: 20_000,
              assistant: 10_000,
              toolCalls: 10_000,
              toolResults: 35_000,
              system: 5_000,
            },
            totalInputTokens: 20_000,
            totalCacheReadTokens: 80_000,
            totalOutputTokens: 2_500,
            costUsd: 0.086,
            cacheSavingsUsd: 0.144,
            events: {
              compaction: true,
              postCompaction: false,
              error: false,
              modelSwitch: false,
              subagent: false,
            },
          },
        ],
      },
      timing: {
        modelMs: 12_000,
        toolMs: 4_000,
        totalActiveMs: 16_000,
        avgModelStepMs: 4_000,
        avgToolCallMs: 800,
        toolCallCount: 5,
      },
      fileActivity: {
        totalReads: 3,
        totalWrites: 1,
        totalEdits: 2,
        uniqueFiles: 1,
        files: [
          {
            path: 'c:/Projects/app.ts',
            basename: 'app.ts',
            readCount: 3,
            writeCount: 1,
            editCount: 2,
            totalOps: 6,
            lastStepIndex: 11,
            lastTimestamp: '2026-12-25T14:54:00Z',
          },
        ],
      },
      commandActivity: {
        total: 1,
        succeeded: 1,
        failed: 0,
        running: 0,
        totalDurationMs: 1200,
        commands: [
          {
            stepIndex: 11,
            callStepIndex: 10,
            command: 'pnpm test',
            summary: 'Run tests',
            exitCode: 0,
            durationMs: 1200,
            status: 'success',
            timestamp: '2026-12-25T14:54:00Z',
          },
        ],
      },
      cost: {
        totalUsd: 0.42,
        totalCny: 3.045,
        inputUsd: 0.1,
        cacheReadUsd: 0.08,
        outputUsd: 0.24,
        cacheSavingsUsd: 0.72,
        tokens: {
          input: 50_000,
          cacheRead: 400_000,
          output: 20_000,
          total: 470_000,
          cacheHitRate: 0.8888,
        },
        byModel: [
          {
            model: 'gemini-4-neon-xhigh',
            label: 'Gemini 4 Neon',
            steps: 3,
            inputTokens: 50_000,
            cacheReadTokens: 400_000,
            outputTokens: 20_000,
            totalTokens: 470_000,
            costUsd: 0.42,
            cacheSavingsUsd: 0.72,
          },
        ],
        byTurn: [
          {
            turnIndex: 2,
            label: 'Turn 2',
            stepCount: 1,
            models: ['gemini-4-neon-xhigh'],
            inputTokens: 20_000,
            cacheReadTokens: 80_000,
            outputTokens: 2_500,
            totalTokens: 102_500,
            costUsd: 0.086,
            cacheSavingsUsd: 0.144,
            hasCompaction: true,
            steps: [
              {
                stepIndex: 12,
                kind: 'compaction',
                model: 'gemini-4-neon-xhigh',
                promptTokens: 225_000,
                inputTokens: 20_000,
                cacheReadTokens: 80_000,
                outputTokens: 2_500,
                isLongContext: true,
                costUsd: 0.086,
                cacheSavingsUsd: 0.144,
              },
            ],
          },
        ],
      },
      browser: {
        scope: 'active',
        stepIndex: null,
        totalTokens: 100_000,
        categories: {
          baseline: 15_000,
          user: 5_000,
          thinking: 20_000,
          assistant: 10_000,
          toolCalls: 10_000,
          toolResults: 35_000,
          system: 5_000,
        },
        items: [
          {
            id: 'item-1',
            stepIndex: 12,
            category: 'system',
            type: 'CHECKPOINT',
            toolName: null,
            label: 'Compaction Summary',
            preview: '# Resuming from a compaction',
            tokens: 5_000,
            rawTokens: 4_800,
            percent: 5,
            compacted: false,
            isSynthetic: false,
            hasFullContent: true,
          },
        ],
        availableSteps: [
          {
            stepIndex: 12,
            turnIndex: 2,
            kind: 'compaction',
            model: 'gemini-4-neon-xhigh',
            promptTokens: 100_000,
            isCompaction: true,
          },
        ],
      },
      budget: {
        todayDate: '2026-12-25',
        currentMonth: '2026-12',
        daily: { spentUsd: 3.5, budgetUsd: 10, percent: 35, isWarning: false, isOverBudget: false },
        monthly: { spentUsd: 45, budgetUsd: 100, percent: 45, isWarning: false, isOverBudget: false },
      },
      fleet: {
        currentConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
        rootConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
        agentCount: 2,
        subagentCount: 1,
        root: {
          conversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
          rootConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
          parentConversationId: null,
          isSubagent: false,
          depth: 0,
          title: 'Root Conv',
          swarmRole: 'coordinator',
          primaryModel: 'gemini-4-neon-xhigh',
          own: { costUsd: 0.42, totalTokens: 470_000, turns: 2, steps: 3 },
          rollup: { costUsd: 0.92, totalTokens: 970_000, turns: 4, steps: 8, subagentCount: 1 },
          children: [
            {
              conversationId: 'sub-1',
              rootConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
              parentConversationId: '9fd7a5f9-578d-467f-b73c-6f2a5cf0cdb0',
              isSubagent: true,
              depth: 1,
              title: 'UI Worker',
              swarmRole: 'ui-eng',
              primaryModel: 'gemini-4-hydrogen-high',
              own: { costUsd: 0.5, totalTokens: 500_000, turns: 2, steps: 5 },
              rollup: { costUsd: 0.5, totalTokens: 500_000, turns: 2, steps: 5, subagentCount: 0 },
              children: [],
            },
          ],
        },
      },
    };

    const s = normalizeSessionAnalysis(coreSessionPayload);
    expect(s.model).toBe('gemini-4-neon-xhigh');
    expect(s.occupancy.usedTokens).toBe(100_000);
    expect(s.occupancy.maxTokens).toBe(1_000_000);
    expect(
      CATEGORY_ORDER.reduce((sum, k) => sum + s.occupancy.breakdown[k], 0),
    ).toBe(100_000);
    expect(s.cost.totalCostUsd).toBe(0.42);
    expect(s.cost.uncachedInputTokens).toBe(50_000);
    expect(s.cost.cacheReadTokens).toBe(400_000);
    expect(s.timeline.steps[0].flags.compaction).toBe(true);
    expect(s.timeline.turns[0].stepIndex).toBe(12);
    expect(s.browser.entries[0].kind).toBe('CHECKPOINT');
    expect(s.browser.entries[0].snippet).toContain('compaction');
    expect(s.browser.availableSteps).toEqual([12]);
    expect(s.fileActivity[0].reads).toBe(3);
    expect(s.commandActivity[0].status).toBe('ok');
    expect(s.turnCosts[0].steps[0].isCompaction).toBe(true);
    expect(s.turnCosts[0].steps[0].tierOver200k).toBe(true);
    expect(s.budget.todayUsd).toBe(3.5);
    expect(s.budget.monthUsd).toBe(45);
    expect(s.fleet?.rollupCostUsd).toBe(0.92);
    expect(s.fleet?.children[0].role).toBe('ui-eng');
  });

  it('maps core getStepContent and getGlobalInsights shapes cleanly', () => {
    const step = normalizeStepContent({
      conversationId: 'abc',
      stepIndex: 12,
      type: 'PLANNER_RESPONSE',
      createdAt: '2026-12-25T15:00:00Z',
      model: 'gemini-4-neon-xhigh',
      content: 'Done.',
      thinking: 'Thinking text',
      toolCalls: [{ name: 'read_file', args: { Path: '/a.ts' } }],
      truncated: false,
      totalBytes: 256,
    });
    expect(step.kind).toBe('PLANNER_RESPONSE');
    expect(step.byteLength).toBe(256);
    expect(step.parsed?.thinking).toBe('Thinking text');
    expect(step.parsed?.toolCalls?.[0].name).toBe('read_file');

    const insights = normalizeGlobalInsights({
      generatedAt: '2026-12-25T15:00:00Z',
      range: '7d',
      date: '2026-12-25',
      currency: 'USD',
      usdToCny: 7.25,
      language: 'zh',
      kpis: {
        totalCostUsd: 12.34,
        totalCacheSavingsUsd: 18.9,
        totalTokens: 9_000_000,
        inputTokens: 1_000_000,
        cacheReadTokens: 7_500_000,
        outputTokens: 500_000,
        avgCacheHitRate: 0.88,
        activeSessions: 4,
        totalConversations: 9,
        totalTurns: 30,
        totalSteps: 140,
        totalToolCalls: 95,
        totalCommands: 22,
      },
      budget: {
        daily: { spentUsd: 3.1, budgetUsd: 10, percent: 31 },
        monthly: { spentUsd: 40, budgetUsd: 100, percent: 40 },
      },
      dailyTrends: [
        { date: '2026-12-25', costUsd: 3.1, totalTokens: 2_000_000, inputTokens: 200_000, cacheReadTokens: 1_700_000, outputTokens: 100_000, steps: 40, sessions: 2 },
      ],
      heatmap: {
        startDate: '2025-12-22',
        endDate: '2026-12-25',
        totalWeeks: 53,
        firstActiveDate: '2026-12-25',
        activeDays: 1,
        activeSpanWeeks: 1,
        days: [
          {
            date: '2026-12-25',
            weekday: 5,
            dayOfWeekMon: 4,
            weekIndex: 52,
            costUsd: 3.1,
            totalTokens: 2_000_000,
            steps: 40,
            sessions: 2,
            level: 3,
          },
        ],
      },
      modelRanking: [
        { model: 'gemini-4-neon-xhigh', costUsd: 10, cacheSavingsUsd: 15, totalTokens: 7_000_000, inputTokens: 800_000, cacheReadTokens: 5_800_000, outputTokens: 400_000, steps: 100, sharePercent: 81 },
      ],
      composition: {
        totalTokens: 100,
        categories: { baseline: 10, user: 10, thinking: 20, assistant: 10, toolCalls: 10, toolResults: 30, system: 10 },
      },
      topTools: [{ name: 'read_file', count: 50, totalMs: 2000, avgMs: 40 }],
      commandSummary: { total: 22, succeeded: 20, failed: 2, running: 0, totalDurationMs: 15_000 },
      projects: [{ projectId: 'p1', projectName: 'Projects/agy-context-meter', costUsd: 12.34, totalTokens: 9_000_000 }],
      sessions: [
        {
          conversationId: 'root-1',
          rootConversationId: 'root-1',
          title: 'Root Fleet Card',
          projectId: 'p1',
          projectName: 'Projects/agy-context-meter',
          primaryModel: 'gemini-4-neon-xhigh',
          latestUpdatedAt: '2026-12-25T15:00:00Z',
          activeContext: {
            promptTokens: 120_000,
            contextWindow: 1_000_000,
            occupancyPercent: 12,
            categories: { baseline: 15_000, user: 5_000, thinking: 20_000, assistant: 15_000, toolCalls: 15_000, toolResults: 45_000, system: 5_000 },
          },
          rollup: {
            costUsd: 5.5,
            cacheSavingsUsd: 8.2,
            totalTokens: 4_000_000,
            cacheHitRate: 0.87,
            turns: 6,
            steps: 34,
            subagentCount: 3,
          },
          children: [],
        },
      ],
    });

    expect(insights.selectedDate).toBe('2026-12-25');
    expect(insights.kpis.cacheSavingsUsd).toBe(18.9);
    expect(insights.dailyTrend[0].tokens).toBe(2_000_000);
    expect(insights.heatmap[0].tokens).toBe(2_000_000);
    expect(insights.heatmap[0].dayOfWeekMon).toBe(4);
    expect(insights.heatmap[0].weekIndex).toBe(52);
    expect(insights.heatmapMeta?.totalWeeks).toBe(53);
    expect(insights.heatmapMeta?.firstActiveDate).toBe('2026-12-25');
    expect(insights.heatmapMeta?.activeSpanWeeks).toBe(1);
    expect(resolveEffectiveRange({ defaultRange: 'last', lastViewedRange: '7d' })).toBe('7d');
    expect(resolveEffectiveRange({ defaultRange: '30d', lastViewedRange: '7d' })).toBe('30d');
    expect(resolveEffectiveRange({ defaultRange: '30d', lastViewedRange: '7d' }, 'today')).toBe(
      'today',
    );
    expect(insights.topTools[0].sharePercent).toBe(100);
    expect(insights.commandSummary?.succeeded).toBe(20);
    expect(insights.sessions[0].subagentCount).toBe(3);
    expect(insights.sessions[0].totalCostUsd).toBe(5.5);

    const table = normalizePricingTable([
      { pattern: 'gemini-4-neon*', inputPerM: 2, inputLongPerM: 4, cacheReadPerM: 0.2, outputPerM: 12, outputLongPerM: 18 },
    ]);
    expect(table?.[0].inputLongPerM).toBe(4);
    expect(table?.[0].outputLongPerM).toBe(18);
  });

  it('produces strict CSP-compliant build outputs with zero external CDN URLs and < 2 MiB singlefile HTML', () => {
    const uiDir = path.resolve(__dirname, '..');
    const singleFileHtml = path.join(uiDir, 'dist', 'mcpapp', 'insights.html');
    const sidecarHtml = path.join(uiDir, 'dist', 'sidecar', 'index.html');

    if (fs.existsSync(singleFileHtml)) {
      const stat = fs.statSync(singleFileHtml);
      expect(stat.size).toBeGreaterThan(10_000);
      expect(stat.size).toBeLessThan(2 * 1024 * 1024);
      const html = fs.readFileSync(singleFileHtml, 'utf8');
      expect(html).toContain('data:image/svg+xml');
      expect(html).not.toMatch(/<script[^>]+src=["']https?:\/\//i);
      expect(html).not.toMatch(/<link[^>]+href=["']https?:\/\//i);
      expect(html).not.toMatch(/@import\s+url\(["']?https?:\/\//i);
      expect(html).not.toMatch(/fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i);
    }

    if (fs.existsSync(sidecarHtml)) {
      const sidecarDir = path.dirname(sidecarHtml);
      const entries = fs.readdirSync(sidecarDir).sort();
      expect(entries).toEqual(['app.js', 'index.html', 'styles.css']);

      const html = fs.readFileSync(sidecarHtml, 'utf8');
      expect(html).toContain('<script src="/preload.js"></script>');
      expect(html).toContain('<link rel="stylesheet" href="/styles.css" />');
      expect(html).toContain('<script defer src="/app.js"></script>');
      expect(html).toContain('data:image/svg+xml');
      expect(html).not.toMatch(/type=["']module["']/i);
      expect(html).not.toMatch(/\bcrossorigin\b/i);
      expect(html).not.toContain('./assets/');
      expect(html).not.toMatch(/<script[^>]+src=["']https?:\/\//i);
      expect(html).not.toMatch(/<link[^>]+href=["']https?:\/\//i);
      expect(html).not.toMatch(/fonts\.googleapis\.com/i);

      // Verify dist/sidecar/app.js is valid classic non-module IIFE JS (no ES import/export)
      const appJs = fs.readFileSync(path.join(sidecarDir, 'app.js'), 'utf8');
      expect(appJs.length).toBeGreaterThan(10_000);
      expect(() => new Function(appJs)).not.toThrow();
    }
  });
});
