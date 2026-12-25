export const INSIGHTS_RESOURCE_URI = 'ui://agy-context-meter/insights.html';
export const MCP_APP_MIME = 'text/html;profile=mcp-app';
export const MAX_HTML_BYTES = 10 * 1024 * 1024; // 10 MiB MCP App spec ceiling
export const MAX_OPEN_INSIGHTS_BYTES = 96 * 1024; // Strictly < 100 KB
export const MAX_TOOL_RESULT_BYTES = 920 * 1024; // Strictly < 1 MiB with JSON-RPC envelope headroom

export const INSIGHTS_RESOURCE = Object.freeze({
  uri: INSIGHTS_RESOURCE_URI,
  name: 'AGY Context & Cost Insights',
  description:
    'Interactive full-page dashboard showing cross-session cost trends, 53-week GitHub-style activity heatmap, 7-category context breakdown, Fleet rollup, and editable pricing/budget settings.',
  mimeType: MCP_APP_MIME,
  _meta: {
    ui: {
      prefersBorder: false,
    },
  },
});

export const APP_ONLY_META = Object.freeze({
  ui: {
    visibility: ['app'],
  },
});

export const OPEN_INSIGHTS_META = Object.freeze({
  ui: {
    resourceUri: INSIGHTS_RESOURCE_URI,
    visibility: ['app'],
  },
  'com.google.antigravity/ui': {
    entrypoints: [
      {
        type: 'global',
        title: '上下文与费用',
      },
    ],
  },
});

export const MCP_TOOLS = Object.freeze([
  {
    name: 'open_insights',
    title: '上下文与费用',
    description:
      'Open the AGY Context & Cost full-page insights dashboard with an initial KPI snapshot and 53-week activity heatmap. When range is omitted, resolves the default range from saved settings.',
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          enum: ['today', '7d', '30d', 'all'],
          description: 'Time window filter (when omitted, resolved from saved settings defaultRange / lastViewedRange).',
        },
        date: {
          type: 'string',
          description: 'Optional YYYY-MM-DD date cross-filter.',
        },
        projectId: {
          type: 'string',
          description: 'Optional project filter.',
        },
        query: {
          type: 'string',
          description: 'Optional search query for session titles/models.',
        },
      },
      additionalProperties: false,
    },
    _meta: OPEN_INSIGHTS_META,
  },
  {
    name: 'get_insights',
    title: 'Get Global Insights',
    description:
      'Fetch cross-session KPIs, daily trends, 53-week calendar-aligned activity heatmap, model & tool rankings, composition donut, and root-rolled-up session cards. When range is omitted, resolves from saved settings.',
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          enum: ['today', '7d', '30d', 'all'],
          description: 'Optional time window filter; omitted resolves from saved settings.',
        },
        date: { type: 'string' },
        projectId: { type: 'string' },
        query: { type: 'string' },
        sortBy: {
          type: 'string',
          enum: ['recent', 'cost', 'tokens', 'context'],
        },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
      additionalProperties: false,
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'get_session_detail',
    title: 'Get Session Detail',
    description:
      'Analyze a single conversation and its Fleet subtree for the detail drawer.',
    inputSchema: {
      type: 'object',
      required: ['conversationId'],
      properties: {
        conversationId: { type: 'string', minLength: 8, maxLength: 128 },
        scope: { type: 'string', enum: ['active', 'step', 'all'] },
        stepIndex: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'get_step_content',
    title: 'Get Step Content',
    description:
      'Lazily read the full content of a single transcript step from transcript_full.jsonl by byte offset.',
    inputSchema: {
      type: 'object',
      required: ['conversationId', 'stepIndex'],
      properties: {
        conversationId: { type: 'string', minLength: 8, maxLength: 128 },
        stepIndex: { type: 'integer', minimum: 0 },
        maxBytes: { type: 'integer', minimum: 1024, maximum: 524288 },
      },
      additionalProperties: false,
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'get_settings',
    title: 'Get Settings',
    description:
      'Read current plugin settings (currency, FX rate, language, budgets, custom pricing, project aliases) and effective pricing table.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'save_settings',
    title: 'Save Settings',
    description:
      'Validate and atomically save updated plugin settings to settings.json.',
    inputSchema: {
      type: 'object',
      properties: {
        settings: { type: 'object' },
        replace: { type: 'boolean' },
        currency: { type: 'string', enum: ['USD', 'CNY'] },
        usdToCny: { type: 'number', exclusiveMinimum: 0 },
        language: { type: 'string', enum: ['zh', 'en'] },
        dailyBudgetUsd: { type: 'number', minimum: 0 },
        monthlyBudgetUsd: { type: 'number', minimum: 0 },
        defaultRange: { type: 'string', enum: ['last', 'today', '7d', '30d', 'all'] },
        lastViewedRange: { type: 'string', enum: ['today', '7d', '30d', 'all'] },
        heatmapRange: { type: 'string', enum: ['auto', '3m', '6m', '1y'] },
        customPrices: { type: 'object' },
        customContextWindows: { type: 'object' },
        projectAliases: { type: 'object' },
      },
      additionalProperties: true,
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'export_insights',
    title: 'Export Insights',
    description:
      'Export filtered global insights or a single conversation as JSON or CSV.',
    inputSchema: {
      type: 'object',
      properties: {
        range: { type: 'string', enum: ['today', '7d', '30d', 'all'] },
        date: { type: 'string' },
        projectId: { type: 'string' },
        query: { type: 'string' },
        conversationId: { type: 'string', minLength: 8, maxLength: 128 },
        format: { type: 'string', enum: ['json', 'csv'] },
      },
      additionalProperties: false,
    },
    _meta: APP_ONLY_META,
  },
]);

export function jsonByteLength(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), 'utf-8');
}

