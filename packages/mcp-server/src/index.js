import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAX_STEP_BYTES,
  DEFAULT_SETTINGS,
  exportInsights,
  exportSession,
  getEffectivePricingTable,
  getGlobalInsights,
  getSessionDetail,
  getStepContent,
  isValidConversationId,
  loadSettings,
  resolveEffectiveRange,
  saveSettings,
} from '@agy-context-meter/core';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  INSIGHTS_RESOURCE,
  INSIGHTS_RESOURCE_URI,
  MAX_HTML_BYTES,
  MCP_APP_MIME,
  MCP_TOOLS,
  boundToolPayload,
  compactOpenInsightsPayload,
  normalizeSettingsPatch,
} from './tools-schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SERVER_VERSION = '0.1.0';

export function parseCliArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    if (arg.startsWith('--data-dir=')) {
      opts.pluginDataDir = arg.slice('--data-dir='.length);
    } else if (arg.startsWith('--data_dir=')) {
      opts.pluginDataDir = arg.slice('--data_dir='.length);
    } else if (arg.startsWith('--app-data-dir=')) {
      opts.appDataDir = arg.slice('--app-data-dir='.length);
    } else if (arg.startsWith('--app_data_dir=')) {
      opts.appDataDir = arg.slice('--app_data_dir='.length);
    } else if (arg.startsWith('--insights-html=')) {
      opts.insightsHtmlPath = arg.slice('--insights-html='.length);
    } else if (arg === '--disable-ls') {
      opts.disableLs = true;
    }
  }
  return opts;
}

export function resolveInsightsHtmlPath(overridePath) {
  const candidates = [
    overridePath,
    process.env.AGY_METER_INSIGHTS_HTML,
    join(__dirname, 'insights.html'), // Deployed plugin: mcp-server/insights.html
    resolve(__dirname, '..', '..', 'ui', 'dist', 'mcpapp', 'insights.html'), // Monorepo
  ].filter(Boolean);

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

function formatPricingForUi(table) {
  return table.map((row) => ({
    ...row,
    inputOver200kPerM: row.inputLongPerM,
    outputOver200kPerM: row.outputLongPerM,
  }));
}

function getDefaultPricingForUi() {
  return formatPricingForUi(getEffectivePricingTable(DEFAULT_SETTINGS));
}

function errorToolResult(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: String(message) }],
    structuredContent: { error: String(message) },
  };
}

function resolveCoreOpts(options = {}) {
  // Delegate env-based appDataDir resolution strictly to @agy-context-meter/core.
  const appDataDir = options.appDataDir || undefined;
  const pluginDataDir =
    options.pluginDataDir ||
    process.env.AGY_METER_DATA_DIR ||
    process.env.ANTIGRAVITY_PLUGIN_DATA ||
    undefined;
  const disableLs =
    options.disableLs !== undefined
      ? Boolean(options.disableLs)
      : process.env.AGY_METER_DISABLE_LS === '1';

  return {
    ...(appDataDir ? { appDataDir } : {}),
    ...(options.brainRoot ? { brainRoot: options.brainRoot } : {}),
    ...(pluginDataDir ? { pluginDataDir } : {}),
    ...(disableLs ? { disableLs: true } : {}),
  };
}

function readInsightsHtml(overridePath) {
  const htmlPath = resolveInsightsHtmlPath(overridePath);
  if (!htmlPath) {
    throw new McpError(
      ErrorCode.InternalError,
      'Insights single-file HTML not found. Build packages/ui or set AGY_METER_INSIGHTS_HTML.'
    );
  }
  const size = statSync(htmlPath).size;
  if (size === 0) {
    throw new McpError(ErrorCode.InternalError, 'Insights HTML file is empty.');
  }
  if (size >= MAX_HTML_BYTES) {
    throw new McpError(
      ErrorCode.InternalError,
      `Insights HTML exceeds 10 MiB limit (${size} bytes).`
    );
  }
  return readFileSync(htmlPath, 'utf-8');
}

