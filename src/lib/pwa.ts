export type OmniShortcutView = 'chat' | 'astro' | 'audio' | 'scenes3d' | 'documents' | 'images';

export const PWA_SHORTCUT_VIEWS: ReadonlySet<OmniShortcutView> = new Set([
  'chat',
  'astro',
  'audio',
  'scenes3d',
  'documents',
  'images',
]);

export function resolveLaunchShortcut(search: string): OmniShortcutView | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get('shortcut') || '').trim().toLowerCase();
    if (PWA_SHORTCUT_VIEWS.has(raw as OmniShortcutView)) {
      return raw as OmniShortcutView;
    }
    return null;
  } catch {
    return null;
  }
}

export function isStandaloneDisplayMode(win?: Pick<Window, 'matchMedia' | 'navigator'>): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) return false;
  try {
    if (typeof target.matchMedia === 'function') {
      if (target.matchMedia('(display-mode: standalone)').matches) return true;
      if (target.matchMedia('(display-mode: window-controls-overlay)').matches) return true;
    }
    const nav = target.navigator as (Navigator & { standalone?: boolean }) | undefined;
    if (nav?.standalone === true) return true;
  } catch {
    return false;
  }
  return false;
}

export function detectIOSDevice(userAgent?: string, maxTouchPoints?: number): boolean {
  const ua = (
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return true;
  const touchPoints =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0);
  // iPadOS 13+ reports Macintosh in user agent with touch points > 1
  if (ua.includes('macintosh') && touchPoints > 1) return true;
  return false;
}

export function registerOmniServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              worker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
      })
      .catch(() => {
        // Silent fail on restricted preview contexts (e.g. non-secure iframes)
      });
  };
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
