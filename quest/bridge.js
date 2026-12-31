// Quest was built against a small document API (window.claude.use('db' | 'user' | 'sample' | 'assets')).
// This file provides that API on top of Day Lab's own Supabase account, and handles signing in.
// Built into public/quest/bridge.js; see quest/README.md.
import { createBrowserClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

const cfg = window.__QUEST || {}, $ = id => document.getElementById(id);
// Quest has its own address now. Send browsers there, sign-in links included, but not the iPhone or Mac app (their
// sign-in returns to daylab.me), and not while this device still holds changes that haven't been saved.
const unsaved = () => { try { return Object.keys(localStorage).some(k => k.startsWith('quest-outbox-') && localStorage.getItem(k) !== '{}'); } catch { return false; } };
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
const sb = createBrowserClient(cfg.url, cfg.key);
let session = null, started = false;
const setSession = s => {
  session = s;
  // the iPhone app reads this to sync Apple Health
  try { s ? localStorage.setItem('daylab:token', s.access_token) : localStorage.removeItem('daylab:token'); } catch {}
};
const call = async (path, body) => {
  const go = t => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  const { data } = await sb.auth.getSession();
  let r = await go(data.session?.access_token);
  if (r.status === 401) { const { data: d } = await sb.auth.refreshSession(); if (d.session) r = await go(d.session.access_token); }
  if (!r.ok) throw Object.assign(new Error('request failed'), { code: r.status === 503 || r.status === 403 ? 'sampling_disabled' : 'http_' + r.status });
  return r.json();
};

/* ---------- documents ---------- */
// Every change is written to an outbox on the device first and leaves it once the server has it,
// so a change made with no signal isn't lost.
const kinds = new Map(); // kind -> { rows: Map, subs: Set, loaded }
const K = k => kinds.get(k) || kinds.set(k, { rows: new Map(), subs: new Set(), loaded: false }).get(k);
const boxKey = () => 'quest-outbox-' + session.user.id;
let box = {};
const readBox = () => { try { return JSON.parse(localStorage.getItem(boxKey()) || '{}'); } catch { return {}; } };
const saveBox = () => { try { localStorage.setItem(boxKey(), JSON.stringify(box)); } catch {} };
const split = p => { const a = p.split('/'), id = a.pop(); return [a.pop(), id]; };
const wait = ms => new Promise(r => setTimeout(r, ms));
let stamp = 0;

const emit = k => {
  const c = K(k); if (!c.loaded) return;
  const docs = [...c.rows].map(([id, data]) => ({ id, data: () => data }));
  c.subs.forEach(f => f({ docs, metadata: { fromCache: false } }));
};
async function pull(k) {
  const rows = new Map(), began = stamp;
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from('quest_docs').select('id,data').eq('user_id', session.user.id).eq('kind', k).order('id').range(i, i + 999);
    if (error) throw error;
    data.forEach(r => rows.set(r.id, r.data));
    if (data.length < 1000) break;
  }
  if (began !== stamp && K(k).loaded) return; // something was saved meanwhile; the next refresh will catch up
  for (const q in box) { const [a, id] = q.split('/'); if (a === k) box[q].d ? rows.set(id, box[q].d) : rows.delete(id); }
  const c = K(k), same = c.loaded && c.rows.size === rows.size && [...rows].every(([id, d]) => JSON.stringify(c.rows.get(id)) === JSON.stringify(d));
  c.rows = rows; c.loaded = true;
  if (!same) emit(k);
}
async function push(q) {
  const e = box[q]; if (!e) return;
  const i = q.indexOf('/'), kind = q.slice(0, i), id = q.slice(i + 1), t = sb.from('quest_docs');
  const { error } = e.d
    ? await t.upsert({ user_id: session.user.id, kind, id, data: e.d, updated_at: new Date().toISOString() }, { onConflict: 'user_id,kind,id' })
    : await t.delete().eq('user_id', session.user.id).eq('kind', kind).eq('id', id);
  if (error) throw error;
  if (box[q] === e) { delete box[q]; saveBox(); }
}
async function write(path, d) {
  const [kind, id] = split(path), q = kind + '/' + id;
  stamp++; box[q] = { d }; saveBox();
  d ? K(kind).rows.set(id, d) : K(kind).rows.delete(id);
  for (let n = 0; ; n++) try { return await push(q); } catch (e) { if (n >= 2) throw e; await wait(600 * 3 ** n); }
}
let busy = false;
async function refresh() {
  if (busy || !started || !session || document.hidden) return; busy = true;
  try { for (const q in box) await push(q); for (const k of kinds.keys()) if (K(k).subs.size) await pull(k); } catch {} finally { busy = false; }
}
addEventListener('online', refresh); addEventListener('focus', refresh); addEventListener('daylabRefresh', refresh);
document.addEventListener('visibilitychange', refresh); setInterval(refresh, 120000);

