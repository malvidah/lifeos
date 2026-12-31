// What Quest keeps on the device: the last copy of every document, photos waiting to upload, and calendar pages already seen.
let opening;
const open = () => opening ||= new Promise((ok, no) => {
  const r = indexedDB.open('quest', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photos'); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; r.result.onclose = () => { opening = null; }; ok(r.result); };
  r.onerror = r.onblocked = () => { opening = null; no(r.error || new Error('blocked')); };
});
const run = async (store, mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const get = (k, s = 'kv') => run(s, 'readonly', o => o.get(k));
export const put = (k, v, s = 'kv') => run(s, 'readwrite', o => o.put(v, k));
export const del = (k, s = 'kv') => run(s, 'readwrite', o => o.delete(k));
export const keys = (s = 'kv') => run(s, 'readonly', o => o.getAllKeys());
export const wipe = async uid => { for (const s of ['kv', 'photos']) for (const k of await keys(s)) if (String(k).startsWith(uid)) await del(k, s); };
