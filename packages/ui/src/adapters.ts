import { CATEGORY_ORDER, DEFAULT_SETTINGS, emptyBreakdown } from './constants';
import type {
  BrowserEntry,
  BrowserScope,
  BrowserStepOption,
  BrowserViewData,
  BudgetStatus,
  CategoryBreakdown,
  CategoryKey,
  CommandActivityItem,
  CommandSummaryStats,
  DailyTrendPoint,
  DefaultRangeSetting,
  FileActivityItem,
  FleetNode,
  GlobalInsightsResponse,
  HeatmapCell,
  HeatmapMeta,
  HeatmapRange,
  InsightsRange,
  ModelCostSummary,
  ModelPriceRule,
  RootSessionCardItem,
  SessionAnalysis,
  Settings,
  StepContentResponse,
  TimelinePoint,
  TimingBreakdown,
  ToolRankItem,
  TurnCostRow,
} from './types';

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function normalizeBreakdown(raw: unknown): CategoryBreakdown {
  const out = emptyBreakdown();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const key of CATEGORY_ORDER) {
    out[key] = Math.max(0, num(obj[key], 0));
  }
  return out;
}

export function normalizePricingRule(raw: unknown, fallbackPattern = '*'): ModelPriceRule {
  const r = rec(raw);
  const inputPerM = num(r.inputPerM, 1);
  const outputPerM = num(r.outputPerM, 5);
  return {
    id: r.id ? str(r.id) : undefined,
    pattern: str(r.pattern, fallbackPattern),
    label: str(r.label, str(r.pattern, fallbackPattern)),
    contextWindow: r.contextWindow != null ? num(r.contextWindow, 200_000) : 200_000,
    inputPerM,
    inputLongPerM: num(r.inputLongPerM ?? r.inputOver200kPerM, inputPerM),
    cacheReadPerM: num(r.cacheReadPerM, 0.1),
    outputPerM,
    outputLongPerM: num(r.outputLongPerM ?? r.outputOver200kPerM, outputPerM),
    isBuiltIn: Boolean(r.isBuiltIn),
    isOverridden: Boolean(r.isOverridden),
    isCustom: Boolean(r.isCustom),
    isFallback: Boolean(r.isFallback),
  };
}

export function normalizePricingTable(raw: unknown): ModelPriceRule[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.map((item) => normalizePricingRule(item));
}

const VALID_RANGES = new Set<InsightsRange>(['today', '7d', '30d', 'all']);
const VALID_DEFAULT_RANGES = new Set<DefaultRangeSetting>(['last', 'today', '7d', '30d', 'all']);
const VALID_HEATMAP_RANGES = new Set<HeatmapRange>(['auto', '3m', '6m', '1y']);

export function isValidInsightsRange(v: unknown): v is InsightsRange {
  return typeof v === 'string' && VALID_RANGES.has(v as InsightsRange);
}

export function resolveEffectiveRange(
  settings?: Partial<Settings> | null,
  explicitRange?: unknown,
): InsightsRange {
  if (isValidInsightsRange(explicitRange)) return explicitRange;
  if (settings && isValidInsightsRange(settings.defaultRange)) {
    return settings.defaultRange;
  }
  if (settings && isValidInsightsRange(settings.lastViewedRange)) {
    return settings.lastViewedRange;
  }
  return 'all';
}

