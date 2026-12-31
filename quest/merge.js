// Three-way merge for Quest's documents: base is what both sides started from, ours is this device's version,
// theirs is what the server has now. Each side's changes are kept; only a true clash (the same field changed
// two ways) has to pick, and then the later edit wins. Writing in the journal never loses: both versions stay.
const nil = v => v === undefined || v === null, plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
export function eq(a, b) {
  if (nil(a) || nil(b)) return nil(a) && nil(b);
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => eq(a[k], b[k]));
}
const obj = (b, o, t, rules, later) => {
  const out = {}; b = b || {};
  for (const k of new Set([...Object.keys(t), ...Object.keys(o)])) {
    const B = b[k], O = o[k], T = t[k];
    out[k] = eq(O, B) ? T : eq(T, B) || eq(O, T) ? O : rules?.[k] ? rules[k](B, O, T, later) : plain(O) && plain(T) ? obj(plain(B) ? B : {}, O, T, null, later) : later ? O : T;
    if (out[k] === undefined) delete out[k];
  }
  return out;
};
// days ticked: add what either side added, remove what either side removed
const set = (B, O, T) => { const b = new Set(B || []), o = new Set(O || []), t = new Set(T || []); return [...new Set([...o, ...t])].filter(x => o.has(x) && t.has(x) || !b.has(x)).sort(); };
const count = (B, O, T, later) => [O, T].every(Number.isFinite) ? Math.max(0, T + O - (Number.isFinite(B) ? B : 0)) : later ? O : T;
const max = (B, O, T) => (O > T ? O : T);
const hash = s => { let h = 5381; for (const c of String(s)) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
// lists of things with an id. An item edited on one side and deleted on the other stays.
const list = (key, rules, words) => (B, O, T, later) => {
  const m = a => new Map((a || []).filter(plain).map(x => [x[key], x])), b = m(B), o = m(O), t = m(T), kept = new Map(), extra = new Map();
  for (const id of new Set([...t.keys(), ...o.keys()])) {
    const x = b.get(id), y = o.get(id), z = t.get(id);
    if (y && z) {
      let ours = later, z2 = z;
      if (words && !eq(y[words], z[words]) && !eq(y[words], x?.[words]) && !eq(z[words], x?.[words])) {
        const p = String(y[words] ?? ''), q = String(z[words] ?? '');
        ours = p.includes(q) || !q.includes(p); z2 = { ...z, [words]: ours ? p : q };
        if (ours && !p.includes(q)) { const { imgs, ...copy } = z, cid = String(id).split('~')[0] + '~' + hash(q); if (q.trim() && !t.has(cid) && !o.has(cid)) extra.set(id, { ...copy, [key]: cid }); }
      }
      const r = obj(x, y, z2, rules, ours); if (words && z2 !== z) r[words] = z2[words];
      kept.set(id, r);
    } else if (!x || !eq(y || z, x)) kept.set(id, y || z);
  }
  const both = a => [...a.keys()].filter(id => b.has(id) && o.has(id) && t.has(id)), moved = both(o).join('\n') !== both(b).join('\n');
  const [lead, other] = (moved ? [o, t] : [t, o]).map(a => [...a.keys()]), order = lead.filter(id => kept.has(id));
  other.forEach((id, i) => { if (!kept.has(id) || order.includes(id)) return; let at = -1; for (let j = i - 1; j >= 0 && at < 0; j--) at = order.indexOf(other[j]); order.splice(at < 0 && i ? order.length : at + 1, 0, id); });
  return order.flatMap(id => extra.has(id) ? [kept.get(id), extra.get(id)] : [kept.get(id)]);
};
const RULES = {
  habits: { days: set, log: list('from') },
  tasks: { subs: list('id') },
  goals: { count },
  journal: { lines: list('id', { imgs: list('id') }, 't'), updatedAt: max },
};
// journal days from before lines had ids
const lined = d => d && !d.lines && d.text ? { ...d, lines: String(d.text).split('\n').filter(x => x.trim()).map((t, i) => ({ id: 'o' + i, t, k: 'note' })) } : d;
export function merge(kind, base, ours, theirs, later) {
  if (kind === 'journal') [base, ours, theirs] = [base, ours, theirs].map(lined);
  const r = obj(base, ours, theirs, RULES[kind], later);
  if (kind === 'journal') { r.lines = r.lines || []; delete r.text; }
  if ('done' in r && !nil(r.done)) { if (!r.done) { if (r.doneOn) r.doneOn = null; } else if (!r.doneOn) r.doneOn = ours.doneOn || theirs.doneOn || null; }
  return r;
}
