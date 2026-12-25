export type CategoryKey =
  | 'baseline'
  | 'user'
  | 'thinking'
  | 'assistant'
  | 'toolCalls'
  | 'toolResults'
  | 'system';

export type CurrencyCode = 'USD' | 'CNY';
export type LanguageCode = 'zh' | 'en';
export type BrowserScope = 'active' | 'step' | 'all';
export type TimelineGranularity = 'step' | 'turn';
export type TimelineMode = 'total' | 'delta';
export type InsightsRange = 'today' | '7d' | '30d' | 'all';
export type DefaultRangeSetting = 'last' | InsightsRange;
export type HeatmapRange = 'auto' | '3m' | '6m' | '1y';

export type CategoryBreakdown = Record<CategoryKey, number>;

export interface ModelPriceRule {
  id?: string;
  pattern?: string;
  label?: string;
  contextWindow?: number;
  inputPerM: number;
  inputLongPerM: number;
  cacheReadPerM: number;
  outputPerM: number;
  outputLongPerM: number;
  isBuiltIn?: boolean;
  isOverridden?: boolean;
  isCustom?: boolean;
  isFallback?: boolean;
}

export interface Settings {
  currency: CurrencyCode;
  usdToCny: number;
  language: LanguageCode;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  defaultRange: DefaultRangeSetting;
  lastViewedRange: InsightsRange;
  heatmapRange: HeatmapRange;
  customPrices: Record<string, ModelPriceRule>;
  customContextWindows: Record<string, number>;
  projectAliases: Record<string, string>;
}

export interface CostMetrics {
  uncachedInputTokens: number;
  cacheReadTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  inputCostUsd: number;
  cacheReadCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
  cacheSavingsUsd: number;
  cacheHitRate: number;
}

export interface ContextOccupancy {
  usedTokens: number;
  maxTokens: number;
  percent: number;
  model: string;
  lastStepIndex: number;
  compactionCount: number;
  breakdown: CategoryBreakdown;
  estimatedAligned: boolean;
}

export interface TimelineEventFlags {
  compaction?: boolean;
  postCompaction?: boolean;
  error?: boolean;
  modelSwitch?: boolean;
  subagent?: boolean;
}

export interface TimelinePoint {
  index: number;
  stepIndex: number;
  turnIndex: number;
  label: string;
  timestamp?: string;
  model: string;
  promptTokens: number;
  outputTokens: number;
  deltaTokens: number;
  costUsd: number;
  cacheReadTokens: number;
  breakdown: CategoryBreakdown;
  flags: TimelineEventFlags;
  stepCount?: number;
}

export interface TimingBreakdown {
  modelMs: number;
  toolMs: number;
  totalMs: number;
  avgModelMs: number;
  avgToolMs: number;
  llmCalls: number;
  toolCalls: number;
  turns: number;
}

export interface BrowserEntry {
  id: string;
  stepIndex: number;
  turnIndex: number;
  category: CategoryKey;
  kind: string;
  label: string;
  snippet: string;
  tokens: number;
  rawTokens?: number;
  bytes?: number;
  timestamp?: string;
  model?: string;
  toolName?: string;
  isCompaction?: boolean;
  isError?: boolean;
  isSynthetic?: boolean;
  hasFullContent?: boolean;
  inActiveSegment: boolean;
}

export interface BrowserStepOption {
  stepIndex: number;
  turnIndex?: number;
  kind?: string;
  model?: string;
  promptTokens?: number;
  isCompaction?: boolean;
}

export interface BrowserViewData {
  scope: BrowserScope;
  stepIndex?: number | null;
  totalTokens: number;
  breakdown: CategoryBreakdown;
  entries: BrowserEntry[];
  availableSteps: number[];
  availableStepOptions?: BrowserStepOption[];
}

export interface FileActivityItem {
  path: string;
  reads: number;
  writes: number;
  edits: number;
  totalOps: number;
  lastStepIndex: number;
  lastTimestamp?: string;
}

export interface CommandActivityItem {
  stepIndex: number;
  command: string;
  exitCode: number | null;
  durationMs: number | null;
  status: 'ok' | 'error' | 'running' | 'unknown';
  timestamp?: string;
}

export interface StepCostRow {
  stepIndex: number;
  turnIndex: number;
  model: string;
  timestamp?: string;
  isCompaction?: boolean;
  promptTokens: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  cacheSavingsUsd: number;
  tierOver200k?: boolean;
}

export interface TurnCostRow {
  turnIndex: number;
  label: string;
  timestamp?: string;
  promptTokens: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  cacheSavingsUsd: number;
  stepCount: number;
  models: string[];
  steps: StepCostRow[];
}

export interface ModelCostSummary {
  model: string;
  label?: string;
  calls: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  cacheSavingsUsd: number;
  sharePercent: number;
}

export interface BudgetStatus {
  todayUsd: number;
  dailyBudgetUsd: number;
  dailyPercent: number;
  monthUsd: number;
  monthlyBudgetUsd: number;
  monthlyPercent: number;
}