function compactFleetNode(node) {
  if (!node || typeof node !== 'object') return node;
  return {
    ...node,
    children: Array.isArray(node.children) ? node.children.map(compactFleetNode) : [],
  };
}

function shallowFleetSession(node) {
  if (!node || typeof node !== 'object') return node;
  return {
    ...node,
    children: [],
  };
}

export function compactOpenInsightsPayload(insights) {
  const compact = {
    generatedAt: insights.generatedAt,
    range: insights.range,
    date: insights.date ?? null,
    projectId: insights.projectId ?? null,
    query: insights.query ?? '',
    sortBy: insights.sortBy ?? 'recent',
    currency: insights.currency,
    usdToCny: insights.usdToCny,
    language: insights.language,
    lsStatus: insights.lsStatus,
    kpis: insights.kpis,
    budget: insights.budget,
    dailyTrends: Array.isArray(insights.dailyTrends) ? insights.dailyTrends.slice(-30) : [],
    heatmap: insights.heatmap
      ? {
          ...insights.heatmap,
          days: Array.isArray(insights.heatmap.days) ? [...insights.heatmap.days] : [],
        }
      : {
          startDate: null,
          endDate: null,
          maxCostUsd: 0,
          maxTokens: 0,
          totalWeeks: 0,
          firstActiveDate: null,
          activeDays: 0,
          activeSpanWeeks: 0,
          days: [],
        },
    modelRanking: Array.isArray(insights.modelRanking) ? insights.modelRanking.slice(0, 10) : [],
    composition: insights.composition,
    topTools: Array.isArray(insights.topTools) ? insights.topTools.slice(0, 10) : [],
    commandSummary: insights.commandSummary,
    projects: Array.isArray(insights.projects) ? insights.projects.slice(0, 30) : [],
    sessions: Array.isArray(insights.sessions)
      ? insights.sessions.slice(0, 20).map(compactFleetNode)
      : [],
    totalSessionCards: Array.isArray(insights.sessions) ? insights.sessions.length : 0,
    settings: insights.settings,
  };

  // Preserve full 53-week heatmap, Fleet children & swarmTitle whenever within < 96 KB budget;
  // only trim tail sessions/dailyTrends/projects first, and trim heatmap to 26 weeks (182 days) last.
  while (compact.sessions.length > 5 && jsonByteLength(compact) > MAX_OPEN_INSIGHTS_BYTES) {
    compact.sessions = compact.sessions.slice(0, Math.floor(compact.sessions.length * 0.7));
    compact.truncated = true;
  }
  if (jsonByteLength(compact) > MAX_OPEN_INSIGHTS_BYTES) {
    compact.sessions = compact.sessions.map(shallowFleetSession);
    compact.truncated = true;
  }
  while (compact.sessions.length > 0 && jsonByteLength(compact) > MAX_OPEN_INSIGHTS_BYTES) {
    compact.sessions = compact.sessions.slice(0, Math.floor(compact.sessions.length / 2));
    compact.truncated = true;
  }
  if (jsonByteLength(compact) > MAX_OPEN_INSIGHTS_BYTES) {
    compact.dailyTrends = compact.dailyTrends.slice(-14);
    compact.projects = compact.projects.slice(0, 10);
    compact.truncated = true;
  }
  if (
    jsonByteLength(compact) > MAX_OPEN_INSIGHTS_BYTES &&
    Array.isArray(compact.heatmap?.days) &&
    compact.heatmap.days.length > 182
  ) {
    compact.heatmap = {
      ...compact.heatmap,
      days: compact.heatmap.days.slice(-182),
    };
    compact.truncated = true;
  }
  return compact;
}