export function createMcpServer(options = {}) {
  const coreOpts = resolveCoreOpts(options);
  const server = new Server(
    {
      name: 'agy-context-meter',
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    }
  );

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [INSIGHTS_RESOURCE],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = request.params?.uri;
    if (uri !== INSIGHTS_RESOURCE_URI) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown resource URI: ${uri}`);
    }
    const html = readInsightsHtml(options.insightsHtmlPath);
    return {
      contents: [
        {
          uri: INSIGHTS_RESOURCE_URI,
          mimeType: MCP_APP_MIME,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: MCP_TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params?.name;
    const args =
      request.params?.arguments && typeof request.params.arguments === 'object'
        ? request.params.arguments
        : {};

    try {
      if (name === 'open_insights') {
        const date =
          typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
            ? args.date.trim()
            : null;
        const projectId =
          typeof args.projectId === 'string' && args.projectId.trim()
            ? args.projectId.trim()
            : null;
        const query = typeof args.query === 'string' ? args.query : '';

        const settings = await loadSettings(coreOpts);
        const range = resolveEffectiveRange(settings, args.range);
        const insights = await getGlobalInsights({
          ...coreOpts,
          range,
          date,
          projectId,
          query,
          settings,
        });
        const compact = compactOpenInsightsPayload({ ...insights, settings });
        const hitPct = ((insights.kpis.avgCacheHitRate || 0) * 100).toFixed(1);
        const costStr =
          settings.currency === 'CNY'
            ? `¥${(insights.kpis.totalCostCny || 0).toFixed(2)}`
            : `$${(insights.kpis.totalCostUsd || 0).toFixed(2)}`;
        const summaryText = `AGY Context & Cost (${range}): ${insights.kpis.activeSessions} root sessions (${insights.kpis.totalConversations} conversations), ${costStr}, ${insights.kpis.totalTokens} tokens, ${hitPct}% cache hit rate.`;

        return {
          content: [{ type: 'text', text: summaryText }],
          structuredContent: compact,
        };
      }

      if (name === 'get_insights') {
        const date =
          typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
            ? args.date.trim()
            : null;
        const projectId =
          typeof args.projectId === 'string' && args.projectId.trim()
            ? args.projectId.trim()
            : null;
        const query = typeof args.query === 'string' ? args.query : '';
        const sortBy = ['recent', 'cost', 'tokens', 'context'].includes(args.sortBy)
          ? args.sortBy
          : 'recent';

        const settings = await loadSettings(coreOpts);
        const range = resolveEffectiveRange(settings, args.range);
        const insights = await getGlobalInsights({
          ...coreOpts,
          range,
          date,
          projectId,
          query,
          sortBy,
          settings,
        });

        let sessions = insights.sessions;
        if (Number.isInteger(args.limit) && args.limit > 0) {
          sessions = sessions.slice(0, args.limit);
        }

        const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
        const defaultPricing = getDefaultPricingForUi();
        const structured = boundToolPayload({
          ...insights,
          sessions,
          settings,
          pricingTable,
          defaultPricing,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Loaded insights (${range}): ${insights.kpis.activeSessions} root sessions, $${insights.kpis.totalCostUsd.toFixed(4)} USD.`,
            },
          ],
          structuredContent: structured,
        };
      }

      if (name === 'get_session_detail') {
        const convId = typeof args.conversationId === 'string' ? args.conversationId.trim() : '';
        if (!isValidConversationId(convId)) {
          return errorToolResult(`Invalid conversationId: ${convId}`);
        }
        const scope = ['active', 'step', 'all'].includes(args.scope) ? args.scope : 'active';
        let stepIndex = null;
        if (args.stepIndex !== undefined && args.stepIndex !== null) {
          if (!Number.isInteger(args.stepIndex) || args.stepIndex < 0) {
            return errorToolResult(`Invalid stepIndex: ${args.stepIndex}`);
          }
          stepIndex = args.stepIndex;
        }

        const settings = await loadSettings(coreOpts);
        const detail = await getSessionDetail(convId, {
          ...coreOpts,
          scope,
          stepIndex,
          settings,
        });
        if (!detail) {
          return errorToolResult(`Conversation not found: ${convId}`);
        }

        const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
        const defaultPricing = getDefaultPricingForUi();
        const structured = boundToolPayload({
          ...detail,
          settings,
          pricingTable,
          defaultPricing,
        });

        return {
          content: [
            {
              type: 'text',
              text: `Session ${convId}: ${detail.title} (${detail.stepCount} steps, $${detail.cost.totalUsd.toFixed(4)} USD).`,
            },
          ],
          structuredContent: structured,
        };
      }

      if (name === 'get_step_content') {
        const convId = typeof args.conversationId === 'string' ? args.conversationId.trim() : '';
        if (!isValidConversationId(convId)) {
          return errorToolResult(`Invalid conversationId: ${convId}`);
        }
        if (!Number.isInteger(args.stepIndex) || args.stepIndex < 0) {
          return errorToolResult(`Invalid stepIndex: ${args.stepIndex}`);
        }
        const maxBytes =
          Number.isInteger(args.maxBytes) && args.maxBytes >= 1024
            ? Math.min(DEFAULT_MAX_STEP_BYTES, args.maxBytes)
            : DEFAULT_MAX_STEP_BYTES;

        const step = await getStepContent(convId, args.stepIndex, {
          ...coreOpts,
          maxBytes,
        });
        if (!step) {
          return errorToolResult(`Step ${args.stepIndex} not found in ${convId}`);
        }

        const structured = boundToolPayload(step);
        return {
          content: [
            {
              type: 'text',
              text: `Step #${step.stepIndex} (${step.type}, ${step.returnedBytes} bytes${step.truncated ? ', truncated' : ''}).`,
            },
          ],
          structuredContent: structured,
        };
      }

      if (name === 'get_settings') {
        const settings = await loadSettings(coreOpts);
        const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
        const defaultPricing = getDefaultPricingForUi();
        const structured = {
          settings,
          pricingTable,
          defaultPricing,
          defaultSettings: DEFAULT_SETTINGS,
        };
        return {
          content: [
            {
              type: 'text',
              text: `Settings loaded (${settings.currency}, ${settings.language}, daily budget $${settings.dailyBudgetUsd}).`,
            },
          ],
          structuredContent: structured,
        };
      }

      if (name === 'save_settings') {
        const replace = Boolean(args.replace);
        const patch = normalizeSettingsPatch(args);
        const saved = await saveSettings(patch, { ...coreOpts, replace });
        const pricingTable = formatPricingForUi(getEffectivePricingTable(saved));
        const defaultPricing = getDefaultPricingForUi();
        const structured = {
          settings: saved,
          pricingTable,
          defaultPricing,
          defaultSettings: DEFAULT_SETTINGS,
        };
        return {
          content: [
            {
              type: 'text',
              text: `Settings saved (${saved.currency}, ${saved.language}, daily $${saved.dailyBudgetUsd}, monthly $${saved.monthlyBudgetUsd}).`,
            },
          ],
          structuredContent: structured,
        };
      }

      if (name === 'export_insights') {
        const format = args.format === 'csv' ? 'csv' : 'json';
        const convId =
          typeof args.conversationId === 'string' ? args.conversationId.trim() : '';

        let exported;
        if (convId) {
          if (!isValidConversationId(convId)) {
            return errorToolResult(`Invalid conversationId: ${convId}`);
          }
          exported = await exportSession(convId, { ...coreOpts, format });
          if (!exported) {
            return errorToolResult(`Conversation not found: ${convId}`);
          }
        } else {
          const settings = await loadSettings(coreOpts);
          const range = resolveEffectiveRange(settings, args.range);
          const date =
            typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
              ? args.date.trim()
              : null;
          const projectId =
            typeof args.projectId === 'string' && args.projectId.trim()
              ? args.projectId.trim()
              : null;
          const query = typeof args.query === 'string' ? args.query : '';

          exported = await exportInsights({
            ...coreOpts,
            range,
            date,
            projectId,
            query,
            format,
            settings,
          });
        }

        const structured = boundToolPayload(exported);
        return {
          content: [
            {
              type: 'text',
              text: `Exported ${exported.filename} (${Buffer.byteLength(exported.content, 'utf-8')} bytes).`,
            },
          ],
          structuredContent: structured,
        };
      }

      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    } catch (err) {
      if (err instanceof McpError) throw err;
      return errorToolResult(err instanceof Error ? err.message : String(err));
    }
  });

  return server;
}

function canonicalPath(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const selfPath = canonicalPath(fileURLToPath(import.meta.url));
  const entryPath = canonicalPath(process.argv[1]);
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath;
}

if (isDirectRun()) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  const server = createMcpServer(cliOpts);
  const transport = new StdioServerTransport();
  server.connect(transport).catch((err) => {
    console.error('[agy-context-meter:mcp-server] Fatal error:', err);
    process.exit(1);
  });
}
