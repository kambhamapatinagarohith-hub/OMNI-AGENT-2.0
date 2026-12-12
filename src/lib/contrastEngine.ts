/**
 * Automatic Colour Adaptation & Visibility Optimization Engine (WCAG 2.1).
 *
 * Computes relative luminance and contrast ratios deterministically so text,
 * badges, muted labels, and primary controls stay clearly legible across
 * Light Mode, Dark Mode, and Automatic Solar Mode without altering visual identity.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ContrastAuditPair {
  name: string;
  foreground: string;
  background: string;
  ratio: number;
  minRequired: number;
  passesAA: boolean;
  passesAAA: boolean;
  adjustedForeground?: string;
}

export interface AdaptiveThemeTokens {
  theme: 'light' | 'dark';
  surfacePrimary: string;
  surfaceSecondary: string;
  surfaceElevated: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  accentBg: string;
  accentText: string;
  linkColor: string;
  focusRing: string;
  statusSuccessText: string;
  statusWarningText: string;
  statusDangerText: string;
}

const DARK_BASE_TOKENS: AdaptiveThemeTokens = {
  theme: 'dark',
  surfacePrimary: '#060b1b',
  surfaceSecondary: '#0b132b',
  surfaceElevated: '#111d3d',
  textPrimary: '#f1f5f9',
  textSecondary: '#cbd5e1',
  textMuted: '#94a3b8',
  borderSubtle: '#1f2f57',
  accentBg: '#2563eb',
  accentText: '#ffffff',
  linkColor: '#60a5fa',
  focusRing: '#818cf8',
  statusSuccessText: '#34d399',
  statusWarningText: '#fbbf24',
  statusDangerText: '#fda4af',
};

const LIGHT_BASE_TOKENS: AdaptiveThemeTokens = {
  theme: 'light',
  surfacePrimary: '#f4f6fc',
  surfaceSecondary: '#fbfcff',
  surfaceElevated: '#ffffff',
  textPrimary: '#141b3a',
  textSecondary: '#2b364f',
  textMuted: '#52607a',
  borderSubtle: '#d8e0f0',
  accentBg: '#2563eb',
  accentText: '#ffffff',
  linkColor: '#1d4ed8',
  focusRing: '#4f46e5',
  statusSuccessText: '#047857',
  statusWarningText: '#b45309',
  statusDangerText: '#be123c',
};

export function parseColorToRgb(input: string): RgbColor | null {
  const s = String(input ?? '').trim();
  if (!s) return null;

  // #RGB or #RRGGBB
  const hexMatch = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(s);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
      };
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  // rgb(r, g, b) or rgba(r, g, b, a)
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(s);
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
    const g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
    const b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
    return { r, g, b };
  }

  return null;
}

export function rgbToHex(rgb: RgbColor): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(rgb.r), clamp(rgb.g), clamp(rgb.b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * WCAG 2.1 relative luminance (0 = pure black, 1 = pure white).
 */
export function getRelativeLuminance(color: string | RgbColor): number {
  const rgb = typeof color === 'string' ? parseColorToRgb(color) : color;
  if (!rgb) return 0;

  const linearize = (channel: number): number => {
    const srgb = Math.max(0, Math.min(255, channel)) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };

  return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b);
}

/**
 * WCAG 2.1 contrast ratio between 1.0 and 21.0.
 */
export function getContrastRatio(foreground: string, background: string): number {
  const l1 = getRelativeLuminance(foreground);
  const l2 = getRelativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  return Math.round(ratio * 100) / 100;
}

export function isLightBackground(background: string): boolean {
  return getRelativeLuminance(background) > 0.179;
}

/**
 * Picks the highest-contrast readable foreground color from candidates for any background.
 */
export function pickReadableForeground(
  background: string,
  candidates: string[] = ['#0f172a', '#ffffff']
): string {
  if (candidates.length === 0) {
    return isLightBackground(background) ? '#0f172a' : '#ffffff';
  }
  let best = candidates[0];
  let bestRatio = getContrastRatio(best, background);
  for (let i = 1; i < candidates.length; i += 1) {
    const ratio = getContrastRatio(candidates[i], background);
    if (ratio > bestRatio) {
      best = candidates[i];
      bestRatio = ratio;
    }
  }
  return best;
}

/**
 * Progressively shifts a foreground color toward white (on dark backgrounds) or
 * near-black (on light backgrounds) until it satisfies `minRatio`.
 */
export function adjustColorForContrast(
  foreground: string,
  background: string,
  minRatio = 4.5
): string {
  if (getContrastRatio(foreground, background) >= minRatio) {
    return foreground;
  }
  const fg = parseColorToRgb(foreground);
  if (!fg) {
    return pickReadableForeground(background);
  }
  const target: RgbColor = isLightBackground(background)
    ? { r: 15, g: 23, b: 42 } // slate-900
    : { r: 248, g: 250, b: 252 }; // slate-50

  for (let step = 1; step <= 20; step += 1) {
    const t = step / 20;
    const candidate = rgbToHex({
      r: fg.r + (target.r - fg.r) * t,
      g: fg.g + (target.g - fg.g) * t,
      b: fg.b + (target.b - fg.b) * t,
    });
    if (getContrastRatio(candidate, background) >= minRatio) {
      return candidate;
    }
  }

  return pickReadableForeground(background, ['#020617', '#ffffff']);
}

