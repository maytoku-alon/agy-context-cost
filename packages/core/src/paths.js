import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PLUGIN_ID = 'agy-context-meter';

const DATA_ROOT_MARKERS = new Set(['sidecar_data', 'plugin_data']);

/**
 * Walk up parent directories of an executable/plugin data path (e.g.
 * `<appData>/sidecar_data/agy-context-meter/panel/data` or `<appData>/plugin_data/agy-context-meter`)
 * and return `<appData>` when a `sidecar_data` or `plugin_data` ancestor segment is found.
 * Matches Antigravity built-in `swarm_board/main.mjs`.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function extractAppDataFromExecutableDataDir(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  for (let d = path.resolve(raw.trim()); d !== path.dirname(d); d = path.dirname(d)) {
    if (DATA_ROOT_MARKERS.has(path.basename(d).toLowerCase())) {
      return path.dirname(d);
    }
  }
  return null;
}

function hasBrainDir(dir) {
  if (!dir) return false;
  try {
    return fs.existsSync(path.join(dir, 'brain'));
  } catch {
    return false;
  }
}

function defaultAntigravityAppDataDir() {
  return path.join(os.homedir(), '.gemini', 'antigravity');
}

/**
 * Check whether an ID is a strict UUID (prevents path traversal and invalid IDs).
 * @param {unknown} id
 * @returns {boolean}
 */
export function isValidConversationId(id) {
  return typeof id === 'string' && UUID_RE.test(id);
}

/**
 * Assert that a conversation ID is a valid UUID, throwing an Error with code EINVALID_ID otherwise.
 * @param {unknown} id
 * @returns {string}
 */
export function assertValidConversationId(id) {
  if (!isValidConversationId(id)) {
    const err = new Error(`Invalid conversationId (expected UUID): ${String(id).slice(0, 64)}`);
    err.code = 'EINVALID_ID';
    throw err;
  }
  return id;
}

/**
 * Ensure targetPath stays strictly confined inside baseDir.
 * @param {string} baseDir
 * @param {string} targetPath
 * @returns {string}
 */
export function assertConfinedPath(baseDir, targetPath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    const err = new Error(`Path escapes confinement root: ${resolvedTarget}`);
    err.code = 'EPATH_TRAVERSAL';
    throw err;
  }
  return resolvedTarget;
}

/**
 * Resolve Antigravity appDataDir:
 * 1. Explicit `override` (if non-empty)
 * 2. `process.env.AGY_METER_APP_DATA_DIR`
 * 3. `process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR` (ignoring leaf `sidecar_data` / `plugin_data` paths)
 * 4. `process.env.ANTIGRAVITY_APP_DATA_DIR`
 * 5. Derived ancestor from `process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR` via `extractAppDataFromExecutableDataDir`
 *    (when derived ancestor exists or contains `brain/`)
 * 6. Fallback: `~/.gemini/antigravity`
 *
 * Safety guard: when resolved from environment variables (no explicit `override`), if the candidate
 * does not have a `brain/` directory while `~/.gemini/antigravity/brain` exists, fall back to
 * `~/.gemini/antigravity` so live sidecars never resolve to a non-existent `.../data/brain`.
 * @param {string} [override]
 * @returns {string}
 */
export function resolveAppDataDir(override) {
  if (typeof override === 'string' && override.trim()) {
    return path.resolve(override.trim());
  }

  const fallbackDir = defaultAntigravityAppDataDir();
  let candidate = null;

  const explicitEnv = process.env.AGY_METER_APP_DATA_DIR?.trim();
  if (explicitEnv) {
    candidate = path.resolve(explicitEnv);
  }

  if (!candidate) {
    const sidecarAppData = process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR?.trim();
    if (sidecarAppData && !extractAppDataFromExecutableDataDir(sidecarAppData)) {
      candidate = path.resolve(sidecarAppData);
    }
  }

  if (!candidate) {
    const appDataEnv = process.env.ANTIGRAVITY_APP_DATA_DIR?.trim();
    if (appDataEnv) {
      candidate = extractAppDataFromExecutableDataDir(appDataEnv) || path.resolve(appDataEnv);
    }
  }

  if (!candidate) {
    const execDataEnv = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR?.trim();
    if (execDataEnv) {
      const derived = extractAppDataFromExecutableDataDir(execDataEnv);
      if (derived && (hasBrainDir(derived) || fs.existsSync(derived))) {
        candidate = derived;
      }
    }
  }

  if (!candidate) {
    return fallbackDir;
  }

  if (!hasBrainDir(candidate) && hasBrainDir(fallbackDir)) {
    return fallbackDir;
  }

  return candidate;
}

