import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import {
  ANALYZER_VERSION,
  analyzeTranscript,
  buildContextBrowser,
  CONTEXT_CATEGORIES,
  createZeroCategories,
  stripInternalAnalysis,
  sumCategories,
} from './analyzer.js';
import {
  applySubagentLinks,
  buildFleetTrees,
  discoverConversations,
  getFleetForConversation,
  inferWorkspaceLabel,
  readQuickUserTitle,
  resolveConversationTitle,
  resolveProjectGrouping,
  scanBrainConversations,
} from './conversations.js';
import { assertValidConversationId, resolvePaths, resolveSessionCachePath } from './paths.js';
import { calculateStepCost, convertCurrency, resolveModelPricing } from './pricing.js';
import { atomicWriteJson, hashSettings, loadSettings, resolveEffectiveRange } from './settings.js';
import { parseTranscript, readStepFullContent, statTranscriptFiles } from './transcript.js';

export const HEATMAP_WEEKS = 53; // True Mon-Sun calendar-aligned 53 weeks (365-371 days)

/**
 * Format a Date or timestamp into local calendar YYYY-MM-DD.
 * @param {Date | number | string | null | undefined} value
 * @returns {string | null}
 */
export function toLocalDateKey(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Format a Date or timestamp into local YYYY-MM.
 * @param {Date | number | string | null | undefined} value
 * @returns {string | null}
 */
export function toLocalMonthKey(value) {
  const key = toLocalDateKey(value);
  return key ? key.slice(0, 7) : null;
}

function addLocalDays(baseDate, deltaDays) {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + deltaDays);
  return d;
}

function getNowDate(nowOpt) {
  if (!nowOpt) return new Date();
  const d = nowOpt instanceof Date ? nowOpt : new Date(nowOpt);
  return Number.isFinite(d.getTime()) ? d : new Date();
}

/**
 * Build a strictly numeric-only cache record from an analyzed transcript.
 * PRIVACY INVARIANT: Contains ZERO raw conversation text, ZERO prompts, ZERO assistant text,
 * ZERO tool output text, ZERO command arguments, ZERO full file paths.
 * @param {ReturnType<typeof analyzeTranscript>} analysis
 * @param {Awaited<ReturnType<typeof parseTranscript>>} parsed
 */
export function buildNumericCacheRecord(analysis, parsed) {
  const workspaceLabel = inferWorkspaceLabel(analysis.workspaceFilePaths || []);
  return {
    analyzerVersion: ANALYZER_VERSION,
    conversationId: analysis.conversationId,
    fileStats: parsed.fileStats,
    cachedAt: new Date().toISOString(),
    createdAt: analysis.createdAt,
    updatedAt: analysis.updatedAt,
    primaryModel: analysis.primaryModel,
    modelsUsed: analysis.modelsUsed,
    turnCount: analysis.turnCount,
    stepCount: analysis.stepCount,
    rawStepCount: analysis.rawStepCount,
    compactionCount: analysis.compactionCount,
    errorCount: analysis.errorCount,
    activeContext: {
      promptTokens: analysis.activeContext.promptTokens,
      contextWindow: analysis.activeContext.contextWindow,
      occupancyPercent: analysis.activeContext.occupancyPercent,
      categories: analysis.activeContext.categories,
      latestStepIndex: analysis.activeContext.latestStepIndex,
      segmentIndex: analysis.activeContext.segmentIndex,
      compactionCount: analysis.activeContext.compactionCount,
    },
    tokenTotals: {
      input: analysis.cost.tokens.input,
      cacheRead: analysis.cost.tokens.cacheRead,
      output: analysis.cost.tokens.output,
      total: analysis.cost.tokens.total,
    },
    timing: {
      modelMs: analysis.timing.modelMs,
      toolMs: analysis.timing.toolMs,
      toolTotalMs: analysis.timing.toolTotalMs,
      totalActiveMs: analysis.timing.totalActiveMs,
      avgModelStepMs: analysis.timing.avgModelStepMs,
      avgToolCallMs: analysis.timing.avgToolCallMs,
      toolCallCount: analysis.timing.toolCallCount,
    },
    toolCounts: analysis.toolCounts,
    fileStatsSummary: {
      totalReads: analysis.fileActivity.totalReads,
      totalWrites: analysis.fileActivity.totalWrites,
      totalEdits: analysis.fileActivity.totalEdits,
      uniqueFiles: analysis.fileActivity.uniqueFiles,
    },
    commandStatsSummary: {
      total: analysis.commandActivity.total,
      succeeded: analysis.commandActivity.succeeded,
      failed: analysis.commandActivity.failed,
      running: analysis.commandActivity.running,
      totalDurationMs: analysis.commandActivity.totalDurationMs,
    },
    workspaceLabel,
    subagentLinks: (analysis.subagentLinks || []).map((l) => ({
      childId: l.childId,
      kind: l.kind || 'subagent',
      name:
        typeof l.name === 'string' && /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(l.name)
          ? l.name
          : null,
      typeName: l.typeName || null,
    })),
    billedSteps: (analysis.timeline?.steps || []).map((s) => ({
      stepIndex: s.stepIndex,
      turnIndex: s.turnIndex,
      timestamp: s.timestamp,
      kind: s.kind,
      model: s.model,
      promptTokens: s.promptTokens,
      inputTokens: s.inputTokens,
      cacheReadTokens: s.cacheReadTokens,
      outputTokens: s.outputTokens,
    })),
    lineOffsets: parsed.lineOffsets || {},
  };
}

function isCacheFresh(cached, fileStats) {
  if (!cached || cached.analyzerVersion !== ANALYZER_VERSION || !cached.fileStats) return false;
  return (
    cached.fileStats.transcriptSize === fileStats.transcriptSize &&
    cached.fileStats.transcriptMtimeMs === fileStats.transcriptMtimeMs &&
    cached.fileStats.fullSize === fileStats.fullSize &&
    cached.fileStats.fullMtimeMs === fileStats.fullMtimeMs
  );
}

