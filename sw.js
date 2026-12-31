// Guarda o app no aparelho. As bibliotecas (lib/) não mudam: vêm do cache. O resto tenta a rede primeiro.
const CACHE = 'leitor-v3';
const BASE = ['./', 'index.html', 'app.js', 'texto.js', 'voz-worker.js', 'traduz-worker.js', 'baixar.js', 'linguas.js', 'referencias.js', 'estante.js', 'pronuncia.js', 'natural.js', 'manifest.webmanifest', 'icone-512.png', 'lib/pdf/pdf.min.mjs', 'lib/pdf/pdf.worker.min.mjs'];
// Estes cabeçalhos deixam a voz usar vários núcleos do processador.
function isolar(r) {
  if (!r || r.status !== 200) return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE.map(u => new Request(u, { cache: 'no-cache' }))))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('leitor-') && k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // pedaços de arquivo grande: baixar.js cuida de guardar
  if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const lib = u.pathname.includes('/lib/');
    if (lib) { const g = await c.match(e.request); if (g) return isolar(g); }
    try {
      const r = await fetch(e.request, lib ? {} : { cache: 'no-cache' }); // nunca mistura página velha com código novo
      if (r.status === 200) c.put(e.request, r.clone()).catch(() => {});
      return isolar(r);
    } catch (erro) {
      const g = await c.match(e.request);
      if (g) return isolar(g);
      throw erro;
    }
  })());
});
