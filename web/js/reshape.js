// Swoopera: changing the simple shapes of a mapped place by hand (move, resize, paint, delete, add, cut a doorway, wipe the pictures).
// Pure. The edited shapes live on the thing as `th.shapes` = { floor, walls, blocks, gone, wipes, rev }, in the place's own metres
// (before its scale and turn). A shape that was changed remembers in `src` where the video had it: its picture still comes from there.
// Doorways found in the video itself are marked `seen`: the flight check already knows about those from the filmed map.
// The flight check believes these edits: what was taken away or cut open is free, what was added or moved is solid.

import { asLine, stretches, lengthOf, halfway } from './bends.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const GEO = { wall: ['axis', 'at', 'from', 'to', 'h', 'face'], block: ['x', 'z', 'w', 'd', 'h'], bend: ['line', 'h'] };
export const kindOf = (s) => (s.axis ? 'wall' : s.line ? 'bend' : 'block');
const geo = (s) => Object.fromEntries(GEO[kindOf(s)].map((k) => [k, Array.isArray(s[k]) ? [...s[k]] : s[k]]));
const fresh = (S) => { S.rev = Math.random().toString(36).slice(2, 10); return S; };

// The shapes with names, as a copy that may be changed. The same place always gives the same names.
export function named(raw) {
  const tidy = (s, id) => { const o = { id }; for (const [k, v] of Object.entries(s)) if (k !== 'area') o[k] = typeof v === 'number' ? r3(v) : k === 'doors' ? v.map((q) => ({ ...q, at: r3(q.at), w: r3(q.w), h: r3(q.h) })) : Array.isArray(v) ? v.map(r3) : v; return o; };
  return { floor: raw.floor.map((s, i) => tidy(s, 'f' + i)), walls: raw.walls.map((s, i) => tidy(s, 'w' + i)), blocks: raw.blocks.map((s, i) => tidy(s, 'b' + i)), bends: (raw.bends || []).map((s, i) => tidy(s, 's' + i)), gone: [], wipes: [], rev: '' };
}
export const shapeIn = (S, id) => S.walls.find((s) => s.id === id) || S.blocks.find((s) => s.id === id) || (S.bends || []).find((s) => s.id === id) || null;
const newId = (S, c) => { let n = 0; while (shapeIn(S, `${c}n${n}`) || S.gone.some((g) => g.id === `${c}n${n}`)) n++; return `${c}n${n}`; };

