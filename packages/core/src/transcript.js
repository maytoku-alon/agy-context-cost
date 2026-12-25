import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { assertValidConversationId, resolveTranscriptPaths, UUID_RE } from './paths.js';
import { estimateSingleToolCallTokens, estimateTokens, estimateToolCallsTokens } from './tokenizer.js';

export const DEFAULT_MAX_STEP_BYTES = 524_288; // 512 KiB
const MAX_PARSEABLE_LINE_BYTES = 8 * 1024 * 1024; // 8 MiB safety cap for JSON.parse

const CREATED_AT_RE = /^Created At:\s*(\S+)/m;
const COMPLETED_AT_RE = /^Completed At:\s*(\S+)/m;
const EXIT_CODE_RE = /Command exited with code (-?\d+)/;
const SUBAGENT_MARKER = 'Created the following subagent:';
const SUBAGENT_CONV_RE = /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i;
const SWARM_ADDED_RE = /"status"\s*:\s*"added"/;
const SWARM_CONV_RE = /"conversation_id"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i;
const SWARM_NAME_RE = /"name"\s*:\s*"([a-z0-9][a-z0-9_-]{0,31})"/i;
const SUBAGENT_LINK_ALLOWED_TOOLS = new Set(['invoke_subagent', 'swarm']);

/**
 * Unquote Antigravity tool call argument values.
 * Real transcripts store stringified JSON values inside tool_calls[].args (e.g. Path: "\"C:\\\\...\"").
 * @param {unknown} val
 * @returns {unknown}
 */