/**
 * Returns WCAG-validated adaptive contrast tokens for the active theme.
 */
export function getValidatedThemeTokens(theme: 'light' | 'dark'): AdaptiveThemeTokens {
  const base = theme === 'light' ? { ...LIGHT_BASE_TOKENS } : { ...DARK_BASE_TOKENS };
  return {
    ...base,
    textPrimary: adjustColorForContrast(base.textPrimary, base.surfacePrimary, 7.0),
    textSecondary: adjustColorForContrast(base.textSecondary, base.surfacePrimary, 4.5),
    textMuted: adjustColorForContrast(base.textMuted, base.surfaceSecondary, 4.5),
    accentText: adjustColorForContrast(base.accentText, base.accentBg, 4.5),
    linkColor: adjustColorForContrast(base.linkColor, base.surfacePrimary, 4.5),
    statusSuccessText: adjustColorForContrast(base.statusSuccessText, base.surfacePrimary, 4.5),
    statusWarningText: adjustColorForContrast(base.statusWarningText, base.surfacePrimary, 4.5),
    statusDangerText: adjustColorForContrast(base.statusDangerText, base.surfacePrimary, 4.5),
  };
}

/**
 * Audits all foreground/background pairs for a theme against WCAG 2.1 AA (4.5:1 text / 3:1 UI).
 */
export function auditThemePalette(theme: 'light' | 'dark'): {
  theme: 'light' | 'dark';
  passedAll: boolean;
  pairs: ContrastAuditPair[];
} {
  const t = getValidatedThemeTokens(theme);
  const rawPairs: Array<{ name: string; fg: string; bg: string; min: number }> = [
    { name: 'Primary text on primary surface', fg: t.textPrimary, bg: t.surfacePrimary, min: 4.5 },
    { name: 'Primary text on elevated surface', fg: t.textPrimary, bg: t.surfaceElevated, min: 4.5 },
    { name: 'Secondary text on primary surface', fg: t.textSecondary, bg: t.surfacePrimary, min: 4.5 },
    { name: 'Muted text on secondary surface', fg: t.textMuted, bg: t.surfaceSecondary, min: 4.5 },
    { name: 'Accent button text on accent bg', fg: t.accentText, bg: t.accentBg, min: 4.5 },
    { name: 'Link color on primary surface', fg: t.linkColor, bg: t.surfacePrimary, min: 4.5 },
    { name: 'Success text on primary surface', fg: t.statusSuccessText, bg: t.surfacePrimary, min: 4.5 },
    { name: 'Warning text on primary surface', fg: t.statusWarningText, bg: t.surfacePrimary, min: 4.5 },
    { name: 'Danger text on primary surface', fg: t.statusDangerText, bg: t.surfacePrimary, min: 4.5 },
  ];

  const pairs: ContrastAuditPair[] = rawPairs.map((p) => {
    const ratio = getContrastRatio(p.fg, p.bg);
    const passesAA = ratio >= p.min;
    return {
      name: p.name,
      foreground: p.fg,
      background: p.bg,
      ratio,
      minRequired: p.min,
      passesAA,
      passesAAA: ratio >= 7.0,
      ...(passesAA ? {} : { adjustedForeground: adjustColorForContrast(p.fg, p.bg, p.min) }),
    };
  });

  return {
    theme,
    passedAll: pairs.every((p) => p.passesAA),
    pairs,
  };
}

/**
 * Applies validated adaptive contrast CSS custom properties to the document root
 * whenever the user switches Light Mode, Dark Mode, or Automatic Solar Mode.
 * Safe no-op in SSR/Node unit tests.
 */
export function applyAdaptiveContrastTokens(theme: 'light' | 'dark'): AdaptiveThemeTokens {
  const tokens = getValidatedThemeTokens(theme);
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.style.setProperty('--omni-surface-primary', tokens.surfacePrimary);
    root.style.setProperty('--omni-surface-secondary', tokens.surfaceSecondary);
    root.style.setProperty('--omni-surface-elevated', tokens.surfaceElevated);
    root.style.setProperty('--omni-text-primary', tokens.textPrimary);
    root.style.setProperty('--omni-text-secondary', tokens.textSecondary);
    root.style.setProperty('--omni-text-muted', tokens.textMuted);
    root.style.setProperty('--omni-border-subtle', tokens.borderSubtle);
    root.style.setProperty('--omni-accent-bg', tokens.accentBg);
    root.style.setProperty('--omni-accent-text', tokens.accentText);
    root.style.setProperty('--omni-link-color', tokens.linkColor);
    root.style.setProperty('--omni-focus-ring', tokens.focusRing);
    root.style.setProperty('--omni-status-success', tokens.statusSuccessText);
    root.style.setProperty('--omni-status-warning', tokens.statusWarningText);
    root.style.setProperty('--omni-status-danger', tokens.statusDangerText);
    root.dataset.contrastValidated = 'wcag-aa';
  }
  return tokens;
}