export function change(S, id, patch) {
  const s = shapeIn(S, id); if (!s) return S;
  if (!s.own && !s.src && GEO[kindOf(s)].some((k) => k in patch && patch[k] !== s[k])) s.src = geo(s);
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete s[k]; else s[k] = typeof v === 'number' ? r3(v) : k === 'line' ? v.map(r3) : v;
  if (s.line) s.h = Math.max(0.1, s.h); else if (s.axis) { if (s.to < s.from + 0.1) s.to = r3(s.from + 0.1); if (s.doors) s.doors = s.doors.map((q) => ({ ...q, at: r3(Math.min(s.to - q.w / 2, Math.max(s.from + q.w / 2, q.at))) })).filter((q) => q.w < s.to - s.from); s.h = Math.max(0.1, s.h); } else { s.w = Math.max(0.05, s.w); s.d = Math.max(0.05, s.d); s.h = Math.max(0.05, s.h); }
  return fresh(S);
}
export function slideShape(S, id, dx, dz) { // move by so many metres in the place's own directions
  const s = shapeIn(S, id); if (!s) return S;
  if (s.line) return change(S, id, { line: s.line.map((v, i) => v + (i % 2 ? dz : dx)) });
  if (!s.axis) return change(S, id, { x: s.x + dx, z: s.z + dz });
  const across = s.axis === 'x' ? dx : dz, along = s.axis === 'x' ? dz : dx, doors = s.doors && s.doors.map((q) => ({ ...q, at: q.at + along }));
  change(S, id, { at: s.at + across, from: s.from + along, to: s.to + along }); if (doors) s.doors = doors.map((q) => ({ ...q, at: r3(q.at) })); return S;
}
// Turn a wall about its middle by so many degrees, clockwise from above. A straight wall becomes a slanted one; false if it has doorways, which stay with straight walls.
export function turnShape(S, id, deg) {
  let s = shapeIn(S, id); if (!s || kindOf(s) === 'block' || (s.doors && s.doors.length)) return false;
  if (s.axis) { const { axis, at, from, to, face, doors, ...o } = s, was = o.src || (o.own ? null : geo(s)), b = { ...o, line: asLine(s), ...(was ? { src: was } : {}) }; if (was && was.face !== face) b.flip = true; S.walls = S.walls.filter((q) => q !== s); S.bends = [...(S.bends || []), b]; s = b; }
  const [mx, mz] = halfway(s.line), a = (deg * Math.PI) / 180, c = Math.cos(a), k = Math.sin(a), line = []; for (let i = 0; i < s.line.length; i += 2) { const x = s.line[i] - mx, z = s.line[i + 1] - mz; line.push(mx + x * c - z * k, mz + x * k + z * c); }
  change(S, id, { line }); return true;
}
// Make a slanted or curved wall so many metres long, about its middle. A curved one keeps its shape and gets bigger.
export function stretch(S, id, long) { const s = shapeIn(S, id); if (!s || !s.line) return S; const [mx, mz] = halfway(s.line), k = Math.max(0.1, long) / lengthOf(s.line); return change(S, id, { line: s.line.map((v, i) => { const m = i % 2 ? mz : mx; return m + (v - m) * k; }) }); }
export function lookBack(S, id) { // the wall looks the other way
  const s = shapeIn(S, id); if (!s) return S; if (s.axis) return change(S, id, { face: -s.face }); if (!s.line) return S; const line = []; for (let i = s.line.length - 2; i >= 0; i -= 2) line.push(s.line[i], s.line[i + 1]); return change(S, id, { line, flip: s.flip ? undefined : true });
}
export function remove(S, id) {
  const s = shapeIn(S, id); if (!s) return S;
  if (!s.own) S.gone.push({ id, ...(s.src || geo(s)) });
  S.walls = S.walls.filter((q) => q !== s); S.blocks = S.blocks.filter((q) => q !== s); if (S.bends) S.bends = S.bends.filter((q) => q !== s); S.wipes = S.wipes.filter((q) => q.id !== id);
  return fresh(S);
}
export function addBlock(S, x, z) { const id = newId(S, 'b'); S.blocks.push({ id, own: true, x: r3(x), z: r3(z), w: 0.8, d: 0.8, h: 0.8, color: [190, 170, 150] }); fresh(S); return id; }
export function addWall(S, x, z) {
  const id = newId(S, 'w'), h = S.walls.length ? Math.max(...S.walls.map((w) => w.h)) : 2.4;
  S.walls.push({ id, own: true, axis: 'x', at: r3(x), from: r3(z - 1), to: r3(z + 1), h, face: x > 0 ? -1 : 1, color: [205, 198, 190] }); fresh(S); return id;
}
// Another one just like it, half a metre to the side. `like` is where the video had the first one: the copy wears the same picture.
export function copyShape(S, id) {
  const s = shapeIn(S, id); if (!s) return null; const { src, doors, ...o } = JSON.parse(JSON.stringify(s)), n = newId(S, s.axis ? 'w' : s.line ? 's' : 'b'), like = src || o.like || (o.own ? null : geo(s));
  const q = { ...o, id: n, own: true, ...(like ? { like } : {}) }; if (s.line) { const f = stretches(s.line)[0]; q.line = q.line.map((v, i) => r3(v + (i % 2 ? f.nz : f.nx) * 0.5)); S.bends.push(q); fresh(S); return n; }
  if (s.axis) q.at = r3(q.at + s.face * 0.5); else q.x = r3(q.x + Math.min(1, s.w) + 0.1);
  (s.axis ? S.walls : S.blocks).push(q); fresh(S); return n;
}
// A doorway in a wall, its middle as near to `at` as fits. False if the wall is too short or another doorway is in the way.
export function addDoor(S, id, at, w = 0.9, h = 2.05) {
  const s = shapeIn(S, id); if (!s || !s.axis || s.to - s.from < w + 0.1) return false;
  const q = { at: r3(Math.min(s.to - w / 2, Math.max(s.from + w / 2, at))), w, h: Math.min(h, s.h) };
  if ((s.doors || []).some((o) => Math.abs(o.at - q.at) < (o.w + w) / 2)) return false;
  s.doors = [...(s.doors || []), q].sort((a, b) => a.at - b.at); fresh(S); return true;
}
export function dropDoor(S, id, i) { const s = shapeIn(S, id); if (s && s.doors) { s.doors.splice(i, 1); if (!s.doors.length) delete s.doors; fresh(S); } return S; }
// Wipe a round patch of the picture away; it is filled in again from round about. `p` is where, in the video's own place.
export function wipe(S, id, side, p, r) { S.wipes.push({ id, side, p: p.map(r3), r: r3(r) }); if (S.wipes.length > 600) S.wipes.shift(); return fresh(S); }

