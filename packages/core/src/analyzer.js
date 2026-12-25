import path from 'node:path';
import { calculateStepCost, resolveModelPricing } from './pricing.js';

export const ANALYZER_VERSION = 2;

/**
 * Unified 7 context categories used across all views (Tab 1 bar, Timeline, Tab 2 Browser, Global Donut, Session mini-bars).
 */
export const CONTEXT_CATEGORIES = Object.freeze([
  'baseline',
  'user',
  'thinking',
  'assistant',
  'toolCalls',
  'toolResults',
  'system',
]);

const NON_BASELINE_CATEGORIES = Object.freeze([
  'user',
  'thinking',
  'assistant',
  'toolCalls',
  'toolResults',
  'system',
]);

const FILE_READ_TOOLS = new Set(['read_file', 'view_file']);
const FILE_WRITE_TOOLS = new Set(['write_file', 'write_to_file']);
const FILE_EDIT_TOOLS = new Set(['edit_file', 'replace_file_content', 'multi_replace_file_content']);
const MAX_SINGLE_MODEL_STEP_MS = 10 * 60 * 1000; // 10 min cap to exclude offline idle pauses

export function createZeroCategories() {
  return {
    baseline: 0,
    user: 0,
    thinking: 0,
    assistant: 0,
    toolCalls: 0,
    toolResults: 0,
    system: 0,
  };
}

export function sumCategories(cats) {
  let total = 0;
  for (const key of CONTEXT_CATEGORIES) {
    total += cats?.[key] || 0;
  }
  return total;
}

/**
 * Largest-remainder (Hamilton) integer apportionment guaranteeing sum(result) === target.
 * @param {number[]} weights
 * @param {number} target
 * @returns {number[]}
 */
export function apportionIntegers(weights, target) {
  const n = weights.length;
  const result = new Array(n).fill(0);
  const safeTarget = Math.max(0, Math.round(target));
  if (n === 0 || safeTarget === 0) return result;

  let weightSum = 0;
  for (let i = 0; i < n; i++) {
    weightSum += Math.max(0, weights[i] || 0);
  }
  if (weightSum <= 0) {
    result[0] = safeTarget;
    return result;
  }

  const remainders = new Array(n);
  let assigned = 0;
  for (let i = 0; i < n; i++) {
    const exact = (Math.max(0, weights[i] || 0) / weightSum) * safeTarget;
    const floor = Math.floor(exact);
    result[i] = floor;
    assigned += floor;
    remainders[i] = { index: i, frac: exact - floor };
  }

  let leftover = safeTarget - assigned;
  remainders.sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (let i = 0; i < leftover && i < n; i++) {
    result[remainders[i].index] += 1;
  }
  return result;
}

/**
 * Align 7-category raw estimates to an exact measured promptTokens total.
 * Keeps segmentBaseline anchored when target >= segmentBaseline, scaling conversation categories cleanly.
 * Guarantees exact integer sum === target.
 * @param {number} segmentBaseline
 * @param {Record<string, number>} rawNonBaseline
 * @param {number} targetPromptTokens
 */
export function alignCategoriesToPromptTokens(segmentBaseline, rawNonBaseline, targetPromptTokens) {
  const target = Math.max(0, Math.round(targetPromptTokens || 0));
  const out = createZeroCategories();
  if (target === 0) return out;

  const nonBaseWeights = NON_BASELINE_CATEGORIES.map((k) => Math.max(0, rawNonBaseline[k] || 0));
  const nonBaseSum = nonBaseWeights.reduce((a, b) => a + b, 0);

  if (nonBaseSum === 0) {
    out.baseline = target;
    return out;
  }

  const safeBase = Math.max(0, Math.round(segmentBaseline || 0));
  if (safeBase <= target) {
    out.baseline = safeBase;
    const rem = target - safeBase;
    const parts = apportionIntegers(nonBaseWeights, rem);
    for (let i = 0; i < NON_BASELINE_CATEGORIES.length; i++) {
      out[NON_BASELINE_CATEGORIES[i]] = parts[i];
    }
    return out;
  }

  // Rare case: measured prompt shrunk below initial baseline -> scale all 7 proportionally
  const allWeights = [safeBase, ...nonBaseWeights];
  const parts = apportionIntegers(allWeights, target);
  for (let i = 0; i < CONTEXT_CATEGORIES.length; i++) {
    out[CONTEXT_CATEGORIES[i]] = parts[i];
  }
  return out;
}

function diffCategories(curr, prev) {
  const delta = createZeroCategories();
  for (const k of CONTEXT_CATEGORIES) {
    delta[k] = (curr[k] || 0) - (prev ? prev[k] || 0 : 0);
  }
  return delta;
}

function extractFilePathFromArgs(args) {
  if (!args || typeof args !== 'object') return null;
  const raw = args.Path ?? args.path ?? args.TargetFile ?? args.AbsolutePath ?? args.file_path ?? args.filePath;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw.trim();
}

function extractCommandFromArgs(args) {
  if (!args || typeof args !== 'object') return null;
  const raw = args.CommandLine ?? args.commandLine ?? args.command ?? args.cmd;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw.trim();
}

function normalizeFilePath(p) {
  return String(p || '').replace(/\\/g, '/').trim();
}

/**
 * Merge overlapping [startMs, endMs] intervals and return total wall-clock milliseconds.
 * @param {Array<[number, number]>} intervals
 */
function mergeIntervalsDurationMs(intervals) {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  total += curEnd - curStart;
  return total;
}

/**
 * Decompose a transcript step into raw browser sub-items (one per non-empty category part).
 * @param {any} step
 * @param {number} segmentIndex
 */
