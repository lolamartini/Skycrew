// Swoopera simple shapes: a place mapped from a video (space.js) redrawn as a clean model: a floor, straight walls and plain boxes.
// Pure. It is for planning, so it keeps where things are and how big they are, and drops everything else.
// The place is already square to the map (`upright` in space.js), so most walls and all boxes run along x or z; slanted and curved walls are in bends.js.

import { findBends, joinBends, before, stretches, asLine } from './bends.js';

const mid = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
// The largest rectangle of true cells in a grid: { i, k, w, d, area }
export function biggest(mask, nx, nz) {
  const up = new Int32Array(nx + 1); let best = { area: 0 };
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) up[i] = mask[k * nx + i] ? up[i] + 1 : 0;
    const st = []; for (let i = 0; i <= nx; i++) { let from = i; while (st.length && st[st.length - 1][1] >= up[i]) { const [s, h] = st.pop(); from = s; if (h * (i - s) > best.area) best = { i: s, k: k - h + 1, w: i - s, d: h, area: h * (i - s) }; } st.push([from, up[i]]); }
  }
  return best;
}
function grow(m, nx, nz, r, on) { // swell (on = 1) or shrink (on = 0) by r cells
  const o = m.slice(); for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { if (m[k * nx + i] === on) continue; out: for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const x = i + a, z = k + b, v = x < 0 || z < 0 || x >= nx || z >= nz ? 0 : m[z * nx + x]; if (v === on) { o[k * nx + i] = on; break out; } } }
  return o;
}