export function parseToolArg(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (!trimmed) return '';
  const first = trimmed[0];
  if (
    first === '"' ||
    first === '{' ||
    first === '[' ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    trimmed === 'null' ||
    /^-?\d+(?:\.\d+)?$/.test(trimmed)
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

/**
 * Parse all args of a tool_call object into unquoted values.
 * @param {Record<string, unknown> | null | undefined} args
 * @returns {Record<string, unknown>}
 */
export function parseToolArgs(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  const out = {};
  for (const [k, v] of Object.entries(args)) {
    out[k] = parseToolArg(v);
  }
  return out;
}

/**
 * Extract Created At / Completed At timestamps (epoch ms) from a GENERIC tool result's content.
 * @param {unknown} content
 * @returns {{ createdAtMs: number | null, completedAtMs: number | null, durationMs: number | null }}
 */
export function parseGenericTiming(content) {
  if (typeof content !== 'string' || !content) {
    return { createdAtMs: null, completedAtMs: null, durationMs: null };
  }
  // Only inspect first 512 chars where Antigravity prepends Created At / Completed At headers
  const head = content.length > 512 ? content.slice(0, 512) : content;
  const cMatch = CREATED_AT_RE.exec(head);
  const dMatch = COMPLETED_AT_RE.exec(head);
  const createdAtMs = cMatch ? Date.parse(cMatch[1]) : NaN;
  const completedAtMs = dMatch ? Date.parse(dMatch[1]) : NaN;
  const validC = Number.isFinite(createdAtMs) ? createdAtMs : null;
  const validD = Number.isFinite(completedAtMs) ? completedAtMs : null;
  const durationMs = validC !== null && validD !== null && validD >= validC ? validD - validC : null;
  return { createdAtMs: validC, completedAtMs: validD, durationMs };
}

/**
 * Parse exit code from row.exit_code or GENERIC content text.
 * @param {any} row
 * @returns {number | null}
 */
export function parseExitCode(row) {
  if (typeof row?.exit_code === 'number' && Number.isFinite(row.exit_code)) {
    return row.exit_code;
  }
  if (typeof row?.content === 'string') {
    const head = row.content.length > 1024 ? row.content.slice(0, 1024) : row.content;
    const match = EXIT_CODE_RE.exec(head);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

/**
 * Strictly extract child conversation link ONLY from genuine `invoke_subagent` or `swarm add` tool outputs.
 * Never matches arbitrary JSON in `run_command` / `read_file` stdout.
 * @param {unknown} content
 * @param {string | null} [pairedToolName]
 * @returns {{ childId: string, kind: 'subagent' | 'swarm', name: string | null } | null}
 */
export function parseSubagentLink(content, pairedToolName = null) {
  if (typeof content !== 'string' || !content) return null;
  if (pairedToolName && !SUBAGENT_LINK_ALLOWED_TOOLS.has(pairedToolName)) {
    return null;
  }
  const head = content.length > 4096 ? content.slice(0, 4096) : content;
  // Never misinterpret shell command output as a subagent/swarm spawn result
  if (!pairedToolName && (head.includes('Command exited with code') || head.includes('Command output:'))) {
    return null;
  }

  const subMarkerIdx = head.indexOf(SUBAGENT_MARKER);
  if (subMarkerIdx !== -1 && (!pairedToolName || pairedToolName === 'invoke_subagent')) {
    const afterMarker = head.slice(subMarkerIdx + SUBAGENT_MARKER.length);
    const m = SUBAGENT_CONV_RE.exec(afterMarker);
    if (m && UUID_RE.test(m[1])) {
      return { childId: m[1], kind: 'subagent', name: null };
    }
  }

  if (SWARM_ADDED_RE.test(head) && (!pairedToolName || pairedToolName === 'swarm')) {
    const m = SWARM_CONV_RE.exec(head) || SUBAGENT_CONV_RE.exec(head);
    if (m && UUID_RE.test(m[1])) {
      const nameMatch = SWARM_NAME_RE.exec(head);
      return { childId: m[1], kind: 'swarm', name: nameMatch ? nameMatch[1] : null };
    }
  }

  return null;
}

/**
 * Extract child conversationId strictly from genuine invoke_subagent or swarm add tool results.
 * @param {unknown} content
 * @param {string | null} [pairedToolName]
 * @returns {string | null}
 */
export function parseSubagentConversationId(content, pairedToolName = null) {
  return parseSubagentLink(content, pairedToolName)?.childId ?? null;
}

/**
 * Strip Antigravity metadata blocks (<ADDITIONAL_METADATA>, <USER_SETTINGS_CHANGE>, <EPHEMERAL_MESSAGE>),
 * wrapper XML tags (<USER_REQUEST>, <SYSTEM_MESSAGE>), and whitespace to make a clean preview (live in-memory only).
 * @param {unknown} text
 * @param {number} [maxLen]
 * @returns {string}
 */
export function makePreview(text, maxLen = 160) {
  if (typeof text !== 'string' || !text) return '';
  let cleaned = text
    .replace(/<ADDITIONAL_METADATA(?:\s[^>]*)?>[\s\S]*?(?:<\/ADDITIONAL_METADATA>|$)/gi, ' ')
    .replace(/<USER_SETTINGS_CHANGE(?:\s[^>]*)?>[\s\S]*?(?:<\/USER_SETTINGS_CHANGE>|$)/gi, ' ')
    .replace(/<EPHEMERAL_MESSAGE(?:\s[^>]*)?>[\s\S]*?(?:<\/EPHEMERAL_MESSAGE>|$)/gi, ' ')
    .replace(/The following is a <SYSTEM_MESSAGE> not actually sent by the user\.[^\n]*/gi, ' ')
    .replace(/<\/?(?:USER_REQUEST|SYSTEM_MESSAGE|ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|EPHEMERAL_MESSAGE)(?:\s[^>]*)?>/gi, ' ')
    .replace(/^Created At:\s*\S+\r?\n?/gm, '')
    .replace(/^Completed At:\s*\S+\r?\n?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen - 1) + '…';
  }
  return cleaned;
}

/**
 * Stat transcript files safely.
 * @param {string} brainRoot
 * @param {string} conversationId
 */
export async function statTranscriptFiles(brainRoot, conversationId) {
  const paths = resolveTranscriptPaths(brainRoot, conversationId);
  const [tStat, fStat] = await Promise.all([
    fsp.stat(paths.transcriptPath).catch(() => null),
    fsp.stat(paths.transcriptFullPath).catch(() => null),
  ]);
  return {
    paths,
    exists: Boolean(tStat || fStat),
    hasTranscript: Boolean(tStat),
    hasFullTranscript: Boolean(fStat),
    fileStats: {
      transcriptSize: tStat ? tStat.size : 0,
      transcriptMtimeMs: tStat ? Math.trunc(tStat.mtimeMs) : 0,
      fullSize: fStat ? fStat.size : 0,
      fullMtimeMs: fStat ? Math.trunc(fStat.mtimeMs) : 0,
    },
  };
}

/**
 * Stream a JSONL file yielding exact UTF-8 byte offsets and line buffers without holding the entire file in memory.
 * @param {string} filePath
 * @param {(lineBuf: Buffer, byteOffset: number, byteLength: number, lineIndex: number) => void} onLine
 */
async function streamJsonlLines(filePath, onLine) {
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath, { highWaterMark: 128 * 1024 });
    let pendingChunks = [];
    let pendingLen = 0;
    let currentLineOffset = 0;
    let filePos = 0;
    let lineIndex = 0;

    const flushLine = (buf, offset) => {
      let end = buf.length;
      if (end > 0 && buf[end - 1] === 0x0d) {
        end -= 1; // strip \r for parsing, keep original byte length for exact byte slice
      }
      if (end > 0) {
        onLine(end === buf.length ? buf : buf.subarray(0, end), offset, buf.length, lineIndex++);
      }
    };

    stream.on('data', (chunk) => {
      let searchFrom = 0;
      while (searchFrom < chunk.length) {
        const nlIdx = chunk.indexOf(0x0a, searchFrom);
        if (nlIdx === -1) {
          const tail = searchFrom === 0 ? chunk : chunk.subarray(searchFrom);
          pendingChunks.push(tail);
          pendingLen += tail.length;
          filePos += tail.length;
          break;
        }
        const piece = chunk.subarray(searchFrom, nlIdx);
        let fullLine;
        if (pendingLen > 0) {
          pendingChunks.push(piece);
          fullLine = Buffer.concat(pendingChunks, pendingLen + piece.length);
          pendingChunks = [];
          pendingLen = 0;
        } else {
          fullLine = piece;
        }
        flushLine(fullLine, currentLineOffset);
        filePos += piece.length + 1;
        currentLineOffset = filePos;
        searchFrom = nlIdx + 1;
      }
    });

    stream.on('end', () => {
      if (pendingLen > 0) {
        const fullLine = pendingChunks.length === 1 ? pendingChunks[0] : Buffer.concat(pendingChunks, pendingLen);
        flushLine(fullLine, currentLineOffset);
      }
      resolve();
    });

    stream.on('error', reject);
  });
}

