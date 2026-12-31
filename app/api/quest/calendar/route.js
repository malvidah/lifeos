import { withAuth } from '../../_lib/auth.js';
import { withGoogleToken } from '../../_lib/google.js';
import { fromGoogle, toGoogle, isPlan } from '@/lib/questCalendar.js';

// Quest's calendar tab. Uses the Google connection classic Day Lab already stores.
const API = 'https://www.googleapis.com/calendar/v3';
const DATE = /^\d{4}-\d{2}-\d{2}$/, ID = /^[\w.-]{1,1024}$/;
const evUrl = (cal, id = '') => `${API}/calendars/${encodeURIComponent(cal)}/events${id && '/' + encodeURIComponent(id)}`;
const google = (token, url, method = 'GET', body) => fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })
  .then(async r => ({ ok: r.ok, status: r.status, data: r.status === 204 ? null : await r.json().catch(() => null) })).catch(() => ({ ok: false, status: 502, data: null }));
const fail = r => {
  if (r.error || r.status === 401 || (r.status === 403 && /insufficient|scope/i.test(JSON.stringify(r.data || '')))) return Response.json({ error: 'connect' }, { status: 409 });
  if (r.status === 404 || r.status === 410) return Response.json({ error: 'That event is gone. It may have been deleted in Google Calendar.' }, { status: 404 });
  return Response.json({ error: 'Google Calendar didn’t answer. Try again.' }, { status: 502 });
};
const chosen = async (supabase, user) => {
  const { data } = await supabase.from('quest_docs').select('data').eq('user_id', user.id).eq('kind', 'meta').eq('id', 'calendars').maybeSingle();
  const ids = data?.data?.ids; return Array.isArray(ids) && ids.length ? ids.slice(0, 12) : ['primary'];
};

export const GET = withAuth(async (req, { supabase, user }) => {
  const q = new URL(req.url).searchParams, ids = await chosen(supabase, user);

  if (q.has('list')) {
    const r = await withGoogleToken(supabase, user.id, t => google(t, `${API}/users/me/calendarList?maxResults=100`));
    if (!r.ok) return fail(r);
    return Response.json({ calendars: (r.data?.items || []).filter(c => c.accessRole !== 'freeBusyReader' && c.summary !== '(DELETED)').map(c => ({
      id: c.primary ? 'primary' : c.id, name: c.summaryOverride || c.summary || c.id, on: ids.includes(c.primary ? 'primary' : c.id),
    })).sort((a, b) => (b.id === 'primary') - (a.id === 'primary') || b.on - a.on || a.name.localeCompare(b.name)) });
  }

  const start = q.get('start'), end = q.get('end'), plans = q.has('plans');
  if (!DATE.test(start || '') || !DATE.test(end || '') || end < start || Date.parse(end) - Date.parse(start) > 400 * 864e5) return Response.json({ error: 'bad dates' }, { status: 400 });
  // A day either side covers every time zone; the page places events on days itself.
  const from = new Date(Date.parse(start) - 864e5).toISOString(), to = new Date(Date.parse(end) + 2 * 864e5).toISOString();
  const read = async (t, cal) => {
    const out = []; let page = '', role = '';
    for (let n = 0; n < 6; n++) {
      const u = new URL(evUrl(cal));
      Object.entries({ timeMin: from, timeMax: to, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', ...(page ? { pageToken: page } : {}) }).forEach(([k, v]) => u.searchParams.set(k, v));
      const r = await google(t, u); if (!r.ok) return { ...r, cal };
      role = r.data.accessRole; out.push(...(r.data.items || [])); page = r.data.nextPageToken; if (!page) break;
    }
    return { ok: true, status: 200, cal, events: out.map(e => fromGoogle(e, cal, role)).filter(Boolean) };
  };
  const r = await withGoogleToken(supabase, user.id, async t => {
    const all = await Promise.all(ids.map(c => read(t, c))), good = all.filter(x => x.ok);
    return good.length ? { ok: true, status: 200, all } : all[0];
  });
  if (!r.ok) return fail(r);
  const events = r.all.flatMap(x => x.events || []);
  return Response.json({ events: plans ? events.filter(isPlan) : events, missing: r.all.filter(x => !x.ok).map(x => x.cal) });
});

export const POST = withAuth(async (req, { supabase, user }) => {
  const b = await req.json().catch(() => ({})), op = b.op;

  if (op === 'calendars') {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter(x => typeof x === 'string' && x.length < 300))].slice(0, 12);
    if (!ids.length) return Response.json({ error: 'Keep at least one calendar on.' }, { status: 400 });
    const { error } = await supabase.from('quest_docs').upsert({ user_id: user.id, kind: 'meta', id: 'calendars', data: { ids }, updated_at: new Date().toISOString() }, { onConflict: 'user_id,kind,id' });
    if (error) throw error;
    return Response.json({ ok: true });
  }

  const cal = op === 'add' ? 'primary' : b.cal;
  if (op !== 'add' && (!(await chosen(supabase, user)).includes(cal) || !ID.test(b.id || ''))) return Response.json({ error: 'bad event' }, { status: 400 });
  let body; try { if (op !== 'delete') body = toGoogle(b, op === 'add'); } catch (e) { if (e.bad) return Response.json({ error: e.message }, { status: 400 }); throw e; }

  const r = await withGoogleToken(supabase, user.id, async t => {
    if (op === 'add') return google(t, evUrl(cal), 'POST', body);
    // Look again before changing anything: guests may have been invited since the page loaded.
    const now = await google(t, evUrl(cal, b.id)); if (!now.ok) return now;
    if (now.data.attendees?.some(a => !a.self && !a.resource)) return { ok: true, status: 200, guests: true };
    return op === 'delete' ? google(t, evUrl(cal, b.id), 'DELETE') : google(t, evUrl(cal, b.id), 'PATCH', body);
  });
  if (r.guests) return Response.json({ error: 'Other people are invited. Change it in Google Calendar.' }, { status: 409 });
  if (!r.ok) return fail(r);
  return Response.json({ ok: true, event: op === 'delete' ? null : fromGoogle(r.data, cal, 'owner') });
});
