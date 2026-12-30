// A real place from open map data: ground heights, buildings, roads, woods, water, and power lines round one point on the map.
// Pure: fetching and reading pictures are handed in. Two steps:
//   gatherPlace(…) asks the map servers and packs what matters into a few dozen kilobytes, which are kept inside the film;
//   placeWorld(…) turns that back into a landscape with the same shape as the invented ones in terrain.js.
//
// Set axes as everywhere: x east, z south, meters from the middle of the set; the ground in the middle is height 0.
// What is real and what is not: outlines and roads are mapped, usually good to a meter or two. Heights of the ground come from
// surveys with a point every 10 to 30 m. Many buildings have no height on the map: theirs is a guess and marked as one.
// Woods are real, but where each tree in them stands is made up. Wires are drawn on maps now and then, never all of them.

import { bytesToBase64, base64ToBytes } from './model.js';
import { tileX, tileY, lonOf, latOf, openArchive, readTile, newest } from './maptiles.js';
import { metresPerDegree } from './path.js';

export const HEIGHTS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/', SHAPES = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com/';
export const CREDIT = '© OpenStreetMap contributors, Overture Maps Foundation. Land cover: ESA WorldCover 2021. Ground heights: Mapzen/AWS terrain tiles, from USGS, NOAA, Copernicus, and national surveys.';
export const NEAR = 504, STEP = 8, FAR = 1700, WIDE = 50; // the detailed middle and its grid; the surroundings and theirs
const N = (NEAR * 2) / STEP + 1, M = (FAR * 2) / WIDE + 1, REACH = 720; // buildings are kept a little past the detailed middle, so the view does not end at its edge
export const GROUND = { grass: 0, wood: 1, scrub: 2, crop: 3, bare: 4, sand: 5, water: 6, paved: 7, pitch: 8, snow: 9, marsh: 10 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// "40.4168, -3.7038", or a link copied from a maps site. { lat, lon } or null.
export function readPoint(text) {
  const s = String(text).trim(), ok = (a, b) => { const lat = Number(a), lon = Number(b); return a !== '' && b !== '' && Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null; };
  const D = '(-?\\d{1,3}(?:\\.\\d+)?)';
  for (const re of [new RegExp(`!3d${D}!4d${D}`), new RegExp(`@${D},${D}`), new RegExp(`[?&](?:q|ll|query|center|coordinate|destination)=(?:loc:)?${D}(?:,|%2C)\\+?${D}`, 'i'), new RegExp(`#map=\\d+(?:\\.\\d+)?/${D}/${D}`), new RegExp(`mlat=${D}&mlon=${D}`)]) { const m = re.exec(s); if (m) return ok(m[1], m[2]); }
  if (/^https?:/i.test(s)) return null;
  const dms = [...s.matchAll(/(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*["″]\s*)?([NSEWO])/gi)];
  if (dms.length === 2) { const v = (m) => (Number(m[1]) + Number(m[2] || 0) / 60 + Number(m[3] || 0) / 3600) * (/[SWO]/i.test(m[4]) ? -1 : 1), a = dms.find((m) => /[NS]/i.test(m[4])), b = dms.find((m) => /[EWO]/i.test(m[4])); return a && b ? ok(v(a), v(b)) : null; }
  const m = new RegExp(`^\\(?\\s*${D}\\s*[,;\\s]\\s*${D}\\s*\\)?$`).exec(s);
  return m ? ok(m[1], m[2]) : null;
}

// ---- shapes

const area2 = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a; }; // twice the area, with a sign
export function insideRing(r, x, z) { let on = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) on = !on; return on; }
const insideArea = (rings, x, z) => insideRing(rings[0], x, z) && !rings.some((r, i) => i && insideRing(r, x, z));
const toSegment = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
export function toEdge(r, x, z, closed = true) { let d = Infinity; for (let i = closed ? 0 : 2, j = closed ? r.length - 2 : 0; i < r.length; j = i, i += 2) d = Math.min(d, toSegment(x, z, r[j], r[j + 1], r[i], r[i + 1])); return d; }
// Cuts a ring to the square from -s to s, one side after the other.
export function cutRing(r, s) {
  for (const [k, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const out = [], n = r.length, into = (i) => r[i + k] * sign <= s;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, a = into(i), b = into(j);
      if (a) out.push(r[i], r[i + 1]);
      if (a !== b) { const f = (s * sign - r[i + k]) / (r[j + k] - r[i + k]); out.push(k ? r[i] + (r[j] - r[i]) * f : s * sign, k ? s * sign : r[i + 1] + (r[j + 1] - r[i + 1]) * f); }
    }
    r = out; if (r.length < 6) return [];
  }
  return r;
}
// Leaves out points that add less than `tol` meters.
export function thin(r, tol, closed = true) {
  const n = r.length / 2; if (n < (closed ? 4 : 3)) return r;
  const keep = new Uint8Array(n), run = (a, b) => { let far = 0, at = -1; for (let i = a + 1; i < b; i++) { const d = toSegment(r[i * 2], r[i * 2 + 1], r[a * 2], r[a * 2 + 1], r[b * 2], r[b * 2 + 1]); if (d > far) { far = d; at = i; } } if (far > tol) { keep[at] = 1; run(a, at); run(at, b); } };
  keep[0] = keep[n - 1] = 1;
  if (closed) { let far = 0, at = 0; for (let i = 1; i < n; i++) { const d = Math.hypot(r[i * 2] - r[0], r[i * 2 + 1] - r[1]); if (d > far) { far = d; at = i; } } keep[at] = 1; run(0, at); run(at, n - 1); } else run(0, n - 1);
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(r[i * 2], r[i * 2 + 1]);
  return closed && out.length < 6 ? r : out;
}

// ---- numbers as text: whole numbers of 16 bits, lengths in decimeters

const pack = (list) => { const a = Int16Array.from(list, (v) => clamp(Math.round(v), -32768, 32767)); return bytesToBase64(new Uint8Array(a.buffer)); };
const unpack = (text) => { const b = base64ToBytes(text); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~1))); };

