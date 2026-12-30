// "Your films": every film made in this browser, kept in the browser's own storage (IndexedDB) so that starting or
// opening another one never loses the last. The film on screen is also in localStorage, which is written at once;
// this shelf is written a moment later. Files saved with the Save button are separate, and the only real backup.

import { moveOld } from './formerly.js';

const NAME = 'swoopera-films', TABLE = 'films', make = (db) => db.createObjectStore(TABLE, { keyPath: 'id' });
const run = async (mode, fn) => (await moveOld('skycrew-films', NAME, TABLE, make), new Promise((res, rej) => {
  const o = indexedDB.open(NAME, 1);
  o.onupgradeneeded = () => make(o.result);
  o.onerror = () => rej(o.error);
  o.onsuccess = () => {
    const db = o.result, tx = db.transaction(TABLE, mode), rq = fn(tx.objectStore(TABLE));
    tx.oncomplete = () => { db.close(); res(rq.result); };
    tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); };
  };
}));

// What the shelf needs to know about a film without unpacking it.
export function filmCard(project, json, when, picture) {
  const secs = project.shots.reduce((n, s) => n + (s.keys.length ? s.keys[s.keys.length - 1].t : 0), 0);
  return { id: project.id, name: project.name || 'Untitled film', when, shots: project.shots.length, scenes: (project.scenes || []).length, secs, json, ...(picture ? { picture } : {}) };
}
// "just now", "5 minutes ago", "yesterday", "12 March"
export function ago(when, now = Date.now()) {
  if (!Number.isFinite(when)) return '';
  const m = Math.round((now - when) / 60000), day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }, days = Math.round((day(now) - day(when)) / 86400000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  if (days === 0) return `${Math.floor(m / 60)} hour${m < 120 ? '' : 's'} ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(new Date(when).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
}

export const shelf = {
  all: () => run('readonly', (s) => s.getAll()).then((list) => list.sort((a, b) => b.when - a.when)),
  get: (id) => run('readonly', (s) => s.get(id)),
  // a film stored without a picture keeps the picture it had
  put: async (card) => { if (!card.picture) { const had = await run('readonly', (s) => s.get(card.id)); if (had && had.picture) card.picture = had.picture; } return run('readwrite', (s) => s.put(card)); },
  drop: (id) => run('readwrite', (s) => s.delete(id)),
};
