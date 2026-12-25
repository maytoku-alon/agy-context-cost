import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isValidConversationId, resolveBrainRoot, resolveTranscriptPaths } from './paths.js';
import { createZeroCategories, CONTEXT_CATEGORIES } from './analyzer.js';
import { makePreview } from './transcript.js';

const DEFAULT_LS_TIMEOUT_MS = 2500;
const MAX_LS_PAGES = 20;

const IGNORED_PATH_FRAGMENTS = [
  '/.gemini/',
  '/.agents/',
  '/appdata/local/temp/',
  '/appdata/roaming/',
  '/program files/',
  '/program files (x86)/',
  '/windows/',
  '/node_modules/',
  '/.vscode/',
];

const WORKSPACE_CONTAINER_DIRS = new Set([
  'projects',
  'project',
  'repos',
  'repo',
  'workspace',
  'workspaces',
  'work',
  'code',
  'dev',
  'src',
  'github',
  'gitlab',
  'git',
]);

/**
 * Read Antigravity Language Server connection info from opts or environment variables.
 * @param {{ lsAddress?: string, csrfToken?: string, disableLs?: boolean }} [opts]
 */
export function getLsConfig(opts = {}) {
  if (opts.disableLs) {
    return { configured: false, baseUrl: null, csrfToken: null };
  }
  const rawAddr = (opts.lsAddress ?? process.env.ANTIGRAVITY_LS_ADDRESS ?? '').trim();
  const csrfToken = (opts.csrfToken ?? process.env.ANTIGRAVITY_CSRF_TOKEN ?? '').trim();
  if (!rawAddr || !csrfToken) {
    return { configured: false, baseUrl: null, csrfToken: null };
  }
  const baseUrl = /^https?:\/\//i.test(rawAddr) ? rawAddr.replace(/\/+$/, '') : `http://${rawAddr.replace(/\/+$/, '')}`;
  return { configured: true, baseUrl, csrfToken };
}

/**
 * Call an official Antigravity Connect HTTP+JSON ConversationService RPC method.
 * @param {'ListConversations' | 'GetConversation'} method
 * @param {Record<string, any>} body
 * @param {{ lsAddress?: string, csrfToken?: string, disableLs?: boolean, timeoutMs?: number, fetchImpl?: typeof fetch }} [opts]
 */
