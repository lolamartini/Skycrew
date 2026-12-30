// Slanted and curved walls of a mapped place. Pure. The straight walls of simple.js run along x or z; everything else that stands
// upright is found here and kept as a `line` seen from above: [x0, z0, x1, z1, …], two points for a slanted wall, more for a curved one.
// The room is on the side of (-dz, dx) of each stretch, so the order of the points says which way the wall looks.

const TAU = Math.PI * 2, turnTo = (a, b) => { const d = (a - b) % TAU; return d > Math.PI ? d - TAU : d <= -Math.PI ? d + TAU : d; };
export const stretches = (line) => { const out = []; for (let i = 0; i + 3 < line.length; i += 2) { const l = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) || 1e-9, ux = (line[i + 2] - line[i]) / l, uz = (line[i + 3] - line[i + 1]) / l; out.push({ x: line[i], z: line[i + 1], ux, uz, nx: -uz, nz: ux, l }); } return out; };
export const lengthOf = (line) => stretches(line).reduce((s, q) => s + q.l, 0);
// The middle of a line, halfway along it
export function halfway(line) { let left = lengthOf(line) / 2; for (const q of stretches(line)) { if (left <= q.l) return [q.x + q.ux * left, q.z + q.uz * left]; left -= q.l; } return [line[0], line[1]]; }
// How far a point stands in front of the wall (behind: less than 0), or null when it is not beside it. `over`: how far past its ends still counts.
export function before(line, x, z, over = 0.05) { let best = null; for (const q of stretches(line)) { const a = (x - q.x) * q.ux + (z - q.z) * q.uz; if (a < -over || a > q.l + over) continue; const d = (x - q.x) * q.nx + (z - q.z) * q.nz; if (best === null || Math.abs(d) < Math.abs(best)) best = d; } return best; }
// A straight wall of simple.js as a line
export const asLine = (w) => (w.line ? w.line : (w.axis === 'x') === w.face > 0 ? (w.axis === 'x' ? [w.at, w.to, w.at, w.from] : [w.to, w.at, w.from, w.at]) : w.axis === 'x' ? [w.at, w.from, w.at, w.to] : [w.from, w.at, w.to, w.at]);

// The longest run of a list of [place, area], where gaps of up to `gap` are allowed: { from, to, area, full } (full: how much of it has something in it)
function run(list, gap, step = 0.1) {
  list.sort((a, b) => a[0] - b[0]); let best = null, cur = null;
  for (const [v, a] of list) { if (!cur || v - cur.to > gap) cur = { from: v, to: v, area: 0, cells: new Set() }; cur.to = v; cur.area += a; cur.cells.add(Math.floor(v / step)); if (!best || cur.area > best.area) best = cur; }
  return best && { ...best, full: Math.min(1, (best.cells.size * step) / (best.to - best.from + step)) };
}

