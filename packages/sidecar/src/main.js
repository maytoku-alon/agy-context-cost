import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAX_STEP_BYTES,
  DEFAULT_SETTINGS,
  exportInsights,
  exportSession,
  getEffectivePricingTable,
  getGlobalInsights,
  getLatestConversationId,
  getLsConfig,
  getSessionDetail,
  getStepContent,
  isValidConversationId,
  loadSettings,
  resolveEffectiveRange,
  resolvePaths,
  saveSettings,
  scanBrainConversations,
} from '@agy-context-meter/core';
import {
  SECURITY_HEADERS,
  collectStaticFiles,
  isLoopbackHost,
  isTextAsset,
  parseExportFormat,
  parseOptionalStepIndex,
  parseRange,
  parseRequiredStepIndex,
  parseScope,
  readJsonBody,
  resolveSafeStaticFile,
  sendNodeJson,
  sendNodeRaw,
} from './http-utils.js';
import { renderStandalonePreloadJs } from './preload-stub.js';
import { loadSidecarSdk } from './sdk.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_VERSION = '0.1.0';

function resolveCoreOptions(overrides = {}) {
  // Delegate env-based appDataDir resolution (including ANTIGRAVITY_EXECUTABLE_DATA_DIR
  // ancestor extraction) strictly to @agy-context-meter/core's resolveAppDataDir().
  const appDataDir = overrides.appDataDir || undefined;

  const pluginDataDir =
    overrides.pluginDataDir ||
    process.env.AGY_METER_DATA_DIR ||
    process.env.ANTIGRAVITY_PLUGIN_DATA ||
    undefined;

  const brainRoot = overrides.brainRoot || undefined;
  const disableLs =
    overrides.disableLs !== undefined
      ? Boolean(overrides.disableLs)
      : process.env.AGY_METER_DISABLE_LS === '1';

  return {
    ...(appDataDir ? { appDataDir } : {}),
    ...(brainRoot ? { brainRoot } : {}),
    ...(pluginDataDir ? { pluginDataDir } : {}),
    ...(disableLs ? { disableLs: true } : {}),
  };
}

export function resolvePublicDir(overrideDir) {
  const candidates = [
    overrideDir,
    process.env.AGY_METER_SIDECAR_UI_DIR,
    join(__dirname, 'public'), // Deployed plugin: sidecars/panel/public/
    resolve(__dirname, '..', '..', 'ui', 'dist', 'sidecar'), // Monorepo: packages/ui/dist/sidecar/
  ].filter(Boolean);

  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.html'))) return dir;
  }
  return candidates[0] || join(__dirname, 'public');
}

export function resolveInsightsHtmlPath(overridePath) {
  const candidates = [
    overridePath,
    process.env.AGY_METER_INSIGHTS_HTML,
    resolve(__dirname, '..', '..', 'mcp-server', 'insights.html'), // Deployed plugin
    resolve(__dirname, '..', '..', 'ui', 'dist', 'mcpapp', 'insights.html'), // Monorepo
  ].filter(Boolean);

  for (const file of candidates) {
    if (existsSync(file)) return file;
  }
  return null;
}

