// The app was called Skycrew until 2026-12-30. Whatever it left in this browser under that name is moved to the new one,
// once: settings and the open film here, the shelf of films and the imported models when they are first asked for.
// Nothing already stored under the new name is ever written over, and the old copy goes only after the new one is safe.
const OLD = 'skycrew';

try {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(OLD + '-')) continue;
    const now = 'swoopera' + k.slice(OLD.length), v = localStorage.getItem(k);
    localStorage.removeItem(k); // first, or a big film would need room twice
    try { if (localStorage.getItem(now) === null) localStorage.setItem(now, v); } catch (e) { localStorage.setItem(k, v); throw e; }
  }
} catch { /* storage is off or full: the app starts afresh and still works */ }

const wait = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
const moves = new Map();
// Moves one table of one database. `make` creates the table where the new database has none yet.
export function moveOld(from, to, table, make) {
  if (!moves.has(from)) moves.set(from, (async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === from)) return;
    const a = await wait(indexedDB.open(from)), store = a.transaction(table).objectStore(table), keys = store.getAllKeys(), values = store.getAll();
    const ks = await wait(keys), vs = values.readyState === 'done' ? values.result : await wait(values); a.close();
    const o = indexedDB.open(to, 1); o.onupgradeneeded = () => make(o.result);
    const b = await wait(o), tx = b.transaction(table, 'readwrite'), s = tx.objectStore(table), done = new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
    ks.forEach((k, i) => { const had = s.getKey(k); had.onsuccess = () => { if (had.result === undefined) { if (s.keyPath) s.put(vs[i]); else s.put(vs[i], k); } }; });
    await done; b.close(); indexedDB.deleteDatabase(from);
  })().catch(() => {})); // it stays where it was, and is tried again next time
  return moves.get(from);
}