function deriveDayOfWeekMon(dateStr: string, fallbackIdx: number): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const dt = new Date(`${dateStr}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime())) {
      return (dt.getUTCDay() + 6) % 7;
    }
  }
  return fallbackIdx % 7;
}

export function normalizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const s = raw as Record<string, unknown>;
  const rawCustomPrices = rec(s.customPrices);
  const customPrices: Record<string, ModelPriceRule> = {};
  for (const [pattern, rule] of Object.entries(rawCustomPrices)) {
    if (rule && typeof rule === 'object') {
      customPrices[pattern] = normalizePricingRule(rule, pattern);
    }
  }
  const defaultRange: DefaultRangeSetting =
    typeof s.defaultRange === 'string' && VALID_DEFAULT_RANGES.has(s.defaultRange as DefaultRangeSetting)
      ? (s.defaultRange as DefaultRangeSetting)
      : DEFAULT_SETTINGS.defaultRange;
  const lastViewedRange: InsightsRange = isValidInsightsRange(s.lastViewedRange)
    ? s.lastViewedRange
    : DEFAULT_SETTINGS.lastViewedRange;
  const heatmapRange: HeatmapRange =
    typeof s.heatmapRange === 'string' && VALID_HEATMAP_RANGES.has(s.heatmapRange as HeatmapRange)
      ? (s.heatmapRange as HeatmapRange)
      : DEFAULT_SETTINGS.heatmapRange;

  return {
    currency: s.currency === 'CNY' ? 'CNY' : 'USD',
    usdToCny: Math.max(0.01, num(s.usdToCny, DEFAULT_SETTINGS.usdToCny)),
    language: s.language === 'en' ? 'en' : 'zh',
    dailyBudgetUsd: Math.max(0, num(s.dailyBudgetUsd, DEFAULT_SETTINGS.dailyBudgetUsd)),
    monthlyBudgetUsd: Math.max(0, num(s.monthlyBudgetUsd, DEFAULT_SETTINGS.monthlyBudgetUsd)),
    defaultRange,
    lastViewedRange,
    heatmapRange,
    customPrices,
    customContextWindows:
      s.customContextWindows && typeof s.customContextWindows === 'object'
        ? (s.customContextWindows as Record<string, number>)
        : {},
    projectAliases:
      s.projectAliases && typeof s.projectAliases === 'object'
        ? (s.projectAliases as Record<string, string>)
        : {},
  };
}

function normalizeBudget(raw: unknown, settings?: Settings): BudgetStatus {
  const b = rec(raw);
  // CONTRACT.md shape: { daily: { spentUsd, budgetUsd, percent }, monthly: { spentUsd, budgetUsd, percent } }
  if (b.daily && typeof b.daily === 'object') {
    const daily = rec(b.daily);
    const monthly = rec(b.monthly);
    const dailyBudgetUsd = num(daily.budgetUsd ?? settings?.dailyBudgetUsd, 10);
    const monthlyBudgetUsd = num(monthly.budgetUsd ?? settings?.monthlyBudgetUsd, 100);
    const todayUsd = num(daily.spentUsd, 0);
    const monthUsd = num(monthly.spentUsd, 0);
    return {
      todayUsd,
      dailyBudgetUsd,
      dailyPercent:
        daily.percent != null
          ? num(daily.percent)
          : dailyBudgetUsd > 0
            ? (todayUsd / dailyBudgetUsd) * 100
            : 0,
      monthUsd,
      monthlyBudgetUsd,
      monthlyPercent:
        monthly.percent != null
          ? num(monthly.percent)
          : monthlyBudgetUsd > 0
            ? (monthUsd / monthlyBudgetUsd) * 100
            : 0,
    };
  }
  const dailyBudgetUsd = num(b.dailyBudgetUsd ?? settings?.dailyBudgetUsd, 10);
  const monthlyBudgetUsd = num(b.monthlyBudgetUsd ?? settings?.monthlyBudgetUsd, 100);
  const todayUsd = num(b.todayUsd ?? b.dailyUsd ?? b.dailyUsedUsd, 0);
  const monthUsd = num(b.monthUsd ?? b.monthlyUsd ?? b.monthlyUsedUsd, 0);
  return {
    todayUsd,
    dailyBudgetUsd,
    dailyPercent:
      b.dailyPercent != null
        ? num(b.dailyPercent)
        : dailyBudgetUsd > 0
          ? (todayUsd / dailyBudgetUsd) * 100
          : 0,
    monthUsd,
    monthlyBudgetUsd,
    monthlyPercent:
      b.monthlyPercent != null
        ? num(b.monthlyPercent)
        : monthlyBudgetUsd > 0
          ? (monthUsd / monthlyBudgetUsd) * 100
          : 0,
  };
}

function normalizeFleetNode(raw: unknown, currentConversationId?: string): FleetNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const n = rec(raw);
  // Support CONTRACT.md FleetView wrapper: { currentConversationId, root: FleetNode }
  if ('root' in n && !('conversationId' in n)) {
    const curId = n.currentConversationId ? str(n.currentConversationId) : currentConversationId;
    return n.root ? normalizeFleetNode(n.root, curId) : null;
  }

  const own = rec(n.own);
  const rollup = rec(n.rollup);
  const activeCtx = rec(n.activeContext);
  const convId = str(n.conversationId ?? n.id);
  const childrenRaw = Array.isArray(n.children) ? n.children : [];

  const ownTokens = num(own.totalTokens ?? n.ownTokens ?? n.tokens);
  const ownCostUsd = num(own.costUsd ?? n.ownCostUsd ?? n.costUsd);
  const ownCacheSavingsUsd = num(own.cacheSavingsUsd ?? n.ownCacheSavingsUsd);
  const rollupTokens = num(rollup.totalTokens ?? n.rollupTokens ?? n.totalTokens ?? ownTokens);
  const rollupCostUsd = num(rollup.costUsd ?? n.rollupCostUsd ?? n.totalCostUsd ?? ownCostUsd);
  const rollupCacheSavingsUsd = num(
    rollup.cacheSavingsUsd ?? n.rollupCacheSavingsUsd ?? ownCacheSavingsUsd,
  );
  const roleVal = str(n.swarmRole ?? n.subagentRole ?? n.role);
  const swarmTitleVal = str(n.swarmTitle);
  const normalizedChildren = childrenRaw
    .map((c) => normalizeFleetNode(c, currentConversationId))
    .filter((c): c is FleetNode => c !== null);

  const countDescendants = (list: FleetNode[]): number =>
    list.reduce((sum, child) => sum + 1 + countDescendants(child.children), 0);
  const computedSubagents = countDescendants(normalizedChildren);

  return {
    conversationId: convId,
    parentConversationId: n.parentConversationId ? str(n.parentConversationId) : null,
    rootConversationId: str(n.rootConversationId ?? convId),
    title: str(n.title ?? n.name, convId.slice(0, 8) || 'Untitled'),
    swarmTitle: swarmTitleVal || undefined,
    role: roleVal || undefined,
    model: str(n.primaryModel ?? n.model) || undefined,
    runState: n.runState ? str(n.runState) : undefined,
    isCurrent: Boolean(n.isCurrent || (currentConversationId && convId === currentConversationId)),
    isSubagent: Boolean(n.isSubagent),
    turns: num(own.turns ?? rollup.turns ?? n.turns),
    steps: num(own.steps ?? rollup.steps ?? n.steps),
    ownTokens,
    ownCostUsd,
    ownCacheSavingsUsd,
    rollupTokens,
    rollupCostUsd,
    rollupCacheSavingsUsd,
    agentCount: num(rollup.agentCount ?? n.agentCount, 1 + computedSubagents),
    subagentCount: num(rollup.subagentCount ?? n.subagentCount, computedSubagents),
    contextPercent:
      activeCtx.occupancyPercent != null
        ? num(activeCtx.occupancyPercent)
        : own.occupancyPercent != null
          ? num(own.occupancyPercent)
          : n.contextPercent != null
            ? num(n.contextPercent)
            : undefined,
    children: normalizedChildren,
  };
}

function normalizeTimelinePoint(raw: unknown, idx: number, isTurn: boolean): TimelinePoint {
  const p = rec(raw);
  const ev = rec(p.events ?? p.flags);
  const stepIndex = isTurn
    ? num(p.endStepIndex ?? p.stepIndex ?? p.startStepIndex, idx)
    : num(p.stepIndex, idx);
  const turnIndex = num(p.turnIndex, idx + 1);
  const modelsArr = Array.isArray(p.models) ? p.models.map((m) => str(m)).filter(Boolean) : [];
  const model = str(p.model, modelsArr[modelsArr.length - 1] || 'unknown');

  return {
    index: num(p.index, idx),
    stepIndex,
    turnIndex,
    label: str(p.label, isTurn ? `T${turnIndex}` : `#${stepIndex}`),
    timestamp: p.timestamp ? str(p.timestamp) : undefined,
    model,
    promptTokens: num(p.promptTokens ?? p.totalTokens),
    outputTokens: num(p.outputTokens ?? p.totalOutputTokens),
    deltaTokens: num(p.deltaTokens ?? p.delta),
    costUsd: num(p.costUsd),
    cacheReadTokens: num(p.cacheReadTokens ?? p.totalCacheReadTokens),
    breakdown: normalizeBreakdown(p.categories ?? p.breakdown),
    flags: {
      compaction: Boolean(ev.compaction ?? p.isCompaction ?? p.kind === 'compaction'),
      postCompaction: Boolean(ev.postCompaction),
      error: Boolean(ev.error ?? p.hasError ?? p.isError),
      modelSwitch: Boolean(ev.modelSwitch ?? p.modelSwitched),
      subagent: Boolean(ev.subagent ?? p.hasSubagent),
    },
    stepCount: p.stepCount != null ? num(p.stepCount) : undefined,
  };
}