// pos: corners [x, y, z, …]; tri: three corner numbers a triangle; col: [r, g, b] (0 to 255) a triangle.
// Gives { floor: [box], walls: [{ axis, at, from, to, h, face, color }], blocks: [box] }; box = { x, z, w, d, h, color }, x and z its middle.
// bends: [{ line, h, color }], the walls that are slanted or curved (bends.js).
// A wall stands on the line `axis` = at, runs from–to along the other axis, and faces the room: `face` is 1 or -1.
export function simpleShapes({ pos, tri, col }) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { const a = i % 3; if (pos[i] < lo[a]) lo[a] = pos[i]; if (pos[i] > hi[a]) hi[a] = pos[i]; }
  const c = Math.max(0.1, (hi[0] - lo[0]) / 140, (hi[2] - lo[2]) / 140), nx = Math.ceil((hi[0] - lo[0]) / c) + 1, nz = Math.ceil((hi[2] - lo[2]) / c) + 1, T = tri.length / 3;
  const P = new Float32Array(T * 3), N = new Float32Array(T * 3), A = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    const a = tri[t * 3] * 3, b = tri[t * 3 + 1] * 3, d = tri[t * 3 + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1; A[t] = l / 2; for (let i = 0; i < 3; i++) { N[t * 3 + i] = n[i] / l; P[t * 3 + i] = (pos[a + i] + pos[b + i] + pos[d + i]) / 3; }
  }
  // a colour that stands for many: the middle one of each part, a little lighter, so nothing is a black hole
  const paint = (list) => { if (!list.length) return [176, 170, 164]; const s = list.length > 900 ? list.filter((_, i) => i % Math.ceil(list.length / 900) === 0) : list, m = [0, 1, 2].map((i) => mid(s.map((t) => col[t * 3 + i]))); return m.map((v) => Math.round(v * 0.82 + 38)); };

  // walls: flat upright surface above desk height, piled up by where it stands; a tall pile is a wall
  const bends = findBends(P, N, A, T), away = new Uint8Array(T); for (const b of bends) { for (const t of b.own) away[t] = 1; b.color = paint(b.own); b.tops = b.own.map((t) => P[t * 3 + 1]); delete b.own; }
  const walls = [], bin = c / 2;
  for (const [a, o] of [[0, 2], [2, 0]]) for (const face of [1, -1]) {
    const n = Math.ceil((hi[a] - lo[a]) / bin) + 1, len = Math.ceil((hi[o] - lo[o]) / c) + 1, pile = new Float32Array(n), L = [];
    for (let t = 0; t < T; t++) if (N[t * 3 + a] * face > 0.75 && P[t * 3 + 1] > 1.05 && !away[t]) { const b = Math.floor((P[t * 3 + a] - lo[a]) / bin); pile[b] += A[t]; L.push(t); }
    const sum = (b) => { let s = 0; for (let i = Math.max(0, b - 2); i <= Math.min(n - 1, b + 2); i++) s += pile[i]; return s; }, taken = new Uint8Array(n);
    for (let tries = 0; tries < 12; tries++) {
      let at = -1, most = 0.35; for (let b = 0; b < n; b++) if (!taken[b] && sum(b) > most) { most = sum(b); at = b; } if (at < 0) break;
      const near = Math.round(0.35 / bin); for (let b = Math.max(0, at - near); b <= Math.min(n - 1, at + near); b++) taken[b] = 1;
      const mine = L.filter((t) => Math.abs((P[t * 3 + a] - lo[a]) / bin - at - 0.5) <= 5), run = new Float32Array(len); for (const t of mine) run[Math.floor((P[t * 3 + o] - lo[o]) / c)] += A[t];
      let s = -1, e = -1; const gap = Math.round(1.1 / c), cut = () => { if (s >= 0 && (e - s + 1) * c >= 0.6) { const from = lo[o] + s * c, to = lo[o] + (e + 1) * c, own = mine.filter((t) => P[t * 3 + o] >= from && P[t * 3 + o] <= to), area = own.reduce((q, t) => q + A[t], 0); if (area > 0.3) walls.push({ axis: a ? 'z' : 'x', at: mid(own.map((t) => P[t * 3 + a])), from, to, face, area, tops: own.map((t) => P[t * 3 + 1]), color: paint(own) }); } s = -1; };
      for (let i = 0; i < len; i++) if (run[i] > 0.012) { if (s < 0) s = i; else if (i - e > gap) { cut(); s = i; } e = i; } cut();
    }
  }
  // one height for the whole room, and corners that meet
  const tops = [...walls, ...bends].flatMap((w) => w.tops).sort((a, b) => a - b), high = tops.length ? Math.max(1.6, tops[Math.floor(tops.length * 0.97)]) : 0;
  for (const w of [...walls, ...bends]) { w.h = high; delete w.tops; }
  for (const w of walls) for (const v of walls) if (v.axis !== w.axis && w.at > v.from - 0.9 && w.at < v.to + 0.9) { if (Math.abs(v.at - w.from) < 0.9 && v.face === 1) w.from = v.at; if (Math.abs(v.at - w.to) < 0.9 && v.face === -1) w.to = v.at; }
  const ground = [], onFloor = new Uint8Array(nx * nz); for (let t = 0; t < T; t++) if (P[t * 3 + 1] < 0.12 && N[t * 3 + 1] > 0.7) { ground.push(t); onFloor[Math.floor((P[t * 3 + 2] - lo[2]) / c) * nx + Math.floor((P[t * 3] - lo[0]) / c)] = 1; }
  // how much of the stretch a to b has floor just before it (side 1) or just behind it (-1), from 0 to 1
  const floorBy = (w, a, b, side) => { let n = 0, got = 0; for (let q = a + c / 2; q < b; q += c) { n++; for (let d = 0.2; d <= 1.1; d += c) { const p = w.at + w.face * side * d, i = Math.floor(((w.axis === 'x' ? p : q) - lo[0]) / c), k = Math.floor(((w.axis === 'x' ? q : p) - lo[2]) / c); if (i >= 0 && k >= 0 && i < nx && k < nz && onFloor[k * nx + i]) { got++; break; } } } return n ? got / n : 0; };
  // a short piece just behind or in front of a longer one, facing the same way, is a poster or a ragged edge, not another wall
  const kept = walls.filter((w) => !walls.some((v) => v !== w && v.axis === w.axis && v.face === w.face && v.area > w.area && Math.abs(v.at - w.at) < 0.6 && Math.min(v.to, w.to) - Math.max(v.from, w.from) > 0.6 * (w.to - w.from))
    && !walls.some((v) => v.axis === w.axis && v.face !== w.face && v.area > 2.5 * w.area && Math.abs(v.at - w.at) < 0.4 && Math.min(v.to, w.to) - Math.max(v.from, w.from) > 0.5 * (w.to - w.from) && floorBy(w, w.from, w.to, 1) < 0.4)); // nor is the back of one, unless there is a room on that side too

  joinBends(bends, kept);

  // doorways: a stretch of wall with nothing in it from knee to head, and floor to be seen on both sides. What was simply not filmed stays wall.
  for (const w of kept) {
    const a = w.axis === 'x' ? 0 : 2, o = 2 - a, n = Math.max(1, Math.round((w.to - w.from) / c)), step = (w.to - w.from) / n, full = new Float32Array(n), above = Array.from({ length: n }, () => []), face = [];
    for (let t = 0; t < T; t++) { const d = (P[t * 3 + a] - w.at) * w.face, y = P[t * 3 + 1], i = Math.floor((P[t * 3 + o] - w.from) / step); if (i < 0 || i >= n || d > 0.25 || d < -0.3) continue; if (y > 0.35 && y < 1.75) { full[i] += A[t]; face.push([P[t * 3 + o], A[t]]); } else if (y >= 1.75 && Math.abs(N[t * 3 + a]) > 0.5) above[i].push(y); }
    for (let i = 0, s = -1; i <= n; i++) {
      if (i < n && full[i] < 0.12 * step) { if (s < 0) s = i; continue; } if (s < 0) continue; let from = w.from + s * step, to = w.from + i * step; const b = s; s = -1; if (to - from < 0.35) continue;
      { const m = (from + to) / 2, f = 0.04, bins = [new Float32Array(9), new Float32Array(9)]; for (const [q, r] of face) { if (q < from - 0.2 || q > to + 0.2) continue; const g = q < m ? 0 : 1, d = Math.floor((g ? q - to : from - q) / f) + 4; if (d >= 0 && d < 9) bins[g][d] += r; } const edge = (B) => { let d = 0; while (d < 9 && B[d] < 0.12 * f) d++; return (d - 4) * f; }; from -= edge(bins[0]); to += edge(bins[1]); } // the edges, finer than the plan's squares
      if (to - from < 0.55 || to - from > 2.2 || floorBy(w, from, to, 1) < 0.6 || floorBy(w, from, to, -1) < 0.6) continue;
      const ys = above.slice(b, i).flat().sort((p, q) => p - q), h = ys.length > 5 ? ys[Math.floor(ys.length * 0.05)] : 2.05; (w.doors = w.doors || []).push({ at: (from + to) / 2, w: to - from, h: Math.min(high, Math.max(1.8, h)), seen: true });
    }
  }
  for (const w of kept) for (const v of kept) { // both sides of one wall share their doorways
    if (v.axis !== w.axis || v.face === w.face || Math.abs(v.at - w.at) > 0.45) continue;
    for (const q of w.doors || []) { const d = (v.doors || []).find((e) => Math.abs(e.at - q.at) < (e.w + q.w) / 2); if (d) { const f = Math.min(d.at - d.w / 2, q.at - q.w / 2), e = Math.max(d.at + d.w / 2, q.at + q.w / 2); d.at = q.at = (f + e) / 2; d.w = q.w = e - f; d.h = q.h = Math.max(d.h, q.h); } else if (q.at - q.w / 2 >= v.from - 0.01 && q.at + q.w / 2 <= v.to + 0.01) (v.doors = v.doors || []).push({ ...q }); }
  }
  for (const w of kept) if (w.doors) { w.doors = w.doors.map((q) => { const f = Math.max(w.from, q.at - q.w / 2), e = Math.min(w.to, q.at + q.w / 2); return { ...q, at: (f + e) / 2, w: e - f }; }).filter((q) => q.w > 0.5).sort((p, q) => p.at - q.at); if (!w.doors.length) delete w.doors; }

  // furniture: how high the stuff stands in each cell of the plan, then as few boxes as will hold it
  const id = (x, z) => Math.min(nz - 1, Math.max(0, Math.floor((z - lo[2]) / c))) * nx + Math.min(nx - 1, Math.max(0, Math.floor((x - lo[0]) / c))), stuff = Array.from({ length: nx * nz }, () => []), any = new Uint8Array(nx * nz);
  const atWall = (x, z) => bends.some((b) => { const d = before(b.line, x, z, 0.1); return d !== null && d < 0.12 && d > -0.4; }) || kept.some((w) => { const p = w.axis === 'x' ? x : z, q = w.axis === 'x' ? z : x; return (p - w.at) * w.face < 0.12 && (p - w.at) * w.face > -0.4 && q > w.from - 0.1 && q < w.to + 0.1; });
  for (let t = 0; t < T; t++) { const x = P[t * 3], y = P[t * 3 + 1], z = P[t * 3 + 2], g = id(x, z); any[g] = 1; if (y > 0.18 && y < Math.min(2, (high || 9) - 0.25) && N[t * 3 + 1] > -0.3 && !atWall(x, z)) stuff[g].push(t); }
  let H = Float32Array.from(stuff, (s) => { if (s.length < 3) return 0; const y = s.map((t) => P[t * 3 + 1]).sort((a, b) => a - b); return y[Math.floor(y.length * 0.8)]; });
  for (let pass = 0; pass < 2; pass++) { const o = H.slice(); for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) { if (H[k * nx + i]) continue; const v = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = H[(k + b) * nx + i + a]; if (q) v.push(q); } if (v.length >= 5) o[k * nx + i] = mid(v); } H = o; } // small holes
  for (let pass = 0; pass < 2; pass++) { const o = H.slice(); for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) { const v = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v.push(H[(k + b) * nx + i + a]); o[k * nx + i] = mid(v); } H = o; }
  const blocks = [], left = Uint8Array.from(H, (h) => (h > 0.18 ? 1 : 0)), least = Math.max(4, Math.round(0.09 / (c * c)));
  for (const slack of [0.13, 0.4]) for (let n = 0; n < 40; n++) { // level things first, then heaps
    let best = { area: 0 }; for (let h = 0.25; h < 2; h += 0.1) { const m = left.map((v, i) => (v && Math.abs(H[i] - h) <= slack ? 1 : 0)), b = biggest(m, nx, nz); if (b.area > best.area) best = b; } if (best.area < least * (slack > 0.2 ? 1.6 : 1)) break;
    const own = [], hs = []; for (let k = best.k; k < best.k + best.d; k++) for (let i = best.i; i < best.i + best.w; i++) { const g = k * nx + i; left[g] = 0; hs.push(H[g]); for (const t of stuff[g]) if (N[t * 3 + 1] > 0.5) own.push(t); }
    if (Math.min(best.w, best.d) < 2) continue;
    blocks.push({ x: lo[0] + (best.i + best.w / 2) * c, z: lo[2] + (best.k + best.d / 2) * c, w: best.w * c, d: best.d * c, h: Math.round(mid(hs) * 20) / 20, color: paint(own) });
  }

  // floor: everything between the outermost things seen, with straight edges
  let F = any.slice(); for (const w of kept) for (let q = w.from; q <= w.to; q += c / 2) F[w.axis === 'x' ? id(w.at, q) : id(q, w.at)] = 1;
  for (const b of bends) for (const s of stretches(b.line)) for (let q = 0; q <= s.l; q += c / 2) F[id(s.x + s.ux * q, s.z + s.uz * q)] = 1;
  const span = (along) => { const o = new Uint8Array(nx * nz), n = along ? nz : nx, m = along ? nx : nz; for (let a = 0; a < n; a++) { let s = -1, e = -1; for (let b = 0; b < m; b++) if (F[along ? a * nx + b : b * nx + a]) { if (s < 0) s = b; e = b; } if (s >= 0) for (let b = s; b <= e; b++) o[along ? a * nx + b : b * nx + a] = 1; } return o; }, sx = span(true), sz = span(false);
  F = F.map((_, i) => sx[i] & sz[i]); const r = Math.max(1, Math.round(0.3 / c)); F = grow(grow(F, nx, nz, r, 0), nx, nz, r, 1);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = lo[0] + (i + 0.5) * c, z = lo[2] + (k + 0.5) * c; if (bends.some((b) => { const d = before(b.line, x, z, 0); return d !== null && d < -c / 3 && d > -0.6; }) || kept.some((w) => { const p = w.axis === 'x' ? x : z, q = w.axis === 'x' ? z : x; return (p - w.at) * w.face < 0 && (p - w.at) * w.face > -0.4 && q > w.from && q < w.to && !(w.doors || []).some((e) => Math.abs(e.at - q) < e.w / 2); })) F[k * nx + i] = 0; }
  const floor = [], tint = paint(ground); for (let n = 0; n < (bends.length ? 160 : 90); n++) { const b = biggest(F, nx, nz); if (b.area * c * c < 0.03) break; for (let k = b.k; k < b.k + b.d; k++) F.fill(0, k * nx + b.i, k * nx + b.i + b.w); floor.push({ x: lo[0] + (b.i + b.w / 2) * c, z: lo[2] + (b.k + b.d / 2) * c, w: b.w * c, d: b.d * c, h: 0.03, color: tint }); }
  return { floor, walls: kept, blocks, bends: bends.map(({ line, h, color }) => ({ line, h, color })) };
}

