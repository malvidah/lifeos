// Google Calendar <-> Quest. Pure helpers, so they can be tested without Google.
const DATE = /^\d{4}-\d{2}-\d{2}$/, STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const next = d => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const prev = d => new Date(Date.parse(d + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);

/** One Google event -> the few fields Quest needs. Days are inclusive here (Google's end day is not). */
export function fromGoogle(ev, cal, role) {
  if (!ev?.start || ev.status === 'cancelled') return null;
  if (['workingLocation', 'birthday'].includes(ev.eventType)) return null;
  const me = ev.attendees?.find(a => a.self);
  if (me?.responseStatus === 'declined') return null;
  const allDay = !!ev.start.date, guests = (ev.attendees || []).some(a => !a.self && !a.resource);
  const last = allDay ? prev(ev.end?.date || next(ev.start.date)) : null;
  const meet = ev.hangoutLink || ((ev.location || '') + ' ' + (ev.description || '')).match(/https:\/\/(?:[\w.-]*zoom\.us|meet\.google\.com)\/[^\s"'<>]+/)?.[0] || null;
  return {
    id: ev.id, cal, title: ev.summary || '(no title)', allDay,
    start: allDay ? ev.start.date : ev.start.dateTime, end: allDay ? (last < ev.start.date ? ev.start.date : last) : ev.end?.dateTime || ev.start.dateTime,
    rep: !!ev.recurringEventId, color: ev.colorId || null, loc: ev.location || '', meet, link: ev.htmlLink || null,
    desc: (ev.description || '').replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim().slice(0, 2000),
    // Changing something other people were invited to belongs in Google Calendar, where they can be told about it.
    edit: ['owner', 'writer'].includes(role) && !guests && (!ev.eventType || ev.eventType === 'default') && (!ev.attendees || !!ev.organizer?.self || !!ev.creator?.self),
    guests,
  };
}

/** The year only shows big things: whole days that don't repeat. */
export const isPlan = e => e.allDay && !e.rep;

/** Quest's form -> a Google event body. Throws a readable message on bad input. */
export function toGoogle(b, creating) {
  const bad = m => { throw Object.assign(new Error(m), { bad: true }); };
  const out = {};
  if (creating || b.title !== undefined) { const t = String(b.title || '').trim(); if (!t) bad('It needs a name.'); out.summary = t.slice(0, 300); }
  if (creating || b.start !== undefined) {
    if (b.allDay) {
      if (!DATE.test(b.start) || !DATE.test(b.end || b.start)) bad('Check the dates.');
      if ((b.end || b.start) < b.start) bad('It ends before it starts.');
      out.start = { date: b.start, dateTime: null, timeZone: null }; out.end = { date: next(b.end || b.start), dateTime: null, timeZone: null };
      if (creating) out.transparency = 'transparent'; // a trip shouldn't make every day of it look busy
    } else {
      if (!STAMP.test(b.start) || !STAMP.test(b.end || '')) bad('Check the times.');
      if (b.end <= b.start) bad('It ends before it starts.');
      let tz = b.tz; try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { tz = null; } if (!tz) bad('Check the time zone.');
      out.start = { dateTime: b.start + ':00', date: null, timeZone: tz }; out.end = { dateTime: b.end + ':00', date: null, timeZone: tz };
    }
    if (creating) for (const k of ['start', 'end']) for (const f in out[k]) if (out[k][f] === null) delete out[k][f];
  }
  if (b.loc !== undefined) out.location = String(b.loc).slice(0, 500);
  if (b.desc !== undefined) out.description = String(b.desc).slice(0, 4000);
  if (b.color !== undefined) { if (b.color === null) { if (!creating) out.colorId = null; } else if (/^([1-9]|1[01])$/.test(b.color)) out.colorId = String(b.color); else bad('Pick another colour.'); }
  return out;
}