/**
 * Stream-scan transcript_full.jsonl to compute exact untruncated token lengths and byte offsets per step_index.
 * Raw text is immediately discarded after computing numeric counts (zero raw text retained).
 * @param {string} transcriptFullPath
 */
export async function scanFullTranscriptMetrics(transcriptFullPath) {
  /** @type {Map<number, {
   *   stepIndex: number,
   *   byteOffset: number,
   *   byteLength: number,
   *   contentTokens: number,
   *   thinkingTokens: number,
   *   toolCallsTokens: number,
   *   toolCallTokenList: number[],
   *   errorTokens: number,
   *   exitCode: number | null,
   *   durationMs: number | null,
   *   createdAtMs: number | null,
   *   completedAtMs: number | null,
   *   subagentConvId: string | null,
   * }>} */
  const byStepIndex = new Map();
  /** @type {Record<number, { offset: number, length: number }>} */
  const lineOffsets = {};
  let malformedLines = 0;
  let lineCount = 0;

  await streamJsonlLines(transcriptFullPath, (lineBuf, byteOffset, byteLength, lineIdx) => {
    lineCount++;
    let row;
    try {
      row = JSON.parse(lineBuf.toString('utf8'));
    } catch {
      malformedLines++;
      return;
    }
    if (!row || typeof row !== 'object') {
      malformedLines++;
      return;
    }

    const stepIndex = Number.isInteger(row.step_index) ? row.step_index : lineIdx;
    lineOffsets[stepIndex] = { offset: byteOffset, length: byteLength };

    const contentTokens = typeof row.content === 'string' && row.content ? estimateTokens(row.content) : 0;
    const thinkingTokens = typeof row.thinking === 'string' && row.thinking ? estimateTokens(row.thinking) : 0;
    const toolCallTokenList = Array.isArray(row.tool_calls)
      ? row.tool_calls.map((tc) => estimateSingleToolCallTokens(tc))
      : [];
    const toolCallsTokens = toolCallTokenList.reduce((acc, n) => acc + n, 0);
    const errorTokens = typeof row.error === 'string' && row.error ? estimateTokens(row.error) : 0;

    const timing = row.type === 'GENERIC' ? parseGenericTiming(row.content) : { createdAtMs: null, completedAtMs: null, durationMs: null };
    const exitCode = row.type === 'GENERIC' ? parseExitCode(row) : null;
    const subagentLink = row.type === 'GENERIC' ? parseSubagentLink(row.content) : null;

    byStepIndex.set(stepIndex, {
      stepIndex,
      byteOffset,
      byteLength,
      contentTokens,
      thinkingTokens,
      toolCallsTokens,
      toolCallTokenList,
      errorTokens,
      exitCode,
      durationMs: timing.durationMs,
      createdAtMs: timing.createdAtMs,
      completedAtMs: timing.completedAtMs,
      subagentConvId: subagentLink?.childId ?? null,
      subagentKind: subagentLink?.kind ?? null,
      subagentName: subagentLink?.name ?? null,
    });
  });

  return {
    byStepIndex,
    lineOffsets,
    malformedLines,
    lineCount,
  };
}