function buildRawBrowserEntriesForStep(step, segmentIndex) {
  const entries = [];
  const stepIndex = step.stepIndex;

  if (step.type === 'USER_INPUT') {
    entries.push({
      id: `${stepIndex}:user:0`,
      stepIndex,
      category: 'user',
      type: step.type,
      toolName: null,
      label: `User #${stepIndex}`,
      preview: step.contentPreview || '',
      rawTokens: Math.max(1, step.contentTokens || 0),
      timestamp: step.createdAt,
      segmentIndex,
      isSynthetic: false,
      hasFullContent: true,
    });
  } else if (step.type === 'SYSTEM_MESSAGE') {
    entries.push({
      id: `${stepIndex}:system:0`,
      stepIndex,
      category: 'system',
      type: step.type,
      toolName: null,
      label: `System #${stepIndex}`,
      preview: step.contentPreview || '',
      rawTokens: Math.max(1, step.contentTokens || 0),
      timestamp: step.createdAt,
      segmentIndex,
      isSynthetic: false,
      hasFullContent: true,
    });
  } else if (step.type === 'ERROR_MESSAGE') {
    entries.push({
      id: `${stepIndex}:system:err`,
      stepIndex,
      category: 'system',
      type: step.type,
      toolName: null,
      label: `Error #${stepIndex}`,
      preview: step.errorPreview || step.contentPreview || '',
      rawTokens: Math.max(1, step.errorTokens || step.contentTokens || 0),
      timestamp: step.createdAt,
      segmentIndex,
      isSynthetic: false,
      hasFullContent: true,
    });
  } else if (step.type === 'CHECKPOINT') {
    if (step.contentTokens > 0) {
      entries.push({
        id: `${stepIndex}:system:ckpt`,
        stepIndex,
        category: 'system',
        type: step.type,
        toolName: null,
        label: step.isCompactionText ? `Compaction Summary #${stepIndex}` : `Checkpoint #${stepIndex}`,
        preview: step.contentPreview || '',
        rawTokens: step.contentTokens,
        timestamp: step.createdAt,
        segmentIndex,
        isSynthetic: false,
        hasFullContent: true,
      });
    }
  } else if (step.type === 'PLANNER_RESPONSE') {
    if (step.thinkingTokens > 0) {
      entries.push({
        id: `${stepIndex}:thinking:0`,
        stepIndex,
        category: 'thinking',
        type: step.type,
        toolName: null,
        label: `Thinking #${stepIndex}`,
        preview: step.thinkingPreview || '',
        rawTokens: step.thinkingTokens,
        timestamp: step.createdAt,
        segmentIndex,
        isSynthetic: false,
        hasFullContent: true,
      });
    }
    if (step.contentTokens > 0) {
      entries.push({
        id: `${stepIndex}:assistant:0`,
        stepIndex,
        category: 'assistant',
        type: step.type,
        toolName: null,
        label: `Assistant #${stepIndex}`,
        preview: step.contentPreview || '',
        rawTokens: step.contentTokens,
        timestamp: step.createdAt,
        segmentIndex,
        isSynthetic: false,
        hasFullContent: true,
      });
    }
    if (step.toolCalls.length > 0 && step.toolCallsTokens > 0) {
      step.toolCalls.forEach((tc, idx) => {
        const filePath = extractFilePathFromArgs(tc.args);
        const cmd = extractCommandFromArgs(tc.args);
        const detail = filePath
          ? path.basename(normalizeFilePath(filePath))
          : cmd
            ? cmd.slice(0, 60)
            : '';
        entries.push({
          id: `${stepIndex}:toolCalls:${idx}`,
          stepIndex,
          category: 'toolCalls',
          type: step.type,
          toolName: tc.name,
          label: detail ? `${tc.name} · ${detail}` : tc.name,
          preview: detail || tc.name,
          rawTokens: Math.max(1, tc.tokens || 0),
          timestamp: step.createdAt,
          segmentIndex,
          isSynthetic: false,
          hasFullContent: true,
        });
      });
    }
    if (step.errorTokens > 0) {
      entries.push({
        id: `${stepIndex}:system:err`,
        stepIndex,
        category: 'system',
        type: step.type,
        toolName: null,
        label: `Planner Error #${stepIndex}`,
        preview: step.errorPreview || '',
        rawTokens: step.errorTokens,
        timestamp: step.createdAt,
        segmentIndex,
        isSynthetic: false,
        hasFullContent: true,
      });
    }
  } else if (step.type === 'GENERIC') {
    const tokens = step.contentTokens + step.errorTokens;
    const toolName = step.pairedToolName || 'tool_result';
    const filePath = extractFilePathFromArgs(step.pairedToolArgs);
    const detail = filePath ? path.basename(normalizeFilePath(filePath)) : '';
    entries.push({
      id: `${stepIndex}:toolResults:0`,
      stepIndex,
      category: 'toolResults',
      type: step.type,
      toolName,
      label: detail ? `${toolName} result · ${detail}` : `${toolName} result #${stepIndex}`,
      preview: step.contentPreview || step.errorPreview || '',
      rawTokens: Math.max(1, tokens),
      timestamp: step.createdAt,
      segmentIndex,
      isSynthetic: false,
      hasFullContent: true,
    });
  }

  return entries;
}

/**
 * Analyze a parsed transcript into complete context, timeline, timing, activity, cost, and browser structures.
 * @param {Awaited<ReturnType<import('./transcript.js').parseTranscript>>} parsed
 * @param {Record<string, any>} [settings]
 */
