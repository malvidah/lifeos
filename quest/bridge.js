// Quest was built against a small document API (window.claude.use('db' | 'user' | 'sample' | 'assets')).
// This file provides that API on top of Day Lab's own Supabase account, and handles signing in.
// Built into public/quest/bridge.js; see quest/README.md.
import { createBrowserClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { merge, eq } from './merge.js';
import * as store from './store.js';

const cfg = window.__QUEST || {}, $ = id => document.getElementById(id);
// Quest has its own address now. Send browsers there, sign-in links included, but not the iPhone or Mac app (their
// sign-in returns to daylab.me), and not while this device still holds changes that haven't been saved.
const unsaved = () => { try { return Object.keys(localStorage).some(k => k.startsWith('quest-out:') || k.startsWith('quest-outbox-') && localStorage.getItem(k) !== '{}'); } catch { return false; } };
const shouldMove = !!cfg.home && /(^|\.)daylab\.me$/.test(location.hostname) && !window.daylabNative && !/DayLab|Electron/.test(navigator.userAgent) && !unsaved();
const tail = location.search + location.hash;
// Only go if the new address really answers as Quest from here: a browser can remember an old page for a new domain for hours.
async function moved() {
  if (!shouldMove) return false;
  try {
    const r = await fetch(cfg.home + '/api/quest/config', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(3000) });
    if (!r.ok || !(await r.text()).startsWith('window.__QUEST=')) return false;
  } catch { return false; }
  location.replace(cfg.home + '/' + tail); return true;
}

