// The earlier version of this page kept a copy of itself. This removes it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('stall-')).map(n => caches.delete(n)))).then(() => self.registration.unregister()).then(() => clients.matchAll({ type: 'window' })).then(w => w.forEach(c => c.navigate(c.url)))));
