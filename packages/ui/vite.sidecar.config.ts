import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const SIDECAR_INDEX_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AGY Context &amp; Cost</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232563eb'/%3E%3Crect x='6' y='19' width='6' height='7' rx='1.5' fill='%2360a5fa'/%3E%3Crect x='13' y='13' width='6' height='13' rx='1.5' fill='%2334d399'/%3E%3Crect x='20' y='7' width='6' height='19' rx='1.5' fill='%23fbbf24'/%3E%3C/svg%3E" />
  <script src="/preload.js"></script>
  <link rel="stylesheet" href="/styles.css" />
  <script defer src="/app.js"></script>
</head>
<body>
  <div id="root">
    <div style="min-height:100vh;padding:18px 16px;font-family:var(--font-family,system-ui,-apple-system,sans-serif);background:var(--background,#f5f6f8);color:var(--muted-foreground,#6a737f);font-size:13px;">
      正在加载上下文与费用面板…
    </div>
  </div>
</body>
</html>
`;

function emitClassicSidecarHtml(): Plugin {
  return {
    name: 'emit-classic-sidecar-html',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'index.html',
        source: SIDECAR_INDEX_HTML,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), emitClassicSidecarHtml()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: resolve(__dirname, 'dist/sidecar'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    cssCodeSplit: false,
    assetsDir: '',
    rollupOptions: {
      input: resolve(__dirname, 'src/entries/sidecar.tsx'),
      output: {
        format: 'iife',
        name: 'AgyContextMeterSidecar',
        entryFileNames: 'app.js',
        inlineDynamicImports: true,
        assetFileNames: (assetInfo) => {
          const names = assetInfo.names ?? (assetInfo.name ? [assetInfo.name] : []);
          if (names.some((n) => n.endsWith('.css'))) {
            return 'styles.css';
          }
          return '[name][extname]';
        },
      },
    },
  },
});