/**
 * Resolve Antigravity brain directory.
 * @param {{ appDataDir?: string, brainRoot?: string }} [opts]
 * @returns {string}
 */
export function resolveBrainRoot(opts = {}) {
  if (typeof opts.brainRoot === 'string' && opts.brainRoot.trim()) {
    return path.resolve(opts.brainRoot.trim());
  }
  return path.join(resolveAppDataDir(opts.appDataDir), 'brain');
}

/**
 * Resolve plugin data directory: explicit override > AGY_METER_DATA_DIR > PLUGIN_DATA > <appDataDir>/plugin_data/agy-context-meter.
 * @param {{ appDataDir?: string, pluginDataDir?: string }} [opts]
 * @returns {string}
 */
export function resolvePluginDataDir(opts = {}) {
  if (typeof opts.pluginDataDir === 'string' && opts.pluginDataDir.trim()) {
    return path.resolve(opts.pluginDataDir.trim());
  }
  if (process.env.AGY_METER_DATA_DIR && process.env.AGY_METER_DATA_DIR.trim()) {
    return path.resolve(process.env.AGY_METER_DATA_DIR.trim());
  }
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return path.resolve(process.env.PLUGIN_DATA.trim());
  }
  return path.join(resolveAppDataDir(opts.appDataDir), 'plugin_data', PLUGIN_ID);
}

/**
 * Resolve all standard directories and file paths used by agy-context-meter.
 * @param {{ appDataDir?: string, brainRoot?: string, pluginDataDir?: string }} [opts]
 */
export function resolvePaths(opts = {}) {
  const appDataDir = resolveAppDataDir(opts.appDataDir);
  const brainRoot = resolveBrainRoot({ appDataDir, brainRoot: opts.brainRoot });
  const pluginDataDir = resolvePluginDataDir({ appDataDir, pluginDataDir: opts.pluginDataDir });
  const settingsPath = path.join(pluginDataDir, 'settings.json');
  const cacheDir = path.join(pluginDataDir, 'cache');
  const sessionCacheDir = path.join(cacheDir, 'sessions');
  return {
    appDataDir,
    brainRoot,
    pluginDataDir,
    settingsPath,
    cacheDir,
    sessionCacheDir,
  };
}

/**
 * Safely resolve a conversation's brain directory.
 * @param {string} brainRoot
 * @param {string} conversationId
 * @returns {string}
 */
export function resolveConversationDir(brainRoot, conversationId) {
  const safeId = assertValidConversationId(conversationId);
  return assertConfinedPath(brainRoot, path.join(brainRoot, safeId));
}

/**
 * Safely resolve transcript & swarm paths for a conversation.
 * @param {string} brainRoot
 * @param {string} conversationId
 */
export function resolveTranscriptPaths(brainRoot, conversationId) {
  const convDir = resolveConversationDir(brainRoot, conversationId);
  const systemDir = path.join(convDir, '.system_generated');
  const logsDir = path.join(systemDir, 'logs');
  return {
    convDir,
    logsDir,
    transcriptPath: path.join(logsDir, 'transcript.jsonl'),
    transcriptFullPath: path.join(logsDir, 'transcript_full.jsonl'),
    swarmMembersPath: path.join(systemDir, 'swarm', 'members.json'),
  };
}

/**
 * Safely resolve a conversation's numeric cache JSON path.
 * @param {string} pluginDataDir
 * @param {string} conversationId
 * @returns {string}
 */
export function resolveSessionCachePath(pluginDataDir, conversationId) {
  const safeId = assertValidConversationId(conversationId);
  const sessionCacheDir = path.join(path.resolve(pluginDataDir), 'cache', 'sessions');
  return assertConfinedPath(sessionCacheDir, path.join(sessionCacheDir, `${safeId}.json`));
}