function normalizeIncomingSettingsPatch(raw) {
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
        ? raw.settings
        : raw
      : {};
  const patch = { ...input };
  delete patch.replace;
  delete patch.settings;

  if (
    patch.customPrices &&
    typeof patch.customPrices === 'object' &&
    !Array.isArray(patch.customPrices)
  ) {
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

function formatPricingForUi(table) {
  return table.map((row) => ({
    ...row,
    inputOver200kPerM: row.inputLongPerM,
    outputOver200kPerM: row.outputLongPerM,
  }));
}

function getDefaultPricingForUi() {
  return formatPricingForUi(getEffectivePricingTable(DEFAULT_SETTINGS));
}

function sanitizeFilename(name) {
  return String(name || 'export.json').replace(/[^A-Za-z0-9._-]/g, '_');
}

/**
 * Create shared route handlers used by BOTH SidecarApp (Antigravity) and Standalone HTTP mode.
 */
export function createSidecarHandlers(options = {}) {
  const coreOpts = resolveCoreOptions(options);
  const mode = options.mode || 'standalone';
  const getConfigConversationId =
    typeof options.getConfigConversationId === 'function'
      ? options.getConfigConversationId
      : () => '';

  async function resolveTargetConversationId(explicitId) {
    const rawExplicit = typeof explicitId === 'string' ? explicitId.trim() : '';
    if (rawExplicit) {
      if (!isValidConversationId(rawExplicit)) {
        return { ok: false, status: 400, error: `Invalid conversationId: ${rawExplicit}` };
      }
      return { ok: true, value: rawExplicit };
    }

    const fromConfig = String(getConfigConversationId() || '').trim();
    if (fromConfig && isValidConversationId(fromConfig)) {
      return { ok: true, value: fromConfig };
    }

    const latest = await getLatestConversationId(coreOpts);
    return { ok: true, value: latest };
  }

  return {
    coreOpts,

    async health() {
      const paths = resolvePaths(coreOpts);
      const lsCfg = coreOpts.disableLs ? { lsAddress: null, csrfToken: null } : getLsConfig();
      const brainList = await scanBrainConversations(paths.brainRoot).catch(() => []);
      const defaultConv =
        String(getConfigConversationId() || '').trim() || brainList[0]?.conversationId || null;

      return {
        status: 200,
        body: {
          ok: true,
          version: PLUGIN_VERSION,
          mode,
          lsConfigured: Boolean(lsCfg.lsAddress && lsCfg.csrfToken),
          conversationsCount: brainList.length,
          activeConversationId: defaultConv,
        },
      };
    },

    async session(query = {}) {
      const idRes = await resolveTargetConversationId(query.conversationId);
      if (!idRes.ok) {
        return { status: idRes.status, body: { error: idRes.error } };
      }
      if (!idRes.value) {
        return { status: 404, body: { error: 'No conversation found', conversationId: null } };
      }

      const scopeRes = parseScope(query.scope);
      if (!scopeRes.ok) {
        return { status: 400, body: { error: scopeRes.error } };
      }

      const stepRes = parseOptionalStepIndex(query.stepIndex);
      if (!stepRes.ok) {
        return { status: 400, body: { error: stepRes.error } };
      }

      const effectiveScope =
        stepRes.value !== null && (!query.scope || query.scope === 'step')
          ? 'step'
          : scopeRes.value;

      const settings = await loadSettings(coreOpts);
      const detail = await getSessionDetail(idRes.value, {
        ...coreOpts,
        etag: typeof query.etag === 'string' && query.etag.trim() ? query.etag.trim() : null,
        scope: effectiveScope,
        stepIndex: stepRes.value,
        settings,
      });

      if (!detail) {
        return {
          status: 404,
          body: { error: 'Conversation transcript not found', conversationId: idRes.value },
        };
      }

      if (detail.unchanged) {
        return {
          status: 200,
          headers: { ETag: detail.etag },
          body: {
            unchanged: true,
            etag: detail.etag,
            conversationId: idRes.value,
          },
        };
      }

      const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
      const defaultPricing = getDefaultPricingForUi();
      return {
        status: 200,
        headers: { ETag: detail.etag },
        body: {
          ...detail,
          settings,
          pricingTable,
          defaultPricing,
        },
      };
    },

    async step(query = {}) {
      const idRes = await resolveTargetConversationId(query.conversationId);
      if (!idRes.ok) {
        return { status: idRes.status, body: { error: idRes.error } };
      }
      if (!idRes.value) {
        return { status: 400, body: { error: 'Missing required parameter: conversationId' } };
      }

      const stepRes = parseRequiredStepIndex(query.stepIndex);
      if (!stepRes.ok) {
        return { status: 400, body: { error: stepRes.error } };
      }

      let maxBytes = DEFAULT_MAX_STEP_BYTES;
      if (query.maxBytes !== undefined && query.maxBytes !== null && query.maxBytes !== '') {
        const parsedMax = Number(query.maxBytes);
        if (!Number.isFinite(parsedMax) || parsedMax < 1024) {
          return { status: 400, body: { error: 'Invalid maxBytes parameter' } };
        }
        maxBytes = Math.min(DEFAULT_MAX_STEP_BYTES, Math.floor(parsedMax));
      }

      const content = await getStepContent(idRes.value, stepRes.value, {
        ...coreOpts,
        maxBytes,
      });
      if (!content) {
        return {
          status: 404,
          body: {
            error: 'Step not found',
            conversationId: idRes.value,
            stepIndex: stepRes.value,
          },
        };
      }

      return { status: 200, body: content };
    },

    async getSettings() {
      const settings = await loadSettings(coreOpts);
      const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
      const defaultPricing = getDefaultPricingForUi();
      return {
        status: 200,
        body: {
          settings,
          pricingTable,
          defaultPricing,
          defaultSettings: DEFAULT_SETTINGS,
        },
      };
    },

    async postSettings(rawBody) {
      let parsed = rawBody;
      if (typeof rawBody === 'string') {
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          return { status: 400, body: { error: 'Malformed JSON body' } };
        }
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { status: 400, body: { error: 'Settings payload must be a JSON object' } };
      }

      const replace = Boolean(parsed.replace);
      const patch = normalizeIncomingSettingsPatch(parsed);
      const saved = await saveSettings(patch, { ...coreOpts, replace });
      const pricingTable = formatPricingForUi(getEffectivePricingTable(saved));
      const defaultPricing = getDefaultPricingForUi();

      return {
        status: 200,
        body: {
          settings: saved,
          pricingTable,
          defaultPricing,
          defaultSettings: DEFAULT_SETTINGS,
        },
      };
    },

    async exportData(query = {}) {
      const fmtRes = parseExportFormat(query.format);
      if (!fmtRes.ok) {
        return { status: 400, body: { error: fmtRes.error } };
      }

      const explicitConv =
        typeof query.conversationId === 'string' ? query.conversationId.trim() : '';

      if (explicitConv) {
        if (!isValidConversationId(explicitConv)) {
          return { status: 400, body: { error: `Invalid conversationId: ${explicitConv}` } };
        }
        const exported = await exportSession(explicitConv, {
          ...coreOpts,
          format: fmtRes.value,
        });
        if (!exported) {
          return {
            status: 404,
            body: { error: 'Conversation not found', conversationId: explicitConv },
          };
        }
        return {
          status: 200,
          raw: true,
          contentType: exported.mimeType,
          headers: {
            'Content-Disposition': `attachment; filename="${sanitizeFilename(exported.filename)}"`,
          },
          body: exported.content,
        };
      }

      const hasExplicitRange =
        query.range !== undefined && query.range !== null && String(query.range).trim() !== '';
      let explicitRange;
      if (hasExplicitRange) {
        const rangeRes = parseRange(query.range);
        if (!rangeRes.ok) {
          return { status: 400, body: { error: rangeRes.error } };
        }
        explicitRange = rangeRes.value;
      }
      const settings = await loadSettings(coreOpts);
      const effectiveRange = resolveEffectiveRange(settings, explicitRange);
      const date =
        typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())
          ? query.date.trim()
          : null;
      const projectId =
        typeof query.projectId === 'string' && query.projectId.trim()
          ? query.projectId.trim()
          : null;
      const q = typeof query.query === 'string' ? query.query : '';

      const exported = await exportInsights({
        ...coreOpts,
        format: fmtRes.value,
        range: effectiveRange,
        date,
        projectId,
        query: q,
        settings,
      });

      return {
        status: 200,
        raw: true,
        contentType: exported.mimeType,
        headers: {
          'Content-Disposition': `attachment; filename="${sanitizeFilename(exported.filename)}"`,
        },
        body: exported.content,
      };
    },

    async insights(query = {}) {
      const hasExplicitRange =
        query.range !== undefined && query.range !== null && String(query.range).trim() !== '';
      let explicitRange;
      if (hasExplicitRange) {
        const rangeRes = parseRange(query.range);
        if (!rangeRes.ok) {
          return { status: 400, body: { error: rangeRes.error } };
        }
        explicitRange = rangeRes.value;
      }

      const rawDate = typeof query.date === 'string' ? query.date.trim() : '';
      if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        return {
          status: 400,
          body: { error: `Invalid date "${rawDate}". Expected YYYY-MM-DD.` },
        };
      }

      const projectId =
        typeof query.projectId === 'string' && query.projectId.trim()
          ? query.projectId.trim()
          : null;
      const q = typeof query.query === 'string' ? query.query : '';
      const sortBy =
        typeof query.sortBy === 'string' &&
        ['recent', 'cost', 'tokens', 'context'].includes(query.sortBy)
          ? query.sortBy
          : 'recent';

      const settings = await loadSettings(coreOpts);
      const effectiveRange = resolveEffectiveRange(settings, explicitRange);
      const data = await getGlobalInsights({
        ...coreOpts,
        range: effectiveRange,
        date: rawDate || null,
        projectId,
        query: q,
        sortBy,
        settings,
      });
      const pricingTable = formatPricingForUi(getEffectivePricingTable(settings));
      const defaultPricing = getDefaultPricingForUi();

      return {
        status: 200,
        body: {
          ...data,
          settings,
          pricingTable,
          defaultPricing,
        },
      };
    },
  };
}