// An email link comes back with the session after the '#'. Take it out of the address before anything else reads it.
const back = new URLSearchParams(location.hash.slice(1));
const fromLink = back.has('access_token') || back.has('error_code') || back.has('token_hash');
if (fromLink) history.replaceState(null, '', location.pathname + location.search);
// A weak signal can leave a request hanging; give up on it so the page can say it's offline.
const timed = (u, o = {}) => fetch(u, { ...o, signal: o.signal || AbortSignal.timeout(/\/storage\//.test(String(u.url || u)) ? 60000 : 15000) });
const sb = createBrowserClient(cfg.url, cfg.key, { global: { fetch: timed } });
let session = null, started = false;
const setSession = s => {
  session = s;
  // the iPhone app reads this to sync Apple Health
  try { s ? localStorage.setItem('daylab:token', s.access_token) : localStorage.removeItem('daylab:token'); } catch {}
  // who was here last, so Quest can open their copy with no connection
  if (s) try { localStorage.setItem('quest-user', JSON.stringify({ id: s.user.id, email: s.user.email, user_metadata: { full_name: s.user.user_metadata?.full_name } })); } catch {}
};
const lastUser = () => { try { const u = JSON.parse(localStorage.getItem('quest-user')); return u?.id ? u : null; } catch { return null; } };
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
// The current sign-in, refreshed if need be. Throws when there's no connection to check it with.
async function auth() {
  if (!navigator.onLine) throw new Error('offline');
  const { data, error } = await within(sb.auth.getSession(), 6000);
  if (data.session) { if (data.session.user.id !== session.user.id) { setSession(data.session); location.reload(); throw new Error('other user'); } setSession(data.session); return data.session.access_token; }
  if (error) throw error;
  // no sign-in left at all: only believe it when the site really answers
  const r = await timed('/api/quest/config', { cache: 'reload' }); if (!r.ok) throw new Error('offline');
  localStorage.removeItem('quest-user'); location.reload(); throw new Error('signed out');
}
const call = async (path, body) => {
  const go = t => timed(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  let r = await go(await auth());
  if (r.status === 401) { const { data: d } = await sb.auth.refreshSession(); if (d.session) r = await go(d.session.access_token); }
  if (!r.ok) throw Object.assign(new Error('request failed'), { code: r.status === 503 || r.status === 403 ? 'sampling_disabled' : 'http_' + r.status });
  return r.json();
};

/* ---------- documents ---------- */
// Quest works from a copy on the device. A change is written there first, with what the document looked like
// before it, and that entry stays until the server has taken it. If the server's version moved on meanwhile
// (another device), the two are merged (merge.js) rather than one replacing the other. Writes to the server
// only go through against the version they were based on, so nothing is overwritten unseen.
const KINDS = ['habits', 'tasks', 'goals', 'journal', 'health'];
const kinds = new Map(); // kind -> { rows: what the page shows, base: Map id -> { d, r } as last seen on the server, subs, loaded, fresh }
const K = k => kinds.get(k) || kinds.set(k, { rows: new Map(), base: new Map(), subs: new Set(), loaded: false, fresh: false }).get(k);
const PRE = () => 'quest-out:' + session.user.id + ':';
const waiting = () => { const p = PRE(), a = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(p)) a.push(k.slice(p.length)); } return a; };
const getE = q => { try { return JSON.parse(localStorage.getItem(PRE() + q)); } catch { return null; } };
const putE = (q, e) => localStorage.setItem(PRE() + q, JSON.stringify(e));
const delE = q => localStorage.removeItem(PRE() + q);
const part = q => { const i = q.indexOf('/'); return [q.slice(0, i), q.slice(i + 1)]; };
const split = p => { const a = p.split('/'), id = a.pop(); return [a.pop(), id]; };
const copy = v => v === null || v === undefined ? null : JSON.parse(JSON.stringify(v));
// a version stamp: the time, with digits no other device would pick, written the way Postgres writes it back
const stampNow = () => new Date().toISOString().slice(0, -1) + (10 + Math.floor(Math.random() * 89)) + (1 + Math.floor(Math.random() * 9)) + '+00:00';

const emit = k => {
  const c = K(k); if (!c.loaded) return;
  const docs = [...c.rows].map(([id, d]) => { const v = copy(d); return { id, data: () => v }; });
  c.subs.forEach(f => f({ docs, metadata: { fromCache: !c.fresh } }));
};
const show = (k, id, d) => { const c = K(k), was = c.rows.get(id); d ? c.rows.set(id, d) : c.rows.delete(id); return !eq(was, d); };
const soon = new Map();
const keep = k => { if (soon.has(k)) return; soon.set(k, setTimeout(() => { soon.delete(k); store.put(session.user.id + '|' + k, [...K(k).base].map(([id, b]) => [id, b.d, b.r])).catch(() => {}); }, 150)); };
const over = k => { for (const q of waiting()) { const [a, id] = part(q), e = a === k && getE(q); if (e) e.d ? K(k).rows.set(id, e.d) : K(k).rows.delete(id); } };
async function loadCopy() {
  try {
    const all = await Promise.all(KINDS.map(k => store.get(session.user.id + '|' + k)));
    if (all.some(a => !a)) return false;
    KINDS.forEach((k, i) => { const c = K(k); c.base = new Map(all[i].map(([id, d, r]) => [id, { d, r }])); c.rows = new Map(all[i].map(([id, d]) => [id, d])); c.loaded = true; over(k); });
    return true;
  } catch { return false; }
}

// The page changed a document. `from` is what the page had when the person started, if that may be behind.
async function write(path, d, from) {
  const [kind, id] = split(path), q = kind + '/' + id, c = K(kind), now = c.rows.get(id), asked = d;
  if (from && now && d) d = merge(kind, from, d, now, true);
  if (kind === 'journal' && d && !d.lines?.length && !d.text) d = null;
  const e = getE(q), b = c.base.get(id);
  putE(q, { ...(e || { b: b?.d ?? null, r: b?.r ?? null }), d, t: Date.now(), n: Math.random() }); // throws if the device is full, and the page says so
  show(kind, id, d); if (!eq(asked, d)) queueMicrotask(() => emit(kind));
  kick(); status();
}
// The server has version `srv` of this document, not the one our change was based on: move our change on top of it.
function rebase(q, srv) {
  const [kind] = part(q), e = getE(q); if (!e) return;
  if (e.a && srv && e.a.r === srv.r) { e.b = e.a.d; } // that newer version is our own, from a save whose answer never arrived
  if (!e.d) { if (srv && e.b && !eq(e.b, srv.d)) { delE(q); return srv.d; } } // edited elsewhere since: the edit wins over our delete
  else if (srv) e.d = merge(kind, e.b, e.d, srv.d, e.t >= Date.parse(srv.t || srv.r));
  e.b = srv ? srv.d : null; e.r = srv ? srv.r : null; e.a = null; putE(q, e); return e.d;
}
function settle(q, sent, d, r) {
  const [kind, id] = part(q), c = K(kind), e = getE(q); let see = d;
  d ? c.base.set(id, { d, r }) : c.base.delete(id); keep(kind);
  if (e && e.n !== sent.n) { // changed again while that was on its way
    if (e.d && d && !eq(sent.d, d)) e.d = merge(kind, sent.d, e.d, d, true);
    putE(q, { ...e, b: d, r: d ? r : null, a: null }); see = e.d;
  } else delE(q);
  if (show(kind, id, see)) emit(kind);
}
const T = () => sb.from('quest_docs');
const mine = (t, kind, id) => t.eq('user_id', session.user.id).eq('kind', kind).eq('id', id);
const ok = ({ data, error }) => { if (error) throw error; return data; };
async function push(q) {
  const [kind, id] = part(q);
  for (let n = 0; n < 8; n++) {
    const e = getE(q); if (!e) return;
    if (e.b && e.r && eq(e.d, e.b)) return settle(q, e, e.b, e.r); // changed and changed back
    if (!e.d) {
      if (!e.r) return settle(q, e, null);
      if (ok(await mine(T().delete(), kind, id).eq('updated_at', e.r).select('id')).length) return settle(q, e, null);
    } else {
      const r = stampNow(); putE(q, { ...e, a: { r, d: e.d } });
      if (e.r) { if (ok(await mine(T().update({ data: e.d, updated_at: r }), kind, id).eq('updated_at', e.r).select('id')).length) return settle(q, e, e.d, r); }
      else { const { error } = await T().insert({ user_id: session.user.id, kind, id, data: e.d, updated_at: r }); if (!error) return settle(q, e, e.d, r); if (error.code !== '23505') throw error; }
    }
    const cur = ok(await mine(T().select('data,updated_at'), kind, id).maybeSingle());
    const d = rebase(q, cur && { d: cur.data, r: cur.updated_at });
    if (!getE(q)) { settle(q, e, d, cur.updated_at); return; }
  }
  throw new Error('busy');
}
async function pull(k) {
  const got = new Map();
  for (let i = 0; ; i += 1000) {
    const data = ok(await T().select('id,data,updated_at').eq('user_id', session.user.id).eq('kind', k).order('id').range(i, i + 999));
    data.forEach(r => got.set(r.id, { d: r.data, r: r.updated_at }));
    if (data.length < 1000) break;
  }
  const c = K(k);
  for (const q of waiting()) { const [a, id] = part(q), e = a === k && getE(q), srv = got.get(id); if (e && (srv ? srv.r !== e.r : e.r)) rebase(q, srv || null); }
  c.base = got; const was = c.rows; c.rows = new Map([...got].map(([id, b]) => [id, b.d])); over(k);
  const same = c.loaded && c.fresh && was.size === c.rows.size && [...c.rows].every(([id, d]) => eq(was.get(id), d));
  c.loaded = c.fresh = true; keep(k); if (!same) emit(k);
}
/* ---------- syncing ---------- */
let online = navigator.onLine, busy = null, again = false, timer = 0, wait = 0, live = false;
const bad = new Set(); // changes the server refuses outright; they stay on the device
const alone = f => navigator.locks ? navigator.locks.request('quest-sync-' + session.user.id, f) : f(); // one tab at a time
const kick = (ms = 350) => { clearTimeout(timer); timer = setTimeout(sync, ms); };
async function once(full) {
  await auth(); await alone(async () => {
    for (const q of waiting()) try { await push(q); bad.delete(q); } catch (e) { if (/^2[23]/.test(e?.code || '')) bad.add(q); else throw e; }
    if (full) await Promise.all(KINDS.map(pull));
  });
  await photosUp();
}
let wantFull = true;
async function sync(full) {
  if (full === true) wantFull = true;
  if (!session || busy) { again = true; return busy; }
  const f = wantFull;
  busy = once(f).then(() => { if (f) wantFull = false; online = true; live = true; wait = 0; }, e => { online = navigator.onLine && !/offline|slow|fetch|network|load failed|abort|timed? ?out/i.test(`${e?.name} ${e?.message}`); wantFull = true; wait = Math.min(60000, wait ? wait * 2 : 4000); if (!document.hidden || waiting().length) kick(wait); })
    .finally(() => { busy = null; status(); if (again) { again = false; if (online) kick(); } });
  return busy;
}
const refresh = () => { if (started && !document.hidden) sync(true); };
addEventListener('online', () => { wait = 0; refresh(); }); addEventListener('offline', () => { online = false; status(); });
addEventListener('focus', refresh); addEventListener('daylabRefresh', refresh); document.addEventListener('visibilitychange', refresh); setInterval(refresh, 120000);
// another tab changed something: show it, and fetch once it has been saved
addEventListener('storage', e => {
  if (!started || !e.key?.startsWith(PRE())) return; const q = e.key.slice(PRE().length), [k, id] = part(q);
  if (e.newValue) { if (show(k, id, JSON.parse(e.newValue).d)) emit(k); } else { wantFull = true; kick(900); }
  status();
});
// The word beside the profile button: nothing when all is saved.
let late = 0;
function status() {
  const m = $('me'); if (!m || !session) return; const n = waiting().length + photosLeft(), off = !online || !navigator.onLine;
  clearTimeout(late); const say = t => { t ? m.dataset.net = t : delete m.dataset.net; };
  if (off) say('Offline'); else if (n) late = setTimeout(() => say(waiting().length + photosLeft() ? 'Syncing' : ''), 2500); else say('');
  const things = n === 1 ? '1 change' : `${n} changes`;
  $('q-net').textContent = bad.size ? 'One change couldn’t be saved to your account. It’s still on this device.' : off ? (n ? `You’re offline. ${things} saved on this device will sync when you’re back.` : 'You’re offline. Anything you add is saved on this device and syncs when you’re back.') : n ? `Syncing ${things}.` : '';
}

let first;
const db = {
  merges: true,
  collection: p => ({ onSnapshot(ok_, fail) { const k = p.split('/').pop(), c = K(k); c.subs.add(ok_); c.loaded ? emit(k) : (first ||= sync(true).then(() => { if (!live) throw new Error('offline'); }).finally(() => { first = null; })).catch(fail); return () => c.subs.delete(ok_); } }),
  doc: p => ({ set: (d, from) => write(p, d, from), delete: () => write(p, null) }),
};
const user = {
  id: async () => session.user.id,
  profiles: async ([id]) => ({ [id]: { name: session.user.user_metadata?.full_name || session.user.email || '' } }),
};
// Quest hands over its whole prompt; only the journal lines go to the server, which keeps its own instructions.
const sample = { json: async p => call('/api/quest/sort', { lines: JSON.parse(p.slice(p.lastIndexOf('Lines:\n') + 7)) }) };
// Photos go into the device first too, under the name they'll have on the server.
const local = new Map(), delKey = () => 'quest-unphoto:' + session.user.id;
const dels = () => { try { return JSON.parse(localStorage.getItem(delKey()) || '[]'); } catch { return []; } };
const setDels = a => { try { a.length ? localStorage.setItem(delKey(), JSON.stringify(a)) : localStorage.removeItem(delKey()); } catch {} };
let left = new Set(); const photosLeft = () => left.size;
async function loadPhotos() { try { for (const id of await store.keys('photos')) if (String(id).startsWith(session.user.id)) { const p = await store.get(id, 'photos'); local.set(id, URL.createObjectURL(new Blob([p.b], { type: p.type }))); left.add(id); } } catch {} }
const send = async (id, b, type) => { const { error } = await sb.storage.from('quest-photos').upload(id, new Blob([b], { type }), { contentType: type, cacheControl: '31536000' }); if (error && !/exists|duplicate/i.test(error.message + (error.error || ''))) throw error; };
async function photosUp() {
  for (const id of [...left]) { const p = await store.get(id, 'photos').catch(() => null); if (p) await send(id, p.b, p.type); await store.del(id, 'photos').catch(() => {}); left.delete(id); }
  for (const id of dels()) { const { error } = await sb.storage.from('quest-photos').remove([id]); if (error) throw error; setDels(dels().filter(x => x !== id)); }
}
const assets = {
  async upload(blob, { type }) {
    if (blob.size > 10485760) throw { code: 'too_large' };
    const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'jpg', id = `${session.user.id}/${crypto.randomUUID()}.${ext}`, b = await blob.arrayBuffer();
    try { await store.put(id, { b, type }, 'photos'); left.add(id); kick(50); }
    catch { try { await auth(); await send(id, b, type); } catch { throw { code: 'upload_failed' }; } } // no room on the device: straight to the server
    local.set(id, URL.createObjectURL(blob)); return { id };
  },
  async delete(id) { // classic photos stay for classic Day Lab
    if (id.startsWith('dl:')) return; local.delete(id);
    if (left.delete(id)) await store.del(id, 'photos').catch(() => {});
    setDels([...dels(), id]); kick();
  },
};
// Google Calendar. Errors carry a message the page can show; 'connect' means Google isn't linked yet.
const ask = async (path, body) => {
  const go = t => timed(path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  let r;
  try { r = await go(await auth()); if (r.status === 401) { const { data: d } = await sb.auth.refreshSession(); if (d.session) r = await go(d.session.access_token); } } catch { throw Object.assign(new Error('You’re offline. The calendar needs a connection for this.'), { off: true }); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'That didn’t work. Try again.'), { code: j.error === 'connect' ? 'connect' : '' });
  return j;
};
const CAL = '/api/quest/calendar';
// Google's events can be looked at offline once they've been seen, but not changed
const seen = async path => {
  const k = session.user.id + '|cal|' + path;
  const had = await store.get(k).catch(() => null), net = ask(path).then(v => { store.put(k, v).catch(() => {}); return v; });
  try { return await (had ? within(net, online ? 4000 : 1200) : net); } catch (e) { net.catch(() => {}); if (had && (e.off || e.message === 'slow')) return had; throw e; }
};
const calendar = {
  events: async (start, end, plans) => (await seen(`${CAL}?start=${start}&end=${end}${plans ? '&plans=1' : ''}`)).events,
  add: e => ask(CAL, { op: 'add', ...e }), change: e => ask(CAL, { op: 'change', ...e }), remove: e => ask(CAL, { op: 'delete', id: e.id, cal: e.cal }),
  calendars: async () => (await seen(CAL + '?list=1')).calendars, choose: ids => ask(CAL, { op: 'calendars', ids }),
  connect: async () => {
    try { localStorage.setItem('quest-cal', '1'); } catch {}
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { scopes: 'https://www.googleapis.com/auth/calendar',
      redirectTo: window.daylabNative ? 'daylab://auth/callback' : location.origin + '/auth/callback', queryParams: { access_type: 'offline', prompt: 'consent', login_hint: session.user.email || '' } } });
    if (error) throw new Error('Google didn’t open. Try again.');
  },
};
// Back from connecting: Google's keys are only handed over once, right after signing in.
async function keepGoogle() {
  let on; try { on = localStorage.getItem('quest-cal'); localStorage.removeItem('quest-cal'); } catch {}
  if (on && session.provider_token) await call('/api/google-token', { googleToken: session.provider_token, refreshToken: session.provider_refresh_token || null }).catch(() => {});
}
window.questPhoto = id => local.has(id) ? local.get(id) : id.startsWith('dl:')
  ? `${cfg.url}/storage/v1/object/public/journal-images/${id.slice(3)}`
  : '/api/quest/photo?id=' + encodeURIComponent(id);