export function boundToolPayload(payload, maxBytes = MAX_TOOL_RESULT_BYTES) {
  if (jsonByteLength(payload) <= maxBytes) return payload;
  const copy = { ...payload, truncated: true };

  if (Array.isArray(copy.sessions)) {
    // First trim older sessions while keeping recent Fleet children intact
    while (copy.sessions.length > 10 && jsonByteLength(copy) > maxBytes) {
      copy.sessions = copy.sessions.slice(0, Math.floor(copy.sessions.length * 0.75));
    }
    // Only strip deep Fleet children as a last resort if still over 1 MiB
    if (jsonByteLength(copy) > maxBytes) {
      copy.sessions = copy.sessions.map(shallowFleetSession);
    }
    while (copy.sessions.length > 5 && jsonByteLength(copy) > maxBytes) {
      copy.sessions = copy.sessions.slice(0, Math.floor(copy.sessions.length * 0.7));
    }
  }
  if (typeof copy.content === 'string' && jsonByteLength(copy) > maxBytes) {
    const budget = Math.max(4096, maxBytes - 16384);
    copy.content = copy.content.slice(0, budget);
  }
  if (typeof copy.thinking === 'string' && jsonByteLength(copy) > maxBytes) {
    const budget = Math.max(4096, maxBytes - 16384);
    copy.thinking = copy.thinking.slice(0, budget);
  }
  if (copy.browser && Array.isArray(copy.browser.items) && jsonByteLength(copy) > maxBytes) {
    copy.browser = {
      ...copy.browser,
      items: copy.browser.items.slice(-200),
      truncated: true,
    };
  }
  if (copy.timeline && Array.isArray(copy.timeline.steps) && jsonByteLength(copy) > maxBytes) {
    copy.timeline = {
      ...copy.timeline,
      steps: copy.timeline.steps.slice(-250),
      truncated: true,
    };
  }
  return copy;
}

export function normalizeSettingsPatch(raw) {
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
        ? raw.settings
        : raw
      : {};
  const patch = { ...input };
  delete patch.replace;
  delete patch.settings;

  if (patch.customPrices && typeof patch.customPrices === 'object' && !Array.isArray(patch.customPrices)) {
    const mapped = {};
    for (const [k, v] of Object.entries(patch.customPrices)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        mapped[k] = v;
        continue;
      }
      const entry = { ...v };
      if (entry.inputLongPerM === undefined && entry.inputOver200kPerM !== undefined) {
        entry.inputLongPerM = entry.inputOver200kPerM;
      }
      if (entry.outputLongPerM === undefined && entry.outputOver200kPerM !== undefined) {
        entry.outputLongPerM = entry.outputOver200kPerM;
      }
      mapped[k] = entry;
    }
    patch.customPrices = mapped;
  }

  return patch;
}
