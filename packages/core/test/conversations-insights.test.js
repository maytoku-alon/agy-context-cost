import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ANALYZER_VERSION,
  HEATMAP_WEEKS,
  applySubagentLinks,
  buildActivityHeatmap,
  buildFleetTrees,
  discoverConversations,
  exportInsights,
  exportSession,
  getGlobalInsights,
  getLatestConversationId,
  getSessionDetail,
  getStepContent,
  inferWorkspaceLabel,
  parseSubagentConversationId,
  parseSubagentLink,
  saveSettings,
  toLocalDateKey,
} from '../src/index.js';

const ROOT_ID = '10000000-0000-4000-8000-000000000001';
const SUB_ID = '10000000-0000-4000-8000-000000000002';
const SWARM_WORKER_ID = '10000000-0000-4000-8000-000000000003';
const ARCHIVED_ID = '10000000-0000-4000-8000-000000000004';

const SECRET_PROMPT_TEXT = 'SUPER_SECRET_USER_PROMPT_DO_NOT_CACHE_987654';
const SECRET_TOOL_OUTPUT = 'CONFIDENTIAL_TOOL_OUTPUT_TOKEN_XYZ_123456';
const SECRET_CMD_LINE = 'echo SECRET_COMMAND_ARG_ABC_789';

async function seedFleetWorkspace(brainRoot) {
  const mkConv = async (id, rows) => {
    const logs = path.join(brainRoot, id, '.system_generated', 'logs');
    await fsp.mkdir(logs, { recursive: true });
    const text = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
    await fsp.writeFile(path.join(logs, 'transcript.jsonl'), text, 'utf8');
    await fsp.writeFile(path.join(logs, 'transcript_full.jsonl'), text, 'utf8');
  };

  // Root conversation (today: 2026-12-25) invokes SUB_ID via invoke_subagent and owns SWARM_WORKER_ID via swarm/members.json
  await mkConv(ROOT_ID, [
    {
      step_index: 0,
      type: 'USER_INPUT',
      created_at: '2026-12-25T03:00:00Z',
      content: `<USER_REQUEST>\n${SECRET_PROMPT_TEXT}\n</USER_REQUEST>`,
    },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-25T03:00:10Z',
      model: 'gemini-4-neon-xhigh',
      input_tokens: 50_000,
      cache_read_tokens: 0,
      output_tokens: 1_000,
      thinking: 'Delegating research to a subagent and checking files.',
      tool_calls: [
        { name: 'read_file', args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\alpha-repo\\\\src\\\\app.js"' } },
        { name: 'invoke_subagent', args: { Role: '"Researcher"', TypeName: '"research"' } },
        { name: 'run_command', args: { CommandLine: `"${SECRET_CMD_LINE}"`, toolSummary: '"Secret cmd"' } },
      ],
    },
    {
      step_index: 2,
      type: 'GENERIC',
      created_at: '2026-12-25T03:00:12Z',
      content: `Created At: 2026-12-25T11:00:10+08:00\nCompleted At: 2026-12-25T11:00:12+08:00\n${SECRET_TOOL_OUTPUT}`,
    },
    {
      step_index: 3,
      type: 'GENERIC',
      created_at: '2026-12-25T03:00:13Z',
      content: `Created the following subagent:\n{\n  "conversationId": "${SUB_ID}"\n}`,
    },
    {
      step_index: 4,
      type: 'GENERIC',
      created_at: '2026-12-25T03:00:14Z',
      exit_code: 0,
      content: 'Created At: 2026-12-25T11:00:12+08:00\nCompleted At: 2026-12-25T11:00:14+08:00\nCommand exited with code 0.\nOK',
    },
  ]);

  // Write swarm/members.json under ROOT_ID linking SWARM_WORKER_ID
  const swarmDir = path.join(brainRoot, ROOT_ID, '.system_generated', 'swarm');
  await fsp.mkdir(swarmDir, { recursive: true });
  await fsp.writeFile(
    path.join(swarmDir, 'members.json'),
    JSON.stringify({
      title: 'Alpha Refactor Swarm',
      members: {
        coordinator: { conversation_id: ROOT_ID, role: 'coordinator', model: 'gemini-4-neon-xhigh' },
        'worker-a': { conversation_id: SWARM_WORKER_ID, role: 'worker', model: 'gemini-4-hydrogen-high' },
      },
    }),
    'utf8',
  );

  // Subagent conversation (today: 2026-12-25)
  await mkConv(SUB_ID, [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-25T03:00:15Z', content: 'Research task' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-25T03:00:20Z',
      model: 'gemini-4-hydrogen-high',
      input_tokens: 20_000,
      cache_read_tokens: 80_000,
      output_tokens: 2_000,
      content: 'Research complete.',
    },
  ]);

  // Swarm worker conversation (today: 2026-12-25)
  await mkConv(SWARM_WORKER_ID, [
    { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-25T03:01:00Z', content: 'Swarm brief' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-25T03:01:10Z',
      model: 'gemini-4-hydrogen-high',
      input_tokens: 30_000,
      cache_read_tokens: 50_000,
      output_tokens: 1_500,
      tool_calls: [
        { name: 'write_file', args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\alpha-repo\\\\src\\\\new.js"' } },
      ],
    },
  ]);

  // Archived standalone session from 3 days earlier (2026-12-22) in a different project
  await mkConv(ARCHIVED_ID, [
    { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-22T05:00:00Z', content: 'Old beta task' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-12-22T05:00:10Z',
      model: 'claude-sonnet-4-5',
      input_tokens: 100_000,
      cache_read_tokens: 100_000,
      output_tokens: 5_000,
      tool_calls: [
        { name: 'read_file', args: { Path: '"C:\\\\Users\\\\Demo\\\\Projects\\\\beta-service\\\\README.md"' } },
      ],
    },
  ]);
}

