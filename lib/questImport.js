// Turns a person's classic Day Lab rows into Quest documents.
// Pure: rows in, documents out. Ids are stable, so running it twice gives the same result.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  ENT[e] ?? (/^#x/i.test(e) ? String.fromCodePoint(parseInt(e.slice(2), 16)) : /^#\d/.test(e) ? String.fromCodePoint(+e.slice(1)) : m));
const slug = s => s.trim().toLowerCase().replace(/\s+/g, '-');
const cap = s => s && s[0].toUpperCase() + s.slice(1);
const noon = d => Date.parse(d + 'T20:00:00Z');
const squash = s => s.replace(/\s+/g, ' ').trim();
const localDay = (iso, tz) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
  catch { return iso.slice(0, 10); }
};

function taskText(raw) {
  let t = unescape(raw || '').replace(/\{r:[^}]*\}|\{h:[^}]*\}|@\d{4}-\d\d-\d\d/g, '').replace(/(?<!\S)\/[hrd]\b/g, '');
  t = /\bfor \{|in \{/.test(t) ? t.replace(/\{([^}]+)\}/g, '$1') : t.replace(/\{[^}]+\}/g, '');
  return squash(t);
}

export function convertTasks(tasks, tz, skipNames = []) {
  const skip = new Set(skipNames.map(n => n.trim().toLowerCase()));
  for (const t of tasks) if (/data-habit=/.test(t.html || '')) skip.add(taskText(t.text).toLowerCase());
  const keep = new Map();
  for (const t of tasks) {
    if (/data-habit=/.test(t.html || '')) continue; // habits live in their own tab
    const x = taskText(t.text), key = x.toLowerCase();
    if (x.length < 2 || skip.has(key)) continue;
    const done = !!t.done, on = done ? (t.completed_at ? localDay(t.completed_at, tz) : t.date) : null;
    const r = { id: t.id, x, project: t.project_tags?.[0] || null, date: t.date, done, on };
    const k = t.recurrence && done ? key + on : key, o = keep.get(k);
    if (!o) { keep.set(k, r); continue; }
    const rank = a => a.on || a.date; // the most recent copy speaks for all of them
    if (rank(r) > rank(o)) keep.set(k, r);
  }
  return [...keep.values()].map(r => ({
    kind: 'tasks', id: 'dl-' + r.id.slice(0, 8),
    data: { text: cap(r.x), project: r.project ? slug(r.project) : null, due: null, done: r.done, doneOn: r.on, goal: null, created: noon(r.date) || 0, rep: null, subs: [], from: null },
  }));
}

export function journalLines(content) {
  const imgs = [], caps = [];
  let c = content || '';
  c = c.replace(/<span[^>]*data-image-chip="([^"]+)"[^>]*>[\s\S]*?<\/span>\s*<span class="dl-img-chip-label"[^>]*>[\s\S]*?<\/span>\s*<\/span>/g, m => {
    imgs.push(unescape(m.match(/data-image-chip="([^"]+)"/)[1])); const l = m.match(/data-chip-label="([^"]*)"/); if (l?.[1]) caps.push(unescape(l[1])); return '';
  });
  c = c.replace(/<img[^>]*src="([^"]+)"[^>]*>/g, (m, u) => { imgs.push(unescape(u)); return ''; });
  c = c.replace(/<span[^>]*data-project-tag="([^"]+)"[^>]*>[\s\S]*?<\/span>/g, (m, p) => '#' + slug(p));
  c = c.replace(/<span[^>]*data-place-tag="([^"]+)"[^>]*>[\s\S]*?<\/span>/g, '$1');
  c = c.replace(/<span[^>]*data-trip-tag="[^"]*"[^>]*>([\s\S]*?)<\/span>/g, (m, x) =>
    x.replace(/<[^>]+>/g, '').replace(/^[^A-Za-z]+/, '').toLowerCase().replace(/(^|[^a-z])([a-z])/g, (n, a, b) => a + b.toUpperCase()));
  c = unescape(c.replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/g, '\n').replace(/<[^>]+>/g, ''));
  return { lines: c.split('\n').map(squash).filter(Boolean), imgs, caps };
}

const PHOTO = /\/journal-images\/([\w./-]+)$/;

export function convertDays({ journal = [], meals = [], workouts = [] }) {
  const days = new Map();
  const add = (d, t, k, f = {}) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(d || '')) return;
    const L = days.get(d) || days.set(d, []).get(d);
    L.push({ id: `dl${L.length}`, t, k, by: 'you', seen: t, kcal: null, protein: null, min: null, dist: null, ...f });
  };
  for (const j of journal) {
    const { lines, imgs, caps } = journalLines(j.content);
    for (const s of lines) add(j.date, s, 'note');
    const ids = imgs.map(u => u.match(PHOTO)?.[1]).filter(Boolean).map(p => ({ id: 'dl:' + p, w: 0, h: 0 }));
    if (ids.length) add(j.date, caps.join(' '), 'photo', { by: null, seen: null, imgs: ids });
  }
  for (const m of meals) {
    const t = squash(unescape((m.content || '').replace(/<[^>]+>/g, '')));
    if (t) add(m.date, cap(t), 'meal', { kcal: m.ai_calories == null ? null : Math.round(m.ai_calories), protein: m.ai_protein == null ? null : Math.round(m.ai_protein) });
  }
  const seen = new Set(), ran = new Set(workouts.filter(w => w.source === 'strava' && /Run/.test(w.title || '')).map(w => w.date));
  for (const w of workouts) {
    let t = w.title || w.type || 'Workout';
    if (w.source === 'oura') { t = t.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); t = cap(t); }
    const k = [w.date, t.toLowerCase(), w.calories, w.distance_m, w.duration_min].join('|');
    if (seen.has(k) || (w.source === 'oura' && t === 'Running' && ran.has(w.date))) continue; // the same run from two devices
    seen.add(k);
    add(w.date, t, 'workout', { min: w.duration_min ? Math.round(+w.duration_min) : null, dist: +w.distance_m ? (w.distance_m / 1609.344).toFixed(1) + ' mi' : null });
  }
  return [...days].map(([d, lines]) => ({ kind: 'journal', id: d, data: { lines, updatedAt: noon(d) } }));
}