// Quest Premium. What it was last time is kept, so the right buttons show before the answer is in, and offline.
const plan = {
  now: null, subs: new Set(),
  set(v) { const was = JSON.stringify(plan.now); plan.now = v; try { localStorage.setItem('quest-plan', JSON.stringify({ id: session.user.id, premium: !!v?.premium, ready: !!v?.ready })); } catch {} if (JSON.stringify(v) !== was) plan.subs.forEach(f => f(v)); return v; },
  was() { try { const p = JSON.parse(localStorage.getItem('quest-plan')); return p?.id === session.user.id ? p : null; } catch { return null; } },
  watch(f) { plan.subs.add(f); f(plan.now || { premium: !!plan.was()?.premium, ready: !!plan.was()?.ready, prices: {} }); },
  get: async () => plan.set(await ask('/api/quest/plan')),
  buy: p => ask('/api/quest/plan', { op: 'checkout', plan: p, native: !!native }), manage: () => ask('/api/quest/plan', { op: 'manage' }),
  done: async id => { const r = await ask('/api/quest/plan', { op: 'done', session: id }); await plan.get(); return r.premium; },
};
// Deleting the account: the server does it all, then this device forgets too.
const account = {
  async remove() {
    if (!navigator.onLine) throw new Error('You’re offline. Deleting your account needs a connection.');
    const apple = session.user.app_metadata?.providers?.includes('apple') && native ? await apple_(true).then(a => a.code).catch(() => null) : null;
    const go = t => fetch('/api/quest/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ confirm: 'delete', appleCode: apple }) });
    const r = await go(await auth()).catch(() => null), j = await r?.json().catch(() => ({}));
    if (!r?.ok) throw new Error(j?.error && !/^[a-z_]+$/.test(j.error) ? j.error : 'Your account couldn’t be deleted just now. Nothing changed. Try again.');
    await forget();
  },
};
window.claude = { use: async n => ({ db, user, sample, assets, calendar, plan, account })[n] || null };

/* ---------- signing in ---------- */
const gate = (state, msg) => { const g = $('gate'); g.dataset.s = state; $('gate-m').textContent = msg || ''; g.hidden = state === 'done'; };
// The iPhone app (quest/ios). It answers through window.questNative.
const native = window.daylabNative?.quest ? window.webkit?.messageHandlers?.quest : null;
// Using Quest with no account: everything stays on this device. Signing in later moves it over (bring() in the page).
let alone_ = false;
const solo = () => { alone_ = true; try { localStorage.setItem('quest-local', '1'); } catch {} window.claude = { use: async () => null }; $('q-out').firstElementChild.textContent = 'Sign in to sync and back up'; $('me').dataset.solo = ''; open(); };
// Sign in with Apple: the phone shows its own sheet and hands back a signed note about who it is
let appleWait = null;
const apple_ = async again => {
  const raw = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return new Promise((ok, no) => { appleWait = r => { appleWait = null; r?.token ? ok({ ...r, nonce: raw }) : no(Object.assign(new Error('apple'), { off: r?.cancelled })); }; native.postMessage({ t: 'apple', nonce: hash, again: !!again }); });
};
window.questApple = r => appleWait?.(r);
const open = () => { const s = document.createElement('script'); s.textContent = $('quest-app').textContent; document.body.append(s); gate('done'); status(); };
// changes an earlier version of this page left on the device, saved whole and without what came before them
function oldBox() {
  const k = 'quest-outbox-' + session.user.id;
  try { const o = JSON.parse(localStorage.getItem(k) || '{}'); for (const q in o) if (!getE(q)) putE(q, { d: o[q].d, b: o[q].d ? null : K(part(q)[0]).base.get(part(q)[1])?.d ?? null, r: null, t: Date.now(), n: Math.random() }); localStorage.removeItem(k); } catch {}
}
const bringOver = async () => { await call('/api/quest/import', {}); await keepGoogle(); };
async function start() {
  if (started) return; started = true;
  oldBox(); const have = await loadCopy(); await loadPhotos();
  if (have) { open(); auth().then(bringOver).catch(() => {}).finally(() => sync(true)); navigator.storage?.persist?.().catch(() => {}); return; }
  gate('wait', '');
  try {
    const slow = setTimeout(() => gate('wait', 'Bringing your Day Lab over…'), 1200);
    try { await bringOver(); } finally { clearTimeout(slow); }
    await sync(true); if (!live) throw new Error('offline');
  } catch { started = false; gate('retry', navigator.onLine ? 'Couldn’t reach Quest. Check your connection and try again.' : 'Quest needs a connection the first time you open it on a device. After that it works offline.'); return; }
  open(); navigator.storage?.persist?.().catch(() => {});
}
let retry = start;
$('gate-b').onclick = async () => {
  if ($('gate').dataset.s === 'retry') return retry();
  $('gate-b').disabled = true;
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: {
    redirectTo: window.daylabNative ? 'daylab://auth/callback' : location.origin + '/auth/callback', queryParams: { prompt: 'select_account' } } });
  if (error) { $('gate-b').disabled = false; gate('out', 'Sign-in didn’t open. Try again.'); }
};
// Email links are asked for by a client that keeps nothing itself, so the link works in whatever browser
// the mail app opens it in, not only in the one that asked.
const mailer = createClient(cfg.url, cfg.key, { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const canMail = cfg.email || new URLSearchParams(location.search).has('email');
if (canMail) $('gate').dataset.mail = '';
let sentTo = '';
const why = e => ({
  email_address_not_authorized: 'Email sign-in isn’t open yet. Use Google for now.',
  over_email_send_rate_limit: 'Too many emails just now. Wait a minute and try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes.',
  unexpected_failure: 'The email couldn’t be sent. Try again in a few minutes, or use Google.',
  otp_expired: 'That code is wrong or has expired. Check it or ask for a new one.',
  email_address_invalid: 'That email address doesn’t look right.', validation_failed: 'That email address doesn’t look right.',
}[e?.code] || 'That didn’t work. Check your connection and try again.');
const mode = m => { $('gate-g').textContent = m === 'sent' ? 'Sign in' : 'Email me a sign-in link'; };
$('gate-f').onsubmit = async ev => {
  ev.preventDefault(); const b = $('gate-g'); if (b.disabled) return;
  if ($('gate').dataset.s === 'sent') {
    const token = $('gate-c').value.replace(/\D/g, ''); if (token.length < 6) { gate('sent', 'Type the code from the email, or tap the link in it.'); return; }
    b.disabled = true; const { data, error } = await sb.auth.verifyOtp({ email: sentTo, token, type: 'email' }); b.disabled = false;
    if (error || !data.session) { gate('sent', why(error)); return; }
    setSession(data.session); start(); return;
  }
  const email = $('gate-e').value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) { gate('out', 'That email address doesn’t look right.'); return; }
  b.disabled = true; const { error } = await mailer.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + '/auth/callback' } }); b.disabled = false;
  if (error) { gate('out', why(error)); return; }
  sentTo = email; mode('sent'); gate('sent', `Check your email. We sent a sign-in link to ${email}.`); $('gate-c').value = ''; $('gate-c').focus();
};
if (native) {
  $('gate').dataset.native = '';
  $('gate-l').onclick = () => solo();
  $('gate-a').onclick = async () => {
    $('gate-a').disabled = true;
    try {
      const a = await apple_(); gate('wait', '');
      const { data, error } = await sb.auth.signInWithIdToken({ provider: 'apple', token: a.token, nonce: a.nonce }); if (error) throw error;
      if (a.name && !data.user.user_metadata?.full_name) await sb.auth.updateUser({ data: { full_name: a.name } }).catch(() => {}); // Apple only says the name once
      setSession((await sb.auth.getSession()).data.session); start();
    } catch (e) { gate('out', e.off ? '' : 'Signing in with Apple didn’t work. Try again, or use another way.'); }
    $('gate-a').disabled = false;
  };
}
$('gate-x').onclick = () => { mode('out'); gate('out', ''); $('gate-e').focus(); };
async function forget() {
  const uid = session.user.id;
  started = false; await within(sb.auth.signOut({ scope: 'local' }), 5000).catch(() => {});
  for (const c of document.cookie.split('; ')) { const n = c.split('=')[0]; if (n.startsWith('sb-')) document.cookie = `${n}=; path=/; max-age=0`; }
  for (const k of Object.keys(localStorage)) if (k.startsWith('quest-out:' + uid) || k === delKey() || k === 'quest-user' || k === 'quest-seen' || k === 'quest-px' || k === 'daylab:token' || k === 'quest-plan') localStorage.removeItem(k);
  await store.wipe(uid).catch(() => {}); await caches?.delete('quest-photos').catch(() => {}); location.reload();
}
// Signing out clears this device, so make sure nothing is only here.
let sure = false;
$('q-out').onclick = async () => {
  if (alone_) { localStorage.removeItem('quest-local'); location.reload(); return; } // on this device only: "Sign in"
  const b = $('q-out').firstElementChild;
  if ((waiting().length || left.size) && !sure) { b.textContent = 'Saving…'; await sync(true); if (waiting().length || left.size) { sure = true; b.textContent = 'Not synced yet. Sign out and lose those changes?'; return; } }
  await forget();
};
sb.auth.onAuthStateChange((ev, s) => {
  if (ev === 'SIGNED_OUT' && started) { setSession(null); localStorage.removeItem('quest-user'); location.reload(); return; }
  if (s && session && s.user.id !== session.user.id) { location.reload(); return; } // someone else signed in from another tab
  if (s) setSession(s);
});
// The link in the email opens this page with a one-time token, and this page trades it for a session.
// A failed connection keeps the token, so "Try again" can still use it.
async function useToken() {
  gate('wait', 'Signing you in…');
  const { data, error } = await sb.auth.verifyOtp({ token_hash: back.get('token_hash'), type: 'email' }).catch(error => ({ data: {}, error }));
  if (data?.session) { retry = start; setSession(data.session); start(); return; }
  if (error?.code === 'otp_expired' || error?.status === 403) { retry = start; const { data: d } = await sb.auth.getSession(); if (d.session) { setSession(d.session); start(); return; } gate('out', 'That link has expired or was already used. Ask for a new one.'); return; }
  retry = useToken; gate('retry', 'Couldn’t sign you in just now. If you’re on a VPN, turn it off, then try again.');
}
(async () => {
  if (await moved()) return;
  if (back.get('token_hash')) return useToken();
  if (back.get('access_token')) {
    const { data } = await sb.auth.setSession({ access_token: back.get('access_token'), refresh_token: back.get('refresh_token') || '' }).catch(() => ({ data: {} }));
    if (data?.session) { setSession(data.session); start(); return; }
  }
  // someone was here before: open their copy straight away and check the sign-in behind it
  const u = lastUser(); if (u && !localStorage.getItem('quest-cal')) { session = { user: u }; if (await loadCopy()) { start(); return; } session = null; }
  const { data } = await within(sb.auth.getSession(), 15000).catch(() => ({ data: {} }));
  if (data.session) { setSession(data.session); start(); return; }
  if (u && !navigator.onLine) { retry = () => location.reload(); gate('retry', 'Quest needs a connection the first time you open it on a device. After that it works offline.'); return; }
  if (native && localStorage.getItem('quest-local')) { solo(); return; }
  setSession(null); gate('out', fromLink ? 'That link has expired or was already used. Ask for a new one.' : '');
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