// ---- what the map calls things

const COVER = { forest: 1, mangrove: 1, shrub: 2, grass: 0, crop: 3, barren: 4, snow: 9, urban: 7, wetland: 10, moss: 2 };
function groundOf(layer, p) {
  const s = p.subtype, c = p.class;
  if (layer === 'water') return ['spring', 'physical', 'wastewater'].includes(s) || c === 'swimming_pool' && 0 ? -1 : 6;
  if (layer === 'land_cover') return COVER[s] ?? -1;
  if (layer === 'land') return s === 'forest' ? 1 : s === 'shrub' ? 2 : s === 'grass' ? 0 : s === 'sand' || c === 'beach' ? 5 : s === 'rock' || c === 'bare_rock' || c === 'scree' ? 4 : s === 'wetland' ? 10 : s === 'glacier' ? 9 : -1;
  if (layer === 'land_use') return c === 'pitch' || s === 'golf' && c !== 'golf_course' && c !== 'bunker' ? 8 : c === 'bunker' ? 5 : s === 'park' || c === 'grass' || c === 'garden' || c === 'golf_course' || c === 'recreation_ground' || c === 'cemetery' || c === 'meadow' ? 0 : s === 'agriculture' ? 3 : c === 'parking' || s === 'pedestrian' || c === 'plaza' ? 7 : -1;
  if (layer === 'infrastructure') return c === 'parking' || s === 'pedestrian' || c === 'runway' || c === 'taxiway' || c === 'apron' || c === 'helipad' ? 7 : -1;
  return -1;
}
const ROAD = { motorway: 14, trunk: 12, primary: 10, secondary: 9, tertiary: 8, residential: 6.5, unclassified: 6, living_street: 6, service: 4, unknown: 4, pedestrian: 5, track: 3, cycleway: 2.5, footway: 1.8, path: 1.4, steps: 1.8, bridleway: 1.8 };
// How high a building is: [meters, is that a guess?]
function heightOf(p, size) {
  if (p.height > 0) return [Math.min(p.height, 830), false];
  if (p.num_floors > 0) return [Math.min(p.num_floors * 3.2 + 1, 830), true];
  const c = p.class;
  return [c === 'garage' || c === 'garages' || c === 'shed' || c === 'carport' || c === 'hut' ? 3 : size < 40 ? 3.5 : c === 'church' || c === 'cathedral' ? 16 : c === 'apartments' || c === 'office' || c === 'hotel' ? 13 : size > 1500 ? 9 : 7, true];
}