/**
 * Infer a likely tool name from GENERIC row when no queued PLANNER_RESPONSE tool_call matched.
 * @param {any} row
 * @param {number | null} exitCode
 */
function inferToolNameFromGeneric(row, exitCode) {
  if (exitCode !== null) return 'run_command';
  if (typeof row?.content === 'string') {
    if (row.content.includes('Command exited with code') || row.content.includes('Command output:')) {
      return 'run_command';
    }
    if (row.content.includes(SUBAGENT_MARKER)) {
      return 'invoke_subagent';
    }
    if (SWARM_ADDED_RE.test(row.content.slice(0, 1024))) {
      return 'swarm';
    }
  }
  return 'tool_result';
}

/**
 * Parse a conversation's transcript.jsonl and optionally stream-measure transcript_full.jsonl for exact untruncated sizes + byte offsets.
 * @param {string} brainRoot
 * @param {string} conversationId
 * @param {{ scanFull?: boolean, includePreviews?: boolean }} [opts]
 */
export async function parseTranscript(brainRoot, conversationId, opts = {}) {
  assertValidConversationId(conversationId);
  const stat = await statTranscriptFiles(brainRoot, conversationId);
  if (!stat.exists) return null;

  const includePreviews = opts.includePreviews !== false;
  const shouldScanFull = opts.scanFull !== false && stat.hasFullTranscript;

  let fullMetrics = null;
  if (shouldScanFull) {
    fullMetrics = await scanFullTranscriptMetrics(stat.paths.transcriptFullPath);
  }

  const primaryPath = stat.hasTranscript ? stat.paths.transcriptPath : stat.paths.transcriptFullPath;
  const steps = [];
  const compactOffsets = {};
  let malformedLines = fullMetrics ? fullMetrics.malformedLines : 0;

  // Pending tool calls from the latest PLANNER_RESPONSE to pair with subsequent GENERIC rows
  let pendingToolCalls = [];

  await streamJsonlLines(primaryPath, (lineBuf, byteOffset, byteLength, lineIdx) => {
    let row;
    try {
      row = JSON.parse(lineBuf.toString('utf8'));
    } catch {
      malformedLines++;
      return;
    }
    if (!row || typeof row !== 'object') {
      malformedLines++;
      return;
    }

    const stepIndex = Number.isInteger(row.step_index) ? row.step_index : lineIdx;
    compactOffsets[stepIndex] = { offset: byteOffset, length: byteLength };
    const full = fullMetrics?.byStepIndex.get(stepIndex) || null;
    const type = typeof row.type === 'string' ? row.type : 'UNKNOWN';
    const createdAt = typeof row.created_at === 'string' ? row.created_at : null;
    const createdAtEpochMs = createdAt ? Date.parse(createdAt) : NaN;

    const rawToolCalls = Array.isArray(row.tool_calls) ? row.tool_calls : [];
    const parsedToolCalls = rawToolCalls.map((tc, idx) => {
      const name = typeof tc?.name === 'string' ? tc.name : 'unknown';
      const args = parseToolArgs(tc?.args);
      const tokens =
        full && full.toolCallTokenList[idx] !== undefined
          ? full.toolCallTokenList[idx]
          : estimateSingleToolCallTokens(tc);
      return { name, args, tokens };
    });

    const contentTokens = full ? full.contentTokens : (typeof row.content === 'string' ? estimateTokens(row.content) : 0);
    const thinkingTokens = full ? full.thinkingTokens : (typeof row.thinking === 'string' ? estimateTokens(row.thinking) : 0);
    const toolCallsTokens = full ? full.toolCallsTokens : estimateToolCallsTokens(rawToolCalls);
    const errorTokens = full ? full.errorTokens : (typeof row.error === 'string' ? estimateTokens(row.error) : 0);

    const inputTokens = typeof row.input_tokens === 'number' && Number.isFinite(row.input_tokens) ? row.input_tokens : null;
    const cacheReadTokens =
      typeof row.cache_read_tokens === 'number' && Number.isFinite(row.cache_read_tokens) ? row.cache_read_tokens : null;
    const outputTokens =
      typeof row.output_tokens === 'number' && Number.isFinite(row.output_tokens) ? row.output_tokens : null;

    let pairedTool = null;
    let genericTiming = { createdAtMs: null, completedAtMs: null, durationMs: null };
    let exitCode = null;
    let subagentConvId = null;
    let subagentKind = null;
    let subagentName = null;

    if (type === 'PLANNER_RESPONSE') {
      if (parsedToolCalls.length > 0) {
        pendingToolCalls = parsedToolCalls.map((tc) => ({
          name: tc.name,
          args: tc.args,
          callStepIndex: stepIndex,
        }));
      } else {
        pendingToolCalls = [];
      }
    } else if (type === 'GENERIC') {
      pairedTool = pendingToolCalls.length > 0 ? pendingToolCalls.shift() : null;
      const localTiming = parseGenericTiming(row.content);
      genericTiming = {
        createdAtMs: full?.createdAtMs ?? localTiming.createdAtMs,
        completedAtMs: full?.completedAtMs ?? localTiming.completedAtMs,
        durationMs: full?.durationMs ?? localTiming.durationMs,
      };
      exitCode = full?.exitCode ?? parseExitCode(row);
      const effectiveToolForLink = pairedTool?.name || inferToolNameFromGeneric(row, exitCode);
      if (SUBAGENT_LINK_ALLOWED_TOOLS.has(effectiveToolForLink)) {
        const localLink = parseSubagentLink(row.content, effectiveToolForLink);
        if (localLink) {
          subagentConvId = localLink.childId;
          subagentKind = localLink.kind;
          subagentName = localLink.name;
        } else if (full?.subagentConvId) {
          subagentConvId = full.subagentConvId;
          subagentKind = full.subagentKind ?? null;
          subagentName = full.subagentName ?? null;
        }
      }
    } else if (type === 'USER_INPUT' || type === 'CHECKPOINT') {
      pendingToolCalls = [];
    }

    const toolName =
      type === 'GENERIC'
        ? pairedTool?.name || inferToolNameFromGeneric(row, exitCode)
        : null;

    const isBackgroundCmd =
      type === 'GENERIC' &&
      typeof row.content === 'string' &&
      /running in the background|background task/i.test(row.content.slice(0, 600));

    const truncatedFields = Array.isArray(row.truncated_fields) ? row.truncated_fields : [];

    steps.push({
      stepIndex,
      type,
      source: typeof row.source === 'string' ? row.source : null,
      status: typeof row.status === 'string' ? row.status : null,
      createdAt,
      createdAtEpochMs: Number.isFinite(createdAtEpochMs) ? createdAtEpochMs : null,
      model: typeof row.model === 'string' && row.model.trim() ? row.model.trim() : null,
      inputTokens,
      cacheReadTokens,
      outputTokens,
      contentTokens,
      thinkingTokens,
      toolCallsTokens,
      errorTokens,
      toolCalls: parsedToolCalls,
      pairedToolName: toolName,
      pairedToolCallStepIndex: pairedTool?.callStepIndex ?? null,
      pairedToolArgs: pairedTool?.args ?? null,
      genericTiming,
      exitCode,
      isBackgroundCmd,
      subagentConvId,
      subagentKind,
      subagentName,
      hasError: Boolean(row.error) || type === 'ERROR_MESSAGE',
      isCompactionText:
        type === 'CHECKPOINT' &&
        typeof row.content === 'string' &&
        /resuming from a compaction/i.test(row.content.slice(0, 200)),
      truncatedFields,
      // Live in-memory short previews only (never stored in disk cache!)
      contentPreview: includePreviews ? makePreview(row.content, 160) : '',
      thinkingPreview: includePreviews ? makePreview(row.thinking, 160) : '',
      errorPreview: includePreviews ? makePreview(row.error, 180) : '',
      userTitleCandidate:
        type === 'USER_INPUT' && includePreviews ? makePreview(row.content, 80) : '',
    });
  });

  // Sort strictly by stepIndex ascending just in case
  steps.sort((a, b) => a.stepIndex - b.stepIndex);

  return {
    conversationId,
    fileStats: stat.fileStats,
    hasTranscript: stat.hasTranscript,
    hasFullTranscript: stat.hasFullTranscript,
    steps,
    lineOffsets: fullMetrics ? fullMetrics.lineOffsets : compactOffsets,
    malformedLines,
  };
}

