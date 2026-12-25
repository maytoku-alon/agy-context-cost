# `@agy-context-meter/core` Contract

Pure Node 24 ESM core library with **zero external runtime npm dependencies**.
Import everything from `@agy-context-meter/core` (`packages/core/src/index.js`).

---

## 1. Constants & Shared Enums

### `CONTEXT_CATEGORIES` (Unified 7 Categories — strict order everywhere)
```ts
export type ContextCategory =
  | 'baseline'     // System prompt & tool definitions baseline
  | 'user'         // USER_INPUT
  | 'thinking'     // PLANNER_RESPONSE.thinking
  | 'assistant'    // PLANNER_RESPONSE.content
  | 'toolCalls'    // PLANNER_RESPONSE.tool_calls
  | 'toolResults'  // GENERIC tool outputs
  | 'system';      // SYSTEM_MESSAGE + CHECKPOINT summary + ERROR_MESSAGE

export type CategoryBreakdown = Record<ContextCategory, number>;
```

- `ANALYZER_VERSION = 2`
- `LONG_CONTEXT_THRESHOLD = 200_000`
- `DEFAULT_USD_TO_CNY = 7.25`
- `DEFAULT_MAX_STEP_BYTES = 524_288` (512 KiB)
- `DEFAULT_SETTINGS`:
  ```json
  {
    "currency": "USD",
    "usdToCny": 7.25,
    "language": "zh",
    "dailyBudgetUsd": 10,
    "monthlyBudgetUsd": 100,
    "defaultRange": "last",
    "lastViewedRange": "all",
    "heatmapRange": "auto",
    "customPrices": {},
    "customContextWindows": {},
    "projectAliases": {}
  }
  ```

---

## 2. Primary High-Level Facade Functions (for Sidecar & MCP Server)

All functions accept an optional `opts` object supporting:
```ts
interface CoreDirOpts {
  appDataDir?: string;    // overrides AGY_METER_APP_DATA_DIR / ANTIGRAVITY_SIDECAR_APP_DATA_DIR / ANTIGRAVITY_APP_DATA_DIR / ANTIGRAVITY_EXECUTABLE_DATA_DIR ancestor / ~/.gemini/antigravity
  brainRoot?: string;     // overrides <appDataDir>/brain
  pluginDataDir?: string; // overrides AGY_METER_DATA_DIR / PLUGIN_DATA / <appDataDir>/plugin_data/agy-context-meter
  lsAddress?: string;     // overrides ANTIGRAVITY_LS_ADDRESS
  csrfToken?: string;     // overrides ANTIGRAVITY_CSRF_TOKEN
  disableLs?: boolean;    // force disk-only fallback
  now?: Date | number | string; // optional clock override for tests
}
```

### 2.1 `getSessionDetail(conversationId, opts?)`
Used by Sidecar `GET /api/session` and MCP `get_session_detail`.

- **Args**:
  - `conversationId: string` — strict UUID (throws `Error` with `err.code = 'EINVALID_ID'` if invalid).
  - `opts`: `CoreDirOpts & { etag?: string | null, scope?: 'active' | 'step' | 'all', stepIndex?: number | null, settings?: Settings }`