/**
 * Load a session's numeric cache record if fresh, otherwise parse transcript + stream-measure transcript_full,
 * build the numeric-only record, write it atomically, and return it.
 * @param {string} brainRoot
 * @param {string} pluginDataDir
 * @param {string} conversationId
 * @param {Record<string, any>} settings
 */
export async function loadOrComputeSessionCache(brainRoot, pluginDataDir, conversationId, settings = {}) {
  assertValidConversationId(conversationId);
  const stat = await statTranscriptFiles(brainRoot, conversationId);
  if (!stat.exists) return null;

  const cachePath = resolveSessionCachePath(pluginDataDir, conversationId);
  try {
    const raw = await fsp.readFile(cachePath, 'utf8');
    const cached = JSON.parse(raw);
    if (isCacheFresh(cached, stat.fileStats)) {
      return cached;
    }
  } catch {
    // cache miss or corrupt cache -> recompute cleanly
  }

  const parsed = await parseTranscript(brainRoot, conversationId, {
    scanFull: true,
    includePreviews: false,
  });
  if (!parsed) return null;

  const analysis = analyzeTranscript(parsed, settings);
  const record = buildNumericCacheRecord(analysis, parsed);
  await atomicWriteJson(cachePath, record).catch(() => {
    // Non-fatal if cache dir is read-only; return in-memory record
  });
  return record;
}

/**
 * Read only the cached line offset for a step (used for O(1) lazy /api/step expansion).
 * @param {string} pluginDataDir
 * @param {string} conversationId
 * @param {number} stepIndex
 */
export async function getCachedStepLineOffset(pluginDataDir, conversationId, stepIndex) {
  try {
    const cachePath = resolveSessionCachePath(pluginDataDir, conversationId);
    const raw = await fsp.readFile(cachePath, 'utf8');
    const cached = JSON.parse(raw);
    const entry = cached?.lineOffsets?.[stepIndex];
    if (entry && Number.isInteger(entry.offset) && Number.isInteger(entry.length)) {
      return entry;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Recompute priced metrics for a cached numeric session record under the current settings.
 * @param {any} cacheRec
 * @param {Record<string, any>} settings
 */
function priceCachedSession(cacheRec, settings) {
  const rate = settings?.usdToCny || 7.25;
  let costUsd = 0;
  let cacheSavingsUsd = 0;
  const pricedSteps = [];

  for (const s of cacheRec.billedSteps || []) {
    const c = calculateStepCost(
      {
        model: s.model,
        inputTokens: s.inputTokens,
        cacheReadTokens: s.cacheReadTokens,
        outputTokens: s.outputTokens,
      },
      settings,
    );
    costUsd += c.totalCostUsd;
    cacheSavingsUsd += c.cacheSavingsUsd;
    pricedSteps.push({
      ...s,
      costUsd: c.totalCostUsd,
      costCny: c.totalCostUsd * rate,
      cacheSavingsUsd: c.cacheSavingsUsd,
      cacheSavingsCny: c.cacheSavingsUsd * rate,
      isLongContext: c.isLongContext,
      modelLabel: c.pricing.label,
      localDate: toLocalDateKey(s.timestamp) || toLocalDateKey(cacheRec.updatedAt) || toLocalDateKey(cacheRec.createdAt),
    });
  }

  const primaryPricing = resolveModelPricing(cacheRec.primaryModel, settings);
  const contextWindow = primaryPricing.contextWindow;
  const promptTokens = cacheRec.activeContext?.promptTokens || 0;
  const occupancyPercent = contextWindow > 0 ? (promptTokens / contextWindow) * 100 : 0;

  return {
    ...cacheRec,
    costUsd,
    costCny: costUsd * rate,
    cacheSavingsUsd,
    cacheSavingsCny: cacheSavingsUsd * rate,
    activeContext: {
      ...(cacheRec.activeContext || { promptTokens: 0, categories: createZeroCategories() }),
      contextWindow,
      occupancyPercent,
    },
    pricedSteps,
  };
}

/**
 * Compute global account-wide daily & monthly budget status across ALL unique conversations
 * (including subagents, swarm workers, and archived conversations — zero double counting).
 * @param {Map<string, any> | Array<any>} pricedSessions
 * @param {Record<string, any>} settings
 * @param {Date | number | string} [nowOpt]
 */
export function computeBudgetStatus(pricedSessions, settings, nowOpt) {
  const now = getNowDate(nowOpt);
  const todayDate = toLocalDateKey(now);
  const currentMonth = toLocalMonthKey(now);
  const rate = settings?.usdToCny || 7.25;
  const seen = new Set();

  let dailySpentUsd = 0;
  let monthlySpentUsd = 0;

  const iter =
    pricedSessions instanceof Map
      ? pricedSessions.values()
      : Array.isArray(pricedSessions)
        ? pricedSessions
        : [];

  for (const s of iter) {
    if (!s || !s.conversationId || seen.has(s.conversationId)) continue;
    seen.add(s.conversationId);
    for (const step of s.pricedSteps || []) {
      const dk = step.localDate;
      if (!dk) continue;
      if (dk === todayDate) dailySpentUsd += step.costUsd || 0;
      if (dk.slice(0, 7) === currentMonth) monthlySpentUsd += step.costUsd || 0;
    }
  }

  const dailyBudgetUsd = Number(settings?.dailyBudgetUsd ?? 10);
  const monthlyBudgetUsd = Number(settings?.monthlyBudgetUsd ?? 100);

  const buildMeter = (spentUsd, budgetUsd) => {
    const percent = budgetUsd > 0 ? (spentUsd / budgetUsd) * 100 : 0;
    return {
      spentUsd,
      spentCny: spentUsd * rate,
      budgetUsd,
      budgetCny: budgetUsd * rate,
      remainingUsd: Math.max(0, budgetUsd - spentUsd),
      remainingCny: Math.max(0, budgetUsd - spentUsd) * rate,
      percent,
      isWarning: budgetUsd > 0 && percent >= 80 && percent < 100,
      isOverBudget: budgetUsd > 0 && spentUsd >= budgetUsd,
    };
  };

  return {
    todayDate,
    currentMonth,
    daily: buildMeter(dailySpentUsd, dailyBudgetUsd),
    monthly: buildMeter(monthlySpentUsd, monthlyBudgetUsd),
  };
}

/**
 * Load all discovered & cached conversations across brain + LS, deduplicated by conversationId,
 * enriched with project grouping and current settings pricing.
 * @param {Record<string, any>} [opts]
 */
async function loadAllPricedSessions(opts = {}) {
  const paths = resolvePaths(opts);
  const settings = opts.settings || (await loadSettings(opts));

  // Initial discovery (LS + disk + swarm)
  const initialDiscovery = await discoverConversations({ ...opts, brainRoot: paths.brainRoot });
  const convMetaMap = initialDiscovery.conversations;

  // Load/compute numeric caches in bounded concurrency
  const idsWithDisk = [...convMetaMap.values()]
    .filter((m) => m.hasTranscriptOnDisk)
    .map((m) => m.conversationId);

  const cacheResults = new Map();
  let nextIdx = 0;
  const concurrency = Math.min(8, Math.max(1, idsWithDisk.length));
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (nextIdx < idsWithDisk.length) {
        const id = idsWithDisk[nextIdx++];
        try {
          const rec = await loadOrComputeSessionCache(paths.brainRoot, paths.pluginDataDir, id, settings);
          if (rec) cacheResults.set(id, rec);
        } catch {
          // Skip unreadable conversation gracefully
        }
      }
    }),
  );

  // Merge metadata + priced cache records first (so every session has accurate transcript createdAt)
  const sessionsMap = new Map();
  const missingTitles = [];
  const subagentLinksByParent = new Map();

  for (const [id, meta] of convMetaMap.entries()) {
    const cacheRec = cacheResults.get(id);
    if (!cacheRec) continue; // Only include sessions that actually have transcript data
    const priced = priceCachedSession(cacheRec, settings);
    const merged = {
      ...meta,
      ...priced,
      conversationId: id,
      createdAt: priced.createdAt || meta.createTime || null,
      updatedAt: priced.updatedAt || meta.updateTime || null,
      derivedTitle: null,
    };
    sessionsMap.set(id, merged);
    if (Array.isArray(cacheRec.subagentLinks) && cacheRec.subagentLinks.length > 0) {
      subagentLinksByParent.set(id, cacheRec.subagentLinks);
    }
  }

  // Safely apply transcript-discovered subagent/swarm links (authoritative swarm, cycle & timestamp protected!)
  applySubagentLinks(sessionsMap, subagentLinksByParent, initialDiscovery.swarmCoordinatorToMembers);

  // Determine which sessions need live first-USER_INPUT title derivation (include swarm coordinators!)
  for (const [id, merged] of sessionsMap.entries()) {
    const isNonCoordinatorSwarmWorker = Boolean(merged.swarmRole && merged.swarmRole !== 'coordinator');
    if (!merged.title && !merged.summary && !isNonCoordinatorSwarmWorker && !merged.subagentRole) {
      missingTitles.push(id);
    }
  }

  // Live title derivation when LS is unavailable (reads only first USER_INPUT line, never written to cache)
  if (missingTitles.length > 0 && opts.deriveTitles !== false) {
    let tIdx = 0;
    const tConc = Math.min(8, missingTitles.length);
    await Promise.all(
      Array.from({ length: tConc }, async () => {
        while (tIdx < missingTitles.length) {
          const id = missingTitles[tIdx++];
          const title = await readQuickUserTitle(paths.brainRoot, id);
          const rec = sessionsMap.get(id);
          if (rec && title) rec.derivedTitle = title;
        }
      }),
    );
  }

  resolveProjectGrouping(sessionsMap, settings);

  return {
    paths,
    settings,
    lsStatus: initialDiscovery.lsStatus,
    sessionsMap,
  };
}

