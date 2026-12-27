// Opens the page without a connection too. Scans always need the internet; nothing sent to or from Claude is stored here.
// Other tools share this address, so only caches starting with "stall-" are removed.
const NAME = 'stall-2', FILES = ['./', 'style.css', 'kinds.js', 'channels.js', 'trust.js', 'example.js', 'qr.js', 'host.js', 'app.js', 'photo.jpg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
const KEEP = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('stall-') && n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), url = u.origin + u.pathname.replace(/\/index\.html$/, '/'); if (e.request.method !== 'GET' || !KEEP.has(url)) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME), net = fetch(url, { cache: 'no-cache' }).then(async r => { if (r.ok) await c.put(url, r.clone()); return r; });
    e.waitUntil(net.catch(() => {}));
    const hit = await c.match(url); if (!hit) return net;
    try { const r = await Promise.race([net, new Promise(k => setTimeout(k, 4000, null))]); return r && r.ok ? r : hit; } catch { return hit; }
  })());
});