const db = {
  collection: p => ({ onSnapshot(ok, bad) { const k = p.split('/').pop(), c = K(k); c.subs.add(ok); c.loaded ? emit(k) : pull(k).catch(bad); return () => c.subs.delete(ok); } }),
  doc: p => ({ set: d => write(p, d), delete: () => write(p, null) }),
};
const user = {
  id: async () => session.user.id,
  profiles: async ([id]) => ({ [id]: { name: session.user.user_metadata?.full_name || session.user.email || '' } }),
};
// Quest hands over its whole prompt; only the journal lines go to the server, which keeps its own instructions.
const sample = { json: async p => call('/api/quest/sort', { lines: JSON.parse(p.slice(p.lastIndexOf('Lines:\n') + 7)) }) };
const assets = {
  async upload(blob, { type }) {
    const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'jpg', id = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from('quest-photos').upload(id, blob, { contentType: type, cacheControl: '31536000' });
    if (error) throw { code: /size|large/i.test(error.message) ? 'too_large' : 'upload_failed' };
    return { id };
  },
  async delete(id) { if (!id.startsWith('dl:')) await sb.storage.from('quest-photos').remove([id]); }, // classic photos stay for classic Day Lab
};
// Google Calendar. Errors carry a message the page can show; 'connect' means Google isn't linked yet.
const ask = async (path, body) => {
  const go = t => fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const { data } = await sb.auth.getSession(); let r;
  try { r = await go(data.session?.access_token); if (r.status === 401) { const { data: d } = await sb.auth.refreshSession(); if (d.session) r = await go(d.session.access_token); } } catch { throw new Error('No connection. Try again.'); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'That didn’t work. Try again.'), { code: j.error === 'connect' ? 'connect' : '' });
  return j;
};
const CAL = '/api/quest/calendar';
const calendar = {
  events: async (start, end, plans) => (await ask(`${CAL}?start=${start}&end=${end}${plans ? '&plans=1' : ''}`)).events,
  add: e => ask(CAL, { op: 'add', ...e }), change: e => ask(CAL, { op: 'change', ...e }), remove: e => ask(CAL, { op: 'delete', id: e.id, cal: e.cal }),
  calendars: async () => (await ask(CAL + '?list=1')).calendars, choose: ids => ask(CAL, { op: 'calendars', ids }),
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
window.questPhoto = id => id.startsWith('dl:')
  ? `${cfg.url}/storage/v1/object/public/journal-images/${id.slice(3)}`
  : '/api/quest/photo?id=' + encodeURIComponent(id);
window.claude = { use: async n => ({ db, user, sample, assets, calendar })[n] || null };

/* ---------- signing in ---------- */
const gate = (state, msg) => { const g = $('gate'); g.dataset.s = state; $('gate-m').textContent = msg || ''; g.hidden = state === 'done'; };
async function start() {
  if (started) return; started = true;
  box = readBox();
  gate('wait', '');
  try {
    const slow = setTimeout(() => gate('wait', 'Bringing your Day Lab over…'), 1200);
    try { await call('/api/quest/import', {}); } finally { clearTimeout(slow); }
    await keepGoogle();
    for (const q in box) await push(q).catch(() => {});
  } catch { started = false; gate('retry', 'Couldn’t reach Day Lab. Check your connection and try again.'); return; }
  const s = document.createElement('script'); s.textContent = $('quest-app').textContent; document.body.append(s);
  gate('done');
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
$('gate-x').onclick = () => { mode('out'); gate('out', ''); $('gate-e').focus(); };
$('q-out').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); setSession(null); location.reload(); };
sb.auth.onAuthStateChange((ev, s) => {
  if (ev === 'SIGNED_OUT' && started) { setSession(null); location.reload(); return; }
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
  const { data } = await sb.auth.getSession();
  if (data.session) { setSession(data.session); start(); return; }
  setSession(null); gate('out', fromLink ? 'That link has expired or was already used. Ask for a new one.' : '');
})();