export interface FleetNode {
  conversationId: string;
  parentConversationId?: string | null;
  rootConversationId: string;
  title: string;
  swarmTitle?: string;
  role?: string;
  model?: string;
  runState?: string;
  isCurrent?: boolean;
  isSubagent?: boolean;
  turns: number;
  steps: number;
  ownTokens: number;
  ownCostUsd: number;
  ownCacheSavingsUsd?: number;
  rollupTokens: number;
  rollupCostUsd: number;
  rollupCacheSavingsUsd?: number;
  agentCount?: number;
  subagentCount?: number;
  contextPercent?: number;
  children: FleetNode[];
}

export interface SessionAnalysis {
  conversationId: string;
  rootConversationId?: string;
  parentConversationId?: string | null;
  title: string;
  projectId?: string | null;
  projectName?: string;
  runState?: string;
  updatedAt?: string;
  etag?: string;
  unchanged?: boolean;
  model: string;
  currency?: CurrencyCode;
  usdToCny?: number;
  language?: LanguageCode;
  occupancy: ContextOccupancy;
  cost: CostMetrics;
  timeline: {
    steps: TimelinePoint[];
    turns: TimelinePoint[];
  };
  timing: TimingBreakdown;
  browser: BrowserViewData;
  fileActivity: FileActivityItem[];
  commandActivity: CommandActivityItem[];
  turnCosts: TurnCostRow[];
  modelSummary: ModelCostSummary[];
  budget: BudgetStatus;
  fleet: FleetNode | null;
  settings?: Settings;
  defaultPricing?: ModelPriceRule[];
}

export interface StepContentResponse {
  conversationId: string;
  stepIndex: number;
  kind: string;
  timestamp?: string;
  model?: string;
  truncated: boolean;
  byteLength: number;
  maxBytes?: number;
  parsed?: {
    thinking?: string;
    content?: string;
    toolCalls?: Array<{ name: string; args?: unknown }>;
    exitCode?: number | null;
    error?: string;
    raw?: unknown;
  };
  rawText: string;
}

export interface DailyTrendPoint {
  date: string; // YYYY-MM-DD
  costUsd: number;
  tokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  sessions: number;
  calls: number;
}

export interface HeatmapCell {
  date: string; // YYYY-MM-DD
  weekday: number; // JS 0=Sun..6=Sat (legacy compat)
  dayOfWeekMon?: number; // 0=Mon..6=Sun
  weekIndex?: number; // 0..52
  costUsd: number;
  tokens: number;
  steps?: number;
  sessions: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HeatmapMeta {
  startDate: string | null;
  endDate: string | null;
  maxCostUsd: number;
  maxTokens: number;
  totalWeeks: number;
  firstActiveDate: string | null;
  activeDays: number;
  activeSpanWeeks: number;
}

export interface ToolRankItem {
  name: string;
  count: number;
  errorCount?: number;
  avgMs?: number;
  sharePercent: number;
}

export interface CommandSummaryStats {
  total: number;
  succeeded: number;
  failed: number;
  running: number;
  totalDurationMs: number;
}

export interface RootSessionCardItem {
  conversationId: string;
  rootConversationId: string;
  title: string;
  swarmTitle?: string;
  projectId: string | null;
  projectName: string;
  model: string;
  updatedAt: string;
  turns: number;
  steps: number;
  subagentCount: number;
  totalCostUsd: number;
  ownCostUsd?: number;
  cacheSavingsUsd: number;
  totalTokens: number;
  ownTokens?: number;
  cacheHitRate: number;
  contextPercent: number;
  usedContextTokens: number;
  maxContextTokens: number;
  breakdown: CategoryBreakdown;
  dates?: string[];
  fleet?: FleetNode | null;
}

export interface GlobalInsightsResponse {
  range: InsightsRange;
  selectedDate?: string | null;
  generatedAt: string;
  currency?: CurrencyCode;
  usdToCny?: number;
  language?: LanguageCode;
  kpis: {
    totalCostUsd: number;
    cacheSavingsUsd: number;
    totalTokens: number;
    uncachedInputTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    avgCacheHitRate: number;
    activeSessions: number;
    totalConversations: number;
    totalTurns: number;
    totalSteps: number;
    totalToolCalls: number;
    totalCommands: number;
  };
  budget: BudgetStatus;
  dailyTrend: DailyTrendPoint[];
  heatmap: HeatmapCell[];
  heatmapMeta?: HeatmapMeta;
  modelRanking: ModelCostSummary[];
  composition: CategoryBreakdown;
  topTools: ToolRankItem[];
  topCommands: ToolRankItem[];
  commandSummary?: CommandSummaryStats;
  sessions: RootSessionCardItem[];
  projects: Array<{ projectId: string; label: string; rawPath?: string }>;
  settings?: Settings;
  defaultPricing?: ModelPriceRule[];
}

export interface SidecarWindowApi {
  conversationId?: string;
  fetch?: typeof fetch;
  ui?: {
    toggleConversation?: (conversationId: string) => void;
    toggleAuxPane?: (opts: { tabType: string; uri: string }) => void;
  };
}

declare global {
  interface Window {
    sidecar?: SidecarWindowApi;
    __ANTIGRAVITY_SIDECAR_SEARCH__?: string;
  }
}