export function normalizeSessionAnalysis(raw: unknown): SessionAnalysis {
  const d = rec(raw);
  const settings = d.settings ? normalizeSettings(d.settings) : undefined;
  const activeCtx = rec(d.activeContext ?? d.occupancy);
  const costRaw = rec(d.cost);
  const costTokens = rec(costRaw.tokens);
  const tlRaw = rec(d.timeline);
  const timingRaw = rec(d.timing);
  const browserRaw = rec(d.browser);

  const usedTokens = num(activeCtx.promptTokens ?? activeCtx.usedTokens ?? d.usedTokens);
  const maxTokens = Math.max(
    1,
    num(activeCtx.contextWindow ?? activeCtx.maxTokens ?? d.maxTokens, 1_000_000),
  );
  const occPercent =
    activeCtx.occupancyPercent != null
      ? num(activeCtx.occupancyPercent)
      : activeCtx.percent != null
        ? num(activeCtx.percent)
        : (usedTokens / maxTokens) * 100;

  const uncachedInputTokens = num(
    costTokens.input ?? costRaw.uncachedInputTokens ?? costRaw.inputTokens,
  );
  const cacheReadTokens = num(costTokens.cacheRead ?? costRaw.cacheReadTokens);
  const outputTokens = num(costTokens.output ?? costRaw.outputTokens);
  const inputTokens = uncachedInputTokens + cacheReadTokens;
  const totalTokens = num(costTokens.total ?? costRaw.totalTokens, inputTokens + outputTokens);
  const cacheHitRate =
    costTokens.cacheHitRate != null
      ? num(costTokens.cacheHitRate)
      : costRaw.cacheHitRate != null
        ? num(costRaw.cacheHitRate)
        : inputTokens > 0
          ? cacheReadTokens / inputTokens
          : 0;

  const stepsRaw = Array.isArray(tlRaw.steps) ? tlRaw.steps : [];
  const turnsRaw = Array.isArray(tlRaw.turns) ? tlRaw.turns : [];

  // Browser entries: CONTRACT.md uses `browser.items` with `type`, `preview`, `compacted`
  const itemsRaw = Array.isArray(browserRaw.items)
    ? browserRaw.items
    : Array.isArray(browserRaw.entries)
      ? browserRaw.entries
      : [];

  const entries: BrowserEntry[] = itemsRaw.map((item, idx) => {
    const e = rec(item);
    const cat = CATEGORY_ORDER.includes(e.category as CategoryKey)
      ? (e.category as CategoryKey)
      : 'system';
    const kind = str(e.type ?? e.kind, cat);
    return {
      id: str(e.id, `entry-${idx}`),
      stepIndex: num(e.stepIndex, -1),
      turnIndex: num(e.turnIndex, 0),
      category: cat,
      kind,
      label: str(e.label, kind),
      snippet: str(e.preview ?? e.snippet),
      tokens: num(e.tokens),
      rawTokens: e.rawTokens != null ? num(e.rawTokens) : undefined,
      bytes: e.bytes != null ? num(e.bytes) : undefined,
      timestamp: e.timestamp ? str(e.timestamp) : undefined,
      model: e.model ? str(e.model) : undefined,
      toolName: e.toolName ? str(e.toolName) : undefined,
      isCompaction: Boolean(e.isCompaction ?? kind === 'CHECKPOINT'),
      isError: Boolean(e.isError ?? kind === 'ERROR_MESSAGE'),
      isSynthetic: Boolean(e.isSynthetic),
      hasFullContent: e.hasFullContent !== false,
      inActiveSegment: e.compacted != null ? !Boolean(e.compacted) : e.inActiveSegment !== false,
    };
  });

  // Available steps: CONTRACT.md uses array of step metadata objects, fallback handles plain numbers
  const availRaw = Array.isArray(browserRaw.availableSteps) ? browserRaw.availableSteps : [];
  const availableStepOptions: BrowserStepOption[] = [];
  const availableSteps: number[] = [];
  for (const s of availRaw) {
    if (typeof s === 'number') {
      availableSteps.push(s);
      availableStepOptions.push({ stepIndex: s });
    } else if (s && typeof s === 'object') {
      const so = rec(s);
      const si = num(so.stepIndex, -1);
      if (si >= 0) {
        availableSteps.push(si);
        availableStepOptions.push({
          stepIndex: si,
          turnIndex: so.turnIndex != null ? num(so.turnIndex) : undefined,
          kind: so.kind ? str(so.kind) : undefined,
          model: so.model ? str(so.model) : undefined,
          promptTokens: so.promptTokens != null ? num(so.promptTokens) : undefined,
          isCompaction: Boolean(so.isCompaction ?? so.kind === 'compaction'),
        });
      }
    }
  }
  if (availableSteps.length === 0 && stepsRaw.length > 0) {
    for (let i = 0; i < stepsRaw.length; i++) {
      const si = num(rec(stepsRaw[i]).stepIndex, i);
      availableSteps.push(si);
      availableStepOptions.push({ stepIndex: si });
    }
  }

  const browser: BrowserViewData = {
    scope:
      browserRaw.scope === 'step' || browserRaw.scope === 'all'
        ? (browserRaw.scope as BrowserScope)
        : 'active',
    stepIndex: browserRaw.stepIndex != null ? num(browserRaw.stepIndex) : null,
    totalTokens: num(browserRaw.totalTokens, usedTokens),
    breakdown: normalizeBreakdown(
      browserRaw.categories ?? browserRaw.breakdown ?? activeCtx.categories ?? activeCtx.breakdown,
    ),
    entries,
    availableSteps,
    availableStepOptions,
  };

  // File activity: CONTRACT.md uses `{ files: [...] }` with `readCount`/`writeCount`/`editCount`
  const filesList = Array.isArray(d.fileActivity)
    ? d.fileActivity
    : Array.isArray(rec(d.fileActivity).files)
      ? (rec(d.fileActivity).files as unknown[])
      : [];

  const fileActivity: FileActivityItem[] = filesList.map((x) => {
    const f = rec(x);
    const reads = num(f.readCount ?? f.reads);
    const writes = num(f.writeCount ?? f.writes);
    const edits = num(f.editCount ?? f.edits);
    return {
      path: str(f.path),
      reads,
      writes,
      edits,
      totalOps: num(f.totalOps, reads + writes + edits),
      lastStepIndex: num(f.lastStepIndex),
      lastTimestamp: f.lastTimestamp ? str(f.lastTimestamp) : undefined,
    };
  });

  // Command activity: CONTRACT.md uses `{ commands: [...] }` with `status: 'success'|'error'|'running'|'background'`
  const cmdsList = Array.isArray(d.commandActivity)
    ? d.commandActivity
    : Array.isArray(rec(d.commandActivity).commands)
      ? (rec(d.commandActivity).commands as unknown[])
      : [];

  const commandActivity: CommandActivityItem[] = cmdsList.map((x) => {
    const c = rec(x);
    const exitCode = c.exitCode != null ? num(c.exitCode) : null;
    const rawStatus = str(c.status);
    const status: CommandActivityItem['status'] =
      rawStatus === 'ok' || rawStatus === 'success'
        ? 'ok'
        : rawStatus === 'error'
          ? 'error'
          : rawStatus === 'running' || rawStatus === 'background'
            ? 'running'
            : exitCode === 0
              ? 'ok'
              : exitCode !== null
                ? 'error'
                : 'unknown';
    return {
      stepIndex: num(c.stepIndex),
      command: str(c.command ?? c.summary),
      exitCode,
      durationMs: c.durationMs != null ? num(c.durationMs) : null,
      status,
      timestamp: c.timestamp ? str(c.timestamp) : undefined,
    };
  });

  // Turn costs: CONTRACT.md uses `cost.byTurn`
  const byTurnRaw = Array.isArray(costRaw.byTurn)
    ? costRaw.byTurn
    : Array.isArray(d.turnCosts)
      ? d.turnCosts
      : [];

  const turnCosts: TurnCostRow[] = byTurnRaw.map((x, idx) => {
    const t = rec(x);
    const stRaw = Array.isArray(t.steps) ? t.steps : [];
    const uncachedIn = num(t.inputTokens ?? t.uncachedInputTokens);
    const cacheRead = num(t.cacheReadTokens);
    return {
      turnIndex: num(t.turnIndex, idx + 1),
      label: str(t.label, `Turn ${idx + 1}`),
      timestamp: t.timestamp ? str(t.timestamp) : undefined,
      promptTokens: num(t.promptTokens, uncachedIn + cacheRead),
      uncachedInputTokens: uncachedIn,
      cacheReadTokens: cacheRead,
      outputTokens: num(t.outputTokens),
      costUsd: num(t.costUsd),
      cacheSavingsUsd: num(t.cacheSavingsUsd),
      stepCount: num(t.stepCount, stRaw.length),
      models: Array.isArray(t.models) ? t.models.map((m) => str(m)) : [],
      steps: stRaw.map((sr, sidx) => {
        const s = rec(sr);
        const sIn = num(s.inputTokens ?? s.uncachedInputTokens);
        const sCache = num(s.cacheReadTokens);
        const sPrompt = num(s.promptTokens, sIn + sCache);
        return {
          stepIndex: num(s.stepIndex, sidx),
          turnIndex: num(s.turnIndex, idx + 1),
          model: str(s.model, 'unknown'),
          timestamp: s.timestamp ? str(s.timestamp) : undefined,
          isCompaction: Boolean(s.isCompaction ?? s.kind === 'compaction'),
          promptTokens: sPrompt,
          uncachedInputTokens: sIn,
          cacheReadTokens: sCache,
          outputTokens: num(s.outputTokens),
          costUsd: num(s.costUsd),
          cacheSavingsUsd: num(s.cacheSavingsUsd),
          tierOver200k: Boolean(s.isLongContext ?? s.tierOver200k ?? sPrompt > 200_000),
        };
      }),
    };
  });

  // Per-model summary: CONTRACT.md uses `cost.byModel`
  const byModelRaw = Array.isArray(costRaw.byModel)
    ? costRaw.byModel
    : Array.isArray(d.modelSummary)
      ? d.modelSummary
      : [];

  const totalCostUsd = num(costRaw.totalUsd ?? costRaw.totalCostUsd);
  const modelSummary: ModelCostSummary[] = byModelRaw.map((x) => {
    const m = rec(x);
    const mCost = num(m.costUsd);
    return {
      model: str(m.model, 'unknown'),
      label: m.label ? str(m.label) : undefined,
      calls: num(m.steps ?? m.calls),
      uncachedInputTokens: num(m.inputTokens ?? m.uncachedInputTokens),
      cacheReadTokens: num(m.cacheReadTokens),
      outputTokens: num(m.outputTokens),
      totalTokens: num(m.totalTokens),
      costUsd: mCost,
      cacheSavingsUsd: num(m.cacheSavingsUsd),
      sharePercent:
        m.sharePercent != null
          ? num(m.sharePercent)
          : totalCostUsd > 0
            ? (mCost / totalCostUsd) * 100
            : 0,
    };
  });

  const timing: TimingBreakdown = {
    modelMs: num(timingRaw.modelMs),
    toolMs: num(timingRaw.toolMs),
    totalMs: num(
      timingRaw.totalActiveMs ?? timingRaw.totalMs,
      num(timingRaw.modelMs) + num(timingRaw.toolMs),
    ),
    avgModelMs: num(timingRaw.avgModelStepMs ?? timingRaw.avgModelMs),
    avgToolMs: num(timingRaw.avgToolCallMs ?? timingRaw.avgToolMs),
    llmCalls: num(d.stepCount ?? timingRaw.llmCalls, stepsRaw.length),
    toolCalls: num(timingRaw.toolCallCount ?? timingRaw.toolCalls),
    turns: num(d.turnCount ?? timingRaw.turns, turnsRaw.length),
  };

  const convId = str(d.conversationId);
  const modelName = str(d.primaryModel ?? d.model ?? activeCtx.model, 'unknown');

  return {
    conversationId: convId,
    rootConversationId: d.rootConversationId ? str(d.rootConversationId) : undefined,
    parentConversationId: d.parentConversationId ? str(d.parentConversationId) : null,
    title: str(d.title, convId.slice(0, 8) || 'Conversation'),
    projectId: d.projectId ? str(d.projectId) : null,
    projectName: d.projectName ? str(d.projectName) : undefined,
    runState: d.runState ? str(d.runState) : undefined,
    updatedAt: d.updatedAt ? str(d.updatedAt) : undefined,
    etag: d.etag ? str(d.etag) : undefined,
    unchanged: Boolean(d.unchanged),
    model: modelName,
    currency: d.currency === 'CNY' ? 'CNY' : d.currency === 'USD' ? 'USD' : undefined,
    usdToCny: d.usdToCny != null ? num(d.usdToCny, 7.25) : undefined,
    language: d.language === 'en' ? 'en' : d.language === 'zh' ? 'zh' : undefined,
    occupancy: {
      usedTokens,
      maxTokens,
      percent: occPercent,
      model: modelName,
      lastStepIndex: num(activeCtx.latestStepIndex ?? activeCtx.lastStepIndex),
      compactionCount: num(activeCtx.compactionCount ?? d.compactionCount),
      breakdown: normalizeBreakdown(activeCtx.categories ?? activeCtx.breakdown),
      estimatedAligned: activeCtx.isAlignedEstimate !== false && activeCtx.estimatedAligned !== false,
    },
    cost: {
      uncachedInputTokens,
      cacheReadTokens,
      inputTokens,
      outputTokens,
      totalTokens,
      inputCostUsd: num(costRaw.inputUsd ?? costRaw.inputCostUsd),
      cacheReadCostUsd: num(costRaw.cacheReadUsd ?? costRaw.cacheReadCostUsd),
      outputCostUsd: num(costRaw.outputUsd ?? costRaw.outputCostUsd),
      totalCostUsd,
      cacheSavingsUsd: num(costRaw.cacheSavingsUsd),
      cacheHitRate,
    },
    timeline: {
      steps: stepsRaw.map((p, i) => normalizeTimelinePoint(p, i, false)),
      turns: turnsRaw.map((p, i) => normalizeTimelinePoint(p, i, true)),
    },
    timing,
    browser,
    fileActivity,
    commandActivity,
    turnCosts,
    modelSummary,
    budget: normalizeBudget(d.budget, settings),
    fleet: normalizeFleetNode(d.fleet, convId),
    settings,
    defaultPricing: normalizePricingTable(d.pricingTable ?? d.defaultPricing),
  };
}