- **Returns**: `Promise<null | { unchanged: true, etag: string } | SessionDetail>`
  - Returns `null` if no transcript exists for `conversationId`.
  - Returns `{ unchanged: true, etag }` when `opts.etag` matches.
  - Otherwise returns `SessionDetail`:
    ```ts
    interface SessionDetail {
      unchanged: false;
      etag: string;
      generatedAt: string;
      analyzerVersion: number;
      conversationId: string;
      title: string;
      projectId: string;          // LS projectId, "disk:<label>", or "ungrouped"
      projectName: string;        // alias > inferred workspace root > fallback
      runState: string;           // "RUN_STATE_IDLE" | "RUN_STATE_RUNNING" | "RUN_STATE_CANCELLING"
      archived: boolean;
      parentConversationId: string | null;
      rootConversationId: string;
      isSubagent: boolean;
      swarmRole: string | null;
      swarmTitle: string | null;
      currency: 'USD' | 'CNY';
      usdToCny: number;
      language: 'zh' | 'en';
      lsStatus: { available: boolean; source: 'ls' | 'disk'; error?: string | null };

      createdAt: string | null;
      updatedAt: string | null;
      primaryModel: string;
      primaryModelLabel: string;
      modelsUsed: string[];
      firstUserTitle: string;
      turnCount: number;
      stepCount: number;          // billed LLM + billed compaction steps
      rawStepCount: number;
      compactionCount: number;
      errorCount: number;

      activeContext: {
        promptTokens: number;     // exact (input_tokens ?? 0) + (cache_read_tokens ?? 0)
        contextWindow: number;
        occupancyPercent: number; // 0..100+
        categories: CategoryBreakdown; // guaranteed sum === promptTokens
        latestStepIndex: number | null;
        segmentIndex: number;
        compactionCount: number;
        isAlignedEstimate: true;
      };

      timeline: {
        steps: TimelineStepPoint[];
        turns: TimelineTurnPoint[];
      };

      timing: {
        modelMs: number;
        toolMs: number;           // merged wall-clock ms (no parallel double-count)
        toolTotalMs: number;      // cumulative tool compute ms
        totalActiveMs: number;    // modelMs + toolMs
        modelPercent: number;
        toolPercent: number;
        avgModelStepMs: number;
        avgToolCallMs: number;
        toolCallCount: number;
        byTool: Array<{ name: string; count: number; totalMs: number; avgMs: number }>;
      };

      fileActivity: {
        totalReads: number;
        totalWrites: number;
        totalEdits: number;
        uniqueFiles: number;
        files: Array<{
          path: string;
          basename: string;
          readCount: number;
          writeCount: number;
          editCount: number;
          totalOps: number;
          lastStepIndex: number;
          lastTimestamp: string | null;
        }>;
      };

      commandActivity: {
        total: number;
        succeeded: number;
        failed: number;
        running: number;
        totalDurationMs: number;
        commands: Array<{
          stepIndex: number;
          callStepIndex: number | null;
          command: string;
          summary: string;
          exitCode: number | null;
          durationMs: number | null;
          status: 'success' | 'error' | 'running' | 'background';
          timestamp: string | null;
        }>;
      };

      cost: {
        totalUsd: number;
        totalCny: number;
        inputUsd: number;
        cacheReadUsd: number;
        outputUsd: number;
        cacheSavingsUsd: number;
        cacheSavingsCny: number;
        displayTotal: { usd: number; cny: number; currency: 'USD' | 'CNY'; symbol: '$' | '¥'; displayAmount: number };
        tokens: {
          input: number;
          cacheRead: number;
          output: number;
          total: number;
          cacheHitRate: number;   // 0..1
        };
        byModel: Array<{
          model: string;
          label: string;
          contextWindow: number;
          isFallback: boolean;
          steps: number;
          inputTokens: number;
          cacheReadTokens: number;
          outputTokens: number;
          totalTokens: number;
          cacheHitRate: number;
          costUsd: number;
          inputCostUsd: number;
          cacheReadCostUsd: number;
          outputCostUsd: number;
          cacheSavingsUsd: number;
        }>;
        byTurn: Array<{
          turnIndex: number;
          label: string;
          timestamp: string | null;
          stepCount: number;
          models: string[];
          inputTokens: number;
          cacheReadTokens: number;
          outputTokens: number;
          totalTokens: number;
          cacheHitRate: number;
          costUsd: number;
          cacheSavingsUsd: number;
          hasCompaction: boolean;
          steps: Array<{
            stepIndex: number;
            kind: 'llm' | 'compaction';
            model: string;
            timestamp: string | null;
            promptTokens: number;
            inputTokens: number;
            cacheReadTokens: number;
            outputTokens: number;
            cacheHitRate: number;
            isLongContext: boolean;
            costUsd: number;
            inputCostUsd: number;
            cacheReadCostUsd: number;
            outputCostUsd: number;
            cacheSavingsUsd: number;
          }>;
        }>;
      };

      browser: ContextBrowserPayload;
      budget: BudgetStatus;
      fleet: FleetView;
    }
    ```

