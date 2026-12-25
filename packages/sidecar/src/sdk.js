import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export async function loadSidecarSdk() {
  try {
    return await import('sidecar_sdk');
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    // Windows Antigravity builds may supply sidecar_sdk via NODE_PATH while
    // Node's ESM resolver ignores NODE_PATH. Resolve through CJS and load as ESM.
    const require = createRequire(import.meta.url);
    const resolved = require.resolve('sidecar_sdk');
    return await import(pathToFileURL(resolved).href);
  }
}
