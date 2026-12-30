// Swoopera: places mapped from a video as rooms. Which room is this in, how big a camera move fits, carrying what is in a room when the
// room is moved, and putting rooms together. Pure.

import { isPlace, insidePlace, modelHit, WALLS } from './outline.js';
import { dimsOf, forScene, atPlace } from './model.js';
import { sampleShot, checkShot, checkView, thingAt, groundAt, evenOut } from './path.js';
import { clearSpot } from './space.js';
import { PRESETS, defaults, buildMove } from './presets.js';

const DEG = Math.PI / 180, r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
const base = (th) => groundAt(th.x, th.z);
export const roomAt = (things, x, y, z) => things.find((t) => t.solid !== false && isPlace(t) && insidePlace(t, base(t), x, y, z)) || null;
export function roomOf(things, target, clock = 0) { const p = target ? thingAt(target, clock) : { x: 0, z: 0 }; return target && isPlace(target) ? target : roomAt(things, p.x, groundAt(p.x, p.z) + (p.y || 0) + 0.9, p.z); }

// ---- camera moves that fit a room
const span = (room) => { const v = room.shape.vox, k = room.size || 1; return { across: Math.max(v.nx, v.nz) * v.cell * k, high: v.ny * v.cell * k }; };
// How wide the space is just round a point: a flat mapped in one take is one place, but its bathroom is still small.
// `longest`: the longest clear line through the point instead, which is what a move along a line needs.
export function widthAt(room, x, z, longest = false) {
  const { across } = span(room), y = base(room) + 1.3; if (!insidePlace(room, base(room), x, y, z)) return across;
  const free = (a) => { let d = 0; while (d < across && insidePlace(room, base(room), x + Math.sin(a) * (d + 0.1), y, z - Math.cos(a) * (d + 0.1)) && !modelHit(room, base(room), x + Math.sin(a) * (d + 0.1), y, z - Math.cos(a) * (d + 0.1), 0.05)) d += 0.1; return d; };
  const D = Array.from({ length: 16 }, (_, i) => free((i * Math.PI) / 8)), W = Array.from({ length: 8 }, (_, i) => D[i] + D[i + 8]).sort((a, b) => a - b), most = W[longest ? 7 : 4]; return Math.min(across, Math.max(1, most)); // the middle one: a view out through a doorway does not count
}
// The sliders of a ready-made move, at a room's size. Out of doors they are the preset's own.
export function paramsFor(preset, room, wide = null) {
  if (!room) return preset.params.map((p) => ({ ...p }));
  const { across: whole, high } = span(room), across = wide || whole, top = Math.max(1, r1(high - 0.2)), far = Math.max(2, Math.ceil(whole));
  const list = preset.params.map((p) => (p.unit !== 'm' ? p : p.key === 'height' ? { ...p, min: 0.4, max: top, step: 0.1, def: Math.min(1.5, top) } : { ...p, min: p.key === 'length' ? 0.4 : 0.6, max: far, step: 0.1, def: r1(Math.min(p.def, across * 0.35)) }));
  if (preset.id === 'dollyzoom') list.splice(1, 0, { key: 'far', label: 'Ends at most this far', unit: 'm', min: 0.8, max: far, step: 0.1, def: r1(across * 0.45) });
  return list;
}
// The numbers with which a move stays inside the room and clear of everything in it: the biggest that fits, or the least bad.
// Returns { P, clean }.
export function fitMove(film, sceneId, id, targetId, clock = 0) {
  const project = atPlace(film, sceneId);
  const set = forScene(project, sceneId), target = set.things.find((t) => t.id === targetId) || null, room = roomOf(set.things, target, clock), preset = PRESETS.find((p) => p.id === id);
  if (!room) return { P: defaults(preset), clean: true, room: null };
  const spot = target ? thingAt(target, clock) : { x: 0, z: 0 }, wide = widthAt(room, spot.x, spot.z, id !== 'orbit'), params = paramsFor(preset, room, wide), d = Object.fromEntries(params.map((p) => [p.key, p.def])), { high } = span(room), across = wide, has = (k) => params.some((p) => p.key === k), top = high - 0.45, list = [];
  const sizes = [0.8, 0.62, 0.5, 0.42, 0.35, 0.29, 0.24, 0.2, 0.16].map((s) => r1(s * across)).filter((s) => s >= 0.6), highs = [...new Set((id === 'crane' || id === 'reveal' ? [top, top * 0.85, 1.7] : id === 'flyover' ? [top + 0.2, top, 1.9] : [1.5, 1.8, 1.2, top]).map((h) => r1(Math.min(Math.max(h, 0.5), high - 0.25))))];
  const froms = has('from') ? Array.from({ length: 24 }, (_, i) => (180 + i * 15) % 360) : [0], sweeps = has('sweep') ? [360, 270, 225, 180, 135, 90] : [0];
  for (const sw of sweeps) for (const s of sizes) highs.forEach((h, hi) => { for (const f of froms) list.push({ sw, s, h, f, good: sw / 90 + (s / across) * 4 - hi * 0.15 }); });
  // An orbit has thousands of candidates. Looking at a few points of the circle first throws out most of them for almost nothing.
  if (id === 'orbit' && target && !(target.walk && target.walk.length)) {
    const seen = new Map(), gap = project.settings.wallDistance ?? WALLS, shut = (s, h, a) => { const k = `${s},${h},${a}`; if (!seen.has(k)) { const x = spot.x + Math.sin((a * Math.PI) / 180) * s, z = spot.z - Math.cos((a * Math.PI) / 180) * s, y = groundAt(x, z) + h; seen.set(k, !insidePlace(room, base(room), x, y, z) || modelHit(room, base(room), x, y, z, gap)); } return seen.get(k); };
    for (const c of list) for (let a = 0; a <= c.sw && !c.shut; a += 45) if (shut(c.s, c.h, (c.f + a) % 360)) { c.shut = true; c.good -= 100; }
  }
  list.sort((a, b) => b.good - a.good);
  const make = (c) => { const P = { ...d }; if (has('from')) P.from = c.f; if (has('sweep')) P.sweep = c.sw; if (has('height')) P.height = c.h; for (const k of ['radius', 'far', 'dist', 'length']) if (has(k)) P[k] = c.s; if (has('near')) P.near = r1(Math.max(0.6, Math.min(c.s * 0.45, id === 'push' ? 9 : c.s / 2))); if (id === 'track') { P.length = c.s; P.dist = r1(Math.max(0.6, c.s * 0.6)); } return P; };
  let best = null, least = Infinity;
  const skip = new Set(['fast', 'climb', 'descend', 'spin', 'accel', 'zoom']), cost = (P, dt) => { const m = buildMove(project, { id, P, target: targetId }, clock); if (!m) return Infinity; const sh = { ...m, clock }; const S = sampleShot(sh, set.things, dt), n = checkShot(S, set).reduce((n, q) => n + (skip.has(q.kind) ? 0 : 0.3 + q.to - q.from), 0); return n >= least || id === 'reveal' || !target ? n : n + checkView(S, set, { ...sh, lookAt: targetId }).reduce((n, q) => n + 0.3 + q.to - q.from, 0); }; // a reveal starts with nobody in sight, on purpose
  for (const c of list) { // a rough look first, then the real thing
    if (c.shut && best) break; const P = make(c), rough = cost(P, P.time / 8); if (rough >= least) continue; const n = cost(P, 0.25); if (n < least) { least = n; best = P; } if (!n) break;
  }
  const P = best || d, slow = new Set(['fast', 'climb', 'descend', 'spin', 'accel']);
  for (let i = 0; i < 12 && P.time < 60; i++) { const m = buildMove(project, { id, P, target: targetId }, clock), sh = { ...m, clock }; if (!checkShot(sampleShot(sh, set.things), set).some((q) => slow.has(q.kind))) break; P.time = Math.min(60, Math.ceil(P.time * 1.2)); }
  return { P, clean: least === 0, room };
}
// A shot shaped by hand that wanders out of the room, or into something: pulled in towards the middle of where it is fine,
// only as much as it takes. Null if that does not help.
// If hardly any movement would be left (60 cm), that is no answer.
export function pullIn(film, shot, kinds) {
  const project = atPlace(film, shot.scene);
  const set = forScene(project, shot.scene), trouble = (s) => checkShot(sampleShot(s, project.things), set).filter((q) => kinds.has(q.kind)).reduce((n, q) => n + 0.1 + q.to - q.from, 0);
  const S = sampleShot(shot, project.things, 0.25), rooms = set.things.filter((t) => t.solid !== false && isPlace(t)), who = set.things.find((t) => t.id === shot.lookAt), clear = S.filter((s) => rooms.some((t) => insidePlace(t, base(t), s.x, s.y, s.z) && !modelHit(t, base(t), s.x, s.y, s.z, project.settings.wallDistance ?? WALLS)));
  const spots = []; if (clear.length) spots.push(clear[clear.length >> 1], { x: clear.reduce((n, q) => n + q.x, 0) / clear.length, y: clear.reduce((n, q) => n + q.y, 0) / clear.length, z: clear.reduce((n, q) => n + q.z, 0) / clear.length });
  if (who) { const p = thingAt(who, shot.clock || 0); if (roomAt(rooms, p.x, groundAt(p.x, p.z) + 1, p.z)) spots.push({ x: p.x, y: groundAt(p.x, p.z) + 1.5, z: p.z }); }
  for (const t of rooms) { const c = clearSpot(t.shape.vox); if (c) { const [x, z] = toSet(t, c.x, c.z); spots.push({ x, y: base(t) + 1.5, z }); } }
  const long = (s) => s.keys.reduce((n, q, i) => n + (i ? Math.hypot(q.x - s.keys[i - 1].x, q.y - s.keys[i - 1].y, q.z - s.keys[i - 1].z) : 0), 0), least = Math.min(0.6, long(shot) * 0.5);
  const had = trouble(shot), near = new Set(checkShot(S, set).map((q) => q.kind)).has('close'); if (!near) kinds = new Set([...kinds, 'close']); let best = null;
  for (const turn of [0, 45, -45, 90, -90, 135, -135, 180]) { if (best) break; const sn = Math.sin(turn * DEG), cs = Math.cos(turn * DEG); for (const c of spots) for (let k = turn ? 0.6 : 0.95; k > 0.04; k -= 0.05) { // as it is first; swung round only if that is not enough
    if (long(shot) * k < least) break; const s = JSON.parse(JSON.stringify(shot)); for (const q of s.keys) { const dx = (q.x - c.x) * k, dz = (q.z - c.z) * k; q.x = r2(c.x + cs * dx - sn * dz); q.z = r2(c.z + sn * dx + cs * dz); q.y = r2(c.y + (q.y - c.y) * k); q.yaw = r2(q.yaw + turn); } evenOut(s);
    if (!trouble(s)) { if (!best || k > best.k) best = { k, turn, shot: s }; break; }
  } }
  return had && best ? best : null;
}