// The flat faces of the shapes: { o: a corner, u, v: the two directions, w, h: lengths, n: which way it looks, color, kind }, and `edges`,
// the outlines, two points a line. Walls look inwards only, so from outside you see over and through them into the room.
// Each face also says which shape it belongs to (`id`, `side`), whether it was painted (`flat`), and in `pic` the same face where the
// video had it, if the shape has been moved or resized since: that is where its picture is taken from.
export function facesOf({ floor, walls, blocks, bends = [] }) {
  const faces = [], edges = [], ring = (...p) => p.forEach((q, i) => edges.push(...q, ...p[(i + 1) % p.length]));
  const flat = (b, kind) => ({ o: [b.x - b.w / 2, b.h, b.z + b.d / 2], u: [1, 0, 0], v: [0, 0, -1], w: b.w, h: b.d, n: [0, 1, 0], color: b.color, kind });
  const wall = (axis, at, from, to, y0, y1, face, color, kind) => { const turn = axis === 'x' ? face > 0 : face < 0, q = turn ? to : from, s = turn ? -1 : 1; return { o: axis === 'x' ? [at, y0, q] : [q, y0, at], u: axis === 'x' ? [0, 0, s] : [s, 0, 0], v: [0, 1, 0], w: to - from, h: y1 - y0, n: axis === 'x' ? [face, 0, 0] : [0, 0, face], color, kind }; };
  const box = (b, color) => { const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2; return [flat({ ...b, color }, 'top'), wall('x', x0, z0, z1, 0.03, b.h, -1, color, 'side'), wall('x', x1, z0, z1, 0.03, b.h, 1, color, 'side'), wall('z', z0, x0, x1, 0.03, b.h, -1, color, 'side'), wall('z', z1, x0, x1, 0.03, b.h, 1, color, 'side')]; };
  // a wall in pieces: beside and above its doorways. `m` maps a place along this wall and a height onto the wall as it was filmed.
  const pieces = (w) => { const out = [], add = (a, b, y0, y1) => { if (b - a > 0.02 && y1 - y0 > 0.02) out.push([a, b, y0, y1]); }; let from = w.from; for (const q of w.doors || []) { const a = q.at - q.w / 2, b = q.at + q.w / 2; add(from, a, 0, w.h); add(a, b, q.h, w.h); from = b; } add(from, w.to, 0, w.h); return out; };
  floor.forEach((b, i) => faces.push({ ...flat(b, 'floor'), id: 'floor', side: 0, own: b.own, n0: i }));
  for (const b of blocks) {
    const color = b.paint || b.color, from = b.src || b.like, was = from ? box(from, color) : null; box(b, color).forEach((f, i) => faces.push({ ...f, id: b.id, side: i, flat: !!(b.paint || (b.own && !b.like)), ...(was ? { pic: was[i] } : {}) }));
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, u = [[x0, b.h, z0], [x0, b.h, z1], [x1, b.h, z1], [x1, b.h, z0]]; ring(...u); for (const p of u) edges.push(p[0], 0.03, p[2], ...p);
  }
  for (const w of walls) {
    const color = w.paint || w.color, S = w.src || w.like, m = S && ((v) => S.from + ((v - w.from) / (w.to - w.from)) * (S.to - S.from));
    for (const [a, b, y0, y1] of pieces(w)) faces.push({ ...wall(w.axis, w.at, a, b, y0, y1, w.face, color, 'wall'), id: w.id, side: 0, flat: !!(w.paint || (w.own && !w.like)), ...(S ? { pic: wall(S.axis, S.at, m(a), m(b), (y0 / w.h) * S.h, (y1 / w.h) * S.h, S.face, color, 'wall') } : {}) });
    const p = (q, y) => (w.axis === 'x' ? [w.at, y, q] : [q, y, w.at]); ring(p(w.from, 0.03), p(w.to, 0.03), p(w.to, w.h), p(w.from, w.h));
    for (const q of w.doors || []) { const a = q.at - q.w / 2, b = q.at + q.w / 2; edges.push(...p(a, 0.03), ...p(a, q.h), ...p(a, q.h), ...p(b, q.h), ...p(b, q.h), ...p(b, 0.03)); }
  }
  for (const b of bends) { // `pic`: the same stretch as it was filmed; looking the other way (`flip`) shows it from behind
    const color = b.paint || b.color, S = b.src || b.like, was = S && stretches(asLine(S)), now = stretches(b.line), stand = (q, h) => ({ o: [q.x, 0, q.z], u: [q.ux, 0, q.uz], v: [0, 1, 0], w: q.l, h, n: [q.nx, 0, q.nz], color, kind: 'wall' });
    now.forEach((q, i) => { const p = was && was[Math.min(was.length - 1, b.flip ? now.length - 1 - i : i)]; faces.push({ ...stand(q, b.h), id: b.id, side: i, flat: !!(b.paint || (b.own && !b.like)), ...(p ? { pic: stand(p, S.h) } : {}) }); edges.push(q.x, 0.03, q.z, q.x + q.ux * q.l, 0.03, q.z + q.uz * q.l, q.x, b.h, q.z, q.x + q.ux * q.l, b.h, q.z + q.uz * q.l); });
    const l = b.line, n = l.length; for (const i of [0, n - 2]) edges.push(l[i], 0.03, l[i + 1], l[i], b.h, l[i + 1]);
  }
  return { faces, edges };
}