/**
 * Determine date bounds for a range filter ('today' | '7d' | '30d' | 'all') or exact 'YYYY-MM-DD' date.
 */
function buildDateFilter(range, exactDate, now) {
  if (typeof exactDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(exactDate)) {
    return {
      mode: 'date',
      startDate: exactDate,
      endDate: exactDate,
      matches: (dateKey) => dateKey === exactDate,
    };
  }
  const endDate = toLocalDateKey(now);
  if (range === 'today') {
    return {
      mode: 'today',
      startDate: endDate,
      endDate,
      matches: (dateKey) => dateKey === endDate,
    };
  }
  if (range === '7d') {
    const startDate = toLocalDateKey(addLocalDays(now, -6));
    return {
      mode: '7d',
      startDate,
      endDate,
      matches: (dateKey) => Boolean(dateKey && dateKey >= startDate && dateKey <= endDate),
    };
  }
  if (range === '30d') {
    const startDate = toLocalDateKey(addLocalDays(now, -29));
    return {
      mode: '30d',
      startDate,
      endDate,
      matches: (dateKey) => Boolean(dateKey && dateKey >= startDate && dateKey <= endDate),
    };
  }
  return {
    mode: 'all',
    startDate: null,
    endDate,
    matches: () => true,
  };
}

/**
 * Build true Mon–Sun calendar-aligned 53-week (365–371 days) activity heatmap ending on `now`
 * (respecting project filter if active).
 * Invariant: column 0..52 starts strictly on Monday (`dayOfWeekMon === 0`) and for every cell `i % 7 === cell.dayOfWeekMon`.
 * @param {Array<any>} sessions
 * @param {Date | number | string} [nowOpt]
 */