// ---- moving a room takes along what is in it
const inner = (T, x, z) => { const a = T.turn * DEG, dx = x - T.x, dz = z - T.z; return [(Math.cos(a) * dx + Math.sin(a) * dz) / T.size, (-Math.sin(a) * dx + Math.cos(a) * dz) / T.size]; };
const outer = (T, lx, lz) => { const a = T.turn * DEG; return [T.x + (Math.cos(a) * lx - Math.sin(a) * lz) * T.size, T.z + (Math.sin(a) * lx + Math.cos(a) * lz) * T.size]; };
export const stand = (th) => ({ x: th.x, z: th.z, turn: th.turn || 0, size: th.size || 1 });
export const toRoom = (th, x, z) => inner(stand(th), x, z);
export const toSet = (th, lx, lz) => outer(stand(th), lx, lz);
const plain = (v) => JSON.parse(JSON.stringify(v));
// Call before the room moves: remembers who stands in it and which shots are flown in it.
export function pickUp(project, room) {
  const set = project.things.filter((t) => t !== room && !isPlace(t)), here = (x, y, z) => insidePlace(room, base(room), x, y, z), scenes = room.scenes;
  const shots = project.shots.filter((s) => s.keys.length && !(s.live && s.live.target) && (!scenes || scenes.includes(s.scene)) && s.keys.filter((k) => here(k.x, k.y, k.z)).length >= s.keys.length * 0.8);
  return { id: room.id, was: stand(room), ground: base(room), things: set.filter((t) => here(t.x, groundAt(t.x, t.z) + (t.y || 0) + Math.min(0.9, dimsOf(t).h / 2), t.z)).map((t) => ({ id: t.id, had: plain({ x: t.x, z: t.z, y: t.y, turn: t.turn, face: t.face, walk: t.walk }) })), shots: shots.map((s) => ({ id: s.id, keys: plain(s.keys), samples: s.source && s.source.samples ? s.source.samples : null })) };
}
// Call after: puts them where the room now is, worked out from where they were, so nothing drifts however often it is called.
export function setDown(project, cargo) {
  const room = project.things.find((t) => t.id === cargo.id); if (!room) return;
  const A = cargo.was, B = stand(room), k = B.size / A.size, dt = B.turn - A.turn, g0 = cargo.ground, g1 = base(room), go = (x, z) => outer(B, ...inner(A, x, z)), up = (y) => g1 + (y - g0) * k;
  for (const { id, had } of cargo.things) { const t = project.things.find((q) => q.id === id); if (!t) continue; const place = (q, h) => { const [x, z] = go(h.x, h.z); q.x = r2(x); q.z = r2(z); if (h.y) q.y = r2(h.y * k); }; place(t, had); if (had.turn != null) t.turn = Math.round((((had.turn + dt) % 360) + 360) % 360); if (had.face != null) t.face = Math.round((((had.face + dt) % 360) + 360) % 360); (had.walk || []).forEach((h, i) => t.walk[i] && place(t.walk[i], h)); }
  for (const c of cargo.shots) {
    const s = project.shots.find((q) => q.id === c.id); if (!s) continue;
    c.keys.forEach((h, i) => { const q = s.keys[i]; if (!q) return; const [x, z] = go(h.x, h.z); q.x = r2(x); q.z = r2(z); q.y = r2(up(h.y)); q.yaw = r2(h.yaw + dt); });
    if (c.samples) s.source = { ...s.source, samples: c.samples.map((q) => { const [x, z] = go(q[1], q[3]); return [q[0], r2(x), r2(up(q[2])), r2(z), r2(q[4] + dt), ...q.slice(5)]; }) };
  }
}

