import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectIOSDevice,
  isStandaloneDisplayMode,
  resolveLaunchShortcut,
} from '../pwa';

test('resolveLaunchShortcut resolves valid shortcuts and rejects unknown values', () => {
  assert.equal(resolveLaunchShortcut('?shortcut=chat'), 'chat');
  assert.equal(resolveLaunchShortcut('?shortcut=ASTRO'), 'astro');
  assert.equal(resolveLaunchShortcut('?shortcut=audio&ref=home'), 'audio');
  assert.equal(resolveLaunchShortcut('?shortcut=scenes3d'), 'scenes3d');
  assert.equal(resolveLaunchShortcut('?shortcut=documents'), 'documents');
  assert.equal(resolveLaunchShortcut('?shortcut=images'), 'images');
  assert.equal(resolveLaunchShortcut('?shortcut=invalid'), null);
  assert.equal(resolveLaunchShortcut(''), null);
});

test('detectIOSDevice identifies iPhone, iPad, iPod, and iPadOS desktop-mode UA', () => {
  assert.equal(detectIOSDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), true);
  assert.equal(detectIOSDevice('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)', 5), true);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), false);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5), false);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), false);
});

test('isStandaloneDisplayMode detects installed standalone, WCO, and iOS standalone states', () => {
  const makeWin = (standaloneMatch: boolean, wcoMatch: boolean, iosStandalone = false) =>
    ({
      matchMedia: (q: string) => ({
        matches:
          q === '(display-mode: standalone)'
            ? standaloneMatch
            : q === '(display-mode: window-controls-overlay)'
              ? wcoMatch
              : false,
      }),
      navigator: { standalone: iosStandalone },
    }) as unknown as Pick<Window, 'matchMedia' | 'navigator'>;

  assert.equal(isStandaloneDisplayMode(makeWin(true, false)), true);
  assert.equal(isStandaloneDisplayMode(makeWin(false, true)), true);
  assert.equal(isStandaloneDisplayMode(makeWin(false, false, true)), true);
  assert.equal(isStandaloneDisplayMode(makeWin(false, false, false)), false);
});

test('Web app manifest, icons, service worker, and index.html meet PWA compliance', () => {
  const root = process.cwd();
  const manifestPath = path.join(root, 'public', 'site.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    id?: string;
    name?: string;
    short_name?: string;
    start_url?: string;
    scope?: string;
    display?: string;
    icons?: Array<{ src: string; sizes?: string; type?: string; purpose?: string }>;
    shortcuts?: Array<{ name: string; url: string }>;
  };

  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name && manifest.name.length > 0);
  assert.ok(manifest.short_name && manifest.short_name.length <= 12);

  const icons = manifest.icons ?? [];
  assert.ok(
    icons.some((i) => i.sizes === '192x192' && i.type === 'image/png' && i.purpose === 'any'),
    'Manifest must include 192x192 PNG icon with purpose=any'
  );
  assert.ok(
    icons.some((i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'any'),
    'Manifest must include 512x512 PNG icon with purpose=any'
  );
  assert.ok(
    icons.some((i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'maskable'),
    'Manifest must include separate 512x512 PNG icon with purpose=maskable'
  );
  assert.ok(
    icons.every((i) => i.purpose !== 'any maskable'),
    'Icons must not combine any and maskable purposes'
  );
  for (const icon of icons) {
    assert.ok(
      fs.existsSync(path.join(root, 'public', icon.src.replace(/^\//, ''))),
      `Icon file missing: ${icon.src}`
    );
  }

  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 2);
  for (const shortcut of manifest.shortcuts) {
    const q = shortcut.url.includes('?') ? shortcut.url.slice(shortcut.url.indexOf('?')) : '';
    assert.ok(resolveLaunchShortcut(q), `Invalid shortcut URL: ${shortcut.url}`);
  }

  const sw = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  assert.match(sw, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /pathname\.startsWith\('\/auth\/'\)/);
  assert.match(sw, /SKIP_WAITING/);
  assert.match(sw, /OFFLINE_FALLBACK_HTML/);

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="\/site\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"/);
  assert.match(html, /name="mobile-web-app-capable" content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
});