#### `TimelineStepPoint` & `TimelineTurnPoint`
```ts
interface TimelineEvents {
  compaction: boolean;      // billed CHECKPOINT or first step after non-billed CHECKPOINT
  postCompaction: boolean;  // first step after a compaction (negative delta drop)
  error: boolean;           // ERROR_MESSAGE before step or row.error
  modelSwitch: boolean;     // model changed vs previous billed step
  subagent: boolean;        // invoked invoke_subagent or swarm add
}

interface TimelineStepPoint {
  index: number;
  stepIndex: number;
  turnIndex: number;
  timestamp: string | null;
  kind: 'llm' | 'compaction';
  model: string;
  promptTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  deltaTokens: number;              // signed: +growth or -compaction drop
  categories: CategoryBreakdown;    // sums to promptTokens
  deltaCategories: CategoryBreakdown; // signed diffs; sums to deltaTokens
  costUsd: number;
  inputCostUsd: number;
  cacheReadCostUsd: number;
  outputCostUsd: number;
  cacheSavingsUsd: number;
  isLongContext: boolean;
  segmentIndex: number;
  events: TimelineEvents;
}

interface TimelineTurnPoint {
  turnIndex: number;
  label: string;
  startStepIndex: number;
  endStepIndex: number;
  timestamp: string | null;
  stepCount: number;
  models: string[];
  promptTokens: number;
  peakPromptTokens: number;
  deltaTokens: number;
  categories: CategoryBreakdown;
  deltaCategories: CategoryBreakdown;
  totalInputTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  costUsd: number;
  cacheSavingsUsd: number;
  events: TimelineEvents;
}
```

#### `ContextBrowserPayload` (3 modes: `'active' | 'step' | 'all'`)
```ts
interface ContextBrowserPayload {
  scope: 'active' | 'step' | 'all';
  stepIndex: number | null;
  totalTokens: number;              // in 'active', equals activeContext.promptTokens 1:1
  categories: CategoryBreakdown;    // in 'active', equals activeContext.categories 1:1
  compactionCount: number;
  segmentIndex: number;
  isAlignedEstimate: boolean;
  items: Array<{
    id: string;
    stepIndex: number;              // -1 for synthetic baseline
    category: ContextCategory;
    type: string;                   // 'BASELINE' | 'USER_INPUT' | 'PLANNER_RESPONSE' | 'GENERIC' | ...
    toolName: string | null;
    label: string;
    preview: string;
    tokens: number;                 // sums to categories[cat] and grand sum === totalTokens
    rawTokens: number;
    percent: number;                // 0..100
    timestamp: string | null;
    segmentIndex: number;
    compacted: boolean;
    isSynthetic: boolean;
    hasFullContent: boolean;
  }>;
  availableSteps: Array<{
    stepIndex: number;
    turnIndex: number;
    kind: 'llm' | 'compaction';
    model: string;
    promptTokens: number;
    timestamp: string | null;
    segmentIndex: number;
    isCompaction: boolean;
  }>;
}
```

---

### 2.2 `getStepContent(conversationId, stepIndex, opts?)`
Used by Sidecar `GET /api/step` and MCP `get_step_content`.
Uses cached byte offset in `<pluginDataDir>/cache/sessions/<convId>.json` for $O(1)$ seek into `transcript_full.jsonl` (falling back to single-pass scan). Enforces `maxBytes` (default 512 KiB).

- **Returns**: `Promise<null | StepFullContent>`
```ts
interface StepFullContent {
  conversationId: string;
  stepIndex: number;
  type: string;
  source: string | null;
  status: string | null;
  createdAt: string | null;
  model: string | null;
  inputTokens: number | null;
  cacheReadTokens: number | null;
  outputTokens: number | null;
  exitCode: number | null;
  content: string | null;
  thinking: string | null;
  toolCalls: Array<{ name: string; args: Record<string, unknown> }> | null;
  error: string | null;
  truncated: boolean;
  totalBytes: number;
  returnedBytes: number;
  sourceFile: 'transcript_full.jsonl' | 'transcript.jsonl';
}
```

---

### 2.3 `getGlobalInsights(opts?)`
Used by MCP `get_insights` / `open_insights` and Sidecar `GET /api/insights`.

- **Args**:
  `opts: CoreDirOpts & { range?: 'today' | '7d' | '30d' | 'all', date?: string | null, projectId?: string | null, query?: string, sortBy?: 'recent' | 'cost' | 'tokens' | 'context', settings?: Settings }`