export function normalizeStepContent(raw: unknown): StepContentResponse {
  const s = rec(raw);
  const existingParsed = s.parsed && typeof s.parsed === 'object' ? rec(s.parsed) : null;
  const toolCallsRaw = existingParsed?.toolCalls ?? s.toolCalls;
  const parsed: StepContentResponse['parsed'] = {
    thinking:
      typeof (existingParsed?.thinking ?? s.thinking) === 'string'
        ? String(existingParsed?.thinking ?? s.thinking)
        : undefined,
    content:
      typeof (existingParsed?.content ?? s.content) === 'string'
        ? String(existingParsed?.content ?? s.content)
        : undefined,
    toolCalls: Array.isArray(toolCallsRaw)
      ? (toolCallsRaw as Array<{ name: string; args?: unknown }>)
      : undefined,
    exitCode:
      (existingParsed?.exitCode ?? s.exitCode) != null
        ? num(existingParsed?.exitCode ?? s.exitCode)
        : null,
    error:
      typeof (existingParsed?.error ?? s.error) === 'string'
        ? String(existingParsed?.error ?? s.error)
        : undefined,
  };

  const rawText =
    typeof s.rawText === 'string'
      ? s.rawText
      : JSON.stringify(s, null, 2);

  return {
    conversationId: str(s.conversationId),
    stepIndex: num(s.stepIndex),
    kind: str(s.type ?? s.kind, 'UNKNOWN'),
    timestamp: (s.createdAt ?? s.timestamp) ? str(s.createdAt ?? s.timestamp) : undefined,
    model: s.model ? str(s.model) : undefined,
    truncated: Boolean(s.truncated),
    byteLength: num(s.totalBytes ?? s.returnedBytes ?? s.byteLength ?? s.bytes, rawText.length),
    maxBytes: s.maxBytes != null ? num(s.maxBytes) : undefined,
    parsed,
    rawText,
  };
}

