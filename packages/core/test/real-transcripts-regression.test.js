import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  CONTEXT_CATEGORIES,
  analyzeTranscript,
  buildContextBrowser,
  getGlobalInsights,
  parseTranscript,
  resolveBrainRoot,
  scanBrainConversations,
  sumCategories,
} from '../src/index.js';

/**
 * Anonymized regression test faithfully reproducing real Antigravity transcript schemas:
 * - gemini-4-neon-xhigh & gemini-4-hydrogen-tiered-high
 * - JSON-stringified tool_calls args
 * - Duplicate Created At / Completed At headers in GENERIC
 * - Billed compaction CHECKPOINT (534K prompt -> 20K post-compaction drop)
 * - ERROR_MESSAGE retries
 */
describe('anonymized real-transcript schema regression', () => {
  it('reproduces exact compaction billing, model switch, and 1:1 category alignment on anonymized real schema', async () => {
    const tmpBrain = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-regression-'));
    const convId = '3c9ae372-0000-4000-8000-000000000099';
    try {
      const logsDir = path.join(tmpBrain, convId, '.system_generated', 'logs');
      await fsp.mkdir(logsDir, { recursive: true });
      const rows = [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-11-26T01:49:50Z',
          content: '<USER_REQUEST>\n# 工作流异步批处理架构评审\n请检查提交与恢复边界。\n</USER_REQUEST>',
        },
        {
          step_index: 1,
          source: 'SYSTEM',
          type: 'ERROR_MESSAGE',
          status: 'DONE',
          created_at: '2026-11-26T01:50:20Z',
          error: 'API error (attempt 1): i/o timeout',
        },
        {
          step_index: 2,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-11-26T01:52:03Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 23426,
          cache_read_tokens: 0,
          output_tokens: 736,
          thinking: 'Reviewing repository structure before answering.',
          tool_calls: [
            { name: 'update_focus', args: { focus: '"Exploring repo"' } },
            { name: 'run_command', args: { CommandLine: '"git status --short"', WaitMsBeforeAsync: '5000', toolSummary: '"Git status"' } },
          ],
        },
        {
          step_index: 3,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-11-26T01:52:12Z',
          content: 'Created At: 2026-11-26T09:52:12+08:00\nCompleted At: 2026-11-26T09:52:13+08:00\nCreated At: 2026-11-26T09:52:12+08:00\nCompleted At: 2026-11-26T09:52:13+08:00\nOK',
        },
        {
          step_index: 4,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-11-26T01:52:13Z',
          content: 'Created At: 2026-11-26T09:52:13+08:00\nCompleted At: 2026-11-26T09:52:16+08:00\nCommand exited with code 0.\n\nCommand output:\nM src/Workflow.java',
        },
        {
          step_index: 5,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-11-26T01:53:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 95070,
          cache_read_tokens: 431015,
          output_tokens: 7540,
          content: '详细评审结论如下。',
        },
        {
          step_index: 6,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-11-26T09:04:50Z',
          content: '<USER_REQUEST>\n请确认 1:N 关系。\n</USER_REQUEST>',
        },
        {
          step_index: 7,
          source: 'SYSTEM',
          type: 'CHECKPOINT',
          status: 'DONE',
          created_at: '2026-11-26T09:05:06Z',
          input_tokens: 8456,
          cache_read_tokens: 526086,
          output_tokens: 4177,
          content: '# Resuming from a compaction\n\nProgress summary of prior architecture review.',
        },
        {
          step_index: 8,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-11-26T09:06:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 20410,
          cache_read_tokens: 0,
          output_tokens: 268,
          tool_calls: [{ name: 'read_file', args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\workflow-app\\\\Workflow.java"' } }],
        },
      ];
      const payload = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
      await fsp.writeFile(path.join(logsDir, 'transcript.jsonl'), payload, 'utf8');

      const parsed = await parseTranscript(tmpBrain, convId);
      const analysis = analyzeTranscript(parsed);

      assert.equal(analysis.stepCount, 4); // steps 2, 5, 7 (compaction), 8
      assert.equal(analysis.timeline.steps[2].kind, 'compaction');
      assert.equal(analysis.timeline.steps[2].model, 'gemini-4-neon-xhigh');
      assert.equal(analysis.timeline.steps[2].promptTokens, 534542);
      assert.equal(analysis.timeline.steps[2].isLongContext, true);
      assert.equal(analysis.timeline.steps[3].promptTokens, 20410);
      assert.equal(analysis.timeline.steps[3].deltaTokens, 20410 - 534542);
      assert.equal(analysis.commandActivity.commands[0].exitCode, 0);
      assert.equal(analysis.commandActivity.commands[0].durationMs, 3000);

      const activeBrowser = buildContextBrowser(analysis, { scope: 'active' });
      assert.equal(activeBrowser.totalTokens, 20410);
      assert.equal(sumCategories(activeBrowser.categories), 20410);
      assert.equal(activeBrowser.items.reduce((a, i) => a + i.tokens, 0), 20410);
    } finally {
      await fsp.rm(tmpBrain, { recursive: true, force: true });
    }
  });
});

describe('read-only live smoke test on local Antigravity brain (if present)', () => {
  const realBrain = resolveBrainRoot();
  const hasRealBrain = fs.existsSync(realBrain);

  it('analyzes every local Antigravity transcript cleanly with zero errors and exact category totals', { skip: !hasRealBrain }, async () => {
    const tmpPluginData = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-real-smoke-'));
    try {
      const diskConvs = await scanBrainConversations(realBrain);
      assert.ok(diskConvs.length > 0, 'Expected at least 1 local Antigravity transcript');

      for (const c of diskConvs) {
        const parsed = await parseTranscript(realBrain, c.conversationId, { scanFull: true });
        assert.ok(parsed, `Failed to parse ${c.conversationId}`);
        const analysis = analyzeTranscript(parsed);

        // Exact 7-category sum invariant for every billed step
        for (const st of analysis.timeline.steps) {
          assert.deepEqual(Object.keys(st.categories), [...CONTEXT_CATEGORIES]);
          assert.equal(
            sumCategories(st.categories),
            st.promptTokens,
            `Category sum mismatch on ${c.conversationId} step ${st.stepIndex}`,
          );
          assert.ok(Number.isFinite(st.costUsd) && st.costUsd >= 0);
        }

        // Active browser 1:1 reconciliation invariant + clean metadata-stripped labels/previews
        const browser = buildContextBrowser(analysis, { scope: 'active' });
        assert.equal(browser.totalTokens, analysis.activeContext.promptTokens);
        assert.equal(
          browser.items.reduce((a, i) => a + i.tokens, 0),
          analysis.activeContext.promptTokens,
        );
        assert.ok(!analysis.firstUserTitle.includes('<ADDITIONAL_METADATA'));
        for (const t of analysis.timeline.turns) {
          assert.ok(!t.label.includes('<ADDITIONAL_METADATA'), `Leaked ADDITIONAL_METADATA in ${c.conversationId} turn ${t.turnIndex}: ${t.label}`);
          assert.ok(!t.label.includes('<USER_SETTINGS_CHANGE'), `Leaked USER_SETTINGS_CHANGE in ${c.conversationId} turn ${t.turnIndex}: ${t.label}`);
        }
        for (const item of browser.items) {
          assert.ok(!item.preview.includes('<ADDITIONAL_METADATA'), `Leaked ADDITIONAL_METADATA in ${c.conversationId} step ${item.stepIndex}`);
        }
      }

      // Full cross-session insights into isolated temp pluginDataDir (never touching user's real plugin_data)
      const insights = await getGlobalInsights({
        brainRoot: realBrain,
        pluginDataDir: tmpPluginData,
        disableLs: true,
      });
      assert.equal(insights.kpis.totalConversations, diskConvs.length);
      const rollupSum = insights.sessions.reduce((a, s) => a + s.rollup.costUsd, 0);
      assert.ok(Math.abs(rollupSum - insights.kpis.totalCostUsd) < 1e-6);
      assert.ok(
        insights.heatmap.totalWeeks === 53 &&
          insights.heatmap.days.length >= 365 &&
          insights.heatmap.days.length <= 371 &&
          insights.heatmap.days[0].dayOfWeekMon === 0,
      );
      // Zero leaked swarm workers or subagents at top level!
      for (const rootCard of insights.sessions) {
        assert.equal(rootCard.isSubagent, false, `Subagent leaked to top level: ${rootCard.conversationId}`);
        assert.ok(
          !rootCard.swarmRole || rootCard.swarmRole === 'coordinator',
          `Swarm worker leaked to top level: ${rootCard.swarmRole} (${rootCard.conversationId})`,
        );
      }
    } finally {
      await fsp.rm(tmpPluginData, { recursive: true, force: true });
    }
  });
});
