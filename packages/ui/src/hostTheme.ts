export type HostTheme = 'dark' | 'light';

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp < 1) [r1, g1, b1] = [c, x, 0];
  else if (hp < 2) [r1, g1, b1] = [x, c, 0];
  else if (hp < 3) [r1, g1, b1] = [0, c, x];
  else if (hp < 4) [r1, g1, b1] = [0, x, c];
  else if (hp < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = l - c / 2;
  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

export function parseCssColorToRgb(raw: string): [number, number, number] | null {
  const color = raw.trim().toLowerCase();
  if (!color) return null;

  // Hex: #rgb, #rgba, #rrggbb, #rrggbbaa
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    }
    return null;
  }

  // rgb() / rgba() — supports both comma and space-separated syntax
  const rgbMatch = color.match(/^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)/);
  if (rgbMatch) {
    const to255 = (token: string) =>
      token.endsWith('%') ? Math.round((parseFloat(token) / 100) * 255) : Math.round(parseFloat(token));
    const r = to255(rgbMatch[1]);
    const g = to255(rgbMatch[2]);
    const b = to255(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [
        Math.max(0, Math.min(255, r)),
        Math.max(0, Math.min(255, g)),
        Math.max(0, Math.min(255, b)),
      ];
    }
  }

  // hsl() / hsla()
  const hslMatch = color.match(/^hsla?\(\s*([0-9.]+)(?:deg)?\s*[,\s]\s*([0-9.]+)%\s*[,\s]\s*([0-9.]+)%/);
  if (hslMatch) {
    const h = parseFloat(hslMatch[1]);
    const s = Math.max(0, Math.min(100, parseFloat(hslMatch[2]))) / 100;
    const l = Math.max(0, Math.min(100, parseFloat(hslMatch[3]))) / 100;
    if (Number.isFinite(h) && Number.isFinite(s) && Number.isFinite(l)) {
      return hslToRgb(h, s, l);
    }
  }

  if (color === 'black') return [0, 0, 0];
  if (color === 'white') return [255, 255, 255];
  return null;
}

export function computeLuminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function detectThemeFromColor(color: string): HostTheme | null {
  const rgb = parseCssColorToRgb(color);
  if (!rgb) return null;
  return computeLuminance(rgb[0], rgb[1], rgb[2]) < 0.5 ? 'dark' : 'light';
}

export function syncThemeFromRootCssVar(): HostTheme | null {
  if (typeof document === 'undefined') return null;
  const root = document.documentElement;
  const inlineBg = root.style.getPropertyValue('--background').trim();
  const bg = inlineBg || getComputedStyle(root).getPropertyValue('--background').trim();
  if (!bg) return null;
  const theme = detectThemeFromColor(bg);
  if (theme) {
    root.dataset.theme = theme;
  }
  return theme;
}

export function installSidecarThemeSync(explicitUrlTheme?: HostTheme | null): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;

  if (explicitUrlTheme === 'dark' || explicitUrlTheme === 'light') {
    root.dataset.theme = explicitUrlTheme;
  } else {
    syncThemeFromRootCssVar();
  }

  const handleMessage = (event: MessageEvent) => {
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'theme-change') return;
    const vars = data.payload?.cssVariables;
    if (vars && typeof vars === 'object') {
      for (const [key, value] of Object.entries(vars)) {
        if (typeof key === 'string' && key.startsWith('--') && typeof value === 'string') {
          root.style.setProperty(key, value);
        }
      }
      const bg = (vars as Record<string, unknown>)['--background'];
      if (typeof bg === 'string') {
        const theme = detectThemeFromColor(bg);
        if (theme) {
          root.dataset.theme = theme;
          return;
        }
      }
    }
    syncThemeFromRootCssVar();
  };

  window.addEventListener('message', handleMessage);

  // Also react if preload.js mutates :root inline styles directly
  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      const inlineBg = root.style.getPropertyValue('--background').trim();
      if (inlineBg) {
        const theme = detectThemeFromColor(inlineBg);
        if (theme && root.dataset.theme !== theme) {
          root.dataset.theme = theme;
        }
      }
    });
    observer.observe(root, { attributes: true, attributeFilter: ['style'] });
  }

  return () => {
    window.removeEventListener('message', handleMessage);
    observer?.disconnect();
  };
}