export function analyzeTranscript(parsed, settings = {}) {
  const steps = parsed?.steps || [];
  const conversationId = parsed?.conversationId || '';

  // Segment tracking (compaction boundaries reset active context)
  let currentSegmentIndex = 0;
  const segments = [
    {
      index: 0,
      baseline: 0,
      baselineLocked: false,
      rawNonBaseline: createZeroCategories(),
      rawEntries: [],
      firstStepIndex: steps.length > 0 ? steps[0].stepIndex : 0,
      compactionStepIndex: null,
    },
  ];

  // Track snapshots for step-level browser reconstruction
  /** @type {Map<number, { segmentIndex: number, baseline: number, categories: Record<string, number>, promptTokens: number, entriesCount: number }>} */
  const stepSnapshots = new Map();
  const allRawEntries = [];

  // Timeline & billing accumulators
  const timelineSteps = [];
  const turnBuckets = new Map(); // turnIndex -> bucket
  let currentTurnIndex = 0;
  let currentTurnLabel = '';
  let lastPlannerModel = null;
  let prevBilledPromptTokens = null;
  let prevBilledCategories = null;
  let prevBilledModel = null;
  let pendingErrorFlag = false;
  let pendingNonBilledCompaction = false;
  let pendingPostCompaction = false;
  let compactionCount = 0;
  let errorCount = 0;

  // Timing accumulators
  let modelMs = 0;
  let modelStepTimedCount = 0;
  const toolIntervals = [];
  let toolTotalMs = 0;
  let toolCallCount = 0;
  const toolStatsMap = new Map(); // toolName -> { name, count, totalMs }
  let lastTriggerMs = null;

  // File & Command & Subagent & Workspace path accumulators
  const fileMap = new Map();
  let totalReads = 0;
  let totalWrites = 0;
  let totalEdits = 0;
  const commands = [];
  const subagentLinks = [];
  const subagentSeen = new Set();
  const workspaceFilePaths = [];
  let firstUserTitle = '';

  const ensureTurnBucket = (step) => {
    if (currentTurnIndex === 0) {
      currentTurnIndex = 1;
      currentTurnLabel = step.userTitleCandidate || 'Turn 1';
    }
    if (!turnBuckets.has(currentTurnIndex)) {
      turnBuckets.set(currentTurnIndex, {
        turnIndex: currentTurnIndex,
        label: currentTurnLabel || `Turn ${currentTurnIndex}`,
        startStepIndex: step.stepIndex,
        endStepIndex: step.stepIndex,
        timestamp: step.createdAt,
        steps: [],
      });
    }
    return turnBuckets.get(currentTurnIndex);
  };

  const addToolCount = (name, durationMs = 0) => {
    if (!name) return;
    let rec = toolStatsMap.get(name);
    if (!rec) {
      rec = { name, count: 0, totalMs: 0 };
      toolStatsMap.set(name, rec);
    }
    rec.count += 1;
    if (typeof durationMs === 'number' && durationMs > 0) {
      rec.totalMs += durationMs;
    }
  };

  const recordFileOp = (toolName, args, step) => {
    const filePath = extractFilePathFromArgs(args);
    if (!filePath) return;
    const normalized = normalizeFilePath(filePath);
    workspaceFilePaths.push(normalized);

    let rec = fileMap.get(normalized);
    if (!rec) {
      rec = {
        path: normalized,
        basename: path.basename(normalized),
        readCount: 0,
        writeCount: 0,
        editCount: 0,
        totalOps: 0,
        lastStepIndex: step.stepIndex,
        lastTimestamp: step.createdAt,
      };
      fileMap.set(normalized, rec);
    }
    if (FILE_READ_TOOLS.has(toolName)) {
      rec.readCount += 1;
      totalReads += 1;
    } else if (FILE_WRITE_TOOLS.has(toolName)) {
      rec.writeCount += 1;
      totalWrites += 1;
    } else if (FILE_EDIT_TOOLS.has(toolName)) {
      rec.editCount += 1;
      totalEdits += 1;
    }
    rec.totalOps = rec.readCount + rec.writeCount + rec.editCount;
    rec.lastStepIndex = step.stepIndex;
    rec.lastTimestamp = step.createdAt;
  };

  for (const step of steps) {
    const seg = segments[currentSegmentIndex];

    if (step.type === 'USER_INPUT') {
      currentTurnIndex += 1;
      currentTurnLabel = step.userTitleCandidate || `Turn ${currentTurnIndex}`;
      if (!firstUserTitle && step.userTitleCandidate) {
        firstUserTitle = step.userTitleCandidate;
      }
      ensureTurnBucket(step);
      if (step.createdAtEpochMs !== null) {
        lastTriggerMs = step.createdAtEpochMs;
      }
      const entries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of entries) {
        seg.rawNonBaseline[e.category] += e.rawTokens;
        seg.rawEntries.push(e);
        allRawEntries.push(e);
      }
      continue;
    }

    if (step.type === 'ERROR_MESSAGE') {
      errorCount += 1;
      pendingErrorFlag = true;
      if (step.createdAtEpochMs !== null) {
        lastTriggerMs = step.createdAtEpochMs;
      }
      const entries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of entries) {
        seg.rawNonBaseline[e.category] += e.rawTokens;
        seg.rawEntries.push(e);
        allRawEntries.push(e);
      }
      continue;
    }

    if (step.type === 'SYSTEM_MESSAGE') {
      if (step.createdAtEpochMs !== null) {
        lastTriggerMs = step.createdAtEpochMs;
      }
      const entries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of entries) {
        seg.rawNonBaseline[e.category] += e.rawTokens;
        seg.rawEntries.push(e);
        allRawEntries.push(e);
      }
      continue;
    }

    if (step.type === 'CHECKPOINT') {
      compactionCount += 1;
      const inTok = step.inputTokens ?? 0;
      const cacheTok = step.cacheReadTokens ?? 0;
      const outTok = step.outputTokens ?? 0;
      const isBilledCheckpoint = inTok + cacheTok + outTok > 0;

      if (isBilledCheckpoint) {
        const promptTokens = inTok + cacheTok;
        const effectiveModel = step.model || lastPlannerModel || 'unknown';
        if (!seg.baselineLocked) {
          const preRaw = NON_BASELINE_CATEGORIES.reduce((a, k) => a + seg.rawNonBaseline[k], 0);
          seg.baseline = Math.max(0, promptTokens - preRaw);
          seg.baselineLocked = true;
        }
        const categories = alignCategoriesToPromptTokens(seg.baseline, seg.rawNonBaseline, promptTokens);
        const deltaTokens = prevBilledPromptTokens === null ? promptTokens : promptTokens - prevBilledPromptTokens;
        const deltaCategories = diffCategories(categories, prevBilledCategories);
        const costInfo = calculateStepCost(
          { model: effectiveModel, inputTokens: inTok, cacheReadTokens: cacheTok, outputTokens: outTok },
          settings,
        );

        if (lastTriggerMs !== null && step.createdAtEpochMs !== null && step.createdAtEpochMs >= lastTriggerMs) {
          const dt = step.createdAtEpochMs - lastTriggerMs;
          if (dt <= MAX_SINGLE_MODEL_STEP_MS) {
            modelMs += dt;
            modelStepTimedCount += 1;
          }
        }
        if (step.createdAtEpochMs !== null) {
          lastTriggerMs = step.createdAtEpochMs;
        }

        const bucket = ensureTurnBucket(step);
        const stepPoint = {
          index: timelineSteps.length,
          stepIndex: step.stepIndex,
          turnIndex: bucket.turnIndex,
          timestamp: step.createdAt,
          kind: 'compaction',
          model: effectiveModel,
          promptTokens,
          inputTokens: inTok,
          cacheReadTokens: cacheTok,
          outputTokens: outTok,
          deltaTokens,
          categories,
          deltaCategories,
          costUsd: costInfo.totalCostUsd,
          inputCostUsd: costInfo.inputCostUsd,
          cacheReadCostUsd: costInfo.cacheReadCostUsd,
          outputCostUsd: costInfo.outputCostUsd,
          cacheSavingsUsd: costInfo.cacheSavingsUsd,
          isLongContext: costInfo.isLongContext,
          segmentIndex: currentSegmentIndex,
          events: {
            compaction: true,
            postCompaction: false,
            error: pendingErrorFlag || step.hasError,
            modelSwitch: false,
            subagent: false,
          },
        };
        timelineSteps.push(stepPoint);
        bucket.steps.push(stepPoint);
        bucket.endStepIndex = step.stepIndex;

        stepSnapshots.set(step.stepIndex, {
          segmentIndex: currentSegmentIndex,
          baseline: seg.baseline,
          categories,
          promptTokens,
          entriesCount: seg.rawEntries.length,
        });

        prevBilledPromptTokens = promptTokens;
        prevBilledCategories = categories;
        prevBilledModel = effectiveModel;
        pendingErrorFlag = false;
        pendingPostCompaction = true;
      } else {
        // Non-billed checkpoint (e.g. Browser Session Checkpoint) still resets context window!
        pendingNonBilledCompaction = true;
        pendingPostCompaction = true;
        if (step.createdAtEpochMs !== null) {
          lastTriggerMs = step.createdAtEpochMs;
        }
      }

      // Open a brand new active context segment starting with this checkpoint's summary text
      currentSegmentIndex += 1;
      const nextSeg = {
        index: currentSegmentIndex,
        baseline: 0,
        baselineLocked: false,
        rawNonBaseline: createZeroCategories(),
        rawEntries: [],
        firstStepIndex: step.stepIndex,
        compactionStepIndex: step.stepIndex,
      };
      segments.push(nextSeg);

      const ckptEntries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of ckptEntries) {
        nextSeg.rawNonBaseline[e.category] += e.rawTokens;
        nextSeg.rawEntries.push(e);
        allRawEntries.push(e);
      }
      continue;
    }

    if (step.type === 'PLANNER_RESPONSE') {
      const effectiveModel = step.model || lastPlannerModel || 'unknown';
      if (step.model) {
        lastPlannerModel = step.model;
      }
      if (step.hasError) {
        errorCount += 1;
      }

      // Record tool invocations (file ops + tool counts + subagent detection)
      let invokedSubagent = false;
      for (const tc of step.toolCalls) {
        addToolCount(tc.name, 0);
        if (FILE_READ_TOOLS.has(tc.name) || FILE_WRITE_TOOLS.has(tc.name) || FILE_EDIT_TOOLS.has(tc.name)) {
          recordFileOp(tc.name, tc.args, step);
        }
        if (tc.name === 'invoke_subagent' || (tc.name === 'swarm' && tc.args?.action === 'add')) {
          invokedSubagent = true;
        }
      }

      const inTok = step.inputTokens ?? 0;
      const cacheTok = step.cacheReadTokens ?? 0;
      const outTok = step.outputTokens ?? 0;
      const hasBilling = step.inputTokens !== null || step.cacheReadTokens !== null || step.outputTokens !== null;

      if (hasBilling) {
        const promptTokens = inTok + cacheTok;
        if (!seg.baselineLocked) {
          const preRaw = NON_BASELINE_CATEGORIES.reduce((a, k) => a + seg.rawNonBaseline[k], 0);
          seg.baseline = Math.max(0, promptTokens - preRaw);
          seg.baselineLocked = true;
        }

        const categories = alignCategoriesToPromptTokens(seg.baseline, seg.rawNonBaseline, promptTokens);
        const deltaTokens = prevBilledPromptTokens === null ? promptTokens : promptTokens - prevBilledPromptTokens;
        const deltaCategories = diffCategories(categories, prevBilledCategories);
        const costInfo = calculateStepCost(
          { model: effectiveModel, inputTokens: inTok, cacheReadTokens: cacheTok, outputTokens: outTok },
          settings,
        );

        if (lastTriggerMs !== null && step.createdAtEpochMs !== null && step.createdAtEpochMs >= lastTriggerMs) {
          const dt = step.createdAtEpochMs - lastTriggerMs;
          if (dt <= MAX_SINGLE_MODEL_STEP_MS) {
            modelMs += dt;
            modelStepTimedCount += 1;
          }
        }
        // Reset trigger: if this step has no tool calls, next USER_INPUT will start the clock;
        // if it has tool calls, GENERIC Completed At will update lastTriggerMs.
        lastTriggerMs = step.toolCalls.length > 0 ? step.createdAtEpochMs : null;

        const bucket = ensureTurnBucket(step);
        const isModelSwitch = prevBilledModel !== null && prevBilledModel !== effectiveModel;
        const stepPoint = {
          index: timelineSteps.length,
          stepIndex: step.stepIndex,
          turnIndex: bucket.turnIndex,
          timestamp: step.createdAt,
          kind: 'llm',
          model: effectiveModel,
          promptTokens,
          inputTokens: inTok,
          cacheReadTokens: cacheTok,
          outputTokens: outTok,
          deltaTokens,
          categories,
          deltaCategories,
          costUsd: costInfo.totalCostUsd,
          inputCostUsd: costInfo.inputCostUsd,
          cacheReadCostUsd: costInfo.cacheReadCostUsd,
          outputCostUsd: costInfo.outputCostUsd,
          cacheSavingsUsd: costInfo.cacheSavingsUsd,
          isLongContext: costInfo.isLongContext,
          segmentIndex: currentSegmentIndex,
          events: {
            compaction: pendingNonBilledCompaction,
            postCompaction: pendingPostCompaction,
            error: pendingErrorFlag || step.hasError,
            modelSwitch: isModelSwitch,
            subagent: invokedSubagent,
          },
        };
        timelineSteps.push(stepPoint);
        bucket.steps.push(stepPoint);
        bucket.endStepIndex = step.stepIndex;

        stepSnapshots.set(step.stepIndex, {
          segmentIndex: currentSegmentIndex,
          baseline: seg.baseline,
          categories,
          promptTokens,
          entriesCount: seg.rawEntries.length,
        });

        prevBilledPromptTokens = promptTokens;
        prevBilledCategories = categories;
        prevBilledModel = effectiveModel;
        pendingErrorFlag = false;
        pendingNonBilledCompaction = false;
        pendingPostCompaction = false;
      }

      // Now add this PLANNER_RESPONSE's outputs into the segment for SUBSEQUENT steps!
      const outEntries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of outEntries) {
        seg.rawNonBaseline[e.category] += e.rawTokens;
        seg.rawEntries.push(e);
        allRawEntries.push(e);
      }
      continue;
    }

    if (step.type === 'GENERIC') {
      const { createdAtMs, completedAtMs, durationMs } = step.genericTiming;
      toolCallCount += 1;
      if (createdAtMs !== null && completedAtMs !== null && completedAtMs >= createdAtMs) {
        toolIntervals.push([createdAtMs, completedAtMs]);
      }
      if (durationMs !== null) {
        toolTotalMs += durationMs;
        if (step.pairedToolName) {
          let rec = toolStatsMap.get(step.pairedToolName);
          if (!rec) {
            rec = { name: step.pairedToolName, count: 0, totalMs: 0 };
            toolStatsMap.set(step.pairedToolName, rec);
          }
          rec.totalMs += durationMs;
        }
      }
      const endMs = completedAtMs ?? step.createdAtEpochMs;
      if (endMs !== null && (lastTriggerMs === null || endMs > lastTriggerMs)) {
        lastTriggerMs = endMs;
      }

      if (step.pairedToolName === 'run_command') {
        const command = extractCommandFromArgs(step.pairedToolArgs) || '';
        const summary =
          typeof step.pairedToolArgs?.toolSummary === 'string' ? step.pairedToolArgs.toolSummary : '';
        let status = 'success';
        if (step.hasError || (step.exitCode !== null && step.exitCode !== 0)) {
          status = 'error';
        } else if (step.exitCode === null && step.isBackgroundCmd) {
          status = 'background';
        } else if (step.exitCode === null) {
          status = step.status === 'DONE' ? 'success' : 'running';
        }
        commands.push({
          stepIndex: step.stepIndex,
          callStepIndex: step.pairedToolCallStepIndex,
          command: command.length > 240 ? command.slice(0, 239) + '…' : command,
          summary: summary.slice(0, 120),
          exitCode: step.exitCode,
          durationMs,
          status,
          timestamp: step.createdAt,
        });
      }

      if (step.subagentConvId && !subagentSeen.has(step.subagentConvId)) {
        subagentSeen.add(step.subagentConvId);
        const safeSwarmName =
          typeof step.subagentName === 'string' && /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(step.subagentName)
            ? step.subagentName
            : typeof step.pairedToolArgs?.name === 'string' &&
                /^[a-z0-9][a-z0-9_-]{0,31}$/i.test(step.pairedToolArgs.name)
              ? step.pairedToolArgs.name
              : null;
        subagentLinks.push({
          childId: step.subagentConvId,
          kind: step.subagentKind || (step.pairedToolName === 'swarm' ? 'swarm' : 'subagent'),
          name: safeSwarmName,
          role: typeof step.pairedToolArgs?.Role === 'string' ? step.pairedToolArgs.Role : null,
          typeName: typeof step.pairedToolArgs?.TypeName === 'string' ? step.pairedToolArgs.TypeName : null,
          stepIndex: step.stepIndex,
        });
      }

      const entries = buildRawBrowserEntriesForStep(step, currentSegmentIndex);
      for (const e of entries) {
        seg.rawNonBaseline[e.category] += e.rawTokens;
        seg.rawEntries.push(e);
        allRawEntries.push(e);
      }
    }
  }

  // Build Turn timeline & expandable Turn cost rows
  const timelineTurns = [];
  const costByTurn = [];
  let prevTurnPromptTokens = null;
  let prevTurnCategories = null;

  for (const bucket of [...turnBuckets.values()].sort((a, b) => a.turnIndex - b.turnIndex)) {
    if (bucket.steps.length === 0) continue;
    const lastStep = bucket.steps[bucket.steps.length - 1];
    const peakPromptTokens = bucket.steps.reduce((m, s) => Math.max(m, s.promptTokens), 0);
    const totalInputTokens = bucket.steps.reduce((a, s) => a + s.inputTokens, 0);
    const totalCacheReadTokens = bucket.steps.reduce((a, s) => a + s.cacheReadTokens, 0);
    const totalOutputTokens = bucket.steps.reduce((a, s) => a + s.outputTokens, 0);
    const costUsd = bucket.steps.reduce((a, s) => a + s.costUsd, 0);
    const cacheSavingsUsd = bucket.steps.reduce((a, s) => a + s.cacheSavingsUsd, 0);
    const models = [...new Set(bucket.steps.map((s) => s.model))];
    const deltaTokens =
      prevTurnPromptTokens === null ? lastStep.promptTokens : lastStep.promptTokens - prevTurnPromptTokens;
    const deltaCategories = diffCategories(lastStep.categories, prevTurnCategories);
    const events = {
      compaction: bucket.steps.some((s) => s.events.compaction),
      postCompaction: bucket.steps.some((s) => s.events.postCompaction),
      error: bucket.steps.some((s) => s.events.error),
      modelSwitch: bucket.steps.some((s) => s.events.modelSwitch),
      subagent: bucket.steps.some((s) => s.events.subagent),
    };

    timelineTurns.push({
      turnIndex: bucket.turnIndex,
      label: bucket.label,
      startStepIndex: bucket.startStepIndex,
      endStepIndex: lastStep.stepIndex,
      timestamp: bucket.timestamp || lastStep.timestamp,
      stepCount: bucket.steps.length,
      models,
      promptTokens: lastStep.promptTokens,
      peakPromptTokens,
      deltaTokens,
      categories: lastStep.categories,
      deltaCategories,
      totalInputTokens,
      totalCacheReadTokens,
      totalOutputTokens,
      costUsd,
      cacheSavingsUsd,
      events,
    });

    costByTurn.push({
      turnIndex: bucket.turnIndex,
      label: bucket.label,
      timestamp: bucket.timestamp || lastStep.timestamp,
      stepCount: bucket.steps.length,
      models,
      inputTokens: totalInputTokens,
      cacheReadTokens: totalCacheReadTokens,
      outputTokens: totalOutputTokens,
      totalTokens: totalInputTokens + totalCacheReadTokens + totalOutputTokens,
      cacheHitRate:
        totalInputTokens + totalCacheReadTokens > 0
          ? totalCacheReadTokens / (totalInputTokens + totalCacheReadTokens)
          : 0,
      costUsd,
      cacheSavingsUsd,
      hasCompaction: events.compaction,
      steps: bucket.steps.map((s) => ({
        stepIndex: s.stepIndex,
        kind: s.kind,
        model: s.model,
        timestamp: s.timestamp,
        promptTokens: s.promptTokens,
        inputTokens: s.inputTokens,
        cacheReadTokens: s.cacheReadTokens,
        outputTokens: s.outputTokens,
        cacheHitRate: s.promptTokens > 0 ? s.cacheReadTokens / s.promptTokens : 0,
        isLongContext: s.isLongContext,
        costUsd: s.costUsd,
        inputCostUsd: s.inputCostUsd,
        cacheReadCostUsd: s.cacheReadCostUsd,
        outputCostUsd: s.outputCostUsd,
        cacheSavingsUsd: s.cacheSavingsUsd,
      })),
    });

    prevTurnPromptTokens = lastStep.promptTokens;
    prevTurnCategories = lastStep.categories;
  }

  // Per-model summary & overall session cost totals
  const modelMap = new Map();
  let totalCostUsd = 0;
  let totalInputUsd = 0;
  let totalCacheReadUsd = 0;
  let totalOutputUsd = 0;
  let totalCacheSavingsUsd = 0;
  let totalInputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalOutputTokens = 0;

  for (const s of timelineSteps) {
    totalCostUsd += s.costUsd;
    totalInputUsd += s.inputCostUsd;
    totalCacheReadUsd += s.cacheReadCostUsd;
    totalOutputUsd += s.outputCostUsd;
    totalCacheSavingsUsd += s.cacheSavingsUsd;
    totalInputTokens += s.inputTokens;
    totalCacheReadTokens += s.cacheReadTokens;
    totalOutputTokens += s.outputTokens;

    let m = modelMap.get(s.model);
    if (!m) {
      const p = resolveModelPricing(s.model, settings);
      m = {
        model: s.model,
        label: p.label,
        contextWindow: p.contextWindow,
        isFallback: p.isFallback,
        steps: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        cacheHitRate: 0,
        costUsd: 0,
        inputCostUsd: 0,
        cacheReadCostUsd: 0,
        outputCostUsd: 0,
        cacheSavingsUsd: 0,
      };
      modelMap.set(s.model, m);
    }
    m.steps += 1;
    m.inputTokens += s.inputTokens;
    m.cacheReadTokens += s.cacheReadTokens;
    m.outputTokens += s.outputTokens;
    m.totalTokens += s.inputTokens + s.cacheReadTokens + s.outputTokens;
    m.costUsd += s.costUsd;
    m.inputCostUsd += s.inputCostUsd;
    m.cacheReadCostUsd += s.cacheReadCostUsd;
    m.outputCostUsd += s.outputCostUsd;
    m.cacheSavingsUsd += s.cacheSavingsUsd;
  }

  const byModel = [...modelMap.values()]
    .map((m) => ({
      ...m,
      cacheHitRate:
        m.inputTokens + m.cacheReadTokens > 0
          ? m.cacheReadTokens / (m.inputTokens + m.cacheReadTokens)
          : 0,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.steps - a.steps);

  // Active context snapshot = latest billed step (guarantees 1:1 exact promptTokens reconciliation!)
  const latestBilled = timelineSteps.length > 0 ? timelineSteps[timelineSteps.length - 1] : null;
  const primaryModel = latestBilled?.model || lastPlannerModel || (byModel[0]?.model ?? 'unknown');
  const primaryPricing = resolveModelPricing(primaryModel, settings);
  const contextWindow = primaryPricing.contextWindow;
  const activePromptTokens = latestBilled ? latestBilled.promptTokens : 0;
  const activeCategories = latestBilled ? latestBilled.categories : createZeroCategories();
  const occupancyPercent = contextWindow > 0 ? (activePromptTokens / contextWindow) * 100 : 0;

  // Timing summary
  const toolMs = mergeIntervalsDurationMs(toolIntervals);
  const totalActiveMs = modelMs + toolMs;
  const byTool = [...toolStatsMap.values()]
    .map((t) => ({
      name: t.name,
      count: t.count,
      totalMs: t.totalMs,
      avgMs: t.count > 0 ? Math.round(t.totalMs / t.count) : 0,
    }))
    .sort((a, b) => b.count - a.count || b.totalMs - a.totalMs);

  const timing = {
    modelMs,
    toolMs,
    toolTotalMs,
    totalActiveMs,
    modelPercent: totalActiveMs > 0 ? (modelMs / totalActiveMs) * 100 : 0,
    toolPercent: totalActiveMs > 0 ? (toolMs / totalActiveMs) * 100 : 0,
    avgModelStepMs: modelStepTimedCount > 0 ? Math.round(modelMs / modelStepTimedCount) : 0,
    avgToolCallMs: toolCallCount > 0 ? Math.round(toolTotalMs / toolCallCount) : 0,
    toolCallCount,
    byTool,
  };

  // File & Command activity summaries
  const files = [...fileMap.values()].sort((a, b) => b.totalOps - a.totalOps || b.lastStepIndex - a.lastStepIndex);
  const fileActivity = {
    totalReads,
    totalWrites,
    totalEdits,
    uniqueFiles: files.length,
    files,
  };

  const commandActivity = {
    total: commands.length,
    succeeded: commands.filter((c) => c.status === 'success').length,
    failed: commands.filter((c) => c.status === 'error').length,
    running: commands.filter((c) => c.status === 'running' || c.status === 'background').length,
    totalDurationMs: commands.reduce((a, c) => a + (c.durationMs || 0), 0),
    commands,
  };

  const createdAt = steps.find((s) => s.createdAt)?.createdAt || null;
  const updatedAt = [...steps].reverse().find((s) => s.createdAt)?.createdAt || createdAt;
  const totalPromptSum = totalInputTokens + totalCacheReadTokens;

  return {
    analyzerVersion: ANALYZER_VERSION,
    conversationId,
    createdAt,
    updatedAt,
    primaryModel,
    primaryModelLabel: primaryPricing.label,
    modelsUsed: byModel.map((m) => m.model),
    firstUserTitle,
    turnCount: Math.max(timelineTurns.length, currentTurnIndex),
    stepCount: timelineSteps.length,
    rawStepCount: steps.length,
    compactionCount,
    errorCount,
    activeContext: {
      promptTokens: activePromptTokens,
      contextWindow,
      occupancyPercent,
      categories: activeCategories,
      latestStepIndex: latestBilled ? latestBilled.stepIndex : null,
      segmentIndex: latestBilled ? latestBilled.segmentIndex : currentSegmentIndex,
      compactionCount,
      isAlignedEstimate: true,
    },
    timeline: {
      steps: timelineSteps,
      turns: timelineTurns,
    },
    timing,
    fileActivity,
    commandActivity,
    cost: {
      totalUsd: totalCostUsd,
      inputUsd: totalInputUsd,
      cacheReadUsd: totalCacheReadUsd,
      outputUsd: totalOutputUsd,
      cacheSavingsUsd: totalCacheSavingsUsd,
      tokens: {
        input: totalInputTokens,
        cacheRead: totalCacheReadTokens,
        output: totalOutputTokens,
        total: totalPromptSum + totalOutputTokens,
        cacheHitRate: totalPromptSum > 0 ? totalCacheReadTokens / totalPromptSum : 0,
      },
      byModel,
      byTurn: costByTurn,
    },
    toolCounts: byTool,
    subagentLinks,
    workspaceFilePaths,
    // Internal snapshot state used by buildContextBrowser (stripped from HTTP/JSON if not needed)
    _internal: {
      segments,
      stepSnapshots,
      allRawEntries,
      latestBilledStepIndex: latestBilled ? latestBilled.stepIndex : null,
      latestSegmentIndex: currentSegmentIndex,
    },
  };
}

/**
 * Apportion aligned category totals back to individual browser items so that:
 * - sum(items in category c) === alignedCategories[c]
 * - sum(all items) === totalTokens === promptTokens
 * @param {Array<any>} rawItems
 * @param {Record<string, number>} alignedCategories
 * @param {number} totalTokens
 * @param {number} latestSegmentIndex
 */
function buildAlignedBrowserItems(rawItems, alignedCategories, totalTokens, latestSegmentIndex) {
  const items = [];

  if (alignedCategories.baseline > 0) {
    items.push({
      id: 'baseline:0',
      stepIndex: -1,
      category: 'baseline',
      type: 'BASELINE',
      toolName: null,
      label: 'System Prompt & Tool Definitions',
      preview: '',
      tokens: alignedCategories.baseline,
      rawTokens: alignedCategories.baseline,
      percent: totalTokens > 0 ? (alignedCategories.baseline / totalTokens) * 100 : 0,
      timestamp: null,
      segmentIndex: rawItems.length > 0 ? rawItems[0].segmentIndex : latestSegmentIndex,
      compacted: false,
      isSynthetic: true,
      hasFullContent: false,
    });
  }

  // Group rawItems by category and apportion each category's aligned integer total
  for (const cat of NON_BASELINE_CATEGORIES) {
    const catEntries = rawItems.filter((e) => e.category === cat);
    const catTarget = alignedCategories[cat] || 0;
    if (catEntries.length === 0) continue;

    const weights = catEntries.map((e) => e.rawTokens);
    const apportioned = apportionIntegers(weights, catTarget);

    for (let i = 0; i < catEntries.length; i++) {
      const e = catEntries[i];
      const tok = apportioned[i];
      items.push({
        id: e.id,
        stepIndex: e.stepIndex,
        category: e.category,
        type: e.type,
        toolName: e.toolName,
        label: e.label,
        preview: e.preview,
        tokens: tok,
        rawTokens: e.rawTokens,
        percent: totalTokens > 0 ? (tok / totalTokens) * 100 : 0,
        timestamp: e.timestamp,
        segmentIndex: e.segmentIndex,
        compacted: e.segmentIndex < latestSegmentIndex,
        isSynthetic: false,
        hasFullContent: e.hasFullContent,
      });
    }
  }

  // Sort chronologically (baseline first, then stepIndex ascending)
  items.sort((a, b) => a.stepIndex - b.stepIndex || a.id.localeCompare(b.id));
  return items;
}

/**
 * Build Context Browser payload in one of 3 supported scopes:
 * - 'active': post-latest-compaction active window reconciling 1:1 with Tab 1 activeContext occupancy bar
 * - 'step': historical snapshot as of specific stepIndex N (including pre-compaction steps!)
 * - 'all': full conversation history from step 0 across all compaction segments
 * @param {ReturnType<typeof analyzeTranscript>} analysis
 * @param {{ scope?: 'active' | 'step' | 'all', stepIndex?: number | null }} [opts]
 */
export function buildContextBrowser(analysis, opts = {}) {
  const internal = analysis?._internal;
  const availableSteps = (analysis?.timeline?.steps || []).map((s) => ({
    stepIndex: s.stepIndex,
    turnIndex: s.turnIndex,
    kind: s.kind,
    model: s.model,
    promptTokens: s.promptTokens,
    timestamp: s.timestamp,
    segmentIndex: s.segmentIndex,
    isCompaction: s.events.compaction,
  }));

  let scope = opts.scope === 'all' || opts.scope === 'step' ? opts.scope : 'active';
  const requestedStep =
    opts.stepIndex !== undefined && opts.stepIndex !== null && opts.stepIndex !== ''
      ? Number(opts.stepIndex)
      : null;
  if (requestedStep !== null && Number.isInteger(requestedStep) && opts.scope !== 'all') {
    scope = 'step';
  }

  if (!internal) {
    return {
      scope,
      stepIndex: null,
      totalTokens: 0,
      categories: createZeroCategories(),
      compactionCount: analysis?.compactionCount || 0,
      segmentIndex: 0,
      isAlignedEstimate: true,
      items: [],
      availableSteps,
    };
  }

  const { segments, stepSnapshots, allRawEntries, latestBilledStepIndex, latestSegmentIndex } = internal;

  if (scope === 'all') {
    const categories = createZeroCategories();
    const firstSegBaseline = segments[0]?.baseline || 0;
    categories.baseline = firstSegBaseline;
    for (const e of allRawEntries) {
      categories[e.category] = (categories[e.category] || 0) + e.rawTokens;
    }
    const totalTokens = sumCategories(categories);
    const items = [];
    if (firstSegBaseline > 0) {
      items.push({
        id: 'baseline:0',
        stepIndex: -1,
        category: 'baseline',
        type: 'BASELINE',
        toolName: null,
        label: 'System Prompt & Tool Definitions',
        preview: '',
        tokens: firstSegBaseline,
        rawTokens: firstSegBaseline,
        percent: totalTokens > 0 ? (firstSegBaseline / totalTokens) * 100 : 0,
        timestamp: null,
        segmentIndex: 0,
        compacted: latestSegmentIndex > 0,
        isSynthetic: true,
        hasFullContent: false,
      });
    }
    for (const e of allRawEntries) {
      items.push({
        id: e.id,
        stepIndex: e.stepIndex,
        category: e.category,
        type: e.type,
        toolName: e.toolName,
        label: e.label,
        preview: e.preview,
        tokens: e.rawTokens,
        rawTokens: e.rawTokens,
        percent: totalTokens > 0 ? (e.rawTokens / totalTokens) * 100 : 0,
        timestamp: e.timestamp,
        segmentIndex: e.segmentIndex,
        compacted: e.segmentIndex < latestSegmentIndex,
        isSynthetic: false,
        hasFullContent: e.hasFullContent,
      });
    }
    return {
      scope: 'all',
      stepIndex: null,
      totalTokens,
      categories,
      compactionCount: analysis.compactionCount,
      segmentIndex: latestSegmentIndex,
      isAlignedEstimate: false,
      items,
      availableSteps,
    };
  }

  // Resolve target billed step snapshot for 'active' or 'step' mode
  let targetStepIndex = latestBilledStepIndex;
  if (scope === 'step' && requestedStep !== null && Number.isInteger(requestedStep)) {
    if (stepSnapshots.has(requestedStep)) {
      targetStepIndex = requestedStep;
    } else {
      // Find closest billed step <= requestedStep, or first billed step
      const billedIndices = [...stepSnapshots.keys()].sort((a, b) => a - b);
      const leq = billedIndices.filter((idx) => idx <= requestedStep);
      targetStepIndex = leq.length > 0 ? leq[leq.length - 1] : billedIndices[0] ?? null;
    }
  }

  if (targetStepIndex === null || !stepSnapshots.has(targetStepIndex)) {
    return {
      scope,
      stepIndex: null,
      totalTokens: 0,
      categories: createZeroCategories(),
      compactionCount: analysis.compactionCount,
      segmentIndex: latestSegmentIndex,
      isAlignedEstimate: true,
      items: [],
      availableSteps,
    };
  }

  const snap = stepSnapshots.get(targetStepIndex);
  const seg = segments[snap.segmentIndex];
  const rawItems = seg.rawEntries.slice(0, snap.entriesCount);
  const items = buildAlignedBrowserItems(rawItems, snap.categories, snap.promptTokens, latestSegmentIndex);

  return {
    scope,
    stepIndex: targetStepIndex,
    totalTokens: snap.promptTokens,
    categories: { ...snap.categories },
    compactionCount: analysis.compactionCount,
    segmentIndex: snap.segmentIndex,
    isAlignedEstimate: true,
    items,
    availableSteps,
  };
}

/**
 * Strip internal helper state before serializing session analysis to HTTP/MCP responses.
 * @param {ReturnType<typeof analyzeTranscript>} analysis
 */
export function stripInternalAnalysis(analysis) {
  if (!analysis) return null;
  const { _internal, ...publicData } = analysis;
  return publicData;
}