// P, N: middles and directions of T triangles, A: their areas. Gives [{ line, area, own: [triangle numbers] }]; `own` should not be used for straight walls.
export function findBends(P, N, A, T) {
  let pool = []; for (let t = 0; t < T; t++) if (P[t * 3 + 1] > 1.05 && Math.abs(N[t * 3 + 1]) < 0.4 && A[t] > 0) pool.push({ t, x: P[t * 3], z: P[t * 3 + 2], a: A[t], q: Math.atan2(N[t * 3 + 2], N[t * 3]) });
  const all = pool, every = Math.max(1, Math.ceil(pool.length / 9000)); pool = pool.filter((_, i) => i % every === 0).map((s) => ({ ...s, a: s.a * every }));
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, out = [];

  // curved walls: two bits of surface whose directions cross at the same distance from both point at the middle of a circle
  let look = pool; // what has not been tried yet
  for (let n = 0; n < 8 && look.length > 60; n++) {
    const few = look.length > 1200 ? look.filter((_, i) => i % Math.ceil(look.length / 1200) === 0) : look; let best = null;
    const on = (s, c, wide = 0.07) => { const dx = s.x - c.x, dz = s.z - c.z, d = Math.hypot(dx, dz); return Math.abs(d - c.r) < wide && Math.abs(turnTo(s.q, Math.atan2(dz * c.way, dx * c.way))) < 0.4; };
    for (let k = 0; k < 5000; k++) {
      const a = few[(rnd() * few.length) | 0], b = few[(rnd() * few.length) | 0], turn = Math.abs(turnTo(a.q, b.q)); if (turn < 0.35 || turn > 2.2) continue;
      const ax = Math.cos(a.q), az = Math.sin(a.q), bx = Math.cos(b.q), bz = Math.sin(b.q), det = ax * bz - az * bx, ra = ((b.x - a.x) * bz - (b.z - a.z) * bx) / det, rb = ((b.x - a.x) * az - (b.z - a.z) * ax) / det, r = (Math.abs(ra) + Math.abs(rb)) / 2;
      if (ra * rb <= 0 || r < 0.4 || r > 8 || Math.abs(Math.abs(ra) - Math.abs(rb)) > 0.12 * r + 0.05) continue;
      const c = { x: a.x + ax * ra, z: a.z + az * ra, r, way: ra > 0 ? -1 : 1 }; let sum = 0; for (const s of few) if (on(s, c)) sum += s.a; if (!best || sum > best.sum) best = { ...c, sum };
    }
    if (!best) break;
    let c = best, arc = null;
    for (let k = 0; k < 4 && c; k++) { // draw the circle again through everything that lies on it, only where it goes on without a break
      const near = look.filter((s) => on(s, c, 0.1)); if (near.length < 12) { c = null; break; }
      const mean = Math.atan2(near.reduce((s, q) => s + q.a * Math.sin(Math.atan2(q.z - c.z, q.x - c.x)), 0), near.reduce((s, q) => s + q.a * Math.cos(Math.atan2(q.z - c.z, q.x - c.x)), 0)), at = (q) => turnTo(Math.atan2(q.z - c.z, q.x - c.x), mean);
      arc = { mean, ...run(near.map((q) => [at(q) * c.r, q.a]), 0.8) }; const mine = near.filter((q) => { const v = at(q) * c.r; return v >= arc.from && v <= arc.to; });
      let S = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const q of mine) { const x = q.x - c.x, z = q.z - c.z, w = x * x + z * z; S = [S[0] + q.a * x * x, S[1] + q.a * x * z, S[2] + q.a * z * z, S[3] + q.a * x, S[4] + q.a * z, S[5] + q.a, S[6] + q.a * x * w, S[7] + q.a * z * w, S[8] + q.a * w]; }
      const D = S[0] * (S[2] * S[5] - S[4] * S[4]) - S[1] * (S[1] * S[5] - S[4] * S[3]) + S[3] * (S[1] * S[4] - S[2] * S[3]); if (Math.abs(D) < 1e-9) { c = null; break; }
      const u = (S[6] * (S[2] * S[5] - S[4] * S[4]) - S[1] * (S[7] * S[5] - S[4] * S[8]) + S[3] * (S[7] * S[4] - S[2] * S[8])) / D, v = (S[0] * (S[7] * S[5] - S[8] * S[4]) - S[6] * (S[1] * S[5] - S[4] * S[3]) + S[3] * (S[1] * S[8] - S[7] * S[3])) / D, w = (S[8] - u * S[3] - v * S[4]) / S[5], r2 = w + (u * u + v * v) / 4; if (!(r2 > 0.1 && r2 < 80)) { c = null; break; }
      arc.rms = Math.sqrt(mine.reduce((s, q) => s + q.a * (Math.hypot(q.x - c.x, q.z - c.z) - c.r) ** 2, 0) / S[5]); arc.c = c; c = { x: c.x + u / 2, z: c.z + v / 2, r: Math.sqrt(r2), way: c.way };
    }
    if (!c || !arc) { look = look.filter((s) => !on(s, best, 0.1)); continue; } const C = arc.c, long = arc.to - arc.from, span = long / C.r;
    // On a true curve the surface looks at the middle all along. A few flat walls in a row, which also lie near a circle, look past it to one side and then the other.
    const askew = (trim) => { const bits = new Map(); for (const s of look) if (on(s, C, 0.1)) { const v = turnTo(Math.atan2(s.z - C.z, s.x - C.x), arc.mean) * C.r; if (v < arc.from + trim || v > arc.to - trim) continue; const k = Math.floor((v - arc.from) / 0.25), b = bits.get(k) || [0, 0]; b[0] += s.a; b[1] += s.a * turnTo(s.q, Math.atan2((s.z - C.z) * C.way, (s.x - C.x) * C.way)); bits.set(k, b); } return [...bits.values()].reduce((s, b) => s + Math.abs(b[1] / b[0]), 0) / (bits.size || 1e-9); };
    const around = (s) => { const v = turnTo(Math.atan2(s.z - C.z, s.x - C.x), arc.mean) * C.r; return v > arc.from - 0.15 && v < arc.to + 0.15 && Math.abs(Math.hypot(s.x - C.x, s.z - C.z) - C.r) < 0.16; };
    if (askew(long > 1.8 ? 0.4 : 0) > 0.065 || askew(0) > 0.09 /* the ends may run on a little into the next wall */ || span < 0.7 || long < 1 || arc.area < 0.45 * long || arc.area < 0.8 || arc.full < 0.6 || arc.rms > 0.05 || C.r * (1 - Math.cos(Math.min(Math.PI, span) / 2)) < 0.14) { look = look.filter((s) => !around(s)); continue; }
    const parts = Math.max(3, Math.min(Math.ceil(span / 0.21), Math.floor(long / 0.22))), line = []; for (let i = 0; i <= parts; i++) { const f = C.way < 0 ? i / parts : 1 - i / parts, q = arc.mean + (arc.from + f * long) / C.r; line.push(C.x + Math.cos(q) * C.r, C.z + Math.sin(q) * C.r); }
    out.push({ line, area: arc.area, own: all.filter(around).map((s) => s.t) }); pool = pool.filter((s) => !around(s)); look = look.filter((s) => !around(s));
  }

  // slanted walls: the most surface on one upright plane, over and over. Planes along x or z are only set aside: simple.js looks after those.
  for (let n = 0; n < 26 && pool.length > 20; n++) {
    let best = { sum: 0.7 };
    for (let k = 0; k < 72; k++) { const q = (k * TAU) / 72, cx = Math.cos(q), cz = Math.sin(q), pile = new Map(); for (const s of pool) if (Math.abs(turnTo(s.q, q)) < 0.32) { const b = Math.round((s.x * cx + s.z * cz) / 0.05); pile.set(b, (pile.get(b) || 0) + s.a); } for (const b of pile.keys()) { let sum = 0; for (let i = -1; i <= 1; i++) sum += pile.get(b + i) || 0; if (sum > best.sum) best = { sum, q, d: b * 0.05 }; } }
    if (!best.q && best.q !== 0) break;
    let { q, d } = best, r = null, rms = 1;
    const at = (s) => s.z * Math.cos(q) - s.x * Math.sin(q), off = (s) => s.x * Math.cos(q) + s.z * Math.sin(q) - d;
    for (let k = 0; k < 4; k++) { // lay the plane through what it found
      const near = pool.filter((s) => Math.abs(turnTo(s.q, q)) < 0.4 && Math.abs(off(s)) < (k ? 0.1 : 0.14)); r = run(near.map((s) => [at(s), s.a]), 0.8); if (!r) break; const mine = near.filter((s) => at(s) >= r.from && at(s) <= r.to); let w = 0, mx = 0, mz = 0; for (const s of mine) { w += s.a; mx += s.a * s.x; mz += s.a * s.z; } mx /= w; mz /= w;
      let xx = 0, xz = 0, zz = 0; for (const s of mine) { xx += s.a * (s.x - mx) ** 2; xz += s.a * (s.x - mx) * (s.z - mz); zz += s.a * (s.z - mz) ** 2; } rms = Math.sqrt(mine.reduce((v, s) => v + s.a * off(s) ** 2, 0) / w);
      if (r.to - r.from < 0.5) break; const e = 0.5 * Math.atan2(2 * xz, xx - zz) + Math.PI / 2; q = Math.abs(turnTo(e, q)) < Math.PI / 2 ? e : e + Math.PI; d = mx * Math.cos(q) + mz * Math.sin(q);
    }
    if (!r) break; const long = r.to - r.from, tilt = Math.abs(turnTo(q * 4, 0)) / 4, mine = (s) => Math.abs(off(s)) < 0.14 && at(s) > r.from - 0.15 && at(s) < r.to + 0.15, had = pool.length;
    if (tilt > 0.19 && long > 0.9 && r.area > 0.9 && r.area > 0.5 * long && r.full > 0.6 && rms < 0.05) {
      const p = (v) => [d * Math.cos(q) - v * Math.sin(q), d * Math.sin(q) + v * Math.cos(q)]; out.push({ line: [...p(r.to), ...p(r.from)], area: r.area, own: all.filter(mine).map((s) => s.t) });
    }
    pool = pool.filter((s) => !mine(s)); if (pool.length === had) break;
  }
  return out;
}

