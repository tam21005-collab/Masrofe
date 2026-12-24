const VERSION = 'masroufi-v13.1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg', './tailwind.css', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
const CDN_JS = ['https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.js'];
// ملفات CSS خارجية: نخزّنها ثم نخزّن ملفات الخطوط (woff2) التي تشير إليها ليعمل التطبيق دون اتصال من أول مرة
const CDN_CSS = [
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap'
];
const NET_TIMEOUT = 4000;

const timeout = ms => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

async function cacheCssWithFonts(c, cssUrl) {
  try {
    const r = await fetch(cssUrl);
    if (!r.ok) return;
    const txt = await r.clone().text();
    await c.put(cssUrl, r);
    const urls = [...new Set([...txt.matchAll(/url\(\s*['"]?([^'")]+?\.woff2[^'")]*?)['"]?\s*\)/g)].map(m => new URL(m[1], cssUrl).href))];
    await Promise.all(urls.map(u => fetch(u).then(x => (x.ok ? c.put(u, x) : null)).catch(() => {})));
  } catch (e) { /* دون اتصال: نكمل بدون الخطوط الخارجية */ }
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    const extra = Promise.all([
      ...CDN_JS.map(u => fetch(u).then(r => (r.ok ? c.put(u, r) : null)).catch(() => {})),
      ...CDN_CSS.map(u => cacheCssWithFonts(c, u))
    ]);
    await Promise.race([extra, timeout(20000)]).catch(() => {});
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) return;

  // التنقّل: الشبكة أولًا بمهلة قصيرة ثم النسخة المخزّنة
  if (req.mode === 'navigate') {
    e.respondWith(
      Promise.race([fetch(req), timeout(NET_TIMEOUT)])
        .then(r => { if (r && r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put('./index.html', cp)); } return r; })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // الملفات المحلية: الشبكة أولًا بنفس المهلة (حتى لا يتأخر الفتح على اتصال ضعيف)، ثم المخزّن
  if (new URL(req.url).origin === self.location.origin) {
    const net = fetch(req).then(r => { if (r && r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); } return r; });
    e.respondWith(
      Promise.race([net, timeout(NET_TIMEOUT)])
        .catch(() => caches.match(req).then(hit => hit || net))
    );
    return;
  }

  // مكتبات CDN وخطوطها (إصدارات ثابتة): من الذاكرة أولًا
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => {
      if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
      return r;
    }).catch(() => hit);
    return hit || net;
  }));
});
