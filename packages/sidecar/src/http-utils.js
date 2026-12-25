import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';

export const SECURITY_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
});

export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
});

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.txt',
  '.csv',
]);

const CONVERSATION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;
const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

export function contentTypeFor(filePath) {
  return MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream';
}

export function isTextAsset(filePath) {
  return TEXT_EXTENSIONS.has(extname(filePath).toLowerCase());
}

export function isLoopbackHost(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  return LOOPBACK_HOST_RE.test(hostHeader.trim());
}

export function isValidConversationId(id) {
  if (typeof id !== 'string') return false;
  if (id.includes('..') || id.includes('/') || id.includes('\\') || id.includes('\0')) {
    return false;
  }
  return CONVERSATION_ID_RE.test(id);
}

export function parseScope(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: 'active' };
  const val = String(raw).trim().toLowerCase();
  if (val === 'active' || val === 'all' || val === 'step') {
    return { ok: true, value: val };
  }
  return { ok: false, error: `Invalid scope "${raw}". Expected "active", "step", or "all".` };
}

export function parseOptionalStepIndex(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    return { ok: false, error: `Invalid stepIndex "${raw}". Expected a non-negative integer.` };
  }
  const num = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(num) || num < 0) {
    return { ok: false, error: `Invalid stepIndex "${raw}". Expected a non-negative integer.` };
  }
  return { ok: true, value: num };
}

export function parseRequiredStepIndex(raw) {
  const res = parseOptionalStepIndex(raw);
  if (!res.ok) return res;
  if (res.value === null) {
    return { ok: false, error: 'Missing required parameter: stepIndex' };
  }
  return res;
}

export function parseExportFormat(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: 'json' };
  const val = String(raw).trim().toLowerCase();
  if (val === 'json' || val === 'csv') return { ok: true, value: val };
  return { ok: false, error: `Invalid format "${raw}". Expected "json" or "csv".` };
}

export function parseRange(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: '7d' };
  const val = String(raw).trim().toLowerCase();
  if (val === 'today' || val === '7d' || val === '30d' || val === 'all') {
    return { ok: true, value: val };
  }
  return { ok: false, error: `Invalid range "${raw}". Expected "today", "7d", "30d", or "all".` };
}

export function computeEtag(parts) {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(typeof part === 'string' ? part : JSON.stringify(part ?? null));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 32);
}

export function collectStaticFiles(rootDir) {
  const files = new Map(); // '/rel/posix/path' -> { absPath, contentType }
  if (!rootDir || !existsSync(rootDir)) return files;

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const rel = '/' + relative(rootDir, abs).replace(/\\/g, '/');
        files.set(rel, { absPath: abs, contentType: contentTypeFor(abs) });
      }
    }
  };
  walk(rootDir);
  return files;
}

export function resolveSafeStaticFile(rootDir, urlPathname) {
  if (!rootDir || !existsSync(rootDir)) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;

  const relPath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  if (!relPath || relPath.includes('..')) return null;

  let realRoot;
  try {
    realRoot = realpathSync(rootDir);
  } catch {
    return null;
  }
  const candidate = resolve(realRoot, relPath);
  const rootPrefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
  if (!candidate.startsWith(rootPrefix)) return null;

  try {
    const st = statSync(candidate);
    if (!st.isFile()) return null;
    const realTarget = realpathSync(candidate);
    if (!realTarget.startsWith(rootPrefix)) return null;
    return {
      absPath: realTarget,
      contentType: contentTypeFor(realTarget),
      body: readFileSync(realTarget),
    };
  } catch {
    return null;
  }
}

export async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const err = new Error('Request body must be a JSON object');
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  } catch (e) {
    if (e.statusCode) throw e;
    const err = new Error('Malformed JSON body');
    err.statusCode = 400;
    throw err;
  }
}

export function sendNodeJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(body);
}

export function sendNodeRaw(res, status, body, contentType, extraHeaders = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf-8');
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(buf);
}