describe('conversations, Fleet rollup, privacy cache, insights & exports', () => {
  it('infers clean workspace root labels ignoring internal .gemini/.agents paths', () => {
    const label = inferWorkspaceLabel([
      'C:\\Users\\Demo\\.gemini\\antigravity\\brain\\abc\\notes.md',
      'C:\\Users\\Demo\\.agents\\skills\\foo\\SKILL.md',
      'C:\\Users\\Demo\\Projects\\agy-context-meter\\packages\\core\\src\\paths.js',
      'C:\\Users\\Demo\\Projects\\agy-context-meter\\packages\\core\\src\\pricing.js',
    ]);
    assert.equal(label, 'Projects/agy-context-meter');
  });

  it('aggregates Fleet trees with zero double counting, preserves numeric-only cache privacy, and supports LS + disk fallback', async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-insights-'));
    const brainRoot = path.join(tmpRoot, 'brain');
    const pluginDataDir = path.join(tmpRoot, 'plugin_data');
    try {
      await seedFleetWorkspace(brainRoot);

      // 1. Test disk-only fallback (disableLs: true)
      const now = new Date('2026-12-25T12:00:00+08:00');
      const diskInsights = await getGlobalInsights({
        brainRoot,
        pluginDataDir,
        disableLs: true,
        now,
      });

      assert.equal(diskInsights.lsStatus.available, false);
      assert.equal(diskInsights.lsStatus.source, 'disk');
      // 4 unique conversations -> 2 root cards (ROOT_ID rolling up SUB_ID + SWARM_WORKER_ID, and ARCHIVED_ID)
      assert.equal(diskInsights.kpis.totalConversations, 4);
      assert.equal(diskInsights.kpis.rootSessions, 2);
      assert.equal(diskInsights.kpis.subagentSessions, 2);
      assert.equal(diskInsights.sessions.length, 2);

      const rootCard = diskInsights.sessions.find((s) => s.conversationId === ROOT_ID);
      assert.ok(rootCard);
      assert.equal(rootCard.rollup.agentCount, 3);
      assert.equal(rootCard.rollup.subagentCount, 2);
      assert.equal(rootCard.children.length, 2);
      assert.equal(rootCard.projectName, 'Projects/alpha-repo');

      // Zero double counting invariant: sum of root cards' rollup cost === global KPI totalCostUsd!
      const sumRollupCost = diskInsights.sessions.reduce((a, s) => a + s.rollup.costUsd, 0);
      assert.ok(Math.abs(sumRollupCost - diskInsights.kpis.totalCostUsd) < 1e-9);

      const sumRollupTokens = diskInsights.sessions.reduce((a, s) => a + s.rollup.totalTokens, 0);
      assert.equal(sumRollupTokens, diskInsights.kpis.totalTokens);

      // Global daily vs monthly budget: today (Dec 25) has ROOT + SUB + SWARM, monthly (Dec) includes ARCHIVED too!
      assert.ok(diskInsights.budget.daily.spentUsd > 0);
      assert.ok(diskInsights.budget.monthly.spentUsd > diskInsights.budget.daily.spentUsd);
      assert.ok(Math.abs(diskInsights.budget.monthly.spentUsd - diskInsights.kpis.totalCostUsd) < 1e-9);

      // 53-week Mon–Sun aligned heatmap (2026-12-25 is Friday -> endMonIndex=4 -> 52*7 + 5 = 369 days)
      assert.equal(diskInsights.heatmap.totalWeeks, 53);
      assert.equal(diskInsights.heatmap.days.length, 369);
      assert.equal(diskInsights.heatmap.days[0].dayOfWeekMon, 0);
      assert.equal(diskInsights.heatmap.firstActiveDate, '2026-12-22');
      assert.equal(diskInsights.heatmap.activeDays, 2);
      assert.equal(diskInsights.heatmap.activeSpanWeeks, 1); // 2026-12-22 (Tue) and 2026-12-25 (Fri) are in week 52!
      const dec25Cell = diskInsights.heatmap.days.find((d) => d.date === '2026-12-25');
      const dec22Cell = diskInsights.heatmap.days.find((d) => d.date === '2026-12-22');
      assert.ok(dec25Cell && dec25Cell.sessions === 3 && dec25Cell.level > 0 && dec25Cell.dayOfWeekMon === 4);
      assert.ok(dec22Cell && dec22Cell.sessions === 1 && dec22Cell.level > 0 && dec22Cell.dayOfWeekMon === 1);

      // Clicking a heatmap date cross-filters KPIs & sessions while preserving full 53-week heatmap!
      const dec22Filtered = await getGlobalInsights({
        brainRoot,
        pluginDataDir,
        disableLs: true,
        date: '2026-12-22',
        now,
      });
      assert.equal(dec22Filtered.heatmap.days.length, 369);
      assert.equal(dec22Filtered.sessions.length, 1);
      assert.equal(dec22Filtered.sessions[0].conversationId, ARCHIVED_ID);

      // Omitting range honors settings.defaultRange ('last' -> lastViewedRange, or fixed defaultRange)
      await saveSettings({ defaultRange: 'last', lastViewedRange: 'today' }, { pluginDataDir });
      const rememberedToday = await getGlobalInsights({ brainRoot, pluginDataDir, disableLs: true, now });
      assert.equal(rememberedToday.range, 'today');
      assert.equal(rememberedToday.sessions.length, 1);
      assert.equal(rememberedToday.sessions[0].conversationId, ROOT_ID);

      await saveSettings({ defaultRange: '7d', lastViewedRange: 'today' }, { pluginDataDir });
      const fixed7d = await getGlobalInsights({ brainRoot, pluginDataDir, disableLs: true, now });
      assert.equal(fixed7d.range, '7d');
      assert.equal(fixed7d.sessions.length, 2);

      // Explicit range overrides settings
      const explicitToday = await getGlobalInsights({ brainRoot, pluginDataDir, disableLs: true, range: 'today', now });
      assert.equal(explicitToday.range, 'today');
      assert.equal(explicitToday.sessions.length, 1);

      // Reset defaultRange back to 'last' + 'all' for remaining assertions in this test
      await saveSettings({ defaultRange: 'last', lastViewedRange: 'all' }, { pluginDataDir });

      // 2. PRIVACY AUDIT: inspect EVERY file under pluginDataDir to verify ZERO raw text was persisted!
      const cacheDir = path.join(pluginDataDir, 'cache', 'sessions');
      const cacheFiles = await fsp.readdir(cacheDir);
      assert.equal(cacheFiles.length, 4);
      for (const file of cacheFiles) {
        const body = await fsp.readFile(path.join(cacheDir, file), 'utf8');
        assert.ok(!body.includes(SECRET_PROMPT_TEXT), `Raw user prompt leaked in ${file}!`);
        assert.ok(!body.includes(SECRET_TOOL_OUTPUT), `Raw tool output leaked in ${file}!`);
        assert.ok(!body.includes(SECRET_CMD_LINE), `Raw command line leaked in ${file}!`);
      }

      // 3. Editing Settings pricing immediately changes cost without re-parsing transcripts!
      const oldCost = diskInsights.kpis.totalCostUsd;
      await saveSettings(
        {
          currency: 'CNY',
          usdToCny: 8.0,
          customPrices: { 'gemini-4-neon*': { inputPerM: 20.0 } },
          projectAliases: { 'disk:Projects/alpha-repo': 'Alpha Custom Alias' },
        },
        { pluginDataDir },
      );
      const repriced = await getGlobalInsights({ brainRoot, pluginDataDir, disableLs: true, now });
      assert.ok(repriced.kpis.totalCostUsd > oldCost);
      assert.equal(repriced.currency, 'CNY');
      assert.equal(repriced.sessions.find((s) => s.conversationId === ROOT_ID).projectName, 'Alpha Custom Alias');

      // 4. Test official ConversationService HTTP+JSON client with mocked fetchImpl (incl. includeArchived & GetConversation)
      let sawIncludeArchived = false;
      let sawCsrfHeader = false;
      const mockFetch = async (url, init) => {
        const reqBody = JSON.parse(init.body || '{}');
        if (init.headers['x-antigravity-csrf-token'] === 'test-csrf') sawCsrfHeader = true;
        if (url.endsWith('/ListConversations')) {
          if (reqBody.includeArchived === true) sawIncludeArchived = true;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              conversations: [
                {
                  id: ROOT_ID,
                  metadata: { projectId: 'proj-alpha', rootConversationId: ROOT_ID },
                  annotations: { title: 'Official LS Root Title' },
                  state: { runState: 'RUN_STATE_RUNNING' },
                },
                {
                  id: ARCHIVED_ID,
                  metadata: { projectId: 'proj-beta', rootConversationId: ARCHIVED_ID },
                  annotations: { title: 'Archived Official Title', archived: true },
                  state: { runState: 'RUN_STATE_IDLE' },
                },
              ],
            }),
          };
        }
        if (url.endsWith('/GetConversation')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: reqBody.conversationId,
              metadata: {
                projectId: 'proj-alpha',
                parentConversationId: ROOT_ID,
                rootConversationId: ROOT_ID,
              },
              annotations: {},
              state: { runState: 'RUN_STATE_IDLE' },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      };

      const lsDiscovered = await discoverConversations({
        brainRoot,
        lsAddress: '127.0.0.1:49999',
        csrfToken: 'test-csrf',
        fetchImpl: mockFetch,
      });
      assert.equal(sawIncludeArchived, true);
      assert.equal(sawCsrfHeader, true);
      assert.equal(lsDiscovered.lsStatus.available, true);
      assert.equal(lsDiscovered.conversations.get(ROOT_ID).title, 'Official LS Root Title');
      assert.equal(lsDiscovered.conversations.get(ARCHIVED_ID).archived, true);
      assert.equal(lsDiscovered.conversations.get(SUB_ID).parentConversationId, ROOT_ID);

      // 5. getSessionDetail + ETag short-circuit + O(1) getStepContent
      const detail1 = await getSessionDetail(ROOT_ID, { brainRoot, pluginDataDir, disableLs: true, now });
      assert.equal(detail1.unchanged, false);
      assert.equal(detail1.fleet.agentCount, 3);
      assert.ok(detail1.etag);

      const detail2 = await getSessionDetail(ROOT_ID, {
        brainRoot,
        pluginDataDir,
        disableLs: true,
        etag: detail1.etag,
        now,
      });
      assert.deepEqual(detail2, { unchanged: true, etag: detail1.etag });

      const step2Full = await getStepContent(ROOT_ID, 2, { brainRoot, pluginDataDir });
      assert.ok(step2Full && step2Full.content.includes(SECRET_TOOL_OUTPUT));

      // getLatestConversationId returns a valid UUID from brainRoot
      const latestId = await getLatestConversationId({ brainRoot });
      assert.ok([ROOT_ID, SUB_ID, SWARM_WORKER_ID, ARCHIVED_ID].includes(latestId));

      // 6. Export JSON + CSV (CSV must contain conversationId, rootConversationId, parentConversationId, isSubagent)
      const csvExp = await exportInsights({ format: 'csv', brainRoot, pluginDataDir, disableLs: true, now });
      assert.equal(csvExp.format, 'csv');
      const csvLines = csvExp.content.trim().split(/\r?\n/);
      assert.equal(csvLines.length, 5); // header + 4 unique conversations
      assert.ok(csvLines[0].startsWith('conversationId,rootConversationId,parentConversationId,isSubagent,'));
      assert.ok(csvLines.some((l) => l.startsWith(`${SUB_ID},${ROOT_ID},${ROOT_ID},true,`)));
      assert.ok(csvLines.some((l) => l.startsWith(`${ROOT_ID},${ROOT_ID},,false,`)));

      const jsonExp = await exportInsights({ format: 'json', brainRoot, pluginDataDir, disableLs: true, now });
      const parsedJson = JSON.parse(jsonExp.content);
      assert.equal(parsedJson.sessions.length, 2);
      assert.equal(parsedJson.sessions.find((s) => s.conversationId === ROOT_ID).children.length, 2);

      const sessCsv = await exportSession(ROOT_ID, { format: 'csv', brainRoot, pluginDataDir, disableLs: true, now });
      assert.ok(sessCsv.content.includes('stepIndex,turnIndex'));
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('handles cyclic or orphaned parentConversationId cleanly without infinite loops or double counting', () => {
    const trees = buildFleetTrees([
      {
        conversationId: ROOT_ID,
        parentConversationId: SUB_ID, // cycle!
        costUsd: 1,
        tokenTotals: { input: 100, cacheRead: 0, output: 10, total: 110 },
      },
      {
        conversationId: SUB_ID,
        parentConversationId: ROOT_ID, // cycle!
        costUsd: 2,
        tokenTotals: { input: 200, cacheRead: 0, output: 20, total: 220 },
      },
      {
        conversationId: ARCHIVED_ID,
        parentConversationId: '99999999-0000-4000-8000-000000000099', // missing parent!
        costUsd: 3,
        tokenTotals: { input: 300, cacheRead: 0, output: 30, total: 330 },
      },
    ]);
    const totalCost = trees.reduce((a, t) => a + t.rollup.costUsd, 0);
    assert.equal(totalCost, 6);
    const totalAgents = trees.reduce((a, t) => a + t.rollup.agentCount, 0);
    assert.equal(totalAgents, 3);
  });

  it('ignores conversationId inside run_command stdout, keeps swarm coordinator authoritative over monitor/verifier, and rejects backward-in-time links', async () => {
    // 1. Strict parser checks
    assert.equal(
      parseSubagentConversationId(
        `Command exited with code 0.\n{"conversationId": "${ROOT_ID}"}`,
        'run_command',
      ),
      null,
    );
    assert.equal(
      parseSubagentConversationId(
        `Command exited with code 0.\nCreated the following subagent:\n{"conversationId": "${ROOT_ID}"}`,
        'run_command',
      ),
      null,
    );
    assert.equal(
      parseSubagentConversationId(
        `Created At: 2026-12-25T15:09:01+08:00\n{"conversationId": "${ROOT_ID}"}`,
      ),
      null,
    );
    assert.deepEqual(
      parseSubagentLink(
        `Created the following subagent:\n{\n  "conversationId": "${SUB_ID}"\n}`,
        'invoke_subagent',
      ),
      { childId: SUB_ID, kind: 'subagent', name: null },
    );
    assert.deepEqual(
      parseSubagentLink(
        `{"status":"added","name":"monitor","conversation_id":"${SWARM_WORKER_ID}"}`,
        'swarm',
      ),
      { childId: SWARM_WORKER_ID, kind: 'swarm', name: 'monitor' },
    );

    // 2. End-to-end simulation of the exact bug: verifier prints root's conversationId in run_command stdout,
    //    AND monitor + verifier are in swarm/members.json under coordinator ROOT_ID!
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'agy-fleet-hijack-'));
    const brainRoot = path.join(tmpRoot, 'brain');
    const pluginDataDir = path.join(tmpRoot, 'plugin_data');
    const MONITOR_ID = '10000000-0000-4000-8000-000000000005';
    const VERIFIER_ID = '10000000-0000-4000-8000-000000000006';

    const mkConv = async (id, rows) => {
      const logs = path.join(brainRoot, id, '.system_generated', 'logs');
      await fsp.mkdir(logs, { recursive: true });
      const text = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
      await fsp.writeFile(path.join(logs, 'transcript.jsonl'), text, 'utf8');
      await fsp.writeFile(path.join(logs, 'transcript_full.jsonl'), text, 'utf8');
    };

    try {
      await mkConv(ROOT_ID, [
        { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-25T02:00:00Z', content: '<USER_REQUEST>\n你好\n</USER_REQUEST>' },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T02:00:10Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 20_000,
          cache_read_tokens: 0,
          output_tokens: 500,
          tool_calls: [
            { name: 'swarm', args: { action: '"add"', name: '"verifier"' } },
            { name: 'swarm', args: { action: '"add"', name: '"monitor"' } },
          ],
        },
        {
          step_index: 2,
          type: 'GENERIC',
          created_at: '2026-12-25T02:00:12Z',
          content: `{"status":"added","name":"verifier","conversation_id":"${VERIFIER_ID}"}`,
        },
        {
          step_index: 3,
          type: 'GENERIC',
          created_at: '2026-12-25T02:00:13Z',
          content: `{"status":"added","name":"monitor","conversation_id":"${MONITOR_ID}"}`,
        },
      ]);

      // Verifier runs curl/Playwright printing ROOT_ID and MONITOR_ID as JSON in run_command stdout!
      await mkConv(VERIFIER_ID, [
        { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-25T07:09:07Z', content: 'Verifier brief' },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T07:10:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 15_000,
          cache_read_tokens: 0,
          output_tokens: 300,
          tool_calls: [{ name: 'run_command', args: { CommandLine: '"curl http://127.0.0.1/api/session"' } }],
        },
        {
          step_index: 2,
          type: 'GENERIC',
          created_at: '2026-12-25T07:10:02Z',
          exit_code: 0,
          content: `Command exited with code 0.\n{"conversationId": "${ROOT_ID}", "child": "${MONITOR_ID}"}`,
        },
      ]);

      await mkConv(MONITOR_ID, [
        { step_index: 0, type: 'SYSTEM_MESSAGE', created_at: '2026-12-25T07:09:07Z', content: 'Monitor brief' },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-25T07:12:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 10_000,
          cache_read_tokens: 0,
          output_tokens: 100,
        },
      ]);

      // Write authoritative swarm/members.json under ROOT_ID
      const swarmDir = path.join(brainRoot, ROOT_ID, '.system_generated', 'swarm');
      await fsp.mkdir(swarmDir, { recursive: true });
      await fsp.writeFile(
        path.join(swarmDir, 'members.json'),
        JSON.stringify({
          title: 'AGY Context & Cost Meter plugin',
          members: {
            coordinator: { conversation_id: ROOT_ID, role: 'coordinator' },
            verifier: { conversation_id: VERIFIER_ID, role: 'worker' },
            monitor: { conversation_id: MONITOR_ID, role: 'worker' },
          },
        }),
        'utf8',
      );

      // Seed a STALE v1 cache file with fake subagentLinks on VERIFIER_ID to verify ANALYZER_VERSION=2 invalidation!
      assert.ok(ANALYZER_VERSION >= 2);
      const staleCacheDir = path.join(pluginDataDir, 'cache', 'sessions');
      await fsp.mkdir(staleCacheDir, { recursive: true });
      await fsp.writeFile(
        path.join(staleCacheDir, `${VERIFIER_ID}.json`),
        JSON.stringify({
          analyzerVersion: 1,
          conversationId: VERIFIER_ID,
          subagentLinks: [{ childId: ROOT_ID }],
        }),
        'utf8',
      );

      const insights = await getGlobalInsights({
        brainRoot,
        pluginDataDir,
        disableLs: true,
        now: new Date('2026-12-25T12:00:00+08:00'),
      });

      // Exactly 1 root card (ROOT_ID), ZERO leaked monitor/verifier top-level cards!
      assert.equal(insights.sessions.length, 1);
      const root = insights.sessions[0];
      assert.equal(root.conversationId, ROOT_ID);
      assert.equal(root.parentConversationId, null);
      assert.equal(root.rootConversationId, ROOT_ID);
      assert.equal(root.title, '你好'); // Coordinator preserves derived user title (NOT 'Session ...' or '[verifier]')
      assert.equal(root.swarmTitle, 'AGY Context & Cost Meter plugin');
      assert.equal(root.rollup.agentCount, 3);
      assert.deepEqual(
        root.children.map((c) => c.swarmRole).sort(),
        ['monitor', 'verifier'],
      );

      // 3. Direct applySubagentLinks test: reject child predating parent!
      const map = new Map([
        [ROOT_ID, { conversationId: ROOT_ID, createdAt: '2026-12-25T01:00:00Z', parentConversationId: null }],
        [SUB_ID, { conversationId: SUB_ID, createdAt: '2026-12-25T05:00:00Z', parentConversationId: null }],
      ]);
      applySubagentLinks(map, new Map([[SUB_ID, [{ childId: ROOT_ID, kind: 'subagent' }]]]));
      assert.equal(map.get(ROOT_ID).parentConversationId, null);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('buildActivityHeatmap produces true Mon–Sun calendar-aligned 53-week grids across weekdays & cross-year boundaries', () => {
    // Test Monday (365d), Wednesday (367d), Friday (369d), Sunday (371d), and New Year cross-year boundary
    const testCases = [
      { label: 'Monday', now: new Date(2026, 11, 21, 12, 0, 0), expectedEndMon: 0, expectedDays: 365 },
      { label: 'Wednesday', now: new Date(2026, 11, 23, 12, 0, 0), expectedEndMon: 2, expectedDays: 367 },
      { label: 'Friday', now: new Date(2026, 11, 25, 12, 0, 0), expectedEndMon: 4, expectedDays: 369 },
      { label: 'Sunday', now: new Date(2026, 11, 27, 12, 0, 0), expectedEndMon: 6, expectedDays: 371 },
      { label: 'CrossYear Thu Jan 1', now: new Date(2026, 0, 1, 12, 0, 0), expectedEndMon: 3, expectedDays: 368 },
      { label: 'CrossYear Sun Jan 3', now: new Date(2027, 0, 3, 12, 0, 0), expectedEndMon: 6, expectedDays: 371 },
    ];

    for (const tc of testCases) {
      const hm = buildActivityHeatmap([], tc.now);
      assert.equal(hm.totalWeeks, HEATMAP_WEEKS, `${tc.label}: totalWeeks`);
      assert.equal(hm.days.length, tc.expectedDays, `${tc.label}: days.length`);
      assert.equal(hm.endDate, toLocalDateKey(tc.now), `${tc.label}: endDate`);
      assert.equal(hm.days[0].dayOfWeekMon, 0, `${tc.label}: starts on Monday`);
      assert.equal(hm.days[hm.days.length - 1].dayOfWeekMon, tc.expectedEndMon, `${tc.label}: ends on expected weekday`);
      assert.equal(hm.days[hm.days.length - 1].weekIndex, 52, `${tc.label}: last cell in week 52`);
      assert.equal(hm.firstActiveDate, null);
      assert.equal(hm.activeDays, 0);
      assert.equal(hm.activeSpanWeeks, 0);

      // Strict calendar invariant: i % 7 === dayOfWeekMon and weekIndex === Math.floor(i / 7)
      for (let i = 0; i < hm.days.length; i++) {
        assert.equal(hm.days[i].dayOfWeekMon, i % 7, `${tc.label}: dayOfWeekMon at index ${i}`);
        assert.equal(hm.days[i].weekIndex, Math.floor(i / 7), `${tc.label}: weekIndex at index ${i}`);
      }
    }

    // Active span calculation across year boundary (now = 2026-01-01 Thu, week 52 starts Mon 2025-12-29)
    const jan1 = new Date(2026, 0, 1, 12, 0, 0);
    const crossYearHm = buildActivityHeatmap(
      [
        {
          conversationId: ROOT_ID,
          pricedSteps: [
            { localDate: '2020-01-01', costUsd: 99, inputTokens: 1000, cacheReadTokens: 0, outputTokens: 100 }, // out of 53-week window!
            { localDate: '2025-12-15', costUsd: 1.5, inputTokens: 5000, cacheReadTokens: 0, outputTokens: 500 }, // week 50 (Mon Dec 15)
            { localDate: '2025-12-31', costUsd: 2.0, inputTokens: 8000, cacheReadTokens: 0, outputTokens: 800 }, // week 52 (Wed Dec 31)
            { localDate: '2026-01-01', costUsd: 3.0, inputTokens: 9000, cacheReadTokens: 0, outputTokens: 900 }, // week 52 (Thu Jan 1)
          ],
        },
      ],
      jan1,
    );
    assert.equal(crossYearHm.firstActiveDate, '2025-12-15');
    assert.equal(crossYearHm.activeDays, 3);
    assert.equal(crossYearHm.activeSpanWeeks, 3); // weeks 50, 51, 52 inclusive = 3 weeks!

    // Activity on very first day (week 0) yields activeSpanWeeks === 53
    const firstDayDate = crossYearHm.startDate;
    const fullYearHm = buildActivityHeatmap(
      [
        {
          conversationId: ROOT_ID,
          pricedSteps: [{ localDate: firstDayDate, costUsd: 1, inputTokens: 1000, cacheReadTokens: 0, outputTokens: 100 }],
        },
      ],
      jan1,
    );
    assert.equal(fullYearHm.firstActiveDate, firstDayDate);
    assert.equal(fullYearHm.activeDays, 1);
    assert.equal(fullYearHm.activeSpanWeeks, 53);
  });
});