export function buildActivityHeatmap(sessions, nowOpt) {
  const now = getNowDate(nowOpt);
  const endMonIndex = (now.getDay() + 6) % 7; // 0=Mon..6=Sun
  const currentWeekMonday = addLocalDays(now, -endMonIndex);
  const startDateObj = addLocalDays(currentWeekMonday, -(HEATMAP_WEEKS - 1) * 7);
  const totalDays = (HEATMAP_WEEKS - 1) * 7 + endMonIndex + 1;

  const days = [];
  const dayMap = new Map();

  for (let i = 0; i < totalDays; i++) {
    const d = addLocalDays(startDateObj, i);
    const key = toLocalDateKey(d);
    const weekday = d.getDay(); // JS 0=Sun..6=Sat
    const dayOfWeekMon = (weekday + 6) % 7; // 0=Mon..6=Sun (i % 7 === dayOfWeekMon)
    const cell = {
      date: key,
      weekday,
      dayOfWeekMon,
      weekIndex: Math.floor(i / 7), // 0..52
      costUsd: 0,
      totalTokens: 0,
      steps: 0,
      sessionSet: new Set(),
      sessions: 0,
      level: 0,
    };
    days.push(cell);
    dayMap.set(key, cell);
  }

  for (const s of sessions || []) {
    for (const step of s.pricedSteps || []) {
      const cell = dayMap.get(step.localDate);
      if (!cell) continue;
      cell.costUsd += step.costUsd || 0;
      cell.totalTokens += (step.inputTokens || 0) + (step.cacheReadTokens || 0) + (step.outputTokens || 0);
      cell.steps += 1;
      cell.sessionSet.add(s.conversationId);
    }
  }

  let maxCostUsd = 0;
  let maxTokens = 0;
  let firstActiveDate = null;
  let firstActiveWeekIndex = -1;
  let activeDays = 0;

  for (const cell of days) {
    cell.sessions = cell.sessionSet.size;
    delete cell.sessionSet;
    if (cell.costUsd > maxCostUsd) maxCostUsd = cell.costUsd;
    if (cell.totalTokens > maxTokens) maxTokens = cell.totalTokens;
    if (cell.steps > 0) {
      activeDays += 1;
      if (firstActiveDate === null) {
        firstActiveDate = cell.date;
        firstActiveWeekIndex = cell.weekIndex;
      }
    }
  }

  for (const cell of days) {
    if (cell.steps === 0) {
      cell.level = 0;
    } else if (maxCostUsd > 0) {
      const ratio = cell.costUsd / maxCostUsd;
      cell.level = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.18 ? 2 : 1;
    } else if (maxTokens > 0) {
      const ratio = cell.totalTokens / maxTokens;
      cell.level = ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.18 ? 2 : 1;
    } else {
      cell.level = 1;
    }
  }

  const activeSpanWeeks = firstActiveWeekIndex === -1 ? 0 : HEATMAP_WEEKS - firstActiveWeekIndex;

  return {
    startDate: days[0]?.date || null,
    endDate: days[days.length - 1]?.date || null,
    maxCostUsd,
    maxTokens,
    totalWeeks: HEATMAP_WEEKS,
    firstActiveDate,
    activeDays,
    activeSpanWeeks,
    days,
  };
}

/**
 * Compute full cross-session Global Insights payload for the MCP App global dashboard.
 * @param {{
 *   appDataDir?: string,
 *   brainRoot?: string,
 *   pluginDataDir?: string,
 *   range?: 'today' | '7d' | '30d' | 'all',
 *   date?: string | null,
 *   projectId?: string | null,
 *   query?: string,
 *   sortBy?: 'recent' | 'cost' | 'tokens' | 'context',
 *   settings?: Record<string, any>,
 *   now?: Date | number | string,
 *   lsAddress?: string,
 *   csrfToken?: string,
 *   disableLs?: boolean,
 *   fetchImpl?: typeof fetch,
 * }} [opts]
 */