export async function callConversationService(method, body = {}, opts = {}) {
  const cfg = getLsConfig(opts);
  if (!cfg.configured) {
    return { ok: false, status: 0, data: null, error: 'LS not configured' };
  }
  const fetchFn = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, status: 0, data: null, error: 'fetch unavailable' };
  }
  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_LS_TIMEOUT_MS;
  try {
    const res = await fetchFn(`${cfg.baseUrl}/product.v1.ConversationService/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': cfg.csrfToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null, error: `HTTP ${res.status}` };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, status: res.status, data, error: null };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err?.message || String(err) };
  }
}

/**
 * Normalize an official ConversationService Conversation object.
 * @param {any} raw
 */
export function normalizeLsConversation(raw) {
  const conv = raw?.conversation && typeof raw.conversation === 'object' ? raw.conversation : raw;
  if (!conv || typeof conv !== 'object' || !isValidConversationId(conv.id)) return null;
  const meta = conv.metadata && typeof conv.metadata === 'object' ? conv.metadata : {};
  const ann = conv.annotations && typeof conv.annotations === 'object' ? conv.annotations : {};
  const st = conv.state && typeof conv.state === 'object' ? conv.state : {};

  return {
    id: conv.id,
    title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : null,
    summary: typeof st.summary === 'string' && st.summary.trim() ? st.summary.trim() : null,
    runState: typeof st.runState === 'string' ? st.runState : 'RUN_STATE_IDLE',
    createTime: typeof meta.createTime === 'string' ? meta.createTime : null,
    updateTime: typeof st.updateTime === 'string' ? st.updateTime : null,
    projectId: typeof meta.projectId === 'string' && meta.projectId.trim() ? meta.projectId.trim() : null,
    environmentId: typeof meta.environmentId === 'string' ? meta.environmentId : null,
    parentConversationId: isValidConversationId(meta.parentConversationId) ? meta.parentConversationId : null,
    rootConversationId: isValidConversationId(meta.rootConversationId) ? meta.rootConversationId : null,
    archived: Boolean(ann.archived),
    pinned: Boolean(ann.pinned),
    starred: Boolean(ann.starred),
    tags: Array.isArray(ann.tags) ? ann.tags : Array.isArray(meta.tags) ? meta.tags : [],
    source: 'ls',
  };
}

/**
 * Paginate ConversationService/ListConversations (with includeArchived: true).
 * @param {Record<string, any>} [opts]
 */
export async function listLsConversations(opts = {}) {
  const cfg = getLsConfig(opts);
  if (!cfg.configured) {
    return { available: false, conversations: new Map(), error: 'LS not configured' };
  }

  const conversations = new Map();
  let pageToken = '';
  let pages = 0;

  while (pages < MAX_LS_PAGES) {
    const body = { pageSize: 100, includeArchived: true };
    if (pageToken) body.pageToken = pageToken;
    const res = await callConversationService('ListConversations', body, opts);
    if (!res.ok) {
      return { available: pages > 0, conversations, error: res.error };
    }
    const list = Array.isArray(res.data?.conversations) ? res.data.conversations : [];
    for (const raw of list) {
      const norm = normalizeLsConversation(raw);
      if (norm) conversations.set(norm.id, norm);
    }
    const nextToken = typeof res.data?.nextPageToken === 'string' ? res.data.nextPageToken : '';
    pages++;
    if (!nextToken || nextToken === pageToken) break;
    pageToken = nextToken;
  }

  return { available: true, conversations, error: null };
}

/**
 * Fetch a single conversation's official metadata via ConversationService/GetConversation.
 * @param {string} conversationId
 * @param {Record<string, any>} [opts]
 */
export async function getLsConversation(conversationId, opts = {}) {
  if (!isValidConversationId(conversationId)) return null;
  const res = await callConversationService('GetConversation', { conversationId }, opts);
  if (!res.ok || !res.data) return null;
  return normalizeLsConversation(res.data);
}

/**
 * Scan <brainRoot>/* for valid UUID conversation directories that contain transcripts.
 * @param {string} brainRoot
 */
export async function scanBrainConversations(brainRoot) {
  let entries;
  try {
    entries = await fsp.readdir(brainRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  await Promise.all(
    entries.map(async (ent) => {
      if (!ent.isDirectory() || !isValidConversationId(ent.name)) return;
      const convId = ent.name;
      const paths = resolveTranscriptPaths(brainRoot, convId);
      const [tStat, fStat, sStat] = await Promise.all([
        fsp.stat(paths.transcriptPath).catch(() => null),
        fsp.stat(paths.transcriptFullPath).catch(() => null),
        fsp.stat(paths.swarmMembersPath).catch(() => null),
      ]);
      if (!tStat && !fStat) return;
      results.push({
        conversationId: convId,
        transcriptSize: tStat ? tStat.size : 0,
        transcriptMtimeMs: tStat ? Math.trunc(tStat.mtimeMs) : 0,
        fullSize: fStat ? fStat.size : 0,
        fullMtimeMs: fStat ? Math.trunc(fStat.mtimeMs) : 0,
        latestMtimeMs: Math.max(tStat ? tStat.mtimeMs : 0, fStat ? fStat.mtimeMs : 0),
        hasSwarm: Boolean(sStat),
      });
    }),
  );

  results.sort((a, b) => b.latestMtimeMs - a.latestMtimeMs);
  return results;
}

/**
 * Return the most recently updated conversationId on disk (useful when previewing without an active conversationId).
 * @param {{ appDataDir?: string, brainRoot?: string }} [opts]
 * @returns {Promise<string | null>}
 */
export async function getLatestConversationId(opts = {}) {
  const brainRoot = resolveBrainRoot(opts);
  const list = await scanBrainConversations(brainRoot);
  return list.length > 0 ? list[0].conversationId : null;
}

/**
 * Read .system_generated/swarm/members.json if present for a conversation.
 * @param {string} brainRoot
 * @param {string} conversationId
 */
export async function readSwarmMembers(brainRoot, conversationId) {
  if (!isValidConversationId(conversationId)) return null;
  const { swarmMembersPath } = resolveTranscriptPaths(brainRoot, conversationId);
  try {
    const raw = await fsp.readFile(swarmMembersPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.members || typeof parsed.members !== 'object') {
      return null;
    }
    const members = [];
    let coordinatorId = null;
    for (const [name, info] of Object.entries(parsed.members)) {
      if (!info || typeof info !== 'object') continue;
      const cid = info.conversation_id || info.conversationId;
      if (!isValidConversationId(cid)) continue;
      const role = info.role || (name === 'coordinator' ? 'coordinator' : 'worker');
      if (role === 'coordinator') coordinatorId = cid;
      members.push({
        name,
        conversationId: cid,
        role,
        model: info.applied_model || info.model || info.desired_model || null,
        killed: Boolean(info.killed),
        phase: info.phase || null,
      });
    }
    if (!coordinatorId) coordinatorId = conversationId;
    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : null,
      coordinatorId,
      members,
    };
  } catch {
    return null;
  }
}

/**
 * Quickly read the first USER_INPUT line from transcript.jsonl to derive a live display title
 * without parsing the whole file or caching raw text to disk.
 * @param {string} brainRoot
 * @param {string} conversationId
 * @returns {Promise<string | null>}
 */
export async function readQuickUserTitle(brainRoot, conversationId) {
  if (!isValidConversationId(conversationId)) return null;
  const { transcriptPath, transcriptFullPath } = resolveTranscriptPaths(brainRoot, conversationId);
  let target = transcriptPath;
  try {
    await fsp.access(target);
  } catch {
    target = transcriptFullPath;
    try {
      await fsp.access(target);
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    const stream = fs.createReadStream(target, { encoding: 'utf8', highWaterMark: 16 * 1024 });
    let buf = '';
    let linesChecked = 0;
    let settled = false;

    const finish = (val) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      resolve(val);
    };

    stream.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        linesChecked++;
        if (line) {
          try {
            const row = JSON.parse(line);
            if (row && row.type === 'USER_INPUT' && typeof row.content === 'string') {
              const firstLine = makePreview(row.content, 72);
              if (firstLine) {
                finish(firstLine);
                return;
              }
            }
          } catch {
            // ignore
          }
        }
        if (linesChecked >= 12) {
          finish(null);
          return;
        }
      }
      if (buf.length > 65536) {
        finish(null);
      }
    });

    stream.on('end', () => {
      if (!settled && buf.trim()) {
        try {
          const row = JSON.parse(buf.trim());
          if (row && row.type === 'USER_INPUT' && typeof row.content === 'string') {
            finish(makePreview(row.content, 72) || null);
            return;
          }
        } catch {
          // ignore
        }
      }
      finish(null);
    });

    stream.on('error', () => finish(null));
  });
}

/**
 * Infer a clean human-readable workspace root label (e.g. "Projects/agy-context-meter") from file paths.
 * Excludes Antigravity internal directories and temp directories.
 * @param {string[]} filePaths
 * @returns {string | null}
 */
export function inferWorkspaceLabel(filePaths) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) return null;

  const candidateCounts = new Map();

  for (const raw of filePaths) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const norm = raw.replace(/\\/g, '/').replace(/\/+/g, '/').trim();
    const lower = norm.toLowerCase();
    if (IGNORED_PATH_FRAGMENTS.some((frag) => lower.includes(frag))) continue;

    // Drop filename to keep directory segments
    const lastSlash = norm.lastIndexOf('/');
    if (lastSlash <= 0) continue;
    const dirPart = norm.slice(0, lastSlash);
    const parts = dirPart.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    // Strip Windows drive letter (e.g. "C:") and home directory prefix ("Users/<name>" or "home/<name>")
    let start = 0;
    if (/^[a-z]:$/i.test(parts[0])) start = 1;
    if (
      start + 1 < parts.length &&
      (parts[start].toLowerCase() === 'users' || parts[start].toLowerCase() === 'home')
    ) {
      start += 2;
    }

    const rel = parts.slice(start);
    if (rel.length === 0) continue;

    let label;
    if (rel.length >= 2 && WORKSPACE_CONTAINER_DIRS.has(rel[0].toLowerCase())) {
      label = `${rel[0]}/${rel[1]}`;
    } else if (rel.length >= 2) {
      label = `${rel[0]}/${rel[1]}`;
    } else {
      label = rel[0];
    }

    if (label) {
      candidateCounts.set(label, (candidateCounts.get(label) || 0) + 1);
    }
  }

  if (candidateCounts.size === 0) return null;
  const ranked = [...candidateCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return ranked[0][0];
}

/**
 * Run async mapper with bounded concurrency.
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function mapBounded(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < items.length) {
        const idx = nextIdx++;
        results[idx] = await fn(items[idx]);
      }
    }),
  );
  return results;
}

function getRecordCreatedMs(rec) {
  if (!rec) return null;
  const raw = rec.createdAt || rec.createTime || null;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function wouldCreateParentCycle(recordsMap, candidateParentId, childId) {
  let cur = candidateParentId;
  const visited = new Set([childId]);
  while (cur) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = recordsMap.get(cur)?.parentConversationId || null;
  }
  return false;
}

/**
 * Safely apply subagent / swarm links discovered from transcripts onto a conversation map.
 * Enforces authoritative swarm coordinator ownership, rejects backward-in-time links
 * (child created earlier than parent), and rejects any link that would introduce a cycle.
 * @param {Map<string, any>} recordsMap
 * @param {Map<string, Array<{ childId: string, kind?: string, name?: string | null, role?: string | null, typeName?: string | null }>>} subagentLinksByParent
 * @param {Map<string, Set<string>>} [swarmCoordinatorToMembers]
 */
export function applySubagentLinks(recordsMap, subagentLinksByParent, swarmCoordinatorToMembers = new Map()) {
  if (!(recordsMap instanceof Map) || !(subagentLinksByParent instanceof Map)) return;
  for (const [parentId, links] of subagentLinksByParent.entries()) {
    const parentRec = recordsMap.get(parentId);
    if (!parentRec) continue;
    const parentCreatedMs = getRecordCreatedMs(parentRec);

    for (const link of links || []) {
      const childId = link?.childId;
      if (!childId || childId === parentId) continue;
      const childRec = recordsMap.get(childId);
      if (!childRec) continue;

      // Authoritative parent (from LS or swarm/members.json) must never be overwritten,
      // but if it already points to this exact parent we can still enrich missing role labels!
      if (childRec.parentConversationId) {
        if (childRec.parentConversationId === parentId) {
          if (link.kind === 'swarm' && link.name && !childRec.swarmRole) {
            childRec.swarmRole = link.name;
          } else if (!childRec.subagentRole && (link.role || link.typeName)) {
            childRec.subagentRole = link.role || link.typeName;
          }
        }
        continue;
      }

      // A swarm coordinator must NEVER accept one of its own workers (or descendants) as parent
      if (childRec.swarmRole === 'coordinator') {
        const ownMembers = swarmCoordinatorToMembers.get(childId);
        if ((ownMembers && ownMembers.has(parentId)) || parentRec.rootConversationId === childId) {
          continue;
        }
      }

      // A child conversation cannot predate its parent conversation
      const childCreatedMs = getRecordCreatedMs(childRec);
      if (parentCreatedMs !== null && childCreatedMs !== null && childCreatedMs < parentCreatedMs) {
        continue;
      }

      // Reject any link that would introduce a parent-child cycle
      if (wouldCreateParentCycle(recordsMap, parentId, childId)) {
        continue;
      }

      childRec.parentConversationId = parentId;
      childRec.rootConversationId = parentRec.rootConversationId || parentId;
      if (!childRec.projectId && parentRec.projectId) {
        childRec.projectId = parentRec.projectId;
      }
      if (link.kind === 'swarm' && link.name && !childRec.swarmRole) {
        childRec.swarmRole = link.name;
      } else if (!childRec.subagentRole && (link.role || link.typeName)) {
        childRec.subagentRole = link.role || link.typeName;
      }
    }
  }
}

/**
 * Discover all conversations combining official ConversationService + local brain/* disk scan
 * + swarm/members.json parent-child links + optional subagent links from parsed transcripts.
 * @param {{
 *   appDataDir?: string,
 *   brainRoot?: string,
 *   lsAddress?: string,
 *   csrfToken?: string,
 *   disableLs?: boolean,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 *   subagentLinksByParent?: Map<string, Array<{ childId: string, role?: string | null, typeName?: string | null }>>
 * }} [opts]
 */
export async function discoverConversations(opts = {}) {
  const brainRoot = resolveBrainRoot(opts);
  const [lsRes, diskList] = await Promise.all([
    listLsConversations(opts),
    scanBrainConversations(brainRoot),
  ]);

  const diskMap = new Map(diskList.map((d) => [d.conversationId, d]));
  const merged = new Map();

  // 1. Seed from LS ListConversations (includes archived interactive conversations)
  for (const [id, meta] of lsRes.conversations.entries()) {
    const disk = diskMap.get(id) || null;
    merged.set(id, {
      conversationId: id,
      title: meta.title,
      summary: meta.summary,
      runState: meta.runState,
      createTime: meta.createTime,
      updateTime: meta.updateTime,
      projectId: meta.projectId,
      parentConversationId: meta.parentConversationId,
      rootConversationId: meta.rootConversationId,
      archived: meta.archived,
      pinned: meta.pinned,
      starred: meta.starred,
      tags: meta.tags,
      swarmRole: null,
      swarmTitle: null,
      subagentRole: null,
      hasTranscriptOnDisk: Boolean(disk),
      diskInfo: disk,
      metaSource: 'ls',
    });
  }

  // 2. Discover disk-only or child conversations (subagents / swarm workers omitted by ListConversations)
  const missingInLs = diskList.filter((d) => !merged.has(d.conversationId));

  // If LS is available, enrich child/unlisted disk conversations via GetConversation (bounded concurrency)
  if (lsRes.available && missingInLs.length > 0) {
    const fetched = await mapBounded(missingInLs, 8, (d) => getLsConversation(d.conversationId, opts));
    for (let i = 0; i < missingInLs.length; i++) {
      const disk = missingInLs[i];
      const meta = fetched[i];
      if (meta) {
        merged.set(disk.conversationId, {
          conversationId: disk.conversationId,
          title: meta.title,
          summary: meta.summary,
          runState: meta.runState,
          createTime: meta.createTime,
          updateTime: meta.updateTime,
          projectId: meta.projectId,
          parentConversationId: meta.parentConversationId,
          rootConversationId: meta.rootConversationId,
          archived: meta.archived,
          pinned: meta.pinned,
          starred: meta.starred,
          tags: meta.tags,
          swarmRole: null,
          swarmTitle: null,
          subagentRole: null,
          hasTranscriptOnDisk: true,
          diskInfo: disk,
          metaSource: 'ls',
        });
      }
    }
  }

  // Add remaining disk-only conversations
  for (const disk of diskList) {
    if (!merged.has(disk.conversationId)) {
      merged.set(disk.conversationId, {
        conversationId: disk.conversationId,
        title: null,
        summary: null,
        runState: 'RUN_STATE_IDLE',
        createTime: null,
        updateTime: disk.latestMtimeMs ? new Date(disk.latestMtimeMs).toISOString() : null,
        projectId: null,
        parentConversationId: null,
        rootConversationId: null,
        archived: false,
        pinned: false,
        starred: false,
        tags: [],
        swarmRole: null,
        swarmTitle: null,
        subagentRole: null,
        hasTranscriptOnDisk: true,
        diskInfo: disk,
        metaSource: 'disk',
      });
    }
  }

  // 3. Merge swarm/members.json parent-child & worker role metadata from disk (AUTHORITATIVE!)
  const swarmDirs = diskList.filter((d) => d.hasSwarm);
  const swarmInfos = await Promise.all(swarmDirs.map((d) => readSwarmMembers(brainRoot, d.conversationId)));
  /** @type {Map<string, Set<string>>} */
  const swarmCoordinatorToMembers = new Map();

  for (const swarm of swarmInfos) {
    if (!swarm) continue;
    const coordId = swarm.coordinatorId;
    const coordRec = merged.get(coordId);
    let memberSet = swarmCoordinatorToMembers.get(coordId);
    if (!memberSet) {
      memberSet = new Set();
      swarmCoordinatorToMembers.set(coordId, memberSet);
    }

    for (const m of swarm.members) {
      if (m.conversationId !== coordId) {
        memberSet.add(m.conversationId);
      }
    }

    if (coordRec) {
      coordRec.swarmRole = 'coordinator';
      if (swarm.title && !coordRec.swarmTitle) {
        coordRec.swarmTitle = swarm.title;
      }
      // Coordinator must NEVER accept one of its own workers as parent
      if (coordRec.parentConversationId && memberSet.has(coordRec.parentConversationId)) {
        coordRec.parentConversationId = null;
      }
      if (!coordRec.parentConversationId) {
        coordRec.rootConversationId = coordId;
      }
    }

    for (const m of swarm.members) {
      const rec = merged.get(m.conversationId);
      if (!rec) continue;
      rec.swarmRole = m.name;
      if (swarm.title && !rec.swarmTitle) rec.swarmTitle = swarm.title;
      if (m.conversationId !== coordId) {
        // Authoritative: all non-coordinator swarm members belong strictly under coordId
        rec.parentConversationId = coordId;
        rec.rootConversationId = coordRec?.rootConversationId || coordId;
        if (!rec.projectId && coordRec?.projectId) rec.projectId = coordRec.projectId;
      }
    }
  }

  // 4. Merge invoke_subagent / swarm-add parent-child links safely (cycle & timestamp guarded)
  if (opts.subagentLinksByParent instanceof Map) {
    applySubagentLinks(merged, opts.subagentLinksByParent, swarmCoordinatorToMembers);
  }

  return {
    lsStatus: {
      available: lsRes.available,
      source: lsRes.available ? 'ls' : 'disk',
      error: lsRes.error,
    },
    conversations: merged,
    swarmCoordinatorToMembers,
  };
}

/**
 * Resolve project grouping & human-readable project names for all session records.
 * @param {Map<string, any>} recordsMap
 * @param {{ projectAliases?: Record<string, string>, language?: 'zh' | 'en' }} [settings]
 */
export function resolveProjectGrouping(recordsMap, settings = {}) {
  const aliases = settings?.projectAliases || {};
  const ungroupedLabel = settings?.language === 'en' ? 'Ungrouped' : '未分组';

  // Propagate parent/root projectId to children missing one
  for (const rec of recordsMap.values()) {
    if (!rec.projectId && rec.rootConversationId && recordsMap.has(rec.rootConversationId)) {
      rec.projectId = recordsMap.get(rec.rootConversationId).projectId || null;
    }
    if (!rec.projectId && rec.parentConversationId && recordsMap.has(rec.parentConversationId)) {
      rec.projectId = recordsMap.get(rec.parentConversationId).projectId || null;
    }
  }

  // Count workspace labels per LS projectId to infer the best human-readable label for each projectId
  const labelsByProjectId = new Map();
  for (const rec of recordsMap.values()) {
    if (!rec.projectId || !rec.workspaceLabel) continue;
    let counts = labelsByProjectId.get(rec.projectId);
    if (!counts) {
      counts = new Map();
      labelsByProjectId.set(rec.projectId, counts);
    }
    counts.set(rec.workspaceLabel, (counts.get(rec.workspaceLabel) || 0) + 1);
  }

  const inferredProjectName = new Map();
  for (const [pid, counts] of labelsByProjectId.entries()) {
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) inferredProjectName.set(pid, best[0]);
  }

  for (const rec of recordsMap.values()) {
    if (rec.projectId) {
      rec.resolvedProjectId = rec.projectId;
      rec.projectName =
        aliases[rec.projectId] ||
        inferredProjectName.get(rec.projectId) ||
        `Project ${rec.projectId.slice(0, 8)}`;
      rec.isUngrouped = false;
    } else if (rec.workspaceLabel) {
      const diskPid = `disk:${rec.workspaceLabel}`;
      rec.resolvedProjectId = diskPid;
      rec.projectName = aliases[diskPid] || aliases[rec.workspaceLabel] || rec.workspaceLabel;
      rec.isUngrouped = false;
    } else {
      rec.resolvedProjectId = 'ungrouped';
      rec.projectName = aliases.ungrouped || ungroupedLabel;
      rec.isUngrouped = true;
    }
  }
}

/**
 * Resolve final display title for a conversation record.
 * @param {any} rec
 * @returns {string}
 */
export function resolveConversationTitle(rec) {
  if (rec.title) return rec.title;
  if (rec.swarmRole && rec.swarmRole !== 'coordinator') {
    return rec.swarmTitle ? `[${rec.swarmRole}] ${rec.swarmTitle}` : `[swarm] ${rec.swarmRole}`;
  }
  if (rec.subagentRole) {
    return `[subagent] ${rec.subagentRole}`;
  }
  if (rec.summary) return rec.summary;
  if (rec.derivedTitle) return rec.derivedTitle;
  if (rec.swarmTitle) return rec.swarmTitle;
  return `Session ${String(rec.conversationId || '').slice(0, 8)}`;
}

/**
 * Build deduplicated Fleet family trees (root -> nested children) with exact own & rollup totals.
 * Every unique conversationId is counted ONCE — zero double counting guaranteed.
 * @param {Map<string, any> | Array<any>} sessionsInput
 */
export function buildFleetTrees(sessionsInput) {
  const byId = new Map();
  const iter = sessionsInput instanceof Map ? sessionsInput.values() : Array.isArray(sessionsInput) ? sessionsInput : [];
  for (const item of iter) {
    if (!item || !item.conversationId) continue;
    if (!byId.has(item.conversationId)) {
      byId.set(item.conversationId, item);
    }
  }

  // Resolve transitive root & immediate parent within byId (cycle-safe, orphan-safe)
  const resolvedParent = new Map();
  const resolvedRoot = new Map();

  for (const [id, rec] of byId.entries()) {
    const directParent =
      rec.parentConversationId && rec.parentConversationId !== id && byId.has(rec.parentConversationId)
        ? rec.parentConversationId
        : rec.rootConversationId && rec.rootConversationId !== id && byId.has(rec.rootConversationId)
          ? rec.rootConversationId
          : null;
    resolvedParent.set(id, directParent);
  }

  for (const id of byId.keys()) {
    let cur = id;
    const visited = new Set([id]);
    while (resolvedParent.get(cur)) {
      const next = resolvedParent.get(cur);
      if (visited.has(next)) break;
      visited.add(next);
      cur = next;
    }
    resolvedRoot.set(id, cur);
  }

  // Group children by resolved parent
  const childrenByParent = new Map();
  const rootIds = [];
  for (const id of byId.keys()) {
    const p = resolvedParent.get(id);
    if (!p) {
      rootIds.push(id);
    } else {
      let arr = childrenByParent.get(p);
      if (!arr) {
        arr = [];
        childrenByParent.set(p, arr);
      }
      arr.push(id);
    }
  }

  const visitedBuild = new Set();

  const buildNode = (id, depth = 0) => {
    if (visitedBuild.has(id)) return null;
    visitedBuild.add(id);

    const rec = byId.get(id);
    const childIds = childrenByParent.get(id) || [];
    const children = [];
    for (const cid of childIds) {
      const childNode = buildNode(cid, depth + 1);
      if (childNode) children.push(childNode);
    }
    children.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

    const ownCats = { ...createZeroCategories(), ...(rec.activeContext?.categories || {}) };
    const own = {
      costUsd: rec.costUsd || 0,
      costCny: rec.costCny || 0,
      cacheSavingsUsd: rec.cacheSavingsUsd || 0,
      cacheSavingsCny: rec.cacheSavingsCny || 0,
      inputTokens: rec.tokenTotals?.input || 0,
      cacheReadTokens: rec.tokenTotals?.cacheRead || 0,
      outputTokens: rec.tokenTotals?.output || 0,
      totalTokens: rec.tokenTotals?.total || 0,
      cacheHitRate:
        (rec.tokenTotals?.input || 0) + (rec.tokenTotals?.cacheRead || 0) > 0
          ? (rec.tokenTotals?.cacheRead || 0) /
            ((rec.tokenTotals?.input || 0) + (rec.tokenTotals?.cacheRead || 0))
          : 0,
      turns: rec.turnCount || 0,
      steps: rec.stepCount || 0,
      promptTokens: rec.activeContext?.promptTokens || 0,
      contextWindow: rec.activeContext?.contextWindow || 200_000,
      occupancyPercent: rec.activeContext?.occupancyPercent || 0,
      categories: ownCats,
    };

    const rollupCats = { ...ownCats };
    let rCostUsd = own.costUsd;
    let rCostCny = own.costCny;
    let rCacheSavingsUsd = own.cacheSavingsUsd;
    let rCacheSavingsCny = own.cacheSavingsCny;
    let rIn = own.inputTokens;
    let rCache = own.cacheReadTokens;
    let rOut = own.outputTokens;
    let rTotal = own.totalTokens;
    let rTurns = own.turns;
    let rSteps = own.steps;
    let agentCount = 1;
    let latestUpdatedAt = rec.updatedAt || rec.createdAt || null;

    for (const ch of children) {
      rCostUsd += ch.rollup.costUsd;
      rCostCny += ch.rollup.costCny;
      rCacheSavingsUsd += ch.rollup.cacheSavingsUsd;
      rCacheSavingsCny += ch.rollup.cacheSavingsCny;
      rIn += ch.rollup.inputTokens;
      rCache += ch.rollup.cacheReadTokens;
      rOut += ch.rollup.outputTokens;
      rTotal += ch.rollup.totalTokens;
      rTurns += ch.rollup.turns;
      rSteps += ch.rollup.steps;
      agentCount += ch.rollup.agentCount;
      for (const k of CONTEXT_CATEGORIES) {
        rollupCats[k] += ch.rollup.categories[k] || 0;
      }
      if (ch.latestUpdatedAt && (!latestUpdatedAt || ch.latestUpdatedAt > latestUpdatedAt)) {
        latestUpdatedAt = ch.latestUpdatedAt;
      }
    }

    const rPrompt = rIn + rCache;

    return {
      conversationId: id,
      rootConversationId: resolvedRoot.get(id) || id,
      parentConversationId: rec.parentConversationId || null,
      isSubagent: Boolean(rec.parentConversationId && rec.parentConversationId !== id) || depth > 0,
      depth,
      title: resolveConversationTitle(rec),
      swarmRole: rec.swarmRole || null,
      swarmTitle: rec.swarmTitle || null,
      subagentRole: rec.subagentRole || null,
      projectId: rec.resolvedProjectId || rec.projectId || 'ungrouped',
      projectName: rec.projectName || '未分组',
      isUngrouped: Boolean(rec.isUngrouped),
      primaryModel: rec.primaryModel || 'unknown',
      modelsUsed: Array.isArray(rec.modelsUsed) ? rec.modelsUsed : [],
      runState: rec.runState || 'RUN_STATE_IDLE',
      archived: Boolean(rec.archived),
      createdAt: rec.createdAt || rec.createTime || null,
      updatedAt: rec.updatedAt || rec.updateTime || null,
      latestUpdatedAt,
      activeContext: {
        promptTokens: own.promptTokens,
        contextWindow: own.contextWindow,
        occupancyPercent: own.occupancyPercent,
        categories: ownCats,
      },
      own,
      rollup: {
        costUsd: rCostUsd,
        costCny: rCostCny,
        cacheSavingsUsd: rCacheSavingsUsd,
        cacheSavingsCny: rCacheSavingsCny,
        inputTokens: rIn,
        cacheReadTokens: rCache,
        outputTokens: rOut,
        totalTokens: rTotal,
        cacheHitRate: rPrompt > 0 ? rCache / rPrompt : 0,
        turns: rTurns,
        steps: rSteps,
        agentCount,
        subagentCount: agentCount - 1,
        categories: rollupCats,
      },
      children,
    };
  };

  const trees = [];
  for (const rid of rootIds) {
    const node = buildNode(rid, 0);
    if (node) trees.push(node);
  }
  // Safety net: if any cycle prevented a node from being visited, attach it as a standalone root
  for (const id of byId.keys()) {
    if (!visitedBuild.has(id)) {
      const node = buildNode(id, 0);
      if (node) trees.push(node);
    }
  }

  return trees;
}

/**
 * Find the Fleet family tree containing conversationId and return a focused Fleet payload for Tab 3.
 * @param {string} conversationId
 * @param {Array<any>} trees
 */
export function getFleetForConversation(conversationId, trees) {
  const containsId = (node, target) => {
    if (!node) return false;
    if (node.conversationId === target) return true;
    return Array.isArray(node.children) && node.children.some((c) => containsId(c, target));
  };

  const root = (trees || []).find((t) => containsId(t, conversationId)) || null;
  if (!root) {
    return {
      currentConversationId: conversationId,
      rootConversationId: conversationId,
      agentCount: 1,
      subagentCount: 0,
      rollup: null,
      root: null,
    };
  }

  return {
    currentConversationId: conversationId,
    rootConversationId: root.conversationId,
    agentCount: root.rollup.agentCount,
    subagentCount: root.rollup.subagentCount,
    rollup: root.rollup,
    root,
  };
}
