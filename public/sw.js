// Service worker di THEROOOK!:
// 1) aggiunge COOP/COEP alle risposte (GitHub Pages non permette di impostarle) così Stockfish usa più thread;
// 2) tiene in cache l'app per usarla anche senza rete (rete prima, cache se offline).
const CACHE = 'jollyrook-v3';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      // via le vecchie versioni della cache dell'app (non tocca la cache dei modelli AI)
      for (const k of await caches.keys()) if (k.startsWith('jollyrook-') && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);

function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // chess.com, lichess: passano diretti
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return url.pathname.endsWith('/login.html') ? res : isolate(res);
      } catch (err) {
        const hit = (await cache.match(req)) || (req.mode === 'navigate' ? await cache.match(new URL('./', self.location).href) : null);
        if (hit) return url.pathname.endsWith('/login.html') ? hit : isolate(hit);
        throw err;
      }
    })(),
  );
});
