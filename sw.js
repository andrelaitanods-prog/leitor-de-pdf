// Guarda o app no aparelho. As bibliotecas (lib/) não mudam: vêm do cache. O resto tenta a rede primeiro.
const CACHE = 'leitor-v1';
const BASE = ['./', 'index.html', 'app.js', 'texto.js', 'voz-worker.js', 'traduz-worker.js', 'manifest.webmanifest', 'icone-512.png', 'lib/pdf/pdf.min.mjs', 'lib/pdf/pdf.worker.min.mjs'];
// Estes cabeçalhos deixam a voz usar vários núcleos do processador.
function isolar(r) {
  if (!r || r.status !== 200) return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('leitor-') && k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const lib = u.pathname.includes('/lib/');
    if (lib) { const g = await c.match(e.request); if (g) return isolar(g); }
    try {
      const r = await fetch(e.request);
      if (r.status === 200) c.put(e.request, r.clone()).catch(() => {});
      return isolar(r);
    } catch (erro) {
      const g = await c.match(e.request);
      if (g) return isolar(g);
      throw erro;
    }
  })());
});