// ---- a shot through a doorway
// Straight through the middle of a doorway, starting on the side of the point (ex, ez), as far back and as far on as there is space (3 m at most),
// stopping `keep` metres short of anyone standing in the way.
// Returns { keys, time, wide: the opening in metres, seen: is there a mapped place on the far side }.
export function throughDoor(things, room, wall, door, ex, ez, focal = 24, speed = 0.6, keep = 1) {
  const [cx, cz] = toSet(room, ...(wall.axis === 'x' ? [wall.at, door.at] : [door.at, wall.at])), [nx, nz] = toSet(room, ...(wall.axis === 'x' ? [wall.at + 1, door.at] : [door.at, wall.at + 1])), k = room.size || 1, l = Math.hypot(nx - cx, nz - cz) || 1;
  const way = (ex - cx) * (nx - cx) + (ez - cz) * (nz - cz) > 0 ? -1 : 1, dx = ((nx - cx) / l) * way, dz = ((nz - cz) / l) * way, y = base(room) + Math.min(1.4, door.h * k * 0.6), places = things.filter((t) => t.solid !== false && isPlace(t)), people = things.filter((t) => t.kind === 'person').map((t) => thingAt(t, 0));
  const reach = (s) => { let d = 0.2, last = 0; for (; d < 3.4; d += 0.1) { const x = cx + dx * s * d, z = cz + dz * s * d; if (places.some((t) => modelHit(t, base(t), x, y, z, 0.12)) || people.some((p) => Math.hypot(p.x - x, p.z - z) < keep - 0.3)) break; /* 0.4 m is taken off again below */ if (places.some((t) => insidePlace(t, base(t), x, y, z))) last = d; else if (d > 0.6) break; } return last; };
  const back = reach(-1), on = reach(1), a = Math.max(0.5, back - 0.4), b = Math.max(0.5, on - 0.4), yaw = r2(Math.atan2(dx, -dz) / DEG), time = Math.max(3, Math.round(((a + b) / speed) * 2) / 2);
  const key = (d, t) => ({ t: r2(t), x: r2(cx + dx * d), y: r2(y), z: r2(cz + dz * d), yaw, pitch: 0, focal });
  return { keys: [key(-a, 0), key(0, (time * a) / (a + b)), key(b, time)], time, wide: door.w * k, seen: on > 0.6 };
}

