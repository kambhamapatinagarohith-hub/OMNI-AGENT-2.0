/**
 * Per-user localStorage fallback storage for OMNI AGENT 2.0 theme preferences.
 * Strictly isolated by userScope so one user's preference never affects another.
 * Also maintains a non-personal boot hint ('light' | 'dark') read synchronously
 * by index.html before first paint to eliminate visual flashing.
 */

import {
  sanitizeThemePreference,
  type ResolvedTheme,
  type UserThemePreference,
} from './themeEngine';

const SCOPED_THEME_PREFIX = 'omniagent_theme_pref_v1';
export const THEME_BOOT_HINT_KEY = 'omniagent_theme_boot_v1';

function buildScopedKey(userScope: string): string {
  const clean = userScope.trim().toLowerCase().replace(/[^a-z0-9._@-]/g, '_');
  return `${SCOPED_THEME_PREFIX}__${clean}`;
}

export function loadScopedThemePreference(userScope?: string): UserThemePreference | null {
  if (!userScope || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(buildScopedKey(userScope));
    if (!raw) return null;
    return sanitizeThemePreference(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveScopedThemePreference(
  userScope: string | undefined,
  pref: UserThemePreference
): void {
  if (!userScope || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(buildScopedKey(userScope), JSON.stringify(pref));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function clearScopedThemeStorage(userScope?: string): void {
  if (!userScope || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(buildScopedKey(userScope));
  } catch {
    // Ignore
  }
}

export function writeThemeBootHint(theme: ResolvedTheme | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (theme === 'dark' || theme === 'light') {
      window.localStorage.setItem(THEME_BOOT_HINT_KEY, theme);
    } else {
      window.localStorage.removeItem(THEME_BOOT_HINT_KEY);
    }
  } catch {
    // Ignore
  }
}

export function applyResolvedThemeToDocument(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}
