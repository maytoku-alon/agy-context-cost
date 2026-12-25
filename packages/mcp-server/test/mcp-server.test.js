import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, '..', 'src', 'index.js');

const ROOT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHILD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ONE_MIB = 1024 * 1024;
const NINETY_SIX_KB = 96 * 1024;

async function createMcpFixture(tmpRoot) {
  const appDataDir = path.join(tmpRoot, 'appdata');
  const pluginDataDir = path.join(tmpRoot, 'plugin_data');
  const insightsHtmlPath = path.join(tmpRoot, 'insights.html');

  await fs.writeFile(
    insightsHtmlPath,
    '<!doctype html><html><head><meta charset="utf-8"><title>Insights</title><style>body{margin:0}</style></head><body><div id="root"></div><script>window.__TEST__=1;</script></body></html>',
    'utf-8'
  );

  const now = new Date();
  const iso = (offsetSec) => new Date(now.getTime() - offsetSec * 1000).toISOString();

  const rootLogs = path.join(appDataDir, 'brain', ROOT_ID, '.system_generated', 'logs');
  await fs.mkdir(rootLogs, { recursive: true });
  const rootRows = [
    {
      step_index: 0,
      type: 'USER_INPUT',
      created_at: iso(180),
      content: 'Analyze MCP server protocol compliance',
    },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: iso(170),
      model: 'gemini-4-neon-xhigh',
      input_tokens: 2000,
      cache_read_tokens: 1000,
      output_tokens: 350,
      thinking: 'Inspecting MCP resources and tools.',
      content: 'Checking tool metadata and spawning child worker.',
      tool_calls: [{ name: 'invoke_subagent', args: { type: 'verifier' } }],
    },
    {
      step_index: 2,
      type: 'GENERIC',
      created_at: iso(160),
      exit_code: 0,
      content: `Created At: ${iso(165)}\nCompleted At: ${iso(160)}\nCreated the following subagent:\n{"conversationId": "${CHILD_ID}"}`,
    },
  ];
  const rootText = rootRows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await fs.writeFile(path.join(rootLogs, 'transcript.jsonl'), rootText, 'utf-8');
  await fs.writeFile(path.join(rootLogs, 'transcript_full.jsonl'), rootText, 'utf-8');

  const childLogs = path.join(appDataDir, 'brain', CHILD_ID, '.system_generated', 'logs');
  await fs.mkdir(childLogs, { recursive: true });
  const childRows = [
    {
      step_index: 0,
      type: 'USER_INPUT',
      created_at: iso(164),
      content: 'Verify child task',
    },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: iso(161),
      model: 'gemini-4-hydrogen-high',
      input_tokens: 800,
      cache_read_tokens: 400,
      output_tokens: 100,
      thinking: 'Child verification complete.',
      content: 'Child verified.',
      tool_calls: [],
    },
  ];
  const childText = childRows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  await fs.writeFile(path.join(childLogs, 'transcript.jsonl'), childText, 'utf-8');
  await fs.writeFile(path.join(childLogs, 'transcript_full.jsonl'), childText, 'utf-8');

  return { appDataDir, pluginDataDir, insightsHtmlPath };
}