/**
 * Truncate a UTF-8 string safely to at most maxBytes bytes.
 * @param {string} str
 * @param {number} maxBytes
 */
function truncateUtf8(str, maxBytes) {
  if (typeof str !== 'string') return { text: str, truncated: false, totalBytes: 0, returnedBytes: 0 };
  const totalBytes = Buffer.byteLength(str, 'utf8');
  if (totalBytes <= maxBytes) {
    return { text: str, truncated: false, totalBytes, returnedBytes: totalBytes };
  }
  const buf = Buffer.from(str, 'utf8');
  // Avoid cutting inside a multi-byte UTF-8 sequence
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end--;
  }
  const text = buf.subarray(0, end).toString('utf8');
  return { text, truncated: true, totalBytes, returnedBytes: end };
}

/**
 * Format a parsed JSON transcript row into a bounded response object (respecting maxBytes cap).
 * @param {string} conversationId
 * @param {any} row
 * @param {number} rawTotalBytes
 * @param {number} maxBytes
 * @param {string} sourceFile
 */
function formatBoundedStepRow(conversationId, row, rawTotalBytes, maxBytes, sourceFile) {
  let remaining = maxBytes;
  let truncated = false;

  let content = null;
  if (typeof row.content === 'string') {
    const budget = Math.max(4096, Math.floor(remaining * 0.65));
    const res = truncateUtf8(row.content, budget);
    content = res.text;
    remaining = Math.max(0, remaining - res.returnedBytes);
    if (res.truncated) truncated = true;
  }

  let thinking = null;
  if (typeof row.thinking === 'string') {
    const budget = Math.max(4096, Math.floor(remaining * 0.6));
    const res = truncateUtf8(row.thinking, budget);
    thinking = res.text;
    remaining = Math.max(0, remaining - res.returnedBytes);
    if (res.truncated) truncated = true;
  }

  let error = null;
  if (typeof row.error === 'string') {
    const res = truncateUtf8(row.error, Math.max(4096, remaining));
    error = res.text;
    remaining = Math.max(0, remaining - res.returnedBytes);
    if (res.truncated) truncated = true;
  }

  let toolCalls = null;
  if (Array.isArray(row.tool_calls)) {
    const serialized = JSON.stringify(row.tool_calls);
    if (Buffer.byteLength(serialized, 'utf8') <= Math.max(8192, remaining)) {
      toolCalls = row.tool_calls.map((tc) => ({
        name: tc?.name || 'unknown',
        args: parseToolArgs(tc?.args),
      }));
    } else {
      truncated = true;
      const perCallCap = Math.max(1024, Math.floor(Math.max(8192, remaining) / Math.max(1, row.tool_calls.length)));
      toolCalls = row.tool_calls.map((tc) => {
        const parsed = parseToolArgs(tc?.args);
        const boundedArgs = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') {
            boundedArgs[k] = truncateUtf8(v, perCallCap).text;
          } else {
            boundedArgs[k] = v;
          }
        }
        return { name: tc?.name || 'unknown', args: boundedArgs };
      });
    }
  }

  const returnedBytes =
    Buffer.byteLength(content || '', 'utf8') +
    Buffer.byteLength(thinking || '', 'utf8') +
    Buffer.byteLength(error || '', 'utf8') +
    Buffer.byteLength(toolCalls ? JSON.stringify(toolCalls) : '', 'utf8');

  return {
    conversationId,
    stepIndex: row.step_index,
    type: row.type || 'UNKNOWN',
    source: row.source || null,
    status: row.status || null,
    createdAt: row.created_at || null,
    model: row.model || null,
    inputTokens: typeof row.input_tokens === 'number' ? row.input_tokens : null,
    cacheReadTokens: typeof row.cache_read_tokens === 'number' ? row.cache_read_tokens : null,
    outputTokens: typeof row.output_tokens === 'number' ? row.output_tokens : null,
    exitCode: parseExitCode(row),
    content,
    thinking,
    toolCalls,
    error,
    truncated,
    totalBytes: rawTotalBytes,
    returnedBytes,
    sourceFile,
  };
}