// Asks for everything round a point. `get(url, from, length)` gives bytes (without `from`: the whole answer), `pixels(bytes)` a picture as
// { w, h, rgba }, `say(text, part)` is told how it is going. Returns what the film keeps, see placeWorld.
export async function gatherPlace({ lat, lon, name }, { get, pixels, say = () => {} }) {
  const K = metresPerDegree(lat), X = (lo) => ((((lo - lon + 540) % 360) + 360) % 360 - 180) * K.lon, Z = (la) => (lat - la) * K.lat;
  const tiles = (z, reach) => { const a = reach / K.lon, b = reach / K.lat, out = [], n = 2 ** z; for (let y = Math.floor(tileY(lat + b, z)); y <= Math.floor(tileY(lat - b, z)); y++) for (let x = Math.floor(tileX(lon - a, z)); x <= Math.floor(tileX(lon + a, z)); x++) if (y >= 0 && y < n) out.push([((x % n) + n) % n, y, x]); return out; };
  // ---- ground heights: pictures whose colors are numbers
  say('Fetching the shape of the ground…', 0.02);
  const heights = async (z, reach) => { const T = new Map(); await Promise.all(tiles(z, reach).map(async ([x, y, col]) => T.set(col + ',' + y, await pixels(await get(`${HEIGHTS}${z}/${x}/${y}.png`)))));
    const at = (px, py) => { const cx = Math.floor(px / 256), cy = Math.floor(py / 256), t = T.get(cx + ',' + cy); if (!t) return NaN; const i = ((py - cy * 256) * t.w + (px - cx * 256)) * 4; return t.rgba[i] * 256 + t.rgba[i + 1] + t.rgba[i + 2] / 256 - 32768; };
    return (x, zz) => { const px = tileX(lon + x / K.lon, z) * 256 - 0.5, py = tileY(lat - zz / K.lat, z) * 256 - 0.5, i = Math.floor(px), j = Math.floor(py), f = px - i, g = py - j; const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)], good = q.filter(Number.isFinite), m = good.length ? good[0] : 0, [a, b, c, d] = q.map((v) => (Number.isFinite(v) ? v : m)); return (a + (b - a) * f) * (1 - g) + (c + (d - c) * f) * g; }; };
  const [fine, coarse] = await Promise.all([heights(14, NEAR + 20), heights(12, FAR + 60)]);
  // ---- what stands on it
  say('Asking for the newest map…', 0.2);
  const release = newest(new TextDecoder().decode(await get(`${SHAPES}?list-type=2&delimiter=/&prefix=tiles/`)));
  if (!release) throw new Error('The map server does not say which map is the newest.');
  let done = 0, all = 1; const step = () => say('Fetching buildings, roads, woods, and water…', 0.22 + (0.7 * ++done) / all);
  const layer = async (file, reach, names) => {
    const a = await openArchive(`${SHAPES}${release}${file}.pmtiles`, get), z = a.maxZoom, list = tiles(z, reach); all += list.length;
    const got = await Promise.all(list.map(async ([x, y, col]) => { const b = await a.tile(z, x, y); step(); return b ? { col, y, z, layers: readTile(b, names) } : null; }));
    const out = [];
    for (const t of got) if (t) for (const [n, L] of Object.entries(t.layers)) for (const s of L.shapes) { // tile units -> meters from the middle
      out.push({ layer: n, type: s.type, p: s.props, rings: s.rings.map((r) => { const q = new Array(r.length); for (let i = 0; i < r.length; i += 2) { q[i] = X(lonOf(t.col + r[i] / L.extent, z)); q[i + 1] = Z(latOf(t.y + r[i + 1] / L.extent, z)); } return q; }) });
    }
    return out;
  };
  const [houses, land, ways] = await Promise.all([layer('buildings', REACH, ['building']), layer('base', FAR, ['land', 'land_cover', 'land_use', 'water', 'infrastructure']), layer('transportation', NEAR, ['segment'])]);
  say('Putting it together…', 0.95);
  return packPlace({ name, lat, lon, release: (/\d{4}-\d\d-\d\d/.exec(release) || [''])[0] }, fine, coarse, houses, land, ways);
}

