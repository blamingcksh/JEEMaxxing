/* ============================================================================
 * sw.js â€” JEEMaxxing service worker
 *
 * Strategy: network-first for the HTML shell (so a cached index.html can
 * never pin old code), stale-while-revalidate for JS/CSS/fonts/CDN assets,
 * so the add-to-home-screen (PWA) build on iPad / iPhone opens instantly
 * with zero network waits and keeps working offline. NEVER caches
 * Gemini API calls (only GET requests to static assets are intercepted).
 * ============================================================================ */
'use strict';

// v217 — Publication-grade RDKit CoordGen SVG atlas for all 383 OC molecules
const VERSION = 'jeemax-v217';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './heartbeat.css',
  './heartbeat.js',
  './heartbeat-audio.js',
  './sound-instruments.js',
  './assets/audio/kit-manifest.js',
  './progress-chronicle.css',
  './progress-chronicle.js',
  './identity-media.css',
  './identity-media.js',
  './chroma-wash.css',
  './chroma-wash.js',
  './pencil-ink.css',
  './pencil-ink.js',
  './chapter-galaxy.js',
  './styles-chapter-galaxy.css',
  './styles-void-surfaces.css',
  './styles.css',
  './styles-ipad.css',
  './styles-signal.css',
  './mario-recap.css',
  './app.js',
  './storage.js',
  './gemini-keys.js',
  './flow-slider.js',
  './slider-resident.js',
  './slider-resident.css',
  './mario-recap.js',
  './smb-jingles.js',
  './memory.js',
  './chapter-weights.js',
  './mock.js',
  './report.js',
  './fx.js',
  './observatory.css',
  './styles-telemetry.css',
  './styles-modes.css',
  './styles-practice-fullscreen.css?v=15',
  './atmosphere.js',
  './glyphs.js',
  './matrix.js',
  './pomodoro.js',
  './shadow-duel.js',
  './theme.js',
  './gallery-break.js',
  './cns-load.js',
  './lifeline.js',
  './cortex.js',
  './chubby.css',
  './chubby.js',
  './chubby-wolf.js',
  './chubby-engine.js',
  './chubby-api.js',
  './chubby-actions.js',
  './chubby-agent.js',
  './study-tags.js',
  './selection-bar.js',
  './schedule-calendar.js',
  './schedule-calendar.css',
  './flashcards-core.js',
  './chem-render.js',
  './flashcards.js',
  './flashcards.css',
  './vendor/smiles-drawer/smiles-drawer.min.js',
  './vendor/chem-atlas.json',
  './vendor/three/three.module.min.js',
  './vendor/pdfjs/pdf.min.mjs',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon-180.png',
  './assets/audio/felt-piano.mp3',
  './assets/audio/nylon-guitar.mp3',
  './assets/audio/cello-bowed.mp3',
  './assets/audio/chamber-plucks.mp3',
  './assets/audio/foley-kit.mp3',
  './vendor/katex/katex.min.js',
  './vendor/katex/katex.min.css',
  './vendor/katex/fonts/KaTeX_AMS-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Main-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2',
  './vendor/katex/fonts/KaTeX_Main-Italic.woff2',
  './vendor/katex/fonts/KaTeX_Main-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  './vendor/katex/fonts/KaTeX_Math-Italic.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Script-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size1-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size3-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2'
];

// CDN assets fetched lazily at runtime (three.js, fonts) â€” never part of the
// install-critical shell. KaTeX is vendored locally and lives in SHELL above.
const CDN_SHELL = [];

const CDN_PREFIXES = [
  'https://cdn.jsdelivr.net',      // katex, fonts, three.js fallbacks
  'https://esm.sh',                // three.js primary
  'https://unpkg.com'              // three.js fallback
];

self.addEventListener('install', (event) => {
  // ALL-SETTLED SHELL PRECACHE â€” a single 404 must never brick updates.
  // cache.addAll() rejects the WHOLE install when any shell asset fails to
  // fetch (a stale CDN, a not-yet-deployed file, a dropped font request). A
  // failed install means the previous SW version stays active forever, and
  // that stale worker keeps serving the OLD app.js against the NEW
  // index.html â€” the exact "Analysis tab is dead / new nav does nothing"
  // failure. With allSettled, every asset that CAN be cached is, activation
  // always proceeds, and the network-first HTML fetch + stale-while-
  // revalidate asset path cover anything that missed the cache.
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) =>
        Promise.allSettled([
          ...SHELL.map((u) => cache.add(u)),
          ...CDN_SHELL.map((u) => cache.add(u)),
        ])
      )
  );
});

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isCDN(url) {
  return CDN_PREFIXES.some((p) => url.startsWith(p));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never touch Drive / Gemini endpoints.
  if (
    url.origin === 'https://www.googleapis.com' ||
    url.origin === 'https://generativelanguage.googleapis.com'
  ) {
    return;
  }

  const isLocal = url.origin === self.location.origin;
  const isCdn = isCDN(req.url);
  if (!isLocal && !isCdn) return;

  // â”€â”€ HTML navigations: network-first â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Stale-while-revalidate for the SHELL HTML is what left devices running
  // OLD code after an update: the cached index.html (which references the old
  // app.js) is served first, indefinitely, and even a hard refresh never
  // bypasses a service worker. Serve the FRESH shell on every load and fall
  // back to the cached copy only when offline.
  if (isLocal && (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(
      fetch(req).then((res) => {
        // Only a healthy HTML shell may be returned AND cached. A 404/500 or
        // a captive-portal interception must never replace (or poison) the
        // cached copy â€” fall through to the good cached shell instead.
        const ct = res && res.headers ? (res.headers.get('content-type') || '') : '';
        if (!res || !res.ok || !ct.includes('text/html')) {
          throw new Error('bad-shell-response ' + (res ? res.status : 'network'));
        }
        if (!url.searchParams.has('code') && !url.searchParams.has('error')) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => { try { cache.put(req, copy); } catch (_) {} });
        }
        return res;
      }).catch(() =>
        caches.match(req, { ignoreSearch: true }).then((cached) => cached || caches.match('./'))
      )
    );
    return;
  }

  // Only cache same-origin http(s) + cross-origin CDN GETs (skip query-noise
  // for local files â€” index.html is served with ?v= hashing in some setups).
  // .html included so the manifest start_url (./index.html) is served from
  // cache offline; .woff2 for the vendored KaTeX fonts.
  if (isLocal && url.pathname.includes('.') && !/(\.m?js|\.css|\.png|\.webmanifest|\.ico|\.woff2?|\.html|\.mp3|\.wav|\.svg|\.json)$/.test(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: isLocal });
      const fetchPromise = fetch(req).then((res) => {
        if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
          try { cache.put(req, res.clone()); } catch (_) {}
        }
        return res;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