function toSdkResponse(ResponseCtor, result) {
  const headers = {
    ...SECURITY_HEADERS,
    ...(result.headers || {}),
  };
  if (result.raw) {
    return new ResponseCtor(result.body, {
      status: result.status,
      contentType: result.contentType,
      headers,
    });
  }
  return new ResponseCtor(JSON.stringify(result.body), {
    status: result.status,
    contentType: 'application/json; charset=utf-8',
    headers,
  });
}

function sendHandlerResult(res, result) {
  if (result.raw) {
    sendNodeRaw(res, result.status, result.body, result.contentType, result.headers);
  } else {
    sendNodeJson(res, result.status, result.body, result.headers);
  }
}

export async function startSidecarSdkApp(options = {}) {
  const { SidecarApp, Response } = await loadSidecarSdk();
  const app = new SidecarApp();
  const publicDir = resolvePublicDir(options.publicDir);
  const handlers = createSidecarHandlers({
    ...options,
    mode: 'sidecar',
    getConfigConversationId: () => app.config?.conversationId || '',
  });

  // Main UI HTML entrypoint
  app.page('/', () => {
    const indexPath = join(publicDir, 'index.html');
    if (!existsSync(indexPath)) {
      return new Response(
        '<!doctype html><html><body><p>Sidecar UI not built yet. Run pnpm build:ui.</p></body></html>',
        { status: 503, contentType: 'text/html; charset=utf-8', headers: SECURITY_HEADERS }
      );
    }
    return readFileSync(indexPath, 'utf-8');
  });

  // Always register classic flat sidecar assets (/app.js and /styles.css) as UTF-8 strings,
  // matching Antigravity's built-in sidecars (e.g. swarm_board) for plugin:/SafeContentFrame compatibility.
  const coreStaticAssets = [
    ['/app.js', 'app.js', 'application/javascript'],
    ['/styles.css', 'styles.css', 'text/css'],
  ];
  const registeredStatic = new Set(['/index.html', '/preload.js']);

  for (const [routePath, fileName, contentType] of coreStaticAssets) {
    registeredStatic.add(routePath);
    app.api(
      routePath,
      () => {
        const absPath = join(publicDir, fileName);
        if (!existsSync(absPath)) {
          return new Response('Not found', {
            status: 404,
            contentType: 'text/plain',
            headers: SECURITY_HEADERS,
          });
        }
        return new Response(readFileSync(absPath, 'utf-8'), {
          contentType,
          headers: SECURITY_HEADERS,
        });
      },
      'GET'
    );
  }

  // Register any additional static assets under publicDir, serving text assets as UTF-8 strings
  const staticMap = collectStaticFiles(publicDir);
  for (const [routePath, info] of staticMap.entries()) {
    if (registeredStatic.has(routePath)) continue;
    registeredStatic.add(routePath);
    app.api(
      routePath,
      () => {
        const body = isTextAsset(info.absPath)
          ? readFileSync(info.absPath, 'utf-8')
          : readFileSync(info.absPath);
        return new Response(body, {
          contentType: info.contentType,
          headers: SECURITY_HEADERS,
        });
      },
      'GET'
    );
  }

  const wrap = (fn) => async (data) => {
    try {
      const result = await fn(data || {});
      return toSdkResponse(Response, result);
    } catch (err) {
      const status = err?.code === 'EINVALID_ID' ? 400 : 500;
      return toSdkResponse(Response, {
        status,
        body: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  };

  app.api('/api/health', wrap(() => handlers.health()), 'GET');
  app.api('/api/session', wrap((q) => handlers.session(q)), 'GET');
  app.api('/api/step', wrap((q) => handlers.step(q)), 'GET');
  app.api('/api/settings', wrap(() => handlers.getSettings()), 'GET');
  app.api('/api/settings', wrap((body) => handlers.postSettings(body)), 'POST');
  app.api('/api/export', wrap((q) => handlers.exportData(q)), 'GET');
  app.api('/api/insights', wrap((q) => handlers.insights(q)), 'GET');
  app.api('/favicon.ico', () => new Response('', { status: 204, headers: SECURITY_HEADERS }), 'GET');

  app.run();
  return app;
}

export async function startStandaloneServer(options = {}) {
  const publicDir = resolvePublicDir(options.publicDir);
  const insightsHtmlPath = resolveInsightsHtmlPath(options.insightsHtmlPath);
  const handlers = createSidecarHandlers({
    ...options,
    mode: 'standalone',
  });

  const port =
    options.port !== undefined
      ? Number(options.port)
      : process.env.AGY_METER_PORT !== undefined
        ? Number(process.env.AGY_METER_PORT)
        : 18923;

  const server = createServer(async (req, res) => {
    try {
      if (!isLoopbackHost(req.headers.host)) {
        sendNodeJson(res, 403, { error: 'Forbidden host' });
        return;
      }

      const method = (req.method || 'GET').toUpperCase();
      const url = new URL(req.url || '/', `http://${req.headers.host}`);
      const pathname = url.pathname;
      const query = Object.fromEntries(url.searchParams.entries());

      if (pathname === '/api/health' && method === 'GET') {
        sendHandlerResult(res, await handlers.health());
        return;
      }
      if (pathname === '/api/session' && method === 'GET') {
        sendHandlerResult(res, await handlers.session(query));
        return;
      }
      if (pathname === '/api/step' && method === 'GET') {
        sendHandlerResult(res, await handlers.step(query));
        return;
      }
      if (pathname === '/api/settings' && method === 'GET') {
        sendHandlerResult(res, await handlers.getSettings());
        return;
      }
      if (pathname === '/api/settings' && method === 'POST') {
        const body = await readJsonBody(req);
        sendHandlerResult(res, await handlers.postSettings(body));
        return;
      }
      if (pathname === '/api/export' && method === 'GET') {
        sendHandlerResult(res, await handlers.exportData(query));
        return;
      }
      if (pathname === '/api/insights' && method === 'GET') {
        sendHandlerResult(res, await handlers.insights(query));
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendNodeJson(res, method === 'GET' || method === 'POST' ? 404 : 405, {
          error: 'API route not found',
        });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        sendNodeJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      if (pathname === '/favicon.ico') {
        res.writeHead(204, SECURITY_HEADERS);
        res.end();
        return;
      }

      if (pathname === '/preload.js') {
        const latest = await getLatestConversationId(handlers.coreOpts).catch(() => '');
        sendNodeRaw(
          res,
          200,
          renderStandalonePreloadJs(latest || ''),
          'application/javascript; charset=utf-8'
        );
        return;
      }

      if (pathname === '/insights.html' && insightsHtmlPath && existsSync(insightsHtmlPath)) {
        sendNodeRaw(res, 200, readFileSync(insightsHtmlPath), 'text/html; charset=utf-8');
        return;
      }

      const staticFile = resolveSafeStaticFile(publicDir, pathname);
      if (staticFile) {
        sendNodeRaw(res, 200, staticFile.body, staticFile.contentType);
        return;
      }

      if (pathname === '/') {
        sendNodeRaw(
          res,
          503,
          '<!doctype html><html><body><p>Sidecar UI not built yet. Run pnpm build:ui.</p></body></html>',
          'text/html; charset=utf-8'
        );
        return;
      }

      sendNodeJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const status =
        err?.statusCode || (err?.code === 'EINVALID_ID' ? 400 : 500);
      sendNodeJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise((resClose, rejClose) =>
        server.close((err) => (err ? rejClose(err) : resClose()))
      ),
  };
}

function canonicalPath(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const selfPath = canonicalPath(fileURLToPath(import.meta.url));
  const entryPath = canonicalPath(process.argv[1]);
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath;
}

if (isDirectRun()) {
  if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
    startSidecarSdkApp().catch((err) => {
      console.error('[agy-context-meter:sidecar] Failed to start SidecarApp:', err);
      process.exit(1);
    });
  } else {
    startStandaloneServer()
      .then(({ url }) => {
        console.log(`[agy-context-meter:sidecar] Standalone server listening on ${url}`);
      })
      .catch((err) => {
        console.error('[agy-context-meter:sidecar] Failed to start standalone server:', err);
        process.exit(1);
      });
  }
}