// An area in a tile may have several outlines, each with its own holes: outlines turn one way, holes the other.
function areas(rings) { const out = []; let sign = 0; for (const r of rings) { if (r.length < 6) continue; const a = area2(r); if (!a) continue; if (!sign) sign = Math.sign(a); if (Math.sign(a) === sign) out.push([r]); else if (out.length) out[out.length - 1].push(r); } return out; }

export function packPlace(about, fine, coarse, houses, land, ways) {
  // the sea: heights on the map go on below it, but a drone sees only the surface
  const sea = land.some((s) => s.layer === 'water' && s.p.subtype === 'ocean' && s.type === 3);
  const zero = Math.max(sea ? 0 : -1e9, fine(0, 0)), up = (h) => (sea ? Math.max(h, -1) : h) - zero;
  const near = [], far = [], kinds = new Uint8Array(M * M);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) near.push(up(fine(-NEAR + i * STEP, -NEAR + j * STEP)) * 10);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) far.push(up(coarse(-FAR + i * WIDE, -FAR + j * WIDE)) * 10);
  // ---- the ground: land cover first, then what people made of it, water last; big areas under small ones
  const ORDER = { land_cover: 0, land_use: 1, land: 2, infrastructure: 3, water: 4 }, cover = [];
  for (const s of land) if (s.type === 3 && s.layer in ORDER) { const kind = groundOf(s.layer, s.p); if (kind >= 0) for (const a of areas(s.rings)) cover.push({ kind, order: ORDER[s.layer] + (kind === 1 ? 0.5 : 0), size: Math.abs(area2(a[0])) / 2, rings: a }); }
  cover.sort((a, b) => a.order - b.order || b.size - a.size);
  for (const c of cover) { if (c.size < WIDE * WIDE) continue; const r = c.rings[0]; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
    for (let j = Math.max(0, Math.ceil((z0 + FAR) / WIDE)); j <= Math.min(M - 1, Math.floor((z1 + FAR) / WIDE)); j++) for (let i = Math.max(0, Math.ceil((x0 + FAR) / WIDE)); i <= Math.min(M - 1, Math.floor((x1 + FAR) / WIDE)); i++) if (insideArea(c.rings, -FAR + i * WIDE, -FAR + j * WIDE)) kinds[j * M + i] = c.kind; }
  let patches = cover.map((c) => ({ ...c, rings: [cutRing(c.rings[0], NEAR), ...c.rings.slice(1).map((r) => cutRing(r, NEAR))].filter((r, i) => !i || r.length >= 6) })).filter((c) => c.rings[0].length >= 6 && Math.abs(area2(c.rings[0])) / 2 > 12);
  if (patches.length > 900) { const least = patches.map((c) => Math.abs(area2(c.rings[0]))).sort((a, b) => b - a)[900]; patches = patches.filter((c) => Math.abs(area2(c.rings[0])) > least); }
  const ground = []; for (const c of patches) { ground.push(c.kind, c.rings.length); for (const r of c.rings.map((q) => thin(q, 0.6))) ground.push(r.length / 2, ...r.map((v) => v * 10)); }
  // ---- buildings: the nearest ones, and tall ones further off
  const seen = [], tag = new Set();
  for (const s of houses) if (s.type === 3 && !s.p.is_underground) for (const a of areas(s.rings)) {
    const r = a[0]; let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; } cx /= r.length / 2; cz /= r.length / 2;
    const size = Math.abs(area2(r)) / 2, [h, guess] = heightOf(s.p, size), d = Math.hypot(cx, cz), key = `${s.p.id}|${Math.round(cx)}|${Math.round(cz)}`;
    if (size < 6 || tag.has(key) || d > (h > 30 ? 1.6 : 1) * REACH) continue;
    tag.add(key); seen.push({ d: d - (h > 30 ? 200 : 0), h, guess, r: thin(r, 0.35), low: s.p.min_height > 0 && s.p.min_height < h ? s.p.min_height : 0 });
  }
  seen.sort((a, b) => a.d - b.d);
  const blocks = []; let guessed = 0, count = 0;
  for (const b of seen.slice(0, 2200)) { blocks.push(b.r.length / 2, b.h * 10, b.guess ? 1 : 0, b.low * 10, ...b.r.map((v) => v * 10)); count++; if (b.guess) guessed++; }
  // ---- roads and paths, power lines, single trees
  const roads = [], wires = [], trees = [], within = (r, s) => { const out = []; let run = null; for (let i = 0; i + 3 < r.length; i += 2) { const on = Math.min(r[i], r[i + 2]) < s && Math.max(r[i], r[i + 2]) > -s && Math.min(r[i + 1], r[i + 3]) < s && Math.max(r[i + 1], r[i + 3]) > -s; if (on) { if (!run) out.push(run = [r[i], r[i + 1]]); run.push(r[i + 2], r[i + 3]); } else run = null; } return out; };
  const streets = ways.filter((s) => s.type === 2 && (s.p.subtype === 'road' || s.p.subtype === 'rail') && !/is_tunnel/.test(String(s.p.road_flags || s.p.rail_flags || ''))).map((s) => ({ w: s.p.subtype === 'rail' ? 3 : ROAD[s.p.class] || 4, kind: s.p.subtype === 'rail' ? 2 : ['footway', 'path', 'steps', 'track', 'bridleway'].includes(s.p.class) ? 1 : 0, rings: s.rings })).sort((a, b) => a.w - b.w);
  for (const s of streets) for (const r of s.rings) for (const q of within(r, NEAR)) { const t = thin(q, 0.5, false); if (roads.length + t.length < 40000) roads.push(t.length / 2, s.w * 10, s.kind, ...t.map((v) => v * 10)); }
  for (const s of land) if (s.layer === 'infrastructure' && s.type === 2 && (s.p.class === 'power_line' || s.p.class === 'minor_line' || s.p.subtype === 'aerialway')) for (const r of s.rings) for (const q of within(r, FAR)) { const t = thin(q, 1, false); wires.push(t.length / 2, s.p.class === 'minor_line' ? 120 : 350, 0, ...t.map((v) => v * 10)); }
  for (const s of land) if (s.layer === 'land' && s.type === 1 && s.p.subtype === 'tree') for (const r of s.rings) for (let i = 0; i < r.length; i += 2) if (Math.abs(r[i]) < NEAR && Math.abs(r[i + 1]) < NEAR && trees.length < 3000) trees.push(r[i] * 10, r[i + 1] * 10);
  return { v: 1, ...about, elevation: Math.round(zero * 10) / 10, sea: sea ? Math.round(-zero * 10) / 10 : null, count, guessed, wired: wires.length > 0,
    near: pack(near), far: pack(far), kinds: bytesToBase64(kinds), ground: pack(ground), blocks: pack(blocks), roads: pack(roads), wires: pack(wires), trees: pack(trees) };
}
export const soundPlace = (d) => { try { return !!d && d.v === 1 && Number.isFinite(d.lat) && Number.isFinite(d.lon) && unpack(d.near).length === N * N && unpack(d.far).length === M * M && base64ToBytes(d.kinds).length === M * M && ['ground', 'blocks', 'roads', 'wires', 'trees'].every((k) => typeof d[k] === 'string' && unpack(d[k]) && true); } catch { return false; } };

