/**
 * Generates a lightweight /preload.js stub for standalone 127.0.0.1 preview mode.
 * In real Antigravity sidecar mode (ANTIGRAVITY_SIDECAR_WEB_PORT set), Antigravity's
 * sidecar_sdk serves the authentic /preload.js with host theme variables and RPC hooks.
 */
export function renderStandalonePreloadJs(defaultConversationId = '') {
  const serializedDefault = JSON.stringify(String(defaultConversationId || ''));
  return `(function () {
  var params = new URLSearchParams(window.location.search || '');
  var themeParam = (params.get('theme') || '').toLowerCase();
  var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var theme = themeParam === 'dark' || themeParam === 'light' ? themeParam : (prefersDark ? 'dark' : 'light');

  var LIGHT_VARS = {
    '--color-background-primary': '#f5f6f8',
    '--color-background-secondary': '#ffffff',
    '--color-background-tertiary': '#eef0f4',
    '--color-background-inverse': '#18181b',
    '--color-background-disabled': '#f1f5f9',
    '--color-background-info': '#eff6ff',
    '--color-background-danger': '#fef2f2',
    '--color-background-success': '#ecfdf5',
    '--color-background-warning': '#fffbeb',
    '--color-text-primary': '#18181b',
    '--color-text-secondary': '#52525b',
    '--color-text-tertiary': '#71717a',
    '--color-text-inverse': '#fafafa',
    '--color-text-disabled': '#a1a1aa',
    '--color-text-info': '#1d4ed8',
    '--color-text-danger': '#b91c1c',
    '--color-text-success': '#047857',
    '--color-text-warning': '#b45309',
    '--color-border-primary': '#e4e4e7',
    '--color-border-secondary': '#d4d4d8',
    '--color-border-inverse': '#27272a',
    '--color-border-info': '#93c5fd',
    '--color-border-danger': '#fca5a5',
    '--color-border-success': '#6ee7b7',
    '--color-border-warning': '#fcd34d',
    '--color-ring-primary': '#2563eb',
    '--color-ring-info': '#3b82f6',
    '--color-ring-danger': '#ef4444',
    '--color-ring-success': '#10b981',
    '--color-ring-warning': '#f59e0b',
    '--font-sans': 'system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif'
  };

  var DARK_VARS = {
    '--color-background-primary': '#111318',
    '--color-background-secondary': '#181b22',
    '--color-background-tertiary': '#222631',
    '--color-background-inverse': '#f4f4f5',
    '--color-background-disabled': '#1f232c',
    '--color-background-info': '#172554',
    '--color-background-danger': '#450a0a',
    '--color-background-success': '#064e3b',
    '--color-background-warning': '#451a03',
    '--color-text-primary': '#f4f4f5',
    '--color-text-secondary': '#a1a1aa',
    '--color-text-tertiary': '#71717a',
    '--color-text-inverse': '#18181b',
    '--color-text-disabled': '#52525b',
    '--color-text-info': '#93c5fd',
    '--color-text-danger': '#fca5a5',
    '--color-text-success': '#6ee7b7',
    '--color-text-warning': '#fcd34d',
    '--color-border-primary': '#272b36',
    '--color-border-secondary': '#343a47',
    '--color-border-inverse': '#e4e4e7',
    '--color-border-info': '#1d4ed8',
    '--color-border-danger': '#991b1b',
    '--color-border-success': '#065f46',
    '--color-border-warning': '#92400e',
    '--color-ring-primary': '#38bdf8',
    '--color-ring-info': '#60a5fa',
    '--color-ring-danger': '#f87171',
    '--color-ring-success': '#34d399',
    '--color-ring-warning': '#fbbf24',
    '--font-sans': 'system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif'
  };

  var vars = theme === 'dark' ? DARK_VARS : LIGHT_VARS;
  var root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  Object.keys(vars).forEach(function (k) {
    root.style.setProperty(k, vars[k]);
  });

  var convId = params.get('conversationId') || ${serializedDefault};
  window.__ANTIGRAVITY_SIDECAR_SEARCH__ = window.location.search || '';
  window.sidecar = {
    conversationId: convId,
    fetch: function (input, init) {
      return window.fetch(input, init);
    },
    ui: {
      toggleConversation: function (targetId) {
        if (!targetId) return;
        var next = new URL(window.location.href);
        next.searchParams.set('conversationId', String(targetId));
        window.history.replaceState({}, '', next.toString());
        window.sidecar.conversationId = String(targetId);
        window.dispatchEvent(new CustomEvent('agy-meter:conversation-changed', { detail: { conversationId: String(targetId) } }));
      }
    }
  };
})();
`;
}
