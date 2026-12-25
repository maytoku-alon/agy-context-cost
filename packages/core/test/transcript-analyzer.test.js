import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  CONTEXT_CATEGORIES,
  analyzeTranscript,
  buildContextBrowser,
  parseTranscript,
  readStepFullContent,
  sumCategories,
} from '../src/index.js';

const CONV_ID = '00000000-0000-4000-8000-000000000001';

async function writeFixtureTranscript(brainRoot, convId, compactRows, fullRows = null) {
  const logsDir = path.join(brainRoot, convId, '.system_generated', 'logs');
  await fsp.mkdir(logsDir, { recursive: true });
  const toJsonl = (rows) =>
    rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
  await fsp.writeFile(path.join(logsDir, 'transcript.jsonl'), toJsonl(compactRows), 'utf8');
  if (fullRows) {
    await fsp.writeFile(path.join(logsDir, 'transcript_full.jsonl'), toJsonl(fullRows), 'utf8');
  }
}

describe('transcript parser & analyzer', () => {
  it('stream-measures untruncated transcript_full.jsonl, aligns 7 categories 1:1, bills compaction CHECKPOINT, and supports 3 Browser modes', async () => {
    const tmpBrain = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-analyzer-'));
    try {
      const longFileContent = 'export const data = "' + 'A'.repeat(24_000) + '";\n';
      const compactRows = [
        {
          step_index: 0,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-25T01:00:00Z',
          content: '<USER_REQUEST>\n请帮我分析核心架构并运行测试\n</USER_REQUEST>',
        },
        {
          step_index: 1,
          type: 'ERROR_MESSAGE',
          status: 'DONE',
          created_at: '2026-12-25T01:00:05Z',
          error: 'API error (attempt 1): timeout',
        },
        {
          step_index: 2,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-25T01:00:15Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 20_000,
          cache_read_tokens: 0,
          output_tokens: 450,
          thinking: 'Let me read the core file and run unit tests in parallel.',
          tool_calls: [
            {
              name: 'read_file',
              args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\demo-app\\\\src\\\\index.js"' },
            },
            {
              name: 'run_command',
              args: {
                CommandLine: '"node --test src/*.test.js"',
                toolSummary: '"Run unit tests"',
              },
            },
          ],
        },
        {
          step_index: 3,
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-25T01:00:16Z',
          content:
            'Created At: 2026-12-25T09:00:15+08:00\nCompleted At: 2026-12-25T09:00:17+08:00\n' +
            longFileContent.slice(0, 300) +
            '...[truncated]',
          truncated_fields: ['content'],
        },
        {
          step_index: 4,
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-25T01:00:18Z',
          exit_code: 0,
          content:
            'Created At: 2026-12-25T09:00:16+08:00\nCompleted At: 2026-12-25T09:00:20+08:00\nCommand exited with code 0.\nAll 5 tests passed.',
        },
        {
          step_index: 5,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-25T01:00:25Z',
          model: 'gemini-4-hydrogen-high',
          input_tokens: 10_000,
          cache_read_tokens: 210_000, // prompt = 220,000 (>200K long context!)
          output_tokens: 900,
          thinking: 'Tests passed, let me edit a file and reply.',
          content: '测试全部通过，正在更新配置。',
          tool_calls: [
            {
              name: 'edit_file',
              args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\demo-app\\\\src\\\\index.js"' },
            },
          ],
        },
        {
          step_index: 6,
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-25T01:00:26Z',
          content: 'Created At: 2026-12-25T09:00:25+08:00\nCompleted At: 2026-12-25T09:00:26+08:00\nMade 1 replacement.',
        },
        {
          step_index: 7,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-25T01:01:00Z',
          content: '<USER_REQUEST>\n继续完善文档并压缩上下文\n</USER_REQUEST>',
        },
        // Billed compaction CHECKPOINT (no model field -> MUST inherit gemini-4-hydrogen-high from step 5!)
        {
          step_index: 8,
          type: 'CHECKPOINT',
          status: 'DONE',
          created_at: '2026-12-25T01:01:10Z',
          input_tokens: 5_000,
          cache_read_tokens: 225_000, // prompt = 230,000
          output_tokens: 2_000,
          content: '# Resuming from a compaction\nSummary of prior progress...',
        },
        // Post-compaction PLANNER_RESPONSE (sharp negative delta!)
        {
          step_index: 9,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-25T01:01:20Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 22_000,
          cache_read_tokens: 0,
          output_tokens: 600,
          thinking: 'Resuming after compaction.',
          content: '文档已更新完成。',
        },
        // Malformed final truncated line (simulating active concurrent write!)
        '{"step_index": 10, "type": "PLANNER_RESPON',
      ];

      // Full transcript has the FULL 24KB read_file result on step 3
      const fullRows = compactRows.slice(0, -1).map((r) =>
        r.step_index === 3
          ? {
              ...r,
              content:
                'Created At: 2026-12-25T09:00:15+08:00\nCompleted At: 2026-12-25T09:00:17+08:00\n' +
                longFileContent,
              truncated_fields: undefined,
            }
          : r,
      );

      await writeFixtureTranscript(tmpBrain, CONV_ID, compactRows, fullRows);

      const parsed = await parseTranscript(tmpBrain, CONV_ID);
      assert.equal(parsed.malformedLines, 1); // handled gracefully
      assert.equal(parsed.steps.length, 10);
      // Step 3 must reflect the full 24KB untruncated size (~6000+ tokens), NOT the ~80 token truncated preview!
      const step3 = parsed.steps.find((s) => s.stepIndex === 3);
      assert.ok(step3.contentTokens > 5000, `Expected >5000 untruncated tokens, got ${step3.contentTokens}`);
      assert.ok(parsed.lineOffsets[3] && parsed.lineOffsets[3].length > 24_000);

      const analysis = analyzeTranscript(parsed);

      // 1. Exact billed step count: step 2, step 5, step 8 (compaction CHECKPOINT!), step 9 = 4 billed steps
      assert.equal(analysis.stepCount, 4);
      assert.equal(analysis.turnCount, 2);
      assert.equal(analysis.compactionCount, 1);
      assert.equal(analysis.errorCount, 1);

      // 2. Compaction CHECKPOINT (step 8) inherited model from step 5 & IS billed & flagged
      const ckptPoint = analysis.timeline.steps.find((s) => s.stepIndex === 8);
      assert.ok(ckptPoint);
      assert.equal(ckptPoint.kind, 'compaction');
      assert.equal(ckptPoint.model, 'gemini-4-hydrogen-high');
      assert.equal(ckptPoint.promptTokens, 230_000);
      assert.equal(ckptPoint.events.compaction, true);
      assert.equal(ckptPoint.isLongContext, true);
      assert.ok(ckptPoint.costUsd > 0);

      // 3. Post-compaction step 9 has negative delta (-208,000) & modelSwitch flag
      const postPoint = analysis.timeline.steps.find((s) => s.stepIndex === 9);
      assert.equal(postPoint.promptTokens, 22_000);
      assert.equal(postPoint.deltaTokens, 22_000 - 230_000);
      assert.equal(postPoint.events.postCompaction, true);
      assert.equal(postPoint.events.modelSwitch, true);
      // deltaCategories must sum exactly to deltaTokens!
      assert.equal(sumCategories(postPoint.deltaCategories), postPoint.deltaTokens);

      // 4. Every timeline step's 7 categories sum 1:1 to exact promptTokens
      for (const s of analysis.timeline.steps) {
        assert.deepEqual(Object.keys(s.categories), [...CONTEXT_CATEGORIES]);
        assert.equal(sumCategories(s.categories), s.promptTokens);
      }

      // 5. Turn timeline has 2 turns with signed delta
      assert.equal(analysis.timeline.turns.length, 2);
      assert.equal(analysis.timeline.turns[0].stepCount, 2);
      assert.equal(analysis.timeline.turns[1].stepCount, 2);
      assert.equal(analysis.timeline.turns[1].deltaTokens, 22_000 - 220_000);
      assert.equal(analysis.timeline.turns[1].events.compaction, true);

      // 6. Browser 3 modes
      // (a) active: reconciles 1:1 with Tab 1 activeContext (22,000)
      const browserActive = buildContextBrowser(analysis, { scope: 'active' });
      assert.equal(browserActive.scope, 'active');
      assert.equal(browserActive.totalTokens, analysis.activeContext.promptTokens);
      assert.deepEqual(browserActive.categories, analysis.activeContext.categories);
      assert.equal(
        browserActive.items.reduce((a, i) => a + i.tokens, 0),
        analysis.activeContext.promptTokens,
      );
      // Should contain compaction summary (step 8) but NOT pre-compaction step 3!
      assert.ok(browserActive.items.some((i) => i.stepIndex === 8));
      assert.ok(!browserActive.items.some((i) => i.stepIndex === 3));

      // (b) step (#5 pre-compaction): reconciles 1:1 with step 5 promptTokens (220,000) & includes step 3!
      const browserStep5 = buildContextBrowser(analysis, { scope: 'step', stepIndex: 5 });
      assert.equal(browserStep5.scope, 'step');
      assert.equal(browserStep5.stepIndex, 5);
      assert.equal(browserStep5.totalTokens, 220_000);
      assert.equal(
        browserStep5.items.reduce((a, i) => a + i.tokens, 0),
        220_000,
      );
      assert.ok(browserStep5.items.some((i) => i.stepIndex === 3 && i.category === 'toolResults'));

      // (c) all: contains step 0..9 across both segments, with pre-compaction items marked compacted: true
      const browserAll = buildContextBrowser(analysis, { scope: 'all' });
      assert.equal(browserAll.scope, 'all');
      assert.ok(browserAll.items.some((i) => i.stepIndex === 0 && i.compacted === true));
      assert.ok(browserAll.items.some((i) => i.stepIndex === 9 && i.compacted === false));

      // 7. Timing: parallel tools [15..17] and [16..20] merge to 5s wall-clock + step 6 [25..26] 1s = 6000ms wall-clock
      // while cumulative toolTotalMs = 2000 + 4000 + 1000 = 7000ms
      assert.equal(analysis.timing.toolMs, 6000);
      assert.equal(analysis.timing.toolTotalMs, 7000);
      assert.ok(analysis.timing.modelMs > 0);

      // 8. File activity & Command execution
      assert.equal(analysis.fileActivity.totalReads, 1);
      assert.equal(analysis.fileActivity.totalEdits, 1);
      assert.equal(analysis.fileActivity.uniqueFiles, 1);
      assert.equal(analysis.fileActivity.files[0].basename, 'index.js');

      assert.equal(analysis.commandActivity.total, 1);
      assert.equal(analysis.commandActivity.succeeded, 1);
      assert.equal(analysis.commandActivity.commands[0].exitCode, 0);
      assert.equal(analysis.commandActivity.commands[0].command, 'node --test src/*.test.js');
      assert.equal(analysis.commandActivity.commands[0].durationMs, 4000);

      // 9. Expandable Turn -> Step cost rows + per-model summary
      assert.equal(analysis.cost.byTurn.length, 2);
      assert.equal(analysis.cost.byTurn[0].steps.length, 2);
      assert.equal(analysis.cost.byTurn[1].steps.length, 2);
      assert.equal(analysis.cost.byModel.length, 2);

      // 10. O(1) lazy readStepFullContent using byte offset + maxBytes truncation cap
      const fullStep3 = await readStepFullContent(tmpBrain, CONV_ID, 3, {
        lineOffset: parsed.lineOffsets[3],
      });
      assert.ok(fullStep3);
      assert.equal(fullStep3.stepIndex, 3);
      assert.equal(fullStep3.truncated, false);
      assert.ok(fullStep3.content.includes('A'.repeat(1000)));

      // Stale offset gracefully falls back to single-pass scan
      const staleRead = await readStepFullContent(tmpBrain, CONV_ID, 3, {
        lineOffset: { offset: 0, length: 50 },
      });
      assert.ok(staleRead && staleRead.stepIndex === 3);
      assert.ok(staleRead.content.includes('A'.repeat(1000)));

      // maxBytes truncation cap works safely
      const capped = await readStepFullContent(tmpBrain, CONV_ID, 3, {
        lineOffset: parsed.lineOffsets[3],
        maxBytes: 6000,
      });
      assert.equal(capped.truncated, true);
      assert.ok(capped.returnedBytes <= 6000);
    } finally {
      await fsp.rm(tmpBrain, { recursive: true, force: true });
    }
  });

  it('handles non-billed Browser Session Checkpoint context resets cleanly', async () => {
    const tmpBrain = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-browser-ckpt-'));
    try {
      const rows = [
        { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-25T02:00:00Z', content: 'Open page' },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T02:00:05Z',
          model: 'gemini-4-hydrogen-tiered-high',
          input_tokens: 10_000,
          cache_read_tokens: 170_000,
          output_tokens: 500,
        },
        {
          step_index: 2,
          type: 'CHECKPOINT',
          created_at: '2026-12-25T02:00:10Z',
          content: '# Browser Session Checkpoint\nState preserved.',
        },
        {
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T02:00:15Z',
          model: 'gemini-4-hydrogen-tiered-high',
          input_tokens: 23_000,
          cache_read_tokens: 0,
          output_tokens: 400,
        },
      ];
      await writeFixtureTranscript(tmpBrain, CONV_ID, rows);
      const parsed = await parseTranscript(tmpBrain, CONV_ID);
      const analysis = analyzeTranscript(parsed);

      // Non-billed checkpoint is NOT counted as a billed step, but resets context!
      assert.equal(analysis.stepCount, 2);
      assert.equal(analysis.compactionCount, 1);
      assert.equal(analysis.timeline.steps[1].deltaTokens, 23_000 - 180_000);
      assert.equal(analysis.timeline.steps[1].events.compaction, true);
      assert.equal(analysis.timeline.steps[1].events.postCompaction, true);
      assert.equal(analysis.activeContext.promptTokens, 23_000);
      assert.equal(sumCategories(analysis.activeContext.categories), 23_000);
    } finally {
      await fsp.rm(tmpBrain, { recursive: true, force: true });
    }
  });

  it('strips <ADDITIONAL_METADATA>, <USER_SETTINGS_CHANGE>, and wrapper tags from turn.label, firstUserTitle, and browser previews', async () => {
    const tmpBrain = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-meta-strip-'));
    try {
      const rows = [
        {
          step_index: 0,
          type: 'USER_INPUT',
          created_at: '2026-12-25T03:00:00Z',
          content:
            '<USER_REQUEST>\n你好\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-25T11:00:00+08:00\n</ADDITIONAL_METADATA>\n<USER_SETTINGS_CHANGE>\nModel switched\n</USER_SETTINGS_CHANGE>',
        },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T03:00:05Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 10_000,
          cache_read_tokens: 0,
          output_tokens: 100,
          content: '你好！',
        },
        {
          step_index: 2,
          type: 'USER_INPUT',
          created_at: '2026-12-25T03:01:00Z',
          // Simulated truncated ADDITIONAL_METADATA block without closing tag
          content: '<USER_REQUEST>\n帮我查日志\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-25...[truncated]',
        },
        {
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T03:01:05Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 2_000,
          cache_read_tokens: 10_000,
          output_tokens: 150,
          content: '好的。',
        },
      ];
      await writeFixtureTranscript(tmpBrain, CONV_ID, rows);
      const parsed = await parseTranscript(tmpBrain, CONV_ID);
      const analysis = analyzeTranscript(parsed);
      const browser = buildContextBrowser(analysis, { scope: 'active' });

      assert.equal(analysis.firstUserTitle, '你好');
      assert.equal(analysis.timeline.turns[0].label, '你好');
      assert.equal(analysis.cost.byTurn[0].label, '你好');
      assert.equal(analysis.timeline.turns[1].label, '帮我查日志');
      assert.equal(analysis.cost.byTurn[1].label, '帮我查日志');
      for (const item of browser.items) {
        assert.ok(!item.preview.includes('<ADDITIONAL_METADATA'), `Leaked tag in preview: ${item.preview}`);
        assert.ok(!item.preview.includes('<USER_SETTINGS_CHANGE'), `Leaked tag in preview: ${item.preview}`);
        assert.ok(!item.preview.includes('<USER_REQUEST'), `Leaked tag in preview: ${item.preview}`);
      }
    } finally {
      await fsp.rm(tmpBrain, { recursive: true, force: true });
    }
  });
});