// ---- for the flight check: { open: [box], solid: [box] }, box = [x0, y0, z0, x1, y1, z1]
const memo = new WeakMap();
const boxOf = (s, pad, up) => (s.axis ? (s.axis === 'x' ? [s.at - pad, -0.1, s.from - 0.05, s.at + pad, s.h + up, s.to + 0.05] : [s.from - 0.05, -0.1, s.at - pad, s.to + 0.05, s.h + up, s.at + pad]) : [s.x - s.w / 2 - pad, 0.1, s.z - s.d / 2 - pad, s.x + s.w / 2 + pad, s.h + up, s.z + s.d / 2 + pad]);
// The same for a slanted or curved wall: a row of little boxes along it, from `a` behind it to `b` in front
const chain = (line, h, a, b, y0, up) => stretches(line).flatMap((q) => { const n = Math.max(1, Math.ceil(q.l / 0.1)); return Array.from({ length: n }, (_, i) => { const xs = [], zs = []; for (const f of [i / n, (i + 1) / n]) for (const d of [a, b]) { xs.push(q.x + q.ux * q.l * f + q.nx * d); zs.push(q.z + q.uz * q.l * f + q.nz * d); } return [Math.min(...xs), y0, Math.min(...zs), Math.max(...xs), h + up, Math.max(...zs)]; }); });
const freed = (s) => (s.line ? chain(s.line, s.h, -0.3, 0.3, -0.1, 0.4) : [boxOf(s, s.axis ? 0.3 : 0.15, 0.4)]);
export function editsOf(th) {
  const S = th.shapes; if (!S || !S.rev) return null;
  const had = memo.get(S); if (had && had.rev === S.rev) return had;
  const open = [], solid = [];
  for (const g of S.gone) open.push(...freed(g));
  for (const s of [...S.walls, ...S.blocks, ...(S.bends || [])]) {
    if (s.src) open.push(...freed(s.src));
    const doors = s.doors || [];
    for (const q of doors) if (!q.seen) open.push(s.axis === 'x' ? [s.at - 0.45, 0.05, q.at - q.w / 2, s.at + 0.45, q.h, q.at + q.w / 2] : [q.at - q.w / 2, 0.05, s.at - 0.45, q.at + q.w / 2, q.h, s.at + 0.45]);
    if (!s.own && !s.src) continue;
    if (s.line) { solid.push(...chain(s.line, s.h, -0.1, 0, 0, 0)); continue; }
    if (!s.axis) { solid.push([s.x - s.w / 2, 0, s.z - s.d / 2, s.x + s.w / 2, s.h, s.z + s.d / 2]); continue; }
    const back = s.at - s.face * 0.1, a = Math.min(s.at, back), b = Math.max(s.at, back), piece = (f, t, y) => { if (t - f > 0.01 && s.h > y) solid.push(s.axis === 'x' ? [a, y, f, b, s.h, t] : [f, y, a, t, s.h, b]); };
    let from = s.from; for (const q of doors) { piece(from, q.at - q.w / 2, 0); piece(q.at - q.w / 2, q.at + q.w / 2, q.h); from = q.at + q.w / 2; } piece(from, s.to, 0);
  }
  const out = { rev: S.rev, open, solid }; memo.set(S, out); return out;
}
export const inBox = (b, x, y, z) => x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4] && z >= b[2] && z <= b[5];
export const nearBox = (b, x, y, z, m) => Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[1] - y, 0, y - b[4]), Math.max(b[2] - z, 0, z - b[5])) <= m;

// The first face a ray meets from the front: { face, p, a, b (how far along it, 0 to 1), t }. `o` and `d` are in the place's own metres.
export function pickFace(faces, o, d, want = () => true) {
  let best = null; const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  for (const f of faces) {
    if (!want(f)) continue; const down = dot(d, f.n); if (down > -1e-6) continue;
    const t = dot([0, 1, 2].map((i) => f.o[i] - o[i]), f.n) / down; if (t < 1e-4 || (best && t >= best.t)) continue;
    const p = o.map((v, i) => v + d[i] * t), q = p.map((v, i) => v - f.o[i]), a = dot(q, f.u) / f.w, b = dot(q, f.v) / f.h; if (a < 0 || a > 1 || b < 0 || b > 1) continue;
    best = { face: f, p, a, b, t };
  }
  return best;
}