// The faces as one mesh: { pos, nor, uv, col (0 to 1), idx }. Each side is a little darker than the top, so corners show without a lamp.
export function meshOf(faces, side = 1) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  for (const f of faces) {
    const o = pos.length / 3, shade = f.n[1] ? 1 : 0.8 + 0.1 * f.n[0] * f.n[0], at = (a, b) => [0, 1, 2].map((i) => f.o[i] + f.u[i] * f.w * a + f.v[i] * f.h * b), t = f.at;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(...at(a, b)); nor.push(...f.n); col.push(...f.color.map((v) => Math.min(1, v / 255) * shade)); uv.push(t ? (t.x + 0.5 + a * (t.w - 1)) / side : 0, t ? (t.y + 0.5 + b * (t.h - 1)) / side : 0); }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return { pos, nor, uv, col, idx };
}

// Dress the faces in the pictures of the video. Every bit of filmed surface close to a face is pressed flat onto it; what was never filmed
// is filled in softly from round about. `src` = { pos, tri, uv (two a corner), px, W, H }: the filmed place and its one picture (RGBA).
// Gives every face its place in the new picture (`at`) and returns { side, px }. `memo` (a Map) keeps the pressed pictures, so that after
// one wall is changed only that wall is worked out again. `wipes`: round patches to forget and fill in (see `wipe` in reshape.js).
export function skin(faces, src, side = 2048, memo = null, wipes = []) {
  const size = (f, fine) => [Math.max(2, Math.ceil(f.w * fine)), Math.max(2, Math.ceil(f.h * fine))];
  const order = [...faces].sort((a, b) => b.h - a.h); let fine = 130, fits = false; // pack: rows of faces, tallest first, as fine as will fit
  while (!fits) { let x = 0, y = 0, row = 0; fits = true; for (const f of order) { const [w, h] = size(f, fine); if (x + w > side) { x = 0; y += row + 2; row = 0; } if (w > side || y + h > side) { fits = false; break; } f.at = { x, y, w, h }; x += w + 2; row = Math.max(row, h); } if (!fits) fine *= 0.93; }
  if (memo) { if (!memo.fine) memo.fine = fine; fine = memo.fine; }
  const out = new Uint8ClampedArray(side * side * 4), used = new Set();
  for (const f of faces) {
    const p = f.pic || f, [w, h] = f.flat ? [2, 2] : size(p, fine), key = [...p.o, ...p.n, p.w, p.h].map((v) => Math.round(v * 1000)).join();
    let raw = f.flat ? null : memo && memo.get(key); if (!f.flat && !raw) { raw = press(p, w, h, src); if (memo) memo.set(key, raw); } used.add(key);
    const C = new Float32Array(w * h * 4); if (raw) for (let i = 0; i < C.length; i += 4) if (raw[i + 3]) { C[i] = raw[i]; C[i + 1] = raw[i + 1]; C[i + 2] = raw[i + 2]; C[i + 3] = 1; }
    if (raw) for (const q of wipes) {
      if (q.id !== f.id || q.side !== f.side) continue; const d = q.p.map((v, i) => v - p.o[i]), dot = (e) => d[0] * e[0] + d[1] * e[1] + d[2] * e[2], cx = (dot(p.u) / p.w) * (w - 1), cy = (dot(p.v) / p.h) * (h - 1), rx = (q.r / p.w) * (w - 1), ry = (q.r / p.h) * (h - 1);
      for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(h - 1, cy + ry); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, cx + rx); x++) if (Math.hypot((x - cx) / rx, (y - cy) / ry) <= 1) C.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4);
    }
    fill(C, w, h, f.color);
    const A = f.at; for (let y = 0; y < A.h + 2; y++) for (let x = 0; x < A.w + 2; x++) { if (A.x + x >= side || A.y + y >= side) continue; const sx = Math.min(w - 1, Math.floor((Math.min(A.w - 1, x) * w) / A.w)), sy = Math.min(h - 1, Math.floor((Math.min(A.h - 1, y) * h) / A.h)), i = (sy * w + sx) * 4, o = ((A.y + y) * side + A.x + x) * 4; out[o] = C[i]; out[o + 1] = C[i + 1]; out[o + 2] = C[i + 2]; out[o + 3] = 255; }
  }
  if (memo && memo.size > used.size + 60) for (const k of memo.keys()) if (!used.has(k)) memo.delete(k);
  return { side, px: out };
}
// One face's picture as filmed, w by h dots (RGBA; the last number is 0 where the video saw nothing).
const REACH = { floor: [0.12, 0.12], top: [0.3, 0.7], side: [0.3, 0.2], wall: [0.35, 0.45] };
function press(f, w, h, { pos, tri, uv, px, W, H }) {
  const T = tri.length / 3, N = w * h, near = new Float32Array(N).fill(1e9), C = new Uint8ClampedArray(N * 4), [back, front] = REACH[f.kind], ku = (w - 1) / f.w, kv = (h - 1) / f.h, A = new Float64Array(9);
    for (let t = 0; t < T; t++) {
      let lo = 1e9, hi = -1e9, ul = 1e9, uh = -1e9, vl = 1e9, vh = -1e9;
      for (let k = 0; k < 3; k++) { const p = tri[t * 3 + k] * 3, x = pos[p] - f.o[0], y = pos[p + 1] - f.o[1], z = pos[p + 2] - f.o[2], d = x * f.n[0] + y * f.n[1] + z * f.n[2], a = (x * f.u[0] + y * f.u[1] + z * f.u[2]) * ku, b = (x * f.v[0] + y * f.v[1] + z * f.v[2]) * kv; A[k * 3] = a; A[k * 3 + 1] = b; A[k * 3 + 2] = d; if (d < lo) lo = d; if (d > hi) hi = d; if (a < ul) ul = a; if (a > uh) uh = a; if (b < vl) vl = b; if (b > vh) vh = b; }
      if (lo < -back || hi > front || uh < 0 || vh < 0 || ul > w - 1 || vl > h - 1) continue;
      const area = (A[3] - A[0]) * (A[7] - A[1]) - (A[6] - A[0]) * (A[4] - A[1]); if (area < 0.02) continue; // seen from behind, or edge on
      const e1 = Math.hypot(A[3] - A[0], A[4] - A[1], (A[5] - A[2]) * ku), e2 = Math.hypot(A[6] - A[0], A[7] - A[1], (A[8] - A[2]) * ku), slant = Math.min(1, area / (e1 * e2 * 0.87 + 1e-9)); if (slant < 0.3) continue;
      const a0 = tri[t * 3] * 2, a1 = tri[t * 3 + 1] * 2, a2 = tri[t * 3 + 2] * 2;
      for (let y = Math.max(0, Math.floor(vl)); y <= Math.min(h - 1, Math.ceil(vh)); y++) for (let x = Math.max(0, Math.floor(ul)); x <= Math.min(w - 1, Math.ceil(uh)); x++) {
        const q = ((A[3] - x) * (A[7] - y) - (A[6] - x) * (A[4] - y)) / area, r = ((A[6] - x) * (A[1] - y) - (A[0] - x) * (A[7] - y)) / area, s = 1 - q - r; if (q < -0.02 || r < -0.02 || s < -0.02) continue;
        const d = q * A[2] + r * A[5] + s * A[8], cost = Math.abs(d) + (1 - slant) * 0.15, i = y * w + x; if (cost >= near[i]) continue; near[i] = cost;
        const tx = Math.min(W - 1, Math.max(0, Math.floor((q * uv[a0] + r * uv[a1] + s * uv[a2]) * W))), ty = Math.min(H - 1, Math.max(0, Math.floor((q * uv[a0 + 1] + r * uv[a1 + 1] + s * uv[a2 + 1]) * H))), o = (ty * W + tx) * 4; C[i * 4] = px[o]; C[i * 4 + 1] = px[o + 1]; C[i * 4 + 2] = px[o + 2]; C[i * 4 + 3] = 255;
      }
    }
  return C;
}
// Fill the holes of a picture (4 numbers a dot, the last one how sure): halve it until there are no holes, then bring the colours back down.
export function fill(C, w, h, plain) {
  if (w * h <= 1) { for (let i = 0; i < w * h; i++) { const s = C[i * 4 + 3]; for (let c = 0; c < 3; c++) C[i * 4 + c] = C[i * 4 + c] * s + plain[c] * (1 - s); } return; }
  const W = Math.ceil(w / 2), H = Math.ceil(h / 2), S = new Float32Array(W * H * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((y >> 1) * W + (x >> 1)) * 4, a = C[i + 3]; for (let c = 0; c < 3; c++) S[o + c] += C[i + c] * a; S[o + 3] += a; }
  for (let i = 0; i < W * H; i++) { const a = S[i * 4 + 3]; if (a) for (let c = 0; c < 3; c++) S[i * 4 + c] /= a; S[i * 4 + 3] = Math.min(1, a / 1.5); }
  fill(S, W, H, plain);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = C[i + 3]; if (a >= 1) continue; const fx = Math.min(W - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(H - 1, Math.max(0, (y - 0.5) / 2)), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), p = fx - x0, q = fy - y0;
    for (let c = 0; c < 3; c++) { const v = (S[(y0 * W + x0) * 4 + c] * (1 - p) + S[(y0 * W + x1) * 4 + c] * p) * (1 - q) + (S[(y1 * W + x0) * 4 + c] * (1 - p) + S[(y1 * W + x1) * 4 + c] * p) * q; C[i + c] = C[i + c] * a + v * (1 - a); }
  }
}