- **Returns**: `Promise<GlobalInsights>`
```ts
interface BudgetMeter {
  spentUsd: number;
  spentCny: number;
  budgetUsd: number;
  budgetCny: number;
  remainingUsd: number;
  remainingCny: number;
  percent: number;
  isWarning: boolean;     // 80% <= percent < 100%
  isOverBudget: boolean;  // spentUsd >= budgetUsd && budgetUsd > 0
}

interface BudgetStatus {
  todayDate: string;      // local YYYY-MM-DD
  currentMonth: string;   // local YYYY-MM
  daily: BudgetMeter;
  monthly: BudgetMeter;
}

interface FleetNode {
  conversationId: string;
  rootConversationId: string;
  parentConversationId: string | null;
  isSubagent: boolean;
  depth: number;
  title: string;
  swarmRole: string | null;
  swarmTitle: string | null;
  subagentRole: string | null;
  projectId: string;
  projectName: string;
  isUngrouped: boolean;
  primaryModel: string;
  modelsUsed: string[];
  runState: string;
  archived: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  latestUpdatedAt: string | null;
  activeContext: {
    promptTokens: number;
    contextWindow: number;
    occupancyPercent: number;
    categories: CategoryBreakdown;
  };
  own: {
    costUsd: number;
    costCny: number;
    cacheSavingsUsd: number;
    cacheSavingsCny: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheHitRate: number;
    turns: number;
    steps: number;
    promptTokens: number;
    contextWindow: number;
    occupancyPercent: number;
    categories: CategoryBreakdown;
  };
  rollup: {
    costUsd: number;
    costCny: number;
    cacheSavingsUsd: number;
    cacheSavingsCny: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheHitRate: number;
    turns: number;
    steps: number;
    agentCount: number;
    subagentCount: number;
    categories: CategoryBreakdown;
  };
  children: FleetNode[];
}

interface FleetView {
  currentConversationId: string;
  rootConversationId: string;
  agentCount: number;
  subagentCount: number;
  rollup: FleetNode['rollup'] | null;
  root: FleetNode | null;
}

interface GlobalInsights {
  generatedAt: string;
  range: 'today' | '7d' | '30d' | 'all';
  date: string | null;
  projectId: string | null;
  query: string;
  sortBy: 'recent' | 'cost' | 'tokens' | 'context';
  currency: 'USD' | 'CNY';
  usdToCny: number;
  language: 'zh' | 'en';
  lsStatus: { available: boolean; source: 'ls' | 'disk'; error?: string | null };

  kpis: {
    totalCostUsd: number;
    totalCostCny: number;
    totalCacheSavingsUsd: number;
    totalCacheSavingsCny: number;
    totalTokens: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    avgCacheHitRate: number; // 0..1
    activeSessions: number;  // root session count
    totalConversations: number; // unique conversations incl. subagents
    rootSessions: number;
    subagentSessions: number;
    totalTurns: number;
    totalSteps: number;
    totalToolCalls: number;
    totalCommands: number;
  };

  budget: BudgetStatus;

  dailyTrends: Array<{
    date: string;            // YYYY-MM-DD
    costUsd: number;
    costCny: number;
    cacheSavingsUsd: number;
    totalTokens: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    steps: number;
    sessions: number;
  }>;

  heatmap: {
    startDate: string | null;
    endDate: string | null;
    maxCostUsd: number;
    maxTokens: number;
    totalWeeks: number;         // 53 (Mon–Sun calendar-aligned)
    firstActiveDate: string | null; // earliest YYYY-MM-DD in days with steps > 0
    activeDays: number;         // count of days with steps > 0
    activeSpanWeeks: number;    // 0 if none, else inclusive weeks from firstActiveDate's week to week 52 (1..53)
    days: Array<{
      date: string;             // YYYY-MM-DD (365–371 days = 53 Mon–Sun calendar weeks)
      weekday: number;          // JS 0=Sun..6=Sat
      dayOfWeekMon: number;     // 0=Mon..6=Sun (invariant: index % 7 === dayOfWeekMon)
      weekIndex: number;        // 0..52
      costUsd: number;
      totalTokens: number;
      steps: number;
      sessions: number;
      level: 0 | 1 | 2 | 3 | 4;
    }>;
  };

  modelRanking: Array<{
    model: string;
    label: string;
    costUsd: number;
    costCny: number;
    cacheSavingsUsd: number;
    totalTokens: number;
    inputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    cacheHitRate: number;
    steps: number;
    sessions: number;
    sharePercent: number;    // 0..100
  }>;

  composition: {
    totalTokens: number;
    categories: CategoryBreakdown;
    percentages: CategoryBreakdown; // 0..100
  };

  topTools: Array<{ name: string; count: number; totalMs: number; avgMs: number }>;
  commandSummary: { total: number; succeeded: number; failed: number; running: number; totalDurationMs: number };

  projects: Array<{
    projectId: string;
    projectName: string;
    isUngrouped: boolean;
    rootSessionCount: number;
    totalConversationCount: number;
    costUsd: number;
    costCny: number;
    totalTokens: number;
  }>;

  sessions: FleetNode[];     // Root-rolled-up session cards with nested Fleet trees
}
```