/**
 * Read a single step's full content from transcript_full.jsonl (falling back to transcript.jsonl).
 * Uses O(1) seek via lineOffset when provided and valid, else falls back to a fast single-pass stream scan.
 * Enforces maxBytes (default 512 KiB) so huge outputs never blow up memory or MCP payloads.
 * @param {string} brainRoot
 * @param {string} conversationId
 * @param {number} stepIndex
 * @param {{ maxBytes?: number, lineOffset?: { offset: number, length: number } }} [opts]
 */
export async function readStepFullContent(brainRoot, conversationId, stepIndex, opts = {}) {
  assertValidConversationId(conversationId);
  const targetIdx = Number(stepIndex);
  if (!Number.isInteger(targetIdx) || targetIdx < 0) {
    const err = new Error(`Invalid stepIndex: ${stepIndex}`);
    err.code = 'EINVALID_STEP';
    throw err;
  }

  const maxBytes =
    typeof opts.maxBytes === 'number' && Number.isFinite(opts.maxBytes) && opts.maxBytes > 0
      ? Math.min(Math.floor(opts.maxBytes), 4 * 1024 * 1024)
      : DEFAULT_MAX_STEP_BYTES;

  const stat = await statTranscriptFiles(brainRoot, conversationId);
  if (!stat.exists) return null;

  const filePath = stat.hasFullTranscript ? stat.paths.transcriptFullPath : stat.paths.transcriptPath;
  const sourceFile = stat.hasFullTranscript ? path.basename(stat.paths.transcriptFullPath) : path.basename(stat.paths.transcriptPath);

  const parseLineBuffer = (buf, totalBytes) => {
    if (totalBytes > MAX_PARSEABLE_LINE_BYTES) {
      const slice = truncateUtf8(buf.toString('utf8'), maxBytes);
      return {
        conversationId,
        stepIndex: targetIdx,
        type: 'UNKNOWN',
        source: null,
        status: null,
        createdAt: null,
        model: null,
        inputTokens: null,
        cacheReadTokens: null,
        outputTokens: null,
        exitCode: null,
        content: slice.text,
        thinking: null,
        toolCalls: null,
        error: null,
        truncated: true,
        totalBytes,
        returnedBytes: slice.returnedBytes,
        sourceFile,
      };
    }
    const row = JSON.parse(buf.toString('utf8'));
    if (!row || typeof row !== 'object') return null;
    if (Number.isInteger(row.step_index) && row.step_index !== targetIdx) return null;
    return formatBoundedStepRow(conversationId, row, totalBytes, maxBytes, sourceFile);
  };

  // 1. O(1) direct byte-offset read when lineOffset is available
  const hint = opts.lineOffset;
  if (
    hint &&
    Number.isInteger(hint.offset) &&
    hint.offset >= 0 &&
    Number.isInteger(hint.length) &&
    hint.length > 0
  ) {
    let fh = null;
    try {
      fh = await fsp.open(filePath, 'r');
      const readLen = Math.min(hint.length, MAX_PARSEABLE_LINE_BYTES);
      const buf = Buffer.allocUnsafe(readLen);
      const { bytesRead } = await fh.read(buf, 0, readLen, hint.offset);
      const slice = buf.subarray(0, bytesRead);
      const result = parseLineBuffer(slice, hint.length);
      if (result) return result;
    } catch {
      // Fall through to single-pass stream scan on stale offset or concurrent file update
    } finally {
      await fh?.close().catch(() => {});
    }
  }

  // 2. Fallback: fast single-pass streaming scan
  let found = null;
  const stepMarker = `"step_index":${targetIdx}`;
  const stepMarkerSpaced = `"step_index": ${targetIdx}`;

  await streamJsonlLines(filePath, (lineBuf, _offset, byteLength, lineIdx) => {
    if (found) return;
    // Quick buffer check on the first 512 bytes before full JSON parse (massive speedup on multi-MB transcripts!)
    const headStr = lineBuf.subarray(0, Math.min(lineBuf.length, 512)).toString('utf8');
    if (
      !headStr.includes(stepMarker) &&
      !headStr.includes(stepMarkerSpaced) &&
      lineIdx !== targetIdx
    ) {
      return;
    }
    try {
      const candidate = parseLineBuffer(
        byteLength > MAX_PARSEABLE_LINE_BYTES ? lineBuf.subarray(0, maxBytes) : lineBuf,
        byteLength,
      );
      if (candidate && (candidate.stepIndex === targetIdx || (candidate.stepIndex === undefined && lineIdx === targetIdx))) {
        candidate.stepIndex = targetIdx;
        found = candidate;
      }
    } catch {
      // Ignore malformed lines
    }
  });

  return found;
}