describe('MCP Server stdio protocol & tools', () => {
  let tmpRoot;
  let fixture;
  let client;
  let transport;

  before(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-test-'));
    fixture = await createMcpFixture(tmpRoot);

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        SERVER_ENTRY,
        `--data-dir=${fixture.pluginDataDir}`,
        `--app-data-dir=${fixture.appDataDir}`,
        `--insights-html=${fixture.insightsHtmlPath}`,
        '--disable-ls',
      ],
      stderr: 'pipe',
    });

    client = new Client({ name: 'agy-mcp-test-client', version: '0.1.0' });
    await client.connect(transport);
  });

  after(async () => {
    if (client) await client.close().catch(() => {});
    if (transport) await transport.close().catch(() => {});
    if (tmpRoot) await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('lists and reads the MCP App UI resource with required MIME and _meta', async () => {
    const listed = await client.listResources();
    assert.equal(listed.resources.length, 1);
    const res = listed.resources[0];
    assert.equal(res.uri, 'ui://agy-context-meter/insights.html');
    assert.equal(res.mimeType, 'text/html;profile=mcp-app');
    assert.deepEqual(res._meta, { ui: { prefersBorder: false } });

    const read = await client.readResource({ uri: 'ui://agy-context-meter/insights.html' });
    assert.equal(read.contents.length, 1);
    const item = read.contents[0];
    assert.equal(item.mimeType, 'text/html;profile=mcp-app');
    assert.deepEqual(item._meta, { ui: { prefersBorder: false } });
    assert.ok(typeof item.text === 'string' && item.text.includes('<!doctype html>'));
    assert.ok(Buffer.byteLength(item.text, 'utf-8') < 10 * ONE_MIB);
  });

  it('lists all 7 tools with exact _meta entrypoints and visibility: ["app"]', async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    const expectedNames = [
      'open_insights',
      'get_insights',
      'get_session_detail',
      'get_step_content',
      'get_settings',
      'save_settings',
      'export_insights',
    ];
    for (const name of expectedNames) {
      assert.ok(byName.has(name), `Missing tool: ${name}`);
    }
    assert.equal(tools.length, expectedNames.length);

    const openTool = byName.get('open_insights');
    assert.deepEqual(openTool._meta, {
      ui: {
        resourceUri: 'ui://agy-context-meter/insights.html',
        visibility: ['app'],
      },
      'com.google.antigravity/ui': {
        entrypoints: [{ type: 'global', title: '上下文与费用' }],
      },
    });

    for (const name of expectedNames.slice(1)) {
      assert.deepEqual(
        byName.get(name)._meta,
        { ui: { visibility: ['app'] } },
        `Wrong _meta on ${name}`
      );
    }

    const saveProps = byName.get('save_settings').inputSchema.properties;
    assert.deepEqual(saveProps.defaultRange.enum, ['last', 'today', '7d', '30d', 'all']);
    assert.deepEqual(saveProps.lastViewedRange.enum, ['today', '7d', '30d', 'all']);
    assert.deepEqual(saveProps.heatmapRange.enum, ['auto', '3m', '6m', '1y']);
  });

  it('executes open_insights with empty {} args returning compact < 96 KB snapshot with full 53-week heatmap', async () => {
    const result = await client.callTool({ name: 'open_insights', arguments: {} });
    assert.notEqual(result.isError, true);
    assert.ok(Array.isArray(result.content) && result.content[0].type === 'text');
    assert.ok(result.structuredContent && result.structuredContent.kpis);
    assert.equal(result.structuredContent.range, 'all');
    assert.equal(result.structuredContent.kpis.totalConversations, 2);
    assert.equal(result.structuredContent.kpis.activeSessions, 1);
    assert.equal(result.structuredContent.sessions.length, 1);
    assert.equal(result.structuredContent.sessions[0].children.length, 1);

    const hm = result.structuredContent.heatmap;
    assert.equal(hm.totalWeeks, 53);
    assert.ok(
      hm.days.length >= 365 && hm.days.length <= 371,
      `Expected 365..371 heatmap days, got ${hm.days.length}`
    );
    assert.ok(typeof hm.firstActiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hm.firstActiveDate));
    assert.ok(hm.activeDays >= 1);
    assert.ok(hm.activeSpanWeeks >= 1 && hm.activeSpanWeeks <= 53);
    assert.equal(hm.days[0].dayOfWeekMon, 0);

    const payloadBytes = Buffer.byteLength(JSON.stringify(result), 'utf-8');
    assert.ok(payloadBytes < NINETY_SIX_KB, `open_insights result too large: ${payloadBytes} bytes`);
  });

  it('persists defaultRange/lastViewedRange/heatmapRange and honors effective range when omitted', async () => {
    // 1. defaultRange='last' -> uses lastViewedRange
    const save1 = await client.callTool({
      name: 'save_settings',
      arguments: {
        defaultRange: 'last',
        lastViewedRange: '7d',
        heatmapRange: '6m',
      },
    });
    assert.notEqual(save1.isError, true);
    assert.equal(save1.structuredContent.settings.defaultRange, 'last');
    assert.equal(save1.structuredContent.settings.lastViewedRange, '7d');
    assert.equal(save1.structuredContent.settings.heatmapRange, '6m');

    const openLast = await client.callTool({ name: 'open_insights', arguments: {} });
    assert.equal(openLast.structuredContent.range, '7d');
    const getLast = await client.callTool({ name: 'get_insights', arguments: {} });
    assert.equal(getLast.structuredContent.range, '7d');

    // 2. Fixed defaultRange overrides lastViewedRange when range is omitted
    const save2 = await client.callTool({
      name: 'save_settings',
      arguments: {
        defaultRange: '30d',
        lastViewedRange: 'today',
        heatmapRange: '1y',
      },
    });
    assert.equal(save2.structuredContent.settings.defaultRange, '30d');
    assert.equal(save2.structuredContent.settings.lastViewedRange, 'today');
    assert.equal(save2.structuredContent.settings.heatmapRange, '1y');

    const openFixed = await client.callTool({ name: 'open_insights', arguments: {} });
    assert.equal(openFixed.structuredContent.range, '30d');
    const getFixed = await client.callTool({ name: 'get_insights', arguments: {} });
    assert.equal(getFixed.structuredContent.range, '30d');

    // 3. Explicit range still overrides fixed defaultRange
    const getExplicit = await client.callTool({ name: 'get_insights', arguments: { range: 'all' } });
    assert.equal(getExplicit.structuredContent.range, 'all');

    // Restore defaults for subsequent tests
    await client.callTool({
      name: 'save_settings',
      arguments: {
        defaultRange: 'last',
        lastViewedRange: 'all',
        heatmapRange: 'auto',
      },
    });
  });

  it('executes get_insights, get_session_detail, get_step_content, settings, and export tools (< 1 MiB each)', async () => {
    // get_insights
    const insightsRes = await client.callTool({
      name: 'get_insights',
      arguments: { range: 'all', sortBy: 'cost' },
    });
    assert.notEqual(insightsRes.isError, true);
    assert.ok(Buffer.byteLength(JSON.stringify(insightsRes), 'utf-8') < ONE_MIB);
    assert.equal(insightsRes.structuredContent.sessions.length, 1);
    assert.equal(insightsRes.structuredContent.sessions[0].children.length, 1);

    // get_session_detail
    const detailRes = await client.callTool({
      name: 'get_session_detail',
      arguments: { conversationId: ROOT_ID, scope: 'active' },
    });
    assert.notEqual(detailRes.isError, true);
    assert.ok(Buffer.byteLength(JSON.stringify(detailRes), 'utf-8') < ONE_MIB);
    assert.equal(detailRes.structuredContent.conversationId, ROOT_ID);
    assert.equal(detailRes.structuredContent.activeContext.promptTokens, 3000);

    // Invalid conversationId returns isError
    const badDetail = await client.callTool({
      name: 'get_session_detail',
      arguments: { conversationId: '../invalid' },
    });
    assert.equal(badDetail.isError, true);

    // get_step_content
    const stepRes = await client.callTool({
      name: 'get_step_content',
      arguments: { conversationId: ROOT_ID, stepIndex: 1 },
    });
    assert.notEqual(stepRes.isError, true);
    assert.ok(Buffer.byteLength(JSON.stringify(stepRes), 'utf-8') < ONE_MIB);
    assert.equal(stepRes.structuredContent.stepIndex, 1);
    assert.equal(stepRes.structuredContent.type, 'PLANNER_RESPONSE');

    // get_settings & save_settings
    const getSetRes = await client.callTool({ name: 'get_settings', arguments: {} });
    assert.notEqual(getSetRes.isError, true);
    assert.equal(getSetRes.structuredContent.settings.currency, 'USD');

    const saveSetRes = await client.callTool({
      name: 'save_settings',
      arguments: {
        settings: {
          currency: 'CNY',
          usdToCny: 7.4,
          language: 'en',
          dailyBudgetUsd: 15,
          monthlyBudgetUsd: 150,
        },
      },
    });
    assert.notEqual(saveSetRes.isError, true);
    assert.equal(saveSetRes.structuredContent.settings.currency, 'CNY');
    assert.equal(saveSetRes.structuredContent.settings.language, 'en');

    const verifySetRes = await client.callTool({ name: 'get_settings', arguments: {} });
    assert.equal(verifySetRes.structuredContent.settings.currency, 'CNY');
    assert.equal(verifySetRes.structuredContent.settings.usdToCny, 7.4);

    // export_insights (CSV & JSON)
    const expCsv = await client.callTool({
      name: 'export_insights',
      arguments: { range: 'all', format: 'csv' },
    });
    assert.notEqual(expCsv.isError, true);
    assert.ok(Buffer.byteLength(JSON.stringify(expCsv), 'utf-8') < ONE_MIB);
    assert.equal(expCsv.structuredContent.format, 'csv');
    assert.ok(expCsv.structuredContent.content.includes('conversationId,rootConversationId,parentConversationId,isSubagent'));

    const expJson = await client.callTool({
      name: 'export_insights',
      arguments: { conversationId: ROOT_ID, format: 'json' },
    });
    assert.notEqual(expJson.isError, true);
    assert.ok(Buffer.byteLength(JSON.stringify(expJson), 'utf-8') < ONE_MIB);
    assert.equal(expJson.structuredContent.format, 'json');
  });
});