---

### 2.4 Settings & Pricing Functions
- `loadSettings(opts?) => Promise<Settings>`
- `saveSettings(patch, opts?) => Promise<Settings>` (atomic temp+rename write; pass `{ replace: true }` to reset omitted fields)
- `validateSettings(input, base?) => Settings`
- `resolveEffectiveRange(settings, explicitRange?) => 'today' | '7d' | '30d' | 'all'`
  - Priority: valid `explicitRange` > fixed `settings.defaultRange` (`today|7d|30d|all`) > valid `settings.lastViewedRange` > `'all'`.
- `buildActivityHeatmap(sessions, now?) => GlobalInsights['heatmap']`
- `getEffectivePricingTable(settings?) => Array<PricingTableRow>`
  ```ts
  interface PricingTableRow {
    id: string;
    pattern: string;
    label: string;
    contextWindow: number;
    inputPerM: number;
    inputLongPerM: number;
    cacheReadPerM: number;
    outputPerM: number;
    outputLongPerM: number;
    isBuiltIn: boolean;
    isOverridden: boolean;
    isCustom: boolean;
    isFallback?: boolean;
  }
  ```
- `resolveModelPricing(modelName, settings?)`
- `calculateStepCost({ model, inputTokens, cacheReadTokens, outputTokens }, settings?)`
- `convertCurrency(usd, settings?)`

Recommended `GET /api/settings` and MCP `get_settings` payload:
```json
{
  "settings": { "...Settings" },
  "pricingTable": [ "...PricingTableRow[]" ],
  "defaultSettings": { "...DEFAULT_SETTINGS" }
}
```

---

### 2.5 Export & Discovery Helpers
- `exportInsights(opts?) => Promise<{ format: 'json' | 'csv', mimeType: string, filename: string, content: string }>`
  - CSV columns: `conversationId,rootConversationId,parentConversationId,isSubagent,title,projectId,projectName,primaryModel,createdAt,updatedAt,turns,steps,inputTokens,cacheReadTokens,outputTokens,totalTokens,cacheHitRate,costUsd,costCny,cacheSavingsUsd,activePromptTokens,contextWindow`
- `exportSession(conversationId, opts?) => Promise<null | { format: 'json' | 'csv', mimeType: string, filename: string, content: string }>`
- `getLatestConversationId(opts?) => Promise<string | null>` (for Sidecar standalone preview default)
- `isValidConversationId(id)` / `assertValidConversationId(id)` (rejects path traversal & non-UUIDs with `err.code = 'EINVALID_ID'`)
- `resolvePaths(opts?) => { appDataDir, brainRoot, pluginDataDir, settingsPath, cacheDir, sessionCacheDir }`

---

## 3. Privacy & Cache Guarantee
`<pluginDataDir>/cache/sessions/<convId>.json` stores **ONLY** numeric token/timing counts, timestamps, UUIDs, model names, tool names, workspace folder label, numeric `billedSteps`, and `lineOffsets`.
**ZERO** raw conversation text, user prompts, assistant replies, thinking traces, tool outputs, or command arguments are ever written to disk under `<pluginDataDir>`.
