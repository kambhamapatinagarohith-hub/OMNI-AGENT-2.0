/* OMNI 2.0 — Standards-Compliant Service Worker (App Shell & Static Caching)
 * Never caches /api/*, /auth/*, WebSockets, or POST/mutation requests.
 */
const SHELL_CACHE = 'omni-shell-v1';
const STATIC_CACHE = 'omni-static-v1';
const FONT_CACHE = 'omni-fonts-v1';
const VALID_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, FONT_CACHE]);

const PRECACHE_URLS = [
  '/',
  '/site.webmanifest',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>OMNI 2.0 — Offline</title>
  <meta name="theme-color" content="#07152e" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: radial-gradient(circle at top, #132552 0%, #07152e 60%, #030916 100%);
      color: #f1f5f9;
      text-align: center;
    }
    .card {
      max-width: 420px;
      width: 100%;
      padding: 32px 24px;
      border-radius: 20px;
      background: rgba(15, 29, 64, 0.85);
      border: 1px solid rgba(96, 165, 250, 0.25);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    h1 { font-size: 1.35rem; margin-bottom: 10px; letter-spacing: -0.02em; }
    p { font-size: 0.92rem; line-height: 1.55; color: #cbd5e1; margin-bottom: 20px; }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 22px;
      border-radius: 12px;
      border: 0;
      font-weight: 600;
      font-size: 0.92rem;
      background: #2563eb;
      color: #ffffff;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>You’re Offline</h1>
    <p>OMNI 2.0 needs an internet connection to run AI chat, document generation, image creation, and cloud sync. Reconnect and try again.</p>
    <button onclick="location.reload()">Try Again</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { cache: 'reload' }).then((res) => {
            if (res && res.ok) return cache.put(url, res);
          })
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!VALID_CACHES.has(key)) return caches.delete(key);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isBypassPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/ws') ||
    pathname.startsWith('/@vite') ||
    pathname.startsWith('/__vite') ||
    pathname.startsWith('/@react-refresh') ||
    pathname.startsWith('/node_modules/.vite') ||
    pathname === '/sw.js'
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only handle http/https requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Cache Google Fonts with cache-first strategy
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && (fresh.ok || fresh.type === 'opaque')) {
            cache.put(req, fresh.clone());
          }
          return fresh;
        } catch {
          return cached || new Response('', { status: 504 });
        }
      })
    );
    return;
  }

  // Never intercept cross-origin APIs/CDNs or private backend endpoints
  if (url.origin !== self.location.origin || isBypassPath(url.pathname)) {
    return;
  }

  // Navigation requests: network-first with cached app shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = (await caches.match(req)) || (await caches.match('/'));
          if (cached) return cached;
          return new Response(OFFLINE_FALLBACK_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Static assets: stale-while-revalidate
  const isStaticAsset =
    /\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2?|ttf|webmanifest)$/i.test(url.pathname) ||
    url.pathname.startsWith('/assets/');

  if (isStaticAsset) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);
        if (cached) return cached;
        const fresh = await networkPromise;
        return fresh || new Response('', { status: 504 });
      })
    );
  }
});