export async function getGlobalInsights(opts = {}) {
  const now = getNowDate(opts.now);
  const { settings, lsStatus, sessionsMap } = await loadAllPricedSessions(opts);
  const rate = settings.usdToCny || 7.25;

  // Global account-wide budget ALWAYS spans ALL unique conversations (zero filter bias, zero double count)
  const budget = computeBudgetStatus(sessionsMap, settings, now);

  // Build project index across ALL sessions so project dropdown always lists every project
  const allTrees = buildFleetTrees(sessionsMap);
  const projectAggMap = new Map();
  for (const tree of allTrees) {
    const pid = tree.projectId;
    let p = projectAggMap.get(pid);
    if (!p) {
      p = {
        projectId: pid,
        projectName: tree.projectName,
        isUngrouped: tree.isUngrouped,
        rootSessionCount: 0,
        totalConversationCount: 0,
        costUsd: 0,
        costCny: 0,
        totalTokens: 0,
      };
      projectAggMap.set(pid, p);
    }
    p.rootSessionCount += 1;
    p.totalConversationCount += tree.rollup.agentCount;
    p.costUsd += tree.rollup.costUsd;
    p.costCny += tree.rollup.costCny;
    p.totalTokens += tree.rollup.totalTokens;
  }
  const projects = [...projectAggMap.values()].sort(
    (a, b) => Number(a.isUngrouped) - Number(b.isUngrouped) || b.costUsd - a.costUsd,
  );

  // Project-filtered pool for heatmap (so clicking a date cell never erases the heatmap!)
  const projectFilter = typeof opts.projectId === 'string' && opts.projectId.trim() ? opts.projectId.trim() : null;
  const projectSessions = [...sessionsMap.values()].filter(
    (s) => !projectFilter || s.resolvedProjectId === projectFilter,
  );
  const heatmap = buildActivityHeatmap(projectSessions, now);

  // Date & search filter (resolve omitted/empty range from settings via resolveEffectiveRange)
  const range = resolveEffectiveRange(settings, opts.range);
  const exactDate = typeof opts.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? opts.date : null;
  const dateFilter = buildDateFilter(range, exactDate, now);
  const query = typeof opts.query === 'string' ? opts.query.trim().toLowerCase() : '';

  // Aggregate step-level metrics (KPIs, dailyTrends, modelRanking) strictly deduplicated by conversationId
  let totalCostUsd = 0;
  let totalCacheSavingsUsd = 0;
  let totalInputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalOutputTokens = 0;
  let totalSteps = 0;
  let totalTurns = 0;
  let totalToolCalls = 0;
  let totalCommands = 0;
  let cmdSucceeded = 0;
  let cmdFailed = 0;
  let cmdRunning = 0;
  let cmdDurationMs = 0;

  const dailyMap = new Map();
  const modelMap = new Map();
  const toolMap = new Map();
  const compositionTotals = createZeroCategories();

  // Build filtered session map (sessions with activity in date window + matching project)
  const filteredSessionsMap = new Map();
  const matchedSessionIds = new Set();

  for (const s of projectSessions) {
    const matchingSteps = (s.pricedSteps || []).filter((st) => dateFilter.matches(st.localDate));
    const sessionUpdatedDate = toLocalDateKey(s.updatedAt || s.createdAt);
    const hasActivityInWindow =
      dateFilter.mode === 'all' || matchingSteps.length > 0 || (s.pricedSteps.length === 0 && dateFilter.matches(sessionUpdatedDate));

    if (!hasActivityInWindow) continue;
    matchedSessionIds.add(s.conversationId);

    // Build window-scoped copy of this session for Fleet tree aggregation when range !== 'all'
    if (dateFilter.mode === 'all') {
      filteredSessionsMap.set(s.conversationId, s);
    } else {
      let winCostUsd = 0;
      let winSavingsUsd = 0;
      let winIn = 0;
      let winCache = 0;
      let winOut = 0;
      const turnSet = new Set();
      for (const st of matchingSteps) {
        winCostUsd += st.costUsd || 0;
        winSavingsUsd += st.cacheSavingsUsd || 0;
        winIn += st.inputTokens || 0;
        winCache += st.cacheReadTokens || 0;
        winOut += st.outputTokens || 0;
        turnSet.add(st.turnIndex);
      }
      filteredSessionsMap.set(s.conversationId, {
        ...s,
        costUsd: winCostUsd,
        costCny: winCostUsd * rate,
        cacheSavingsUsd: winSavingsUsd,
        cacheSavingsCny: winSavingsUsd * rate,
        turnCount: turnSet.size,
        stepCount: matchingSteps.length,
        tokenTotals: {
          input: winIn,
          cacheRead: winCache,
          output: winOut,
          total: winIn + winCache + winOut,
        },
        pricedSteps: matchingSteps,
      });
    }
  }

  // If a child matched the date window, also include its parent/root ancestor (with 0 window spend if inactive)
  // so Fleet grouping stays cohesive without double-counting!
  for (const id of [...filteredSessionsMap.keys()]) {
    let cur = sessionsMap.get(id);
    const seenWalk = new Set([id]);
    while (cur && (cur.parentConversationId || cur.rootConversationId)) {
      const ancestorId =
        cur.parentConversationId && sessionsMap.has(cur.parentConversationId)
          ? cur.parentConversationId
          : cur.rootConversationId && sessionsMap.has(cur.rootConversationId)
            ? cur.rootConversationId
            : null;
      if (!ancestorId || seenWalk.has(ancestorId)) break;
      seenWalk.add(ancestorId);
      if (!filteredSessionsMap.has(ancestorId)) {
        const anc = sessionsMap.get(ancestorId);
        if (!projectFilter || anc.resolvedProjectId === projectFilter) {
          filteredSessionsMap.set(ancestorId, {
            ...anc,
            costUsd: 0,
            costCny: 0,
            cacheSavingsUsd: 0,
            cacheSavingsCny: 0,
            turnCount: 0,
            stepCount: 0,
            tokenTotals: { input: 0, cacheRead: 0, output: 0, total: 0 },
            pricedSteps: [],
          });
        }
      }
      cur = sessionsMap.get(ancestorId);
    }
  }

  // Build root-rolled-up session trees and apply search query filter
  let sessionTrees = buildFleetTrees(filteredSessionsMap);
  if (query) {
    const treeMatchesQuery = (node) => {
      const hay = `${node.title} ${node.conversationId} ${node.projectName} ${node.primaryModel} ${(node.modelsUsed || []).join(' ')} ${node.swarmRole || ''}`.toLowerCase();
      if (hay.includes(query)) return true;
      return Array.isArray(node.children) && node.children.some(treeMatchesQuery);
    };
    sessionTrees = sessionTrees.filter(treeMatchesQuery);
  }

  // Collect the exact set of unique conversationIds surviving all filters (for coherent KPIs)
  const activeConvIds = new Set();
  const collectTreeIds = (node) => {
    activeConvIds.add(node.conversationId);
    for (const c of node.children || []) collectTreeIds(c);
  };
  for (const t of sessionTrees) collectTreeIds(t);

  // Aggregate KPIs, dailyTrends, modelRanking, composition, tools across exact surviving unique sessions
  for (const id of activeConvIds) {
    const s = filteredSessionsMap.get(id);
    if (!s) continue;
    const isActiveInWindow = matchedSessionIds.has(id);

    for (const st of s.pricedSteps || []) {
      const stTokens = (st.inputTokens || 0) + (st.cacheReadTokens || 0) + (st.outputTokens || 0);
      totalCostUsd += st.costUsd || 0;
      totalCacheSavingsUsd += st.cacheSavingsUsd || 0;
      totalInputTokens += st.inputTokens || 0;
      totalCacheReadTokens += st.cacheReadTokens || 0;
      totalOutputTokens += st.outputTokens || 0;
      totalSteps += 1;

      // Daily trends
      const dk = st.localDate || 'unknown';
      if (dk !== 'unknown') {
        let dayRec = dailyMap.get(dk);
        if (!dayRec) {
          dayRec = {
            date: dk,
            costUsd: 0,
            costCny: 0,
            cacheSavingsUsd: 0,
            totalTokens: 0,
            inputTokens: 0,
            cacheReadTokens: 0,
            outputTokens: 0,
            steps: 0,
            sessionSet: new Set(),
          };
          dailyMap.set(dk, dayRec);
        }
        dayRec.costUsd += st.costUsd || 0;
        dayRec.costCny += (st.costUsd || 0) * rate;
        dayRec.cacheSavingsUsd += st.cacheSavingsUsd || 0;
        dayRec.totalTokens += stTokens;
        dayRec.inputTokens += st.inputTokens || 0;
        dayRec.cacheReadTokens += st.cacheReadTokens || 0;
        dayRec.outputTokens += st.outputTokens || 0;
        dayRec.steps += 1;
        dayRec.sessionSet.add(id);
      }

      // Model ranking
      let mRec = modelMap.get(st.model);
      if (!mRec) {
        const p = resolveModelPricing(st.model, settings);
        mRec = {
          model: st.model,
          label: p.label,
          costUsd: 0,
          costCny: 0,
          cacheSavingsUsd: 0,
          totalTokens: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          steps: 0,
          sessionSet: new Set(),
        };
        modelMap.set(st.model, mRec);
      }
      mRec.costUsd += st.costUsd || 0;
      mRec.costCny += (st.costUsd || 0) * rate;
      mRec.cacheSavingsUsd += st.cacheSavingsUsd || 0;
      mRec.totalTokens += stTokens;
      mRec.inputTokens += st.inputTokens || 0;
      mRec.cacheReadTokens += st.cacheReadTokens || 0;
      mRec.outputTokens += st.outputTokens || 0;
      mRec.steps += 1;
      mRec.sessionSet.add(id);
    }

    if (isActiveInWindow) {
      totalTurns += s.turnCount || 0;
      for (const k of CONTEXT_CATEGORIES) {
        compositionTotals[k] += s.activeContext?.categories?.[k] || 0;
      }
      for (const tc of s.toolCounts || []) {
        totalToolCalls += tc.count || 0;
        let tRec = toolMap.get(tc.name);
        if (!tRec) {
          tRec = { name: tc.name, count: 0, totalMs: 0 };
          toolMap.set(tc.name, tRec);
        }
        tRec.count += tc.count || 0;
        tRec.totalMs += tc.totalMs || 0;
      }
      const cs = s.commandStatsSummary;
      if (cs) {
        totalCommands += cs.total || 0;
        cmdSucceeded += cs.succeeded || 0;
        cmdFailed += cs.failed || 0;
        cmdRunning += cs.running || 0;
        cmdDurationMs += cs.totalDurationMs || 0;
      }
    }
  }

  // Fill continuous calendar days for 7d / 30d / today so TrendChart SVG has clean X-axis
  if (dateFilter.mode === '7d' || dateFilter.mode === '30d' || dateFilter.mode === 'today') {
    const span = dateFilter.mode === '30d' ? 30 : dateFilter.mode === '7d' ? 7 : 1;
    const startObj = addLocalDays(now, -(span - 1));
    for (let i = 0; i < span; i++) {
      const dk = toLocalDateKey(addLocalDays(startObj, i));
      if (!dailyMap.has(dk)) {
        dailyMap.set(dk, {
          date: dk,
          costUsd: 0,
          costCny: 0,
          cacheSavingsUsd: 0,
          totalTokens: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          steps: 0,
          sessionSet: new Set(),
        });
      }
    }
  }

  const dailyTrends = [...dailyMap.values()]
    .map((d) => ({
      date: d.date,
      costUsd: d.costUsd,
      costCny: d.costCny,
      cacheSavingsUsd: d.cacheSavingsUsd,
      totalTokens: d.totalTokens,
      inputTokens: d.inputTokens,
      cacheReadTokens: d.cacheReadTokens,
      outputTokens: d.outputTokens,
      steps: d.steps,
      sessions: d.sessionSet.size,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const modelRanking = [...modelMap.values()]
    .map((m) => {
      const prompt = m.inputTokens + m.cacheReadTokens;
      return {
        model: m.model,
        label: m.label,
        costUsd: m.costUsd,
        costCny: m.costCny,
        cacheSavingsUsd: m.cacheSavingsUsd,
        totalTokens: m.totalTokens,
        inputTokens: m.inputTokens,
        cacheReadTokens: m.cacheReadTokens,
        outputTokens: m.outputTokens,
        cacheHitRate: prompt > 0 ? m.cacheReadTokens / prompt : 0,
        steps: m.steps,
        sessions: m.sessionSet.size,
        sharePercent: totalCostUsd > 0 ? (m.costUsd / totalCostUsd) * 100 : 0,
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens);

  const compTotal = sumCategories(compositionTotals);
  const compPercentages = createZeroCategories();
  for (const k of CONTEXT_CATEGORIES) {
    compPercentages[k] = compTotal > 0 ? (compositionTotals[k] / compTotal) * 100 : 0;
  }

  const topTools = [...toolMap.values()]
    .map((t) => ({
      name: t.name,
      count: t.count,
      totalMs: t.totalMs,
      avgMs: t.count > 0 ? Math.round(t.totalMs / t.count) : 0,
    }))
    .sort((a, b) => b.count - a.count || b.totalMs - a.totalMs)
    .slice(0, 15);

  // Sort root session cards
  const sortBy = ['recent', 'cost', 'tokens', 'context'].includes(opts.sortBy) ? opts.sortBy : 'recent';
  sessionTrees.sort((a, b) => {
    if (sortBy === 'cost') return b.rollup.costUsd - a.rollup.costUsd;
    if (sortBy === 'tokens') return b.rollup.totalTokens - a.rollup.totalTokens;
    if (sortBy === 'context') return b.activeContext.occupancyPercent - a.activeContext.occupancyPercent;
    return String(b.latestUpdatedAt || '').localeCompare(String(a.latestUpdatedAt || ''));
  });

  const totalPromptTokens = totalInputTokens + totalCacheReadTokens;
  const subagentCount = [...activeConvIds].filter((id) => {
    const s = filteredSessionsMap.get(id);
    return Boolean(s && s.parentConversationId && s.parentConversationId !== id);
  }).length;

  return {
    generatedAt: now.toISOString(),
    range,
    date: exactDate,
    projectId: projectFilter,
    query,
    sortBy,
    currency: settings.currency,
    usdToCny: rate,
    language: settings.language,
    lsStatus,
    kpis: {
      totalCostUsd,
      totalCostCny: totalCostUsd * rate,
      totalCacheSavingsUsd,
      totalCacheSavingsCny: totalCacheSavingsUsd * rate,
      totalTokens: totalPromptTokens + totalOutputTokens,
      inputTokens: totalInputTokens,
      cacheReadTokens: totalCacheReadTokens,
      outputTokens: totalOutputTokens,
      avgCacheHitRate: totalPromptTokens > 0 ? totalCacheReadTokens / totalPromptTokens : 0,
      activeSessions: sessionTrees.length,
      totalConversations: activeConvIds.size,
      rootSessions: sessionTrees.length,
      subagentSessions: subagentCount,
      totalTurns,
      totalSteps,
      totalToolCalls,
      totalCommands,
    },
    budget,
    dailyTrends,
    heatmap,
    modelRanking,
    composition: {
      totalTokens: compTotal,
      categories: compositionTotals,
      percentages: compPercentages,
    },
    topTools,
    commandSummary: {
      total: totalCommands,
      succeeded: cmdSucceeded,
      failed: cmdFailed,
      running: cmdRunning,
      totalDurationMs: cmdDurationMs,
    },
    projects,
    sessions: sessionTrees,
  };
}

/**
 * Compute full live session detail for Sidecar `/api/session` and MCP `get_session_detail`.
 * Supports ETag short-circuit (`{ unchanged: true, etag }`), 3-mode Context Browser, global budget, and Fleet tree.
 * @param {string} conversationId
 * @param {{
 *   appDataDir?: string,
 *   brainRoot?: string,
 *   pluginDataDir?: string,
 *   etag?: string | null,
 *   scope?: 'active' | 'step' | 'all',
 *   stepIndex?: number | null,
 *   settings?: Record<string, any>,
 *   now?: Date | number | string,
 *   lsAddress?: string,
 *   csrfToken?: string,
 *   disableLs?: boolean,
 *   fetchImpl?: typeof fetch,
 * }} [opts]
 */
export async function getSessionDetail(conversationId, opts = {}) {
  assertValidConversationId(conversationId);
  const paths = resolvePaths(opts);
  const settings = opts.settings || (await loadSettings(opts));
  const now = getNowDate(opts.now);

  const stat = await statTranscriptFiles(paths.brainRoot, conversationId);
  if (!stat.exists) {
    return null;
  }

  const scope = opts.scope === 'all' || opts.scope === 'step' ? opts.scope : 'active';
  const stepIndex =
    opts.stepIndex !== undefined && opts.stepIndex !== null && opts.stepIndex !== ''
      ? Number(opts.stepIndex)
      : null;

  // Include lightweight brain directory stats digest so ETag invalidates when child agents or global daily budget change
  const brainDiskList = await scanBrainConversations(paths.brainRoot);
  const brainDigest = brainDiskList
    .map((d) => `${d.conversationId}:${d.transcriptSize}:${d.transcriptMtimeMs}`)
    .sort()
    .join('|');

  // Build deterministic ETag including transcript stats + settings hash + scope/step + today date + global activity digest
  const etagInput = JSON.stringify({
    v: ANALYZER_VERSION,
    id: conversationId,
    fs: stat.fileStats,
    sh: hashSettings(settings),
    scope,
    stepIndex,
    day: toLocalDateKey(now),
    bd: brainDigest,
  });
  const etag = `"${crypto.createHash('sha1').update(etagInput).digest('hex').slice(0, 16)}"`;

  if (opts.etag && (opts.etag === etag || opts.etag === etag.replace(/"/g, ''))) {
    return { unchanged: true, etag };
  }

  // Parse target session live (with previews for Context Browser & File/Command cards)
  const parsed = await parseTranscript(paths.brainRoot, conversationId, {
    scanFull: true,
    includePreviews: true,
  });
  if (!parsed) return null;

  const analysis = analyzeTranscript(parsed, settings);
  const browser = buildContextBrowser(analysis, { scope, stepIndex });

  // Refresh numeric-only session cache on disk (zero raw text!)
  const cacheRecord = buildNumericCacheRecord(analysis, parsed);
  const cachePath = resolveSessionCachePath(paths.pluginDataDir, conversationId);
  await atomicWriteJson(cachePath, cacheRecord).catch(() => {});

  // Load cross-session context for accurate global daily/monthly budget & Fleet family tree
  const { lsStatus, sessionsMap } = await loadAllPricedSessions({ ...opts, settings });
  const budget = computeBudgetStatus(sessionsMap, settings, now);
  const trees = buildFleetTrees(sessionsMap);
  const fleet = getFleetForConversation(conversationId, trees);

  const meta = sessionsMap.get(conversationId);
  const title = meta ? resolveConversationTitle(meta) : analysis.firstUserTitle || `Session ${conversationId.slice(0, 8)}`;

  const publicAnalysis = stripInternalAnalysis(analysis);
  const rate = settings.usdToCny || 7.25;

  return {
    unchanged: false,
    etag,
    generatedAt: now.toISOString(),
    conversationId,
    title,
    projectId: meta?.resolvedProjectId || 'ungrouped',
    projectName: meta?.projectName || (settings.language === 'en' ? 'Ungrouped' : '未分组'),
    runState: meta?.runState || 'RUN_STATE_IDLE',
    archived: Boolean(meta?.archived),
    parentConversationId: meta?.parentConversationId || null,
    rootConversationId: fleet.rootConversationId || conversationId,
    isSubagent: Boolean(meta?.parentConversationId && meta.parentConversationId !== conversationId),
    swarmRole: meta?.swarmRole || null,
    swarmTitle: meta?.swarmTitle || null,
    currency: settings.currency,
    usdToCny: rate,
    language: settings.language,
    lsStatus,
    ...publicAnalysis,
    cost: {
      ...publicAnalysis.cost,
      totalCny: publicAnalysis.cost.totalUsd * rate,
      cacheSavingsCny: publicAnalysis.cost.cacheSavingsUsd * rate,
      displayTotal: convertCurrency(publicAnalysis.cost.totalUsd, settings),
    },
    browser,
    budget,
    fleet,
  };
}

/**
 * Convenience wrapper for lazy single-step full content reading using cached O(1) line offset when available.
 * @param {string} conversationId
 * @param {number} stepIndex
 * @param {{ appDataDir?: string, brainRoot?: string, pluginDataDir?: string, maxBytes?: number }} [opts]
 */
export async function getStepContent(conversationId, stepIndex, opts = {}) {
  assertValidConversationId(conversationId);
  const paths = resolvePaths(opts);
  const lineOffset = await getCachedStepLineOffset(paths.pluginDataDir, conversationId, Number(stepIndex));
  return readStepFullContent(paths.brainRoot, conversationId, Number(stepIndex), {
    maxBytes: opts.maxBytes,
    lineOffset: lineOffset || undefined,
  });
}

function csvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function flattenTreeNodes(trees) {
  const rows = [];
  const walk = (node) => {
    rows.push(node);
    for (const c of node.children || []) walk(c);
  };
  for (const t of trees || []) walk(t);
  return rows;
}

/**
 * Export global insights in JSON (root + Fleet children tree) or CSV (one row per unique conversation
 * with conversationId, rootConversationId, parentConversationId, isSubagent columns).
 * @param {{ format?: 'json' | 'csv' } & Parameters<typeof getGlobalInsights>[0]} [opts]
 */
export async function exportInsights(opts = {}) {
  const format = opts.format === 'csv' ? 'csv' : 'json';
  const insights = await getGlobalInsights(opts);

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      range: insights.range,
      date: insights.date,
      projectId: insights.projectId,
      currency: insights.currency,
      usdToCny: insights.usdToCny,
      kpis: insights.kpis,
      budget: insights.budget,
      modelRanking: insights.modelRanking,
      sessions: insights.sessions,
    };
    return {
      format: 'json',
      mimeType: 'application/json; charset=utf-8',
      filename: `agy-insights-${insights.range}-${toLocalDateKey(new Date())}.json`,
      content: JSON.stringify(payload, null, 2),
    };
  }

  const headers = [
    'conversationId',
    'rootConversationId',
    'parentConversationId',
    'isSubagent',
    'title',
    'projectId',
    'projectName',
    'primaryModel',
    'createdAt',
    'updatedAt',
    'turns',
    'steps',
    'inputTokens',
    'cacheReadTokens',
    'outputTokens',
    'totalTokens',
    'cacheHitRate',
    'costUsd',
    'costCny',
    'cacheSavingsUsd',
    'activePromptTokens',
    'contextWindow',
  ];

  const flatNodes = flattenTreeNodes(insights.sessions);
  const lines = [headers.join(',')];
  for (const n of flatNodes) {
    lines.push(
      [
        n.conversationId,
        n.rootConversationId,
        n.parentConversationId || '',
        n.isSubagent ? 'true' : 'false',
        n.title,
        n.projectId,
        n.projectName,
        n.primaryModel,
        n.createdAt || '',
        n.updatedAt || '',
        n.own.turns,
        n.own.steps,
        n.own.inputTokens,
        n.own.cacheReadTokens,
        n.own.outputTokens,
        n.own.totalTokens,
        n.own.cacheHitRate.toFixed(4),
        n.own.costUsd.toFixed(6),
        n.own.costCny.toFixed(6),
        n.own.cacheSavingsUsd.toFixed(6),
        n.own.promptTokens,
        n.own.contextWindow,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return {
    format: 'csv',
    mimeType: 'text/csv; charset=utf-8',
    filename: `agy-insights-${insights.range}-${toLocalDateKey(new Date())}.csv`,
    content: lines.join('\r\n') + '\r\n',
  };
}

/**
 * Export a single conversation's detailed cost/step breakdown in JSON or CSV.
 * @param {string} conversationId
 * @param {{ format?: 'json' | 'csv' } & Parameters<typeof getSessionDetail>[1]} [opts]
 */
export async function exportSession(conversationId, opts = {}) {
  const format = opts.format === 'csv' ? 'csv' : 'json';
  const detail = await getSessionDetail(conversationId, { ...opts, etag: null });
  if (!detail) return null;

  const shortId = conversationId.slice(0, 8);
  if (format === 'json') {
    return {
      format: 'json',
      mimeType: 'application/json; charset=utf-8',
      filename: `agy-session-${shortId}.json`,
      content: JSON.stringify(detail, null, 2),
    };
  }

  const rate = detail.usdToCny || 7.25;
  const headers = [
    'conversationId',
    'rootConversationId',
    'parentConversationId',
    'isSubagent',
    'stepIndex',
    'turnIndex',
    'timestamp',
    'kind',
    'model',
    'promptTokens',
    'inputTokens',
    'cacheReadTokens',
    'outputTokens',
    'cacheHitRate',
    'isLongContext',
    'costUsd',
    'costCny',
    'cacheSavingsUsd',
  ];

  const lines = [headers.join(',')];
  for (const s of detail.timeline?.steps || []) {
    const hit = s.promptTokens > 0 ? s.cacheReadTokens / s.promptTokens : 0;
    lines.push(
      [
        detail.conversationId,
        detail.rootConversationId,
        detail.parentConversationId || '',
        detail.isSubagent ? 'true' : 'false',
        s.stepIndex,
        s.turnIndex,
        s.timestamp || '',
        s.kind,
        s.model,
        s.promptTokens,
        s.inputTokens,
        s.cacheReadTokens,
        s.outputTokens,
        hit.toFixed(4),
        s.isLongContext ? 'true' : 'false',
        s.costUsd.toFixed(6),
        (s.costUsd * rate).toFixed(6),
        s.cacheSavingsUsd.toFixed(6),
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return {
    format: 'csv',
    mimeType: 'text/csv; charset=utf-8',
    filename: `agy-session-${shortId}.csv`,
    content: lines.join('\r\n') + '\r\n',
  };
}
