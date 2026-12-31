// Lets Quest open with no connection. It keeps the page itself and photos already seen; your entries are kept by
// quest/bridge.js. Everything else on this address goes to the network as usual.
const SHELL = 'quest-shell', PHOTOS = 'quest-photos', MAX = 400;
const late = ms => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));
self.addEventListener('install', e => e.waitUntil((async () => { await keep(await fetch('/', { cache: 'reload' })).catch(() => {}); self.skipWaiting(); })()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Save a new page only together with the script it asks for, so an offline page always has its match.
async function keep(res) {
  if (!res.ok || res.redirected || !/text\/html/.test(res.headers.get('content-type') || '')) return;
  const html = await res.clone().text(), js = html.match(/\/quest\/bridge\.js[^"]*/)?.[0]; if (!js || !html.includes('id="quest-app"')) return;
  const c = await caches.open(SHELL), get = async u => { const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u); return r; };
  if (!await c.match(js)) await c.put(js, await get(js));
  await c.put('/api/quest/config', await get('/api/quest/config'));
  await c.put('/', res);
  for (const r of await c.keys()) { const p = new URL(r.url); if (p.pathname === '/quest/bridge.js' && p.pathname + p.search !== js) await c.delete(r); }
  for (const u of html.match(/\/quest\/[\w-]+\.(?:png|json)[^"]*/g) || []) if (!await c.match(u)) get(u).then(r => c.put(u, r)).catch(() => {});
}
async function page(e) {
  const c = await caches.open(SHELL), old = await c.match('/');
  const net = fetch(e.request).then(r => { if (r.ok) e.waitUntil(keep(r.clone()).catch(() => {})); return r; });
  if (!old) return net;
  net.catch(() => {});
  try { const r = await Promise.race([net, late(2500)]); return r.status >= 500 ? old : r; } catch { return old; }
}
async function shell(e, key) {
  const c = await caches.open(SHELL), hit = await c.match(key);
  if (key === '/api/quest/config') { // the client's own "are we online?" check asks for the real thing
    if (e.request.cache === 'reload') return fetch(e.request);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; } return net;
  }
  return hit || fetch(e.request);
}
async function photo(e) {
  const c = await caches.open(PHOTOS), hit = await c.match(e.request.url); if (hit) return hit;
  try {
    const r = await fetch(e.request.url, { credentials: 'same-origin' });
    if (r.ok) { const b = await r.blob(), f = () => new Response(b, { headers: { 'Content-Type': b.type } }); if (/^image\//.test(b.type)) e.waitUntil(c.put(e.request.url, f()).then(async () => { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - MAX))) await c.delete(x); })); return f(); }
  } catch {}
  return fetch(e.request);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const here = u.origin === location.origin;
  if (here && e.request.mode === 'navigate') { if (u.pathname === '/') e.respondWith(page(e)); return; }
  if (here && (u.pathname === '/quest/bridge.js' || /^\/quest\/[\w-]+\.(png|json)$/.test(u.pathname))) return e.respondWith(shell(e, u.pathname + u.search));
  if (here && u.pathname === '/api/quest/config') return e.respondWith(shell(e, '/api/quest/config'));
  if (e.request.destination === 'image' && (here && u.pathname === '/api/quest/photo' || u.pathname.includes('/storage/v1/object/public/journal-images/'))) e.respondWith(photo(e));
});