// ---- rooms next to each other
export const THICK = 0.1; // a wall between two rooms, in metres
// The room's four outside edges in its own metres (before scale): { x0, x1, z0, z1 }
export function edgesOf(shapes, vox) {
  const e = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }, put = (a, v) => { if (v < e[a + 0]) e[a + 0] = v; if (v > e[a + 1]) e[a + 1] = v; };
  if (shapes) { for (const b of shapes.bends || []) b.line.forEach((v, i) => put(i % 2 ? 'z' : 'x', v)); for (const w of shapes.walls) { const o = w.axis === 'x' ? 'z' : 'x'; put(w.axis, w.at); put(o, w.from); put(o, w.to); } for (const f of shapes.floor) { put('x', f.x - f.w / 2); put('x', f.x + f.w / 2); put('z', f.z - f.d / 2); put('z', f.z + f.d / 2); } }
  return e.x1 > e.x0 && e.z1 > e.z0 ? e : { x0: vox.ox, x1: vox.ox + vox.nx * vox.cell, z0: vox.oz, z1: vox.oz + vox.nz * vox.cell };
}
// A room's edges in directions turned by `turn` (its own turn must be a quarter turn from that)
function lined(th, e, turn) {
  const T = { ...stand(th), turn: (th.turn || 0) - turn, x: 0, z: 0 }, a = -turn * DEG, cx = Math.cos(a) * th.x - Math.sin(a) * th.z, cz = Math.sin(a) * th.x + Math.cos(a) * th.z, c = [[e.x0, e.z0], [e.x1, e.z0], [e.x0, e.z1], [e.x1, e.z1]].map(([x, z]) => outer(T, x, z));
  return { x0: cx + Math.min(...c.map((q) => q[0])), x1: cx + Math.max(...c.map((q) => q[0])), z0: cz + Math.min(...c.map((q) => q[1])), z1: cz + Math.max(...c.map((q) => q[1])) };
}
// Where a new room can stand without touching the others: just to the east of them
export function beside(others, edges, room, mine) {
  if (!others.length) return { x: 0, z: 0 };
  const boxes = others.map((t) => { const c = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) => { const e = edges(t); return toSet(t, i ? e.x1 : e.x0, j ? e.z1 : e.z0); }); return { x1: Math.max(...c.map((q) => q[0])), z0: Math.min(...c.map((q) => q[1])), z1: Math.max(...c.map((q) => q[1])) }; });
  const last = boxes.reduce((a, b) => (b.x1 > a.x1 ? b : a)), k = room.size || 1; return { x: r2(last.x1 + 0.4 - mine.x0 * k), z: r2((last.z0 + last.z1) / 2 - ((mine.z0 + mine.z1) / 2) * k) };
}
// While a room is dragged: the nearest place where its walls meet another room's, back to back or in line. Null if none is near.
export function snapRoom(room, mine, others, edges, near = 0.35) {
  let best = null;
  for (const o of others) {
    const turn = o.turn || 0, off = ((((room.turn || 0) - turn) % 90) + 90) % 90; if (off > 0.6 && off < 89.4) continue;
    const A = lined(room, mine, turn), B = lined(o, edges(o), turn), apart = (a) => { const z = a === 'x' ? 'z' : 'x'; return Math.max(A[z + 0] - B[z + 1], B[z + 0] - A[z + 1]); };
    let d = { x: 0, z: 0 }, got = false;
    for (const a of ['x', 'z']) { const t = apart(a) < near ? [B[a + 1] + THICK - A[a + 0], B[a + 0] - THICK - A[a + 1]] : [], f = [B[a + 0] - A[a + 0], B[a + 1] - A[a + 1]], pick = [...t.map((v) => [v, 1]), ...f.map((v) => [v, 0])].filter((q) => Math.abs(q[0]) < near).sort((p, q) => Math.abs(p[0]) - Math.abs(q[0]))[0]; if (pick) { d[a] = pick[0]; if (pick[1]) got = true; } }
    if (!got) continue; const s = turn * DEG, dx = Math.cos(s) * d.x - Math.sin(s) * d.z, dz = Math.sin(s) * d.x + Math.cos(s) * d.z, l = Math.hypot(dx, dz); if (!best || l < best.l) best = { x: r2(room.x + dx), z: r2(room.z + dz), l, to: o.id };
  }
  return best;
}
// The doorway this room shares with a neighbour, in its own metres, or null: what should stay put when the room is resized or turned.
export function sharedDoor(room, others) {
  const list = (r) => (r.shapes ? r.shapes.walls : []).flatMap((w) => (w.doors || []).filter((q) => !q.seen).map((q) => (w.axis === 'x' ? [w.at, q.at] : [q.at, w.at])));
  for (const p of list(room)) { const [x, z] = toSet(room, ...p); if (others.some((o) => list(o).some((q) => { const [a, b] = toSet(o, ...q); return Math.hypot(a - x, b - z) < 0.5; }))) return p; }
  return null;
}
// Change a room (its size or turn) with that doorway staying where it is on the set.
export function around(room, others, change) { const p = sharedDoor(room, others), was = p && toSet(room, ...p); change(); if (p) { const now = toSet(room, ...p); room.x = r2(room.x + was[0] - now[0]); room.z = r2(room.z + was[1] - now[1]); } return !!p; }
// Two spots on two walls that are the same doorway: turn and move `room` so they meet. A spot = { p: [x, z], n: [x, z] }, both in
// its own room's metres; n points into the room.
export function joinAt(room, spot, other, there) {
  const deg = (n, turn) => Math.atan2(n[1], n[0]) / DEG + (turn || 0), turn = Math.round((((deg(there.n, other.turn) + 180 - deg(spot.n, 0)) % 360) + 360) % 360) % 360;
  const [bx, bz] = toSet(other, ...there.p), a = deg(there.n, other.turn) * DEG, x = bx - Math.cos(a) * THICK, z = bz - Math.sin(a) * THICK, [ox, oz] = outer({ x: 0, z: 0, turn, size: room.size || 1 }, ...spot.p);
  return { turn, x: r2(x - ox), z: r2(z - oz) };
}