// Corners that meet: the ends of slanted and curved walls run on to the walls beside them, and those walls to them.
export function joinBends(bends, walls, near = 0.6) {
  const end = (l, i) => { const n = l.length, [a, b] = i ? [n - 2, n - 4] : [0, 2], d = Math.hypot(l[a] - l[b], l[a + 1] - l[b + 1]) || 1; return { a, x: l[a], z: l[a + 1], ux: (l[a] - l[b]) / d, uz: (l[a + 1] - l[b + 1]) / d }; };
  for (const b of bends) for (const i of [0, 1]) {
    const e = end(b.line, i); let best = null;
    for (const w of walls) { // where the wall's plane crosses the way this end is going
      const p = w.axis === 'x' ? e.x : e.z, u = w.axis === 'x' ? e.ux : e.uz, q = w.axis === 'x' ? e.z : e.x, uq = w.axis === 'x' ? e.uz : e.ux, t = Math.abs(u) > 0.15 ? (w.at - p) / u : Math.abs(w.at - p) < 0.12 ? 0 : 9, on = q + uq * t;
      if (Math.abs(t) > near || on < w.from - 0.9 || on > w.to + 0.9) continue; const far = Math.min(Math.abs(on - w.from), Math.abs(on - w.to), on > w.from && on < w.to ? 0.3 : 9); if (!best || Math.abs(t) + far < best.cost) best = { w, on, cost: Math.abs(t) + far };
    }
    if (best) { const { w, on } = best; b.line[e.a] = w.axis === 'x' ? w.at : on; b.line[e.a + 1] = w.axis === 'x' ? on : w.at; const mid = halfway(b.line)[w.axis === 'x' ? 1 : 0], hidden = (v) => { const d = before(b.line, w.axis === 'x' ? w.at : v, w.axis === 'x' ? v : w.at, 0.3); return d !== null && d < -0.05 && (v - on) * (mid - on) > 0; }; if (on > w.from && hidden(w.from)) w.from = on; else if (on < w.to && hidden(w.to)) w.to = on; else if (Math.abs(on - w.from) < 0.9 && Math.abs(on - w.from) <= Math.abs(on - w.to)) w.from = on; else if (Math.abs(on - w.to) < 0.9) w.to = on; continue; }
    for (const o of bends) if (o !== b) for (const j of [0, 1]) { const f = end(o.line, j); if (Math.hypot(e.x - f.x, e.z - f.z) > near) continue; const det = e.ux * f.uz - e.uz * f.ux, t = ((f.x - e.x) * f.uz - (f.z - e.z) * f.ux) / det, p = Math.abs(det) > 0.25 && Math.abs(t) < near ? [e.x + e.ux * t, e.z + e.uz * t] : [(e.x + f.x) / 2, (e.z + f.z) / 2]; for (const [l, a] of [[b.line, e.a], [o.line, f.a]]) { l[a] = p[0]; l[a + 1] = p[1]; } }
  }
  return bends;
}
