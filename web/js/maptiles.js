// Reading map data: PMTiles archives (one enormous file on a server, of which only the needed pieces are fetched) and
// the vector tiles inside them. Pure: `get(url, from, length)` does the fetching and is handed in, so the tests can feed it bytes.
// The formats: https://github.com/protomaps/PMTiles (version 3) and https://github.com/mapbox/vector-tile-spec (version 2).

const text = new TextDecoder();
// Whole numbers written seven bits at a time. Sums, not shifts: positions in these archives are past 32 bits.
function reader(b, i = 0, end = b.length) {
  const R = { i, end, more: () => R.i < R.end,
    int() { let v = 0, m = 1, c; do { if (R.i >= R.end) throw new Error('The map data ends too early.'); c = b[R.i++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; },
    bytes(n) { const a = R.i; R.i += n; if (R.i > R.end) throw new Error('The map data ends too early.'); return b.subarray(a, R.i); },
    skip(wire) { if (wire === 0) R.int(); else if (wire === 1) R.bytes(8); else if (wire === 2) R.bytes(R.int()); else if (wire === 5) R.bytes(4); else throw new Error('Unknown map data.'); } };
  return R;
}
export async function gunzip(b) {
  if (!(b[0] === 31 && b[1] === 139)) return b;
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

// ---- which tile

export const tileX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
export const tileY = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
export const lonOf = (x, z) => (x / 2 ** z) * 360 - 180;
export const latOf = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
// Tiles are numbered along a curve that keeps neighbours close together (a Hilbert curve), one zoom level after the other.
export function tileNumber(z, x, y) {
  let d = (4 ** z - 1) / 3;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (!ry) { if (rx) { x = s - 1 - (x & (s - 1)); y = s - 1 - (y & (s - 1)); } [x, y] = [y, x]; }
  }
  return d;
}

// ---- the archive

function directory(b) {
  const r = reader(b), n = r.int(), list = new Array(n);
  for (let i = 0, id = 0; i < n; i++) { id += r.int(); list[i] = { id, run: 0, size: 0, at: 0 }; }
  for (const e of list) e.run = r.int();
  for (const e of list) e.size = r.int();
  for (let i = 0; i < n; i++) { const v = r.int(); list[i].at = v === 0 && i ? list[i - 1].at + list[i - 1].size : v - 1; }
  return list;
}
function find(list, id) { // the last entry that starts at or before this tile
  let lo = 0, hi = list.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m].id <= id) lo = m; else hi = m - 1; }
  const e = list[lo];
  return e && e.id <= id && (e.run === 0 || id < e.id + e.run) ? e : null;
}
export async function openArchive(url, get) {
  const head = await get(url, 0, 16384), v = new DataView(head.buffer, head.byteOffset, head.byteLength), long = (i) => v.getUint32(i, true) + v.getUint32(i + 4, true) * 4294967296;
  if (text.decode(head.subarray(0, 7)) !== 'PMTiles' || head[7] !== 3) throw new Error('The map server sent something else than a map.');
  const rootAt = long(8), rootSize = long(16), leaves = long(40), data = long(56), dirs = new Map();
  const root = directory(await gunzip(rootAt + rootSize <= head.length ? head.subarray(rootAt, rootAt + rootSize) : await get(url, rootAt, rootSize)));
  return { minZoom: head[100], maxZoom: head[101],
    async tile(z, x, y) { // the tile's bytes, or null where the map is empty
      const id = tileNumber(z, x, y);
      let list = root;
      for (let depth = 0; depth < 4; depth++) {
        const e = find(list, id);
        if (!e) return null;
        if (e.run) return gunzip(await get(url, data + e.at, e.size));
        if (!dirs.has(e.at)) dirs.set(e.at, get(url, leaves + e.at, e.size).then(gunzip).then(directory));
        list = await dirs.get(e.at);
      }
      return null;
    } };
}

// ---- a vector tile

// { layer: { extent, shapes: [{ type, props, rings }] } } for the layers asked for. type 1 = points, 2 = lines, 3 = areas;
// a ring is [x0, y0, x1, y1, …] in the tile's own units, 0 to `extent`, y downwards.
export function readTile(b, layers) {
  const out = {}, r = reader(b);
  while (r.more()) {
    const k = r.int();
    if (k !== 26) { r.skip(k & 7); continue; }
    const from = r.bytes(r.int()), L = reader(from), keys = [], values = [], raw = [];
    let name = '', extent = 4096;
    while (L.more()) {
      const t = L.int();
      if (t === 10) { name = text.decode(L.bytes(L.int())); if (!layers.includes(name)) break; }
      else if (t === 18) raw.push(L.bytes(L.int()));
      else if (t === 26) keys.push(text.decode(L.bytes(L.int())));
      else if (t === 34) values.push(value(L.bytes(L.int())));
      else if (t === 40) extent = L.int();
      else L.skip(t & 7);
    }
    if (layers.includes(name)) out[name] = { extent, shapes: raw.map((q) => shape(q, keys, values)) };
  }
  return out;
}
function value(b) {
  const r = reader(b), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (r.more()) {
    const t = r.int();
    if (t === 10) return text.decode(r.bytes(r.int()));
    if (t === 21) return v.getFloat32(r.i, true);
    if (t === 25) return v.getFloat64(r.i, true);
    if (t === 32 || t === 40) return r.int();
    if (t === 48) { const n = r.int(); return n % 2 ? -(n + 1) / 2 : n / 2; }
    if (t === 56) return !!r.int();
    r.skip(t & 7);
  }
  return null;
}
function shape(b, keys, values) {
  const r = reader(b), props = {}, rings = [];
  let type = 0;
  while (r.more()) {
    const t = r.int();
    if (t === 18) { const p = r.bytes(r.int()), q = reader(p); while (q.more()) { const k = keys[q.int()]; props[k] = values[q.int()]; } }
    else if (t === 24) type = r.int();
    else if (t === 34) {
      const q = reader(r.bytes(r.int())), step = () => { const n = q.int(); return n % 2 ? -(n + 1) / 2 : n / 2; };
      let x = 0, y = 0, ring = null;
      while (q.more()) {
        const c = q.int(), what = c & 7, n = c >>> 3;
        if (what === 7) continue; // closes an area: every area is closed anyway
        for (let i = 0; i < n; i++) { x += step(); y += step(); if (what === 1 && !(type === 1 && ring)) rings.push(ring = []); ring.push(x, y); }
      }
    } else r.skip(t & 7);
  }
  return { type, props, rings };
}
// The newest release in the listing of a bucket's folder: "…<Prefix>tiles/2026-12-16.0/</Prefix>…"
export const newest = (xml) => [...String(xml).matchAll(/<Prefix>([^<]*?(\d{4}-\d\d-\d\d)\.(\d+)\/)<\/Prefix>/g)].map((m) => ({ path: m[1], key: m[2] + '.' + m[3].padStart(4, '0') })).sort((a, b) => (a.key < b.key ? 1 : -1)).map((m) => m.path)[0] || null;
