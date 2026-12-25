import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

const ALLOWED_PLUGIN_FIELDS = new Set([
  'name',
  'displayName',
  'description',
  'version',
  'logo',
  'suggestedPrompts',
]);

function parseArgs(argv) {
  let targetDir =
    process.env.AGY_METER_DEPLOY_DIR ||
    join(homedir(), '.gemini', 'config', 'plugins', 'agy-context-meter');
  let skipBuild = false;

  for (const arg of argv) {
    if (arg === '--skip-build') {
      skipBuild = true;
    } else if (arg.startsWith('--target=')) {
      targetDir = resolve(arg.slice('--target='.length));
    }
  }
  return { targetDir, skipBuild };
}

function ensureBuiltUi(skipBuild) {
  const sidecarIndex = join(REPO_ROOT, 'packages', 'ui', 'dist', 'sidecar', 'index.html');
  const insightsHtml = join(REPO_ROOT, 'packages', 'ui', 'dist', 'mcpapp', 'insights.html');

  if (!skipBuild || !existsSync(sidecarIndex) || !existsSync(insightsHtml)) {
    const result =
      process.platform === 'win32'
        ? spawnSync(
            process.env.ComSpec || 'cmd.exe',
            ['/d', '/s', '/c', 'pnpm --filter @agy-context-meter/ui build'],
            { cwd: REPO_ROOT, stdio: 'inherit' }
          )
        : spawnSync('pnpm', ['--filter', '@agy-context-meter/ui', 'build'], {
            cwd: REPO_ROOT,
            stdio: 'inherit',
          });
    if (result.status !== 0) {
      throw new Error(`UI build failed with exit code ${result.status}`);
    }
  }

  if (!existsSync(sidecarIndex)) {
    throw new Error(`Missing built sidecar UI: ${sidecarIndex}`);
  }
  if (!existsSync(insightsHtml)) {
    throw new Error(`Missing built MCP App UI: ${insightsHtml}`);
  }
  return { sidecarDist: dirname(sidecarIndex), insightsHtml };
}

function validatePluginManifest(manifestPath) {
  const raw = readFileSync(manifestPath, 'utf-8');
  const parsed = JSON.parse(raw);
  const unknownKeys = Object.keys(parsed).filter((k) => !ALLOWED_PLUGIN_FIELDS.has(k));
  if (unknownKeys.length > 0) {
    throw new Error(
      `plugin.json contains disallowed top-level fields: ${unknownKeys.join(', ')}`
    );
  }
  if (!parsed.name || !parsed.description) {
    throw new Error('plugin.json must include name and description');
  }
  return parsed;
}