// ---- back into a landscape

const lines = (text) => { const a = unpack(text), out = []; for (let i = 0; i + 3 <= a.length;) { const n = a[i]; if (n < 1 || i + 3 + n * 2 > a.length) break; out.push({ w: a[i + 1] / 10, kind: a[i + 2], r: Array.from(a.subarray(i + 3, i + 3 + n * 2), (v) => v / 10) }); i += 3 + n * 2; } return out; };
// A grid of boxes over the map, each knowing the things that reach into it.
function finder(list, cell, box) { const g = new Map(); for (const o of list) { const [x0, z0, x1, z1] = box(o); for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) { const k = i * 100003 + j; if (g.has(k)) g.get(k).push(o); else g.set(k, [o]); } } const none = []; return (x, z) => g.get(Math.floor(x / cell) * 100003 + Math.floor(z / cell)) || none; }
const extent = (r, m) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return [x0 - m, z0 - m, x1 + m, z1 + m]; };

export function placeWorld(id, d, shapes) { // `shapes`: how big the kinds of tree are (TREE_SHAPES in terrain.js)
  const near = unpack(d.near), far = unpack(d.far), kinds = base64ToBytes(d.kinds);
  const grid = (a, n, half, step) => (x, z) => { const u = clamp((x + half) / step, 0, n - 1.000001), v = clamp((z + half) / step, 0, n - 1.000001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * n + i; return ((a[k] + (a[k + 1] - a[k]) * f) * (1 - g) + (a[k + n] + (a[k + n + 1] - a[k + n]) * f) * g) / 10; };
  const close = grid(near, N, NEAR, STEP), wide = grid(far, M, FAR, WIDE);
  const ground = (x, z) => { const m = Math.max(Math.abs(x), Math.abs(z)); if (m <= 420) return close(x, z); if (m >= NEAR) return wide(x, z); const t = (m - 420) / (NEAR - 420), s = t * t * (3 - 2 * t); return close(x, z) * (1 - s) + wide(x, z) * s; };
  const kindAt = (x, z) => kinds[clamp(Math.round((z + FAR) / WIDE), 0, M - 1) * M + clamp(Math.round((x + FAR) / WIDE), 0, M - 1)];
  const patches = []; { const a = unpack(d.ground); for (let i = 0; i + 1 < a.length;) { const p = { kind: a[i], rings: [] }, n = a[i + 1]; i += 2; for (let k = 0; k < n && i < a.length; k++) { const m = a[i]; p.rings.push(Array.from(a.subarray(i + 1, i + 1 + m * 2), (v) => v / 10)); i += 1 + m * 2; } if (p.rings.length && p.rings[0].length >= 6) patches.push(p); } }
  const blocks = []; { const a = unpack(d.blocks); for (let i = 0; i + 4 < a.length;) { const n = a[i]; if (n < 3 || i + 4 + n * 2 > a.length) break; const r = Array.from(a.subarray(i + 4, i + 4 + n * 2), (v) => v / 10); let lo = Infinity, hi = -Infinity; for (let k = 0; k < r.length; k += 2) { const g = ground(r[k], r[k + 1]); lo = Math.min(lo, g); hi = Math.max(hi, g); } blocks.push({ r, h: a[i + 1] / 10, guess: a[i + 2] === 1, low: a[i + 3] / 10, foot: lo, top: (lo + hi) / 2 + a[i + 1] / 10 }); i += 4 + n * 2; } }
  const roads = lines(d.roads), wires = lines(d.wires);
  const blockAt = finder(blocks, 24, (b) => extent(b.r, 3)), wireAt = finder(wires.flatMap((w) => { const out = []; for (let i = 0; i + 3 < w.r.length; i += 2) out.push({ r: w.r.slice(i, i + 4), h: w.w }); return out; }), 60, (w) => extent(w.r, 15));
  const roadAt = finder(roads.filter((q) => q.w > 2), 24, (q) => extent(q.r, 6)), waterAt = finder(patches.filter((p) => p.kind === 6), 60, (p) => extent(p.rings[0], 0));
  const wet = (x, z) => waterAt(x, z).some((p) => insideArea(p.rings, x, z)) || (d.sea != null && ground(x, z) < d.sea + 0.3);

  // ---- trees: the mapped ones where they are, and made-up ones filling the real woods
  const seed = Math.round((d.lat + 90) * 1000) * 7 + Math.round((d.lon + 180) * 1000) * 13, hash = (a, b) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const style = Math.abs(d.lat) > 57 || d.elevation > 1300 ? 'pine' : 'round', T = shapes[style], trees = [], free = (x, z) => !blockAt(x, z).some((b) => insideRing(b.r, x, z) || toEdge(b.r, x, z) < 2) && !roadAt(x, z).some((q) => toEdge(q.r, x, z, false) < q.w / 2 + 1) && !wet(x, z);
  const plant = (x, z, n, mapped) => trees.push({ x, z, y: ground(x, z), s: (mapped ? 0.8 : 0.75) + hash(n, 3) * 0.75, turn: hash(n, 5) * 6.28, tint: hash(n, 7), mapped });
  { const a = unpack(d.trees); for (let i = 0; i + 1 < a.length && trees.length < 500; i += 2) plant(a[i] / 10, a[i + 1] / 10, i, true); }
  const woods = patches.filter((p) => p.kind === 1), over = patches.filter((p) => p.kind !== 1), woodAt = finder(woods, 60, (p) => extent(p.rings[0], 0)), overAt = finder(over, 60, (p) => extent(p.rings[0], 0)), rank = new Map(patches.map((p, i) => [p, i]));
  const wooded = (x, z) => { let top = -1; for (const p of woodAt(x, z)) if (rank.get(p) > top && insideArea(p.rings, x, z)) top = rank.get(p); return top >= 0 && !overAt(x, z).some((p) => rank.get(p) > top && insideArea(p.rings, x, z)); };
  const spots = [], gap = 9;
  for (let j = Math.ceil(-NEAR / gap); j * gap < NEAR; j++) for (let i = Math.ceil(-NEAR / gap); i * gap < NEAR; i++) { const x = (i + hash(i, j) * 0.8 - 0.4) * gap, z = (j + hash(j, i + 999) * 0.8 - 0.4) * gap, r = Math.hypot(x, z); if (r > 10 && wooded(x, z)) spots.push({ x, z, r: r * (0.6 + hash(i, j + 77) * 0.8), n: i * 331 + j }); } // the nearest ones first, thinning out with distance
  spots.sort((a, b) => a.r - b.r);
  for (const s of spots) { if (trees.length >= 1300) break; if (free(s.x, s.z)) plant(s.x, s.z, s.n, false); }
  for (let n = 0, tries = 0; n < 450 && tries < 6000; tries++) { const a = hash(tries, 11) * Math.PI * 2, r = NEAR + hash(tries, 12) ** 1.4 * 1000, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.max(Math.abs(x), Math.abs(z)) > NEAR && kindAt(x, z) === 1) { plant(x, z, tries + 5e5, false); n++; } }
  [...trees].sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z).forEach((t, i) => { t.fine = i < 160 && Math.hypot(t.x, t.z) < 200; }); // only so many are drawn in full detail
  const treeAt = finder(trees, 24, (t) => [t.x - T.r * t.s - 1, t.z - T.r * t.s - 1, t.x + T.r * t.s + 1, t.z + T.r * t.s + 1]);
  // What is in the way at a point, with `room` meters to spare: '' for nothing, or its name.
  const hit = (x, y, z, room = 1) => {
    for (const b of blockAt(x, z)) if (y < b.top + room && y > b.foot + b.low - room && (insideRing(b.r, x, z) || (room > 0 && toEdge(b.r, x, z) < room * 2))) return b.guess ? 'guess' : 'building';
    for (const w of wireAt(x, z)) if (room > 0 && y < ground(x, z) + w.h + 5 * room && toSegment(x, z, ...w.r) < 8 * room) return 'wires';
    for (const t of treeAt(x, z)) if (y < t.y + T.h * t.s + room && Math.hypot(x - t.x, z - t.z) < T.r * t.s + room) return 'trees';
    return '';
  };
  const L = { name: d.name, seed: 5, water: d.sea, snowLine: 1e9, time: 15, colors: { grass: '#7d9a58', grass2: '#8fa765', rock: '#8f8981', snow: '#f2f4f8', sand: '#dccba0', water: '#2c6d8c' }, trees: { style, count: trees.length, color: style === 'pine' ? '#3f6f4b' : '#4c8246' }, rocks: 0, sky: { rayleigh: 1.1, mie: 0.004, clouds: 0.35 } };
  return { id, L, ground, trees, rocks: [], hit, wet, real: { patches, blocks, roads, wires, kindAt, data: d } };
}