export function normalizeGlobalInsights(raw: unknown): GlobalInsightsResponse {
  const d = rec(raw);
  const settings = d.settings
    ? normalizeSettings(d.settings)
    : d.currency || d.language || d.usdToCny
      ? normalizeSettings({
          currency: d.currency,
          usdToCny: d.usdToCny,
          language: d.language,
        })
      : undefined;
  const k = rec(d.kpis);

  // CONTRACT.md uses `dailyTrends` (plural) with `totalTokens`, `steps`
  const trendsRaw = Array.isArray(d.dailyTrends)
    ? d.dailyTrends
    : Array.isArray(d.dailyTrend)
      ? d.dailyTrend
      : [];

  const dailyTrend: DailyTrendPoint[] = trendsRaw.map((item) => {
    const p = rec(item);
    return {
      date: str(p.date),
      costUsd: num(p.costUsd),
      tokens: num(p.totalTokens ?? p.tokens),
      inputTokens: num(p.inputTokens),
      cacheReadTokens: num(p.cacheReadTokens),
      outputTokens: num(p.outputTokens),
      sessions: num(p.sessions),
      calls: num(p.steps ?? p.calls),
    };
  });

  // CONTRACT.md uses `heatmap: { days: [...], totalWeeks, firstActiveDate, activeDays, activeSpanWeeks, ... }`
  const heatObj = !Array.isArray(d.heatmap) ? rec(d.heatmap) : {};
  const heatRaw = Array.isArray(d.heatmap)
    ? d.heatmap
    : Array.isArray(heatObj.days)
      ? (heatObj.days as unknown[])
      : [];

  const heatmap: HeatmapCell[] = heatRaw.map((item, idx) => {
    const c = rec(item);
    const lv = Math.max(0, Math.min(4, Math.round(num(c.level)))) as 0 | 1 | 2 | 3 | 4;
    const dateStr = str(c.date);
    const dayOfWeekMon =
      c.dayOfWeekMon != null
        ? Math.max(0, Math.min(6, Math.round(num(c.dayOfWeekMon))))
        : deriveDayOfWeekMon(dateStr, idx);
    return {
      date: dateStr,
      weekday: num(c.weekday, (dayOfWeekMon + 1) % 7),
      dayOfWeekMon,
      weekIndex: c.weekIndex != null ? num(c.weekIndex) : Math.floor(idx / 7),
      costUsd: num(c.costUsd),
      tokens: num(c.totalTokens ?? c.tokens),
      steps: c.steps != null ? num(c.steps) : undefined,
      sessions: num(c.sessions),
      level: lv,
    };
  });

  const heatmapMetaObj = d.heatmapMeta && typeof d.heatmapMeta === 'object' ? rec(d.heatmapMeta) : heatObj;
  const heatmapMeta: HeatmapMeta | undefined =
    Object.keys(heatmapMetaObj).length > 0 || heatmap.length > 0
      ? {
          startDate:
            typeof heatmapMetaObj.startDate === 'string'
              ? heatmapMetaObj.startDate
              : heatmap[0]?.date ?? null,
          endDate:
            typeof heatmapMetaObj.endDate === 'string'
              ? heatmapMetaObj.endDate
              : heatmap[heatmap.length - 1]?.date ?? null,
          maxCostUsd: num(heatmapMetaObj.maxCostUsd),
          maxTokens: num(heatmapMetaObj.maxTokens),
          totalWeeks: num(
            heatmapMetaObj.totalWeeks,
            heatmap.length > 0 ? Math.ceil(heatmap.length / 7) : 0,
          ),
          firstActiveDate:
            typeof heatmapMetaObj.firstActiveDate === 'string'
              ? heatmapMetaObj.firstActiveDate
              : null,
          activeDays: num(heatmapMetaObj.activeDays),
          activeSpanWeeks: num(heatmapMetaObj.activeSpanWeeks),
        }
      : undefined;

  const modelRanking: ModelCostSummary[] = Array.isArray(d.modelRanking)
    ? d.modelRanking.map((item) => {
        const m = rec(item);
        return {
          model: str(m.model, 'unknown'),
          label: m.label ? str(m.label) : undefined,
          calls: num(m.steps ?? m.calls),
          uncachedInputTokens: num(m.inputTokens ?? m.uncachedInputTokens),
          cacheReadTokens: num(m.cacheReadTokens),
          outputTokens: num(m.outputTokens),
          totalTokens: num(m.totalTokens),
          costUsd: num(m.costUsd),
          cacheSavingsUsd: num(m.cacheSavingsUsd),
          sharePercent: num(m.sharePercent),
        };
      })
    : [];

  const mapTools = (arr: unknown): ToolRankItem[] => {
    if (!Array.isArray(arr) || arr.length === 0) return [];
    const items = arr.map((item) => rec(item));
    const maxCount = Math.max(1, ...items.map((t) => num(t.count)));
    return items.map((t) => {
      const count = num(t.count);
      return {
        name: str(t.name ?? t.command, 'unknown'),
        count,
        errorCount: t.errorCount != null ? num(t.errorCount) : undefined,
        avgMs: t.avgMs != null ? num(t.avgMs) : undefined,
        sharePercent: t.sharePercent != null ? num(t.sharePercent) : (count / maxCount) * 100,
      };
    });
  };

  // CONTRACT.md `sessions` is `FleetNode[]` (each with `rollup`, `own`, `activeContext`, `children`)
  const sessions: RootSessionCardItem[] = Array.isArray(d.sessions)
    ? d.sessions.map((item) => {
        const s = rec(item);
        const rollup = rec(s.rollup);
        const own = rec(s.own);
        const activeCtx = rec(s.activeContext);
        const convId = str(s.conversationId ?? s.rootConversationId);
        const children = Array.isArray(s.children) ? s.children : [];
        const normalizedFleet = normalizeFleetNode(s.fleet ?? (children.length > 0 ? s : null));
        const swarmTitleVal = str(s.swarmTitle ?? normalizedFleet?.swarmTitle);
        return {
          conversationId: convId,
          rootConversationId: str(s.rootConversationId ?? convId),
          title: str(s.title, convId.slice(0, 8) || 'Untitled'),
          swarmTitle: swarmTitleVal || undefined,
          projectId: s.projectId ? str(s.projectId) : null,
          projectName: str(s.projectName, ''),
          model: str(s.primaryModel ?? s.model, 'unknown'),
          updatedAt: str(s.latestUpdatedAt ?? s.updatedAt ?? s.createdAt),
          turns: num(rollup.turns ?? s.turns ?? own.turns),
          steps: num(rollup.steps ?? s.steps ?? own.steps),
          subagentCount: num(
            rollup.subagentCount ?? s.subagentCount ?? normalizedFleet?.subagentCount,
            children.length,
          ),
          totalCostUsd: num(rollup.costUsd ?? s.totalCostUsd ?? s.costUsd ?? own.costUsd),
          ownCostUsd: num(own.costUsd ?? s.ownCostUsd ?? normalizedFleet?.ownCostUsd),
          cacheSavingsUsd: num(
            rollup.cacheSavingsUsd ?? s.cacheSavingsUsd ?? own.cacheSavingsUsd,
          ),
          totalTokens: num(rollup.totalTokens ?? s.totalTokens ?? s.tokens ?? own.totalTokens),
          ownTokens: num(own.totalTokens ?? s.ownTokens ?? normalizedFleet?.ownTokens),
          cacheHitRate: num(rollup.cacheHitRate ?? s.cacheHitRate ?? own.cacheHitRate),
          contextPercent: num(activeCtx.occupancyPercent ?? s.contextPercent ?? own.occupancyPercent),
          usedContextTokens: num(activeCtx.promptTokens ?? s.usedContextTokens ?? own.promptTokens),
          maxContextTokens: num(
            activeCtx.contextWindow ?? s.maxContextTokens ?? own.contextWindow,
            1_000_000,
          ),
          breakdown: normalizeBreakdown(
            activeCtx.categories ?? rollup.categories ?? own.categories ?? s.breakdown,
          ),
          dates: Array.isArray(s.dates) ? s.dates.map((dt) => str(dt)) : undefined,
          fleet: normalizedFleet,
        };
      })
    : [];

  const compRaw = rec(d.composition);
  const composition = normalizeBreakdown(compRaw.categories ?? d.composition);

  const cmdSumRaw = d.commandSummary && typeof d.commandSummary === 'object' ? rec(d.commandSummary) : null;
  const commandSummary: CommandSummaryStats | undefined = cmdSumRaw
    ? {
        total: num(cmdSumRaw.total),
        succeeded: num(cmdSumRaw.succeeded),
        failed: num(cmdSumRaw.failed),
        running: num(cmdSumRaw.running),
        totalDurationMs: num(cmdSumRaw.totalDurationMs),
      }
    : undefined;

  const rangeVal: InsightsRange =
    d.range === 'today' || d.range === '7d' || d.range === '30d' || d.range === 'all'
      ? d.range
      : 'all';

  return {
    range: rangeVal,
    selectedDate: (d.date ?? d.selectedDate) ? str(d.date ?? d.selectedDate) : null,
    generatedAt: str(d.generatedAt, new Date().toISOString()),
    currency: d.currency === 'CNY' ? 'CNY' : d.currency === 'USD' ? 'USD' : undefined,
    usdToCny: d.usdToCny != null ? num(d.usdToCny, 7.25) : undefined,
    language: d.language === 'en' ? 'en' : d.language === 'zh' ? 'zh' : undefined,
    kpis: {
      totalCostUsd: num(k.totalCostUsd),
      cacheSavingsUsd: num(k.totalCacheSavingsUsd ?? k.cacheSavingsUsd),
      totalTokens: num(k.totalTokens),
      uncachedInputTokens: num(k.inputTokens ?? k.uncachedInputTokens),
      cacheReadTokens: num(k.cacheReadTokens),
      outputTokens: num(k.outputTokens),
      avgCacheHitRate: num(k.avgCacheHitRate),
      activeSessions: num(k.activeSessions ?? k.rootSessions, sessions.length),
      totalConversations: num(k.totalConversations, sessions.length),
      totalTurns: num(k.totalTurns),
      totalSteps: num(k.totalSteps),
      totalToolCalls: num(k.totalToolCalls),
      totalCommands: num(k.totalCommands, commandSummary?.total ?? 0),
    },
    budget: normalizeBudget(d.budget, settings),
    dailyTrend,
    heatmap,
    heatmapMeta,
    modelRanking,
    composition,
    topTools: mapTools(d.topTools),
    topCommands: mapTools(d.topCommands),
    commandSummary,
    sessions,
    projects: Array.isArray(d.projects)
      ? d.projects.map((p) => {
          const pr = rec(p);
          return {
            projectId: str(pr.projectId),
            label: str(pr.projectName ?? pr.label, str(pr.projectId)),
            rawPath: pr.rawPath ? str(pr.rawPath) : undefined,
          };
        })
      : [],
    settings,
    defaultPricing: normalizePricingTable(d.pricingTable ?? d.defaultPricing),
  };
}