function validateSidecarDist(sidecarDistDir) {
  const indexPath = join(sidecarDistDir, 'index.html');
  const appJsPath = join(sidecarDistDir, 'app.js');
  const stylesCssPath = join(sidecarDistDir, 'styles.css');

  for (const p of [indexPath, appJsPath, stylesCssPath]) {
    if (!existsSync(p) || statSync(p).size === 0) {
      throw new Error(`Missing or empty flat classic sidecar asset: ${p}`);
    }
  }

  const html = readFileSync(indexPath, 'utf-8');
  if (/\btype\s*=\s*["']module["']/i.test(html)) {
    throw new Error(`Sidecar index.html must not contain type="module": ${indexPath}`);
  }
  if (/\bcrossorigin\b/i.test(html)) {
    throw new Error(`Sidecar index.html must not contain crossorigin: ${indexPath}`);
  }
  if (/\.\/assets\//i.test(html)) {
    throw new Error(`Sidecar index.html must not reference ./assets/: ${indexPath}`);
  }
}

function validateStrictCspHtml(htmlPath) {
  const size = statSync(htmlPath).size;
  if (size === 0) {
    throw new Error(`MCP App HTML is empty: ${htmlPath}`);
  }
  if (size >= 10 * 1024 * 1024) {
    throw new Error(`MCP App HTML exceeds 10 MiB limit (${size} bytes): ${htmlPath}`);
  }
  const content = readFileSync(htmlPath, 'utf-8');
  const externalScript = /<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//i;
  const externalLink = /<link\b[^>]*\bhref\s*=\s*["']https?:\/\//i;
  const externalImport = /@import\s+(?:url\(\s*)?["']https?:\/\//i;
  if (externalScript.test(content) || externalLink.test(content) || externalImport.test(content)) {
    throw new Error(`Strict CSP violation: external http(s) asset found in ${htmlPath}`);
  }
  return size;
}

function safeCleanChildren(dir, keepNames = new Set()) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (keepNames.has(entry.name)) continue;
    const target = join(dir, entry.name);
    try {
      rmSync(target, { recursive: true, force: true });
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
        continue;
      }
      throw err;
    }
  }
}

function copyCore(targetCoreDir) {
  mkdirSync(targetCoreDir, { recursive: true });
  const srcDir = join(REPO_ROOT, 'packages', 'core', 'src');
  const expected = new Set([...readdirSync(srcDir), 'package.json']);
  safeCleanChildren(targetCoreDir, expected);
  cpSync(srcDir, targetCoreDir, { recursive: true, force: true });
  writeFileSync(
    join(targetCoreDir, 'package.json'),
    JSON.stringify({ name: '@agy-context-meter/core', type: 'module', private: true }, null, 2) +
      '\n',
    'utf-8'
  );
}

function rewriteCoreImports(source, replacementSpecifier) {
  return source
    .replace(/from\s+['"]@agy-context-meter\/core['"]/g, `from '${replacementSpecifier}'`)
    .replace(/import\(\s*['"]@agy-context-meter\/core['"]\s*\)/g, `import('${replacementSpecifier}')`);
}

function copySidecar(targetSidecarDir, sidecarDistDir) {
  mkdirSync(targetSidecarDir, { recursive: true });

  const sidecarPkgDir = join(REPO_ROOT, 'packages', 'sidecar');
  const sidecarSrcDir = join(sidecarPkgDir, 'src');
  const srcEntries = readdirSync(sidecarSrcDir, { withFileTypes: true });
  const expected = new Set([
    'sidecar.json',
    'package.json',
    'public',
    ...srcEntries.map((e) => e.name),
  ]);
  safeCleanChildren(targetSidecarDir, expected);

  cpSync(join(sidecarPkgDir, 'sidecar.json'), join(targetSidecarDir, 'sidecar.json'), {
    force: true,
  });

  for (const entry of srcEntries) {
    const srcPath = join(sidecarSrcDir, entry.name);
    const destPath = join(targetSidecarDir, entry.name);
    if (entry.isDirectory()) {
      cpSync(srcPath, destPath, { recursive: true, force: true });
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      const code = readFileSync(srcPath, 'utf-8');
      writeFileSync(destPath, rewriteCoreImports(code, '../../core/index.js'), 'utf-8');
    } else {
      cpSync(srcPath, destPath, { force: true });
    }
  }

  writeFileSync(
    join(targetSidecarDir, 'package.json'),
    JSON.stringify({ name: '@agy-context-meter/sidecar', type: 'module', private: true }, null, 2) +
      '\n',
    'utf-8'
  );

  const publicDir = join(targetSidecarDir, 'public');
  mkdirSync(publicDir, { recursive: true });
  // Explicitly wipe stale assets/ subdirectory and any legacy files before copying flat classic files
  rmSync(join(publicDir, 'assets'), { recursive: true, force: true });
  safeCleanChildren(publicDir);
  cpSync(sidecarDistDir, publicDir, { recursive: true, force: true });
}

async function bundleMcpServer(targetMcpDir, insightsHtmlPath) {
  mkdirSync(targetMcpDir, { recursive: true });
  safeCleanChildren(targetMcpDir, new Set(['index.js', 'insights.html', 'package.json']));

  const esbuildEntry = join(
    REPO_ROOT,
    'packages',
    'mcp-server',
    'node_modules',
    'esbuild',
    'lib',
    'main.js'
  );
  if (!existsSync(esbuildEntry)) {
    throw new Error(`esbuild not found at ${esbuildEntry}; run pnpm install first`);
  }
  const esbuild = await import(pathToFileURL(esbuildEntry).href);

  const externalCorePlugin = {
    name: 'external-deployed-core',
    setup(build) {
      build.onResolve({ filter: /^@agy-context-meter\/core$/ }, () => ({
        path: '../core/index.js',
        external: true,
      }));
    },
  };

  await esbuild.build({
    entryPoints: [join(REPO_ROOT, 'packages', 'mcp-server', 'src', 'index.js')],
    outfile: join(targetMcpDir, 'index.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    sourcemap: false,
    minify: false,
    logLevel: 'warning',
    plugins: [externalCorePlugin],
    banner: {
      js: `import { createRequire as __bundleCreateRequire } from 'node:module'; const require = __bundleCreateRequire(import.meta.url);`,
    },
  });

  writeFileSync(
    join(targetMcpDir, 'package.json'),
    JSON.stringify(
      { name: '@agy-context-meter/mcp-server', type: 'module', private: true },
      null,
      2
    ) + '\n',
    'utf-8'
  );

  cpSync(insightsHtmlPath, join(targetMcpDir, 'insights.html'));
}

function listTree(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    const abs = join(dir, entry.name);
    const rel = relative(root, abs).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      listTree(abs, root, out);
    } else {
      out.push({ path: rel, bytes: statSync(abs).size });
    }
  }
  return out;
}

async function main() {
  const { targetDir, skipBuild } = parseArgs(process.argv.slice(2));
  const pluginSrcDir = join(REPO_ROOT, 'plugin');

  validatePluginManifest(join(pluginSrcDir, 'plugin.json'));
  const { sidecarDist, insightsHtml } = ensureBuiltUi(skipBuild);
  validateSidecarDist(sidecarDist);
  const htmlSize = validateStrictCspHtml(insightsHtml);

  mkdirSync(targetDir, { recursive: true });

  // Copy top-level plugin files and assets
  for (const file of ['plugin.json', 'mcp_config.json', 'README.md']) {
    cpSync(join(pluginSrcDir, file), join(targetDir, file));
  }
  const targetAssetsDir = join(targetDir, 'assets');
  mkdirSync(targetAssetsDir, { recursive: true });
  safeCleanChildren(targetAssetsDir, new Set(['logo.svg']));
  cpSync(join(pluginSrcDir, 'assets'), targetAssetsDir, { recursive: true, force: true });

  // Assemble core, sidecar, and bundled mcp-server
  copyCore(join(targetDir, 'core'));
  copySidecar(join(targetDir, 'sidecars', 'panel'), sidecarDist);
  await bundleMcpServer(join(targetDir, 'mcp-server'), insightsHtml);

  const files = listTree(targetDir);
  console.log(`Deployed agy-context-meter plugin to: ${targetDir}`);
  console.log(`MCP App single-file HTML size: ${(htmlSize / 1024).toFixed(1)} KiB`);
  console.log(`Total files deployed: ${files.length}`);
  for (const f of files) {
    console.log(`  - ${f.path} (${f.bytes} bytes)`);
  }
}

main().catch((err) => {
  console.error('[deploy-plugin] Failed:', err);
  process.exit(1);
});
