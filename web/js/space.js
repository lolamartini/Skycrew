// Swoopera space maps: turns a video of a real place into a solid, coloured model of it. Pure: no screen, no 3D library.
//
// The hard part, how far away everything is and where the camera stood, is done by an existing open-source network
// (Depth Anything 3, see spacework.js). It looks at a handful of pictures at a time, and each handful comes back in a
// little world of its own: its own size, its own idea of where the middle is. This file does everything after that:
//   1. joinGroups  puts the little worlds together, by the pictures they share, and spreads out what does not add up
//   2. findLoops   notices when the camera came back to a place, so the two visits can be looked at together
//   3. upright     finds the floor, stands the place on it and squares it up with its walls
//   4. fuse        lets every picture vote on what is solid and what is air, and draws the surface between them
//   5. paint       covers each triangle with the piece of the video that saw it best
//   6. toGLB       writes it as an ordinary .glb, so the rest of Swoopera (and Blender, or anything else) can use it
// and solidMap (what the flight check uses) and floorPlan (the map seen from above).
//
// A camera here: x right, y down, z forward, as in clip.js. A group: { frames: [picture numbers], depth, conf (one
// picture after another), E: [[12 numbers, world to camera]], K: [[9 numbers]] }.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const median = (a) => { const b = Float64Array.from(a).sort(); return b.length ? b[b.length >> 1] : 0; };
const at = (a, q) => { const b = Float64Array.from(a).sort(); return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : 0; };

// ---- turns, as nine numbers row by row
export const mul = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
export const flip = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const spin = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function turnBy(v) { // a turn of |v| radians about v
  const t = Math.hypot(v[0], v[1], v[2]); if (t < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const x = v[0] / t, y = v[1] / t, z = v[2] / t, c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}
function turnOf(m) { // the other way: the turn as an axis times radians
  const c = clamp((m[0] + m[4] + m[8] - 1) / 2, -1, 1), t = Math.acos(c), v = [m[7] - m[5], m[2] - m[6], m[3] - m[1]], l = Math.hypot(...v);
  return l < 1e-9 ? [0, 0, 0] : v.map((x) => (x / l) * t);
}

// A place in another world: size, turn, shift. on(S, p) = s R p + t.
const ONE = () => ({ s: 1, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] });
export const on = (S, p) => { const q = spin(S.R, p); return [S.s * q[0] + S.t[0], S.s * q[1] + S.t[1], S.s * q[2] + S.t[2]]; };
const then = (A, B) => ({ s: A.s * B.s, R: mul(A.R, B.R), t: on(A, B.t) }); // first B, then A
const back = (A) => { const R = flip(A.R), t = spin(R, A.t); return { s: 1 / A.s, R, t: t.map((v) => -v / A.s) }; };

// The best size, turn and shift taking points P to points Q (Horn's method), given how much each pair counts.
export function fit(P, Q, w) {
  const n = P.length / 3, a = [0, 0, 0], b = [0, 0, 0]; let W = 0;
  for (let i = 0; i < n; i++) { const k = w[i]; W += k; for (let j = 0; j < 3; j++) { a[j] += k * P[i * 3 + j]; b[j] += k * Q[i * 3 + j]; } }
  if (!(W > 0)) return ONE();
  for (let j = 0; j < 3; j++) { a[j] /= W; b[j] /= W; }
  const M = new Float64Array(9); let v = 0;
  for (let i = 0; i < n; i++) {
    const k = w[i], p = [P[i * 3] - a[0], P[i * 3 + 1] - a[1], P[i * 3 + 2] - a[2]], q = [Q[i * 3] - b[0], Q[i * 3 + 1] - b[1], Q[i * 3 + 2] - b[2]];
    v += k * dot(p, p);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r * 3 + c] += k * p[r] * q[c];
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = M;
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) { // Jacobi: turn the off-diagonal numbers away one by one
    let off = 0; for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) off += Math.abs(N[i][j]);
    if (off < 1e-13 * (Math.abs(N[0][0]) + Math.abs(N[1][1]) + Math.abs(N[2][2]) + Math.abs(N[3][3]) + 1e-300)) break;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      if (Math.abs(N[i][j]) < 1e-300) continue;
      const h = (N[j][j] - N[i][i]) / (2 * N[i][j]), t = Math.sign(h || 1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 4; k++) { const x = N[k][i], y = N[k][j]; N[k][i] = c * x - s * y; N[k][j] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = N[i][k], y = N[j][k]; N[i][k] = c * x - s * y; N[j][k] = s * x + c * y; }
      for (let k = 0; k < 4; k++) { const x = V[k][i], y = V[k][j]; V[k][i] = c * x - s * y; V[k][j] = s * x + c * y; }
    }
  }
  let m = 0; for (let i = 1; i < 4; i++) if (N[i][i] > N[m][m]) m = i;
  const [q0, q1, q2, q3] = [V[0][m], V[1][m], V[2][m], V[3][m]];
  const R = [q0 * q0 + q1 * q1 - q2 * q2 - q3 * q3, 2 * (q1 * q2 - q0 * q3), 2 * (q1 * q3 + q0 * q2), 2 * (q1 * q2 + q0 * q3), q0 * q0 - q1 * q1 + q2 * q2 - q3 * q3, 2 * (q2 * q3 - q0 * q1), 2 * (q1 * q3 - q0 * q2), 2 * (q2 * q3 + q0 * q1), q0 * q0 - q1 * q1 - q2 * q2 + q3 * q3];
  let num = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) num += R[c * 3 + r] * M[r * 3 + c];
  const s = v > 0 ? Math.max(1e-6, num / v) : 1, ra = spin(R, a);
  return { s, R, t: [b[0] - s * ra[0], b[1] - s * ra[1], b[2] - s * ra[2]] };
}

// ---- one picture of one group: the camera, and points in the group's own world
export function camOf(g, k) { const e = g.E[k], q = g.K[k], R = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], Rt = flip(R), c = spin(Rt, [e[3], e[7], e[11]]); return { R: Rt, c: c.map((v) => -v), fx: q[0], fy: q[4], cx: q[2], cy: q[5] }; }
const lift = (c, x, y, d) => { const v = spin(c.R, [((x - c.cx) / c.fx) * d, ((y - c.cy) / c.fy) * d, d]); return [v[0] + c.c[0], v[1] + c.c[1], v[2] + c.c[2]]; };

// How group b sits in group a's world, from the pictures they share: the same dot of the same picture is the same thing.
export function link(a, b, w, h, step = 14) {
  const P = [], Q = [], D = [];
  for (let k = 0; k < b.frames.length; k++) {
    const j = a.frames.indexOf(b.frames[k]); if (j < 0) continue;
    const ca = camOf(a, j), cb = camOf(b, k), oa = j * w * h, ob = k * w * h;
    for (let y = step >> 1; y < h; y += step) for (let x = step >> 1; x < w; x += step) {
      const i = y * w + x; if (a.conf[oa + i] < a.floor || b.conf[ob + i] < b.floor) continue;
      P.push(...lift(cb, x, y, b.depth[ob + i])); Q.push(...lift(ca, x, y, a.depth[oa + i])); D.push(a.depth[oa + i]);
    }
  }
  if (D.length < 40) return null;
  const wt = new Float64Array(D.length).fill(1); let S, err = new Float64Array(D.length), mid = 0;
  for (let turn = 0; turn < 8; turn++) { // pairs that do not agree count for less and less
    S = fit(P, Q, wt);
    for (let i = 0; i < D.length; i++) { const p = on(S, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); err[i] = Math.hypot(p[0] - Q[i * 3], p[1] - Q[i * 3 + 1], p[2] - Q[i * 3 + 2]) / D[i]; }
    mid = median(err); const c = Math.max(0.004, 1.5 * mid);
    for (let i = 0; i < D.length; i++) wt[i] = 1 / (D[i] * D[i] * (1 + (err[i] / c) ** 2));
  }
  return { S, err: mid, deep: median(D) }; // err: how far apart the two ideas of the same thing are, as a share of its distance
}

function solve(A, b, n) { // Cholesky, in place
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k]; A[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / A[j * n + j]; }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return b;
}

// How far the view has slid between two small grey pictures (n by n), as a share of the picture's width. The sums of the
// columns and of the rows are slid along each other until they match, which is quick and good enough to tell a slow walk from a whip round.
export function slide(a, b, n) {
  const sums = (g) => { const c = new Float32Array(n), r = new Float32Array(n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { c[x] += g[y * n + x] / n; r[y] += g[y * n + x] / n; } return [c, r]; };
  const A = sums(a), B = sums(b); let out = 0;
  for (let k = 0; k < 2; k++) { let best = 0, low = Infinity; const m = Math.floor(n * 0.45); for (let s = -m; s <= m; s++) { let e = 0, c = 0; for (let i = Math.max(0, s); i < Math.min(n, n + s); i++) { e += Math.abs(A[k][i] - B[k][i - s]); c++; } e = e / c + 0.004 * Math.abs(s); if (e < low) { low = e; best = s; } } out += (best / n) ** 2; }
  return Math.sqrt(out);
}

// Put every group in one world. Neighbours give a chain; every further link (a loop above all) says something the chain
// may not agree with, and the disagreement is shared out over all of them.
export function joinGroups(groups, w, h) {
  for (const g of groups) if (g.floor == null) { const s = []; for (let i = 0; i < g.conf.length; i += 97) s.push(g.conf[i]); g.floor = at(s, 0.12); }
  const n = groups.length, links = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const both = groups[j].frames.filter((f) => groups[i].frames.includes(f)).length;
    if (both < 2) continue;
    const l = link(groups[i], groups[j], w, h); if (l) links.push({ i, j, both, ...l });
  }
  const S = new Array(n).fill(null); S[0] = ONE();
  for (let more = true; more;) { // grow from the first group, always along the link that fits best
    more = false; let best = null;
    for (const l of links) if (!S[l.i] !== !S[l.j] && (!best || l.err / l.both < best.err / best.both)) best = l;
    if (best) { more = true; if (S[best.i]) S[best.j] = then(S[best.i], best.S); else S[best.i] = then(S[best.j], back(best.S)); }
  }
  const use = links.filter((l) => S[l.i] && S[l.j] && l.err < 0.12), col = new Int32Array(n).fill(-1); let m = 0;
  for (let i = 1; i < n; i++) if (S[i]) col[i] = m++;
  const miss = (l, A, B) => { const Z = then(back(l.S), then(back(A), B)), r = turnOf(Z.R), k = 1 / l.deep * l.S.s; return [r[0], r[1], r[2], Math.log(Z.s), Z.t[0] * k, Z.t[1] * k, Z.t[2] * k]; };
  const move = (A, d, o, deep) => ({ s: A.s * Math.exp(d[o + 3]), R: mul(A.R, turnBy([d[o], d[o + 1], d[o + 2]])), t: A.t.map((v, i) => v + d[o + 4 + i] * deep) });
  let size = 1;
  if (m && use.length >= m) for (let round = 0; round < 12; round++) {
    const N = m * 7, H = new Float64Array(N * N), b = new Float64Array(N); let big = 0;
    for (const l of use) {
      const r = miss(l, S[l.i], S[l.j]), off = Math.hypot(...r), sig = 0.01 + l.err, wt = l.both / (sig * sig) / (1 + (off / (6 * sig)) ** 2), J = [];
      for (const v of [l.i, l.j]) for (let k = 0; k < 7; k++) { // how each number of each end changes the miss
        const d = new Float64Array(7); d[k] = 1e-5; const e = v === l.i ? miss(l, move(S[l.i], d, 0, size), S[l.j]) : miss(l, S[l.i], move(S[l.j], d, 0, size));
        J.push({ c: col[v] < 0 ? -1 : col[v] * 7 + k, d: e.map((x, q) => (x - r[q]) / 1e-5) });
      }
      for (const p of J) if (p.c >= 0) { for (let q = 0; q < 7; q++) b[p.c] -= wt * p.d[q] * r[q]; for (const o of J) if (o.c >= 0) { let s = 0; for (let q = 0; q < 7; q++) s += p.d[q] * o.d[q]; H[p.c * N + o.c] += wt * s; } }
    }
    for (let i = 0; i < N; i++) H[i * N + i] = H[i * N + i] * 1.0001 + 1e-9;
    solve(H, b, N);
    for (let i = 1; i < n; i++) if (col[i] >= 0) { S[i] = move(S[i], b, col[i] * 7, size); for (let k = 0; k < 7; k++) big = Math.max(big, Math.abs(b[col[i] * 7 + k])); }
    if (big < 1e-5) break;
  }
  // each picture is taken from the group where it sits nearest the middle: that is where it had most company
  const views = new Map();
  groups.forEach((g, i) => { if (!S[i]) return; g.frames.forEach((f, k) => {
    const mid = g.loop ? -5 : -Math.abs(k - (g.frames.length - 1) / 2), old = views.get(f); if (old && old.mid >= mid) return;
    const c = camOf(g, k), o = k * w * h;
    views.set(f, { frame: f, mid, group: i, R: mul(S[i].R, c.R), c: on(S[i], c.c), fx: c.fx, fy: c.fy, cx: c.cx, cy: c.cy, s: S[i].s, floor: g.floor, depth: g.depth.subarray(o, o + w * h), conf: g.conf.subarray(o, o + w * h) });
  }); });
  return { S, links, w, h, views: [...views.values()].sort((a, b) => a.frame - b.frame), lost: S.filter((s) => !s).length, rough: median(links.filter((l) => !groups[l.i].loop && !groups[l.j].loop).map((l) => l.err)), worst: Math.max(0, ...links.filter((l) => !groups[l.i].loop && !groups[l.j].loop && l.j === l.i + 1).map((l) => l.err)) }; // how well neighbours agree: under 0.04 is good, over 0.06 the place comes out bent
}

// Where on picture v does point p land? [x, y, distance ahead], or null when it is behind the camera or outside.
export function see(v, p, w, h) {
  const d = [p[0] - v.c[0], p[1] - v.c[1], p[2] - v.c[2]], R = v.R, z = R[2] * d[0] + R[5] * d[1] + R[8] * d[2]; if (z <= 1e-6) return null;
  const x = (v.fx * (R[0] * d[0] + R[3] * d[1] + R[6] * d[2])) / z + v.cx, y = (v.fy * (R[1] * d[0] + R[4] * d[1] + R[7] * d[2])) / z + v.cy;
  return x < 0 || y < 0 || x > w - 1 || y > h - 1 ? null : [x, y, z];
}

// Pictures taken far apart in time that look at the same place: pairs worth showing the network together.
export function findLoops(map, { far = 10, most = 8, half = 4 } = {}) {
  const { views: V, w, h } = map, pts = V.map((v) => { const o = []; for (let y = h >> 3; y < h; y += h >> 2) for (let x = w >> 4; x < w; x += w >> 3) { const i = y * w + x; if (v.conf[i] >= v.floor) o.push(lift(v, x, y, v.depth[i] * v.s)); } return o; });
  const share = (a, b) => { let k = 0; for (const p of pts[a]) if (see(V[b], p, w, h)) k++; return k / Math.max(1, pts[a].length); };
  const found = [];
  for (let a = 0; a < V.length; a++) for (let b = a + far; b < V.length; b++) {
    const face = V[a].R[2] * V[b].R[2] + V[a].R[5] * V[b].R[5] + V[a].R[8] * V[b].R[8]; if (face < 0.6) continue;
    const s = Math.min(share(a, b), share(b, a)); if (s > 0.45) found.push({ a, b, s: s + 0.2 * face });
  }
  found.sort((p, q) => q.s - p.s);
  const out = [];
  for (const f of found) { if (out.length >= most) break; if (out.every((o) => Math.abs(o.a - f.a) + Math.abs(o.b - f.b) > 8)) out.push(f); }
  const near = (c) => { const s = clamp(c - (half >> 1), 0, V.length - half); return Array.from({ length: half }, (_, i) => V[s + i].frame); };
  return out.map((o) => [...near(o.a), ...near(o.b)]);
}

// ---- standing it up
// Stand the place on its floor and square it up with its walls. Returns the same views in metres, y up, x east, z south,
// the floor at y = 0 and the middle of the camera's walk at the middle of the set. `eye` is how high the camera was held.
export function upright(map, { eye = 1.5 } = {}) {
  const { views: V, w, h } = map;
  // film cameras are held level more often than not: "up" is square to all their sideways axes, leaning to the way they stand
  const M = new Float64Array(9), lean = [0, 0, 0];
  for (const v of V) { const x = [v.R[0], v.R[3], v.R[6]], y = [v.R[1], v.R[4], v.R[7]]; for (let i = 0; i < 3; i++) { lean[i] -= y[i]; for (let j = 0; j < 3; j++) M[i * 3 + j] += x[i] * x[j]; } }
  const n0 = V.length, A = Array.from(M, (v, i) => v / n0 + (i % 4 === 0 ? 0.02 : 0)); let up = unit(lean);
  const det = A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
  const inv = [A[4] * A[8] - A[5] * A[7], A[2] * A[7] - A[1] * A[8], A[1] * A[5] - A[2] * A[4], A[5] * A[6] - A[3] * A[8], A[0] * A[8] - A[2] * A[6], A[2] * A[3] - A[0] * A[5], A[3] * A[7] - A[4] * A[6], A[1] * A[6] - A[0] * A[7], A[0] * A[4] - A[1] * A[3]].map((v) => v / det);
  for (let i = 0; i < 20; i++) { const q = unit(spin(inv, up)); up = dot(q, up) < 0 ? q.map((v) => -v) : q; }
  if (dot(up, unit(lean)) < 0.5) up = unit(lean);
  // which way every bit of surface faces
  const P = [], N = [], A2 = [], step = 6; // A2: how much surface each bit stands for; far things are small in the picture
  for (const v of V) for (let y = step; y < h - step; y += step) for (let x = step; x < w - step; x += step) {
    const i = y * w + x, d = v.depth[i]; if (v.conf[i] < v.floor) continue;
    const dx = v.depth[i + 3], dy = v.depth[i + 3 * w];
    if (Math.abs(d / dx + d / v.depth[i - 3] - 2) > 0.02 || Math.abs(d / dy + d / v.depth[i - 3 * w] - 2) > 0.02) continue; // one over the distance changes evenly across anything flat, however slanted
    const p = lift(v, x, y, d * v.s), a = lift(v, x + 3, y, dx * v.s), b = lift(v, x, y + 3, dy * v.s);
    let n = unit(cross([a[0] - p[0], a[1] - p[1], a[2] - p[2]], [b[0] - p[0], b[1] - p[1], b[2] - p[2]])); if (dot(n, [v.c[0] - p[0], v.c[1] - p[1], v.c[2] - p[2]]) < 0) n = n.map((q) => -q);
    P.push(p); N.push(n); A2.push((d * v.s) ** 2 / Math.max(0.15, Math.abs(dot(n, unit([v.c[0] - p[0], v.c[1] - p[1], v.c[2] - p[2]])))));
  }
  let flat = 0;
  for (const lim of [0.9, 0.95, 0.975, 0.985, 0.985]) { const s = [0, 0, 0]; let k = 0; for (const n of N) { const c = dot(n, up); if (Math.abs(c) > lim) { k++; for (let i = 0; i < 3; i++) s[i] += Math.sign(c) * n[i]; } } if (k > N.length * 0.02) { up = unit(s); flat = k / N.length; } }
  // the floor: the lowest broad level that faces up, below the camera
  const H = V.map((v) => dot(v.c, up)), camH = median(H), lev = [], area = []; for (let i = 0; i < P.length; i++) if (dot(N[i], up) > 0.9) { const y = dot(P[i], up); if (y < camH) { lev.push(y); area.push(A2[i]); } }
  let floor = null; const reach = median(V.flatMap((v) => { const o = []; for (let i = 41; i < v.depth.length; i += 997) o.push(v.depth[i] * v.s); return o; }));
  if (lev.length > 60) {
    const lo = at(lev, 0.01), bin = reach / 40, cnt = new Map(); lev.forEach((y, i) => { const b = Math.floor((y - lo) / bin); cnt.set(b, (cnt.get(b) || 0) + area[i]); });
    const two = (b) => (cnt.get(b) || 0) + (cnt.get(b + 1) || 0) + (cnt.get(b - 1) || 0), top = Math.max(...[...cnt.keys()].map(two)), low = [...cnt.keys()].sort((a, b) => a - b).find((b) => two(b) > 0.2 * top && two(b) >= two(b + 1) * 0.9);
    if (low != null) floor = median(lev.filter((y) => Math.abs(y - lo - (low + 0.5) * bin) < 1.5 * bin));
  }
  const sureFloor = floor != null && camH - floor > 0.1 * reach; if (!sureFloor) floor = Math.min(at(P.map((p) => dot(p, up)), 0.02), camH - 0.4 * reach);
  // the walls: the heading, out of every quarter turn, that most of them share
  let e1 = unit(cross(up, Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1])), e2 = cross(e1, up), cs = 0, sn = 0;
  for (const n of N) { if (Math.abs(dot(n, up)) > 0.25) continue; const a = 4 * Math.atan2(dot(n, e2), dot(n, e1)); cs += Math.cos(a); sn += Math.sin(a); }
  const turn = Math.atan2(sn, cs) / 4, x = e1.map((v, i) => v * Math.cos(turn) + e2[i] * Math.sin(turn)), z = cross(x, up), R = [...x, ...up, ...z];
  const s = eye / (camH - floor), mid = [median(V.map((v) => dot(v.c, x))), floor, median(V.map((v) => dot(v.c, z)))], G = { s, R, t: mid.map((v) => -v * s) };
  return { ...map, sureFloor, flat, eye, reach: reach * s, G, views: V.map((v) => ({ ...v, R: mul(R, v.R), c: on(G, v.c), s: v.s * s })) };
}
// The same place, bigger or smaller.
export const resize = (map, k) => ({ ...map, eye: map.eye * k, reach: map.reach * k, views: map.views.map((v) => ({ ...v, c: v.c.map((x) => x * k), s: v.s * k })) });

// ---- fuse: a box of little cubes. Each picture says, for every cube it sees, how far in front of or behind a surface
// that cube is. The average of all of them crosses zero at the surface, and one bad picture is outvoted by the rest.
export function boxOf(map, far = 1) {
  const X = [[], [], []]; for (const v of map.views) for (let i = 77; i < v.depth.length; i += 211) { if (v.conf[i] < v.floor) continue; const d = v.depth[i] * v.s; if (d > far * 3.5 * map.reach) continue; const p = lift(v, i % map.w, Math.floor(i / map.w), d); for (let k = 0; k < 3; k++) X[k].push(p[k]); }
  const c = map.views.map((v) => v.c), lo = X.map((a, k) => Math.min(at(a, 0.004), ...c.map((q) => q[k]))), hi = X.map((a, k) => Math.max(at(a, 0.996), ...c.map((q) => q[k])));
  const pad = 0.06 * Math.max(hi[0] - lo[0], hi[2] - lo[2]); lo[1] = Math.max(lo[1], -0.12 * (hi[1] - lo[1]));
  return { lo: lo.map((v) => v - pad), hi: hi.map((v) => v + pad) };
}
export async function fuse(map, { cubes = 5e6, tick = null } = {}) {
  const { w, h, views: V } = map, { lo, hi } = boxOf(map), size = hi.map((v, i) => v - lo[i]);
  const cell = Math.max(Math.cbrt((size[0] * size[1] * size[2]) / cubes), Math.max(...size) / 420), nx = Math.ceil(size[0] / cell) + 1, ny = Math.ceil(size[1] / cell) + 1, nz = Math.ceil(size[2] / cell) + 1;
  const D = new Float32Array(nx * ny * nz), W = new Float32Array(nx * ny * nz), seen = new Uint8Array(nx * ny * nz);
  for (let q = 0; q < V.length; q++) {
    const v = V[q], R = v.R, dx = R[2] * cell, ax = v.fx * R[0] * cell, bx = v.fy * R[1] * cell, sure = Math.max(1e-6, at(v.conf.filter((_, i) => i % 53 === 0), 0.8) - 1);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
      const px = lo[0] - v.c[0], py = lo[1] + j * cell - v.c[1], pz = lo[2] + k * cell - v.c[2];
      let z = R[2] * px + R[5] * py + R[8] * pz, a = v.fx * (R[0] * px + R[3] * py + R[6] * pz), b = v.fy * (R[1] * px + R[4] * py + R[7] * pz), o = (k * ny + j) * nx;
      for (let i = 0; i < nx; i++, o++, z += dx, a += ax, b += bx) {
        if (z < 0.02) continue;
        const x = a / z + v.cx, y = b / z + v.cy; if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) continue;
        const c = Math.round(y) * w + Math.round(x), d = v.depth[c] * v.s, band = Math.max(3 * cell, 0.035 * d), s = d - z;
        if (s < -band) continue;
        const cf = v.conf[c]; if (cf < 1 + (v.floor - 1) * 0.5) continue;
        if (s > band) { seen[o] = 1; const wt = 0.25 * clamp((cf - 1) / sure, 0.05, 1); D[o] = (D[o] * W[o] + wt) / (W[o] + wt); W[o] += wt; continue; }
        const wt = clamp((cf - 1) / sure, 0.05, 1) / (0.3 + (d / map.reach) ** 2); D[o] = (D[o] * W[o] + (s / band) * wt) / (W[o] + wt); W[o] += wt; if (s > 0) seen[o] = 1;
      }
    }
    if (tick) await tick((q + 1) / V.length);
  }
  return { D, W, seen, nx, ny, nz, cell, lo };
}

// The surface between solid and air: a corner in every cube the surface passes through, placed by averaging where it
// crosses the cube's edges, and a pair of triangles across every edge it crosses ("surface nets").
export function surface(vol, { least = 0.35 } = {}) {
  const { D, W, nx, ny, nz, cell, lo } = vol, sx = 1, sy = nx, sz = nx * ny, id = new Int32Array(D.length).fill(-1), pos = [], tri = [];
  const O = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = (k * ny + j) * nx + i; let m = 0, bad = false;
    for (let c = 0; c < 8; c++) { if (W[o + O[c]] < least) { bad = true; break; } if (D[o + O[c]] < 0) m |= 1 << c; }
    if (bad || !m || m === 255) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) { if (!(m >> a & 1) === !(m >> b & 1)) continue; const p = D[o + O[a]], q = D[o + O[b]], t = p / (p - q); x += (a & 1) + t * ((b & 1) - (a & 1)); y += (a >> 1 & 1) + t * ((b >> 1 & 1) - (a >> 1 & 1)); z += (a >> 2) + t * ((b >> 2) - (a >> 2)); n++; }
    id[o] = pos.length / 3; pos.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell);
  }
  const quad = (a, b, c, d, turn) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (turn) tri.push(a, c, b, a, d, c); else tri.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = (k * ny + j) * nx + i; if (id[o] < 0) continue; const s = D[o] < 0;
    if (s !== D[o + sx] < 0) quad(id[o - sy - sz], id[o - sz], id[o], id[o - sy], !s);
    if (s !== D[o + sy] < 0) quad(id[o - sx - sz], id[o - sx], id[o], id[o - sz], !s);
    if (s !== D[o + sz] < 0) quad(id[o - sx - sy], id[o - sy], id[o], id[o - sx], !s);
  }
  return tidy({ pos: Float32Array.from(pos), tri: Uint32Array.from(tri) }, 0.004);
}
function tidy(m, small) { // drop crumbs: pieces holding less than a small share of the triangles
  const n = m.pos.length / 3, up = new Int32Array(n).map((_, i) => i), top = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let i = 0; i < m.tri.length; i += 3) { const a = top(m.tri[i]); up[top(m.tri[i + 1])] = a; up[top(m.tri[i + 2])] = a; }
  const cnt = new Map(); for (let i = 0; i < m.tri.length; i += 3) { const a = top(m.tri[i]); cnt.set(a, (cnt.get(a) || 0) + 1); }
  const lim = (small * m.tri.length) / 3, tri = [], ren = new Int32Array(n).fill(-1), pos = [];
  for (let i = 0; i < m.tri.length; i += 3) { if (cnt.get(top(m.tri[i])) < lim) continue; for (let k = 0; k < 3; k++) { const a = m.tri[i + k]; if (ren[a] < 0) { ren[a] = pos.length / 3; pos.push(m.pos[a * 3], m.pos[a * 3 + 1], m.pos[a * 3 + 2]); } tri.push(ren[a]); } }
  return { pos: Float32Array.from(pos), tri: Uint32Array.from(tri) };
}

// ---- paint: which picture shows each triangle best (near, face on, sharp, nothing in the way), then neighbours are
// talked into using the same picture, so the seams are few.
export function paint(mesh, map, most = 48) {
  const { w, h } = map, all = map.views, skip = Math.max(1, Math.ceil(all.length / most)), V = all.filter((_, i) => i % skip === 0), { pos, tri } = mesh, T = tri.length / 3, K = V.length;
  const score = new Float32Array(T * 6).fill(-1), who = new Int16Array(T * 6).fill(-1);
  for (let t = 0; t < T; t++) {
    const a = tri[t * 3] * 3, b = tri[t * 3 + 1] * 3, c = tri[t * 3 + 2] * 3, m = [0, 1, 2].map((k) => (pos[a + k] + pos[b + k] + pos[c + k]) / 3);
    const n = unit(cross([pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]]));
    for (let k = 0; k < K; k++) {
      const v = V[k], q = see(v, m, w, h); if (!q) continue;
      const to = [v.c[0] - m[0], v.c[1] - m[1], v.c[2] - m[2]], face = dot(n, to) / (Math.hypot(...to) || 1); if (face < 0.12) continue;
      const i = Math.round(q[1]) * w + Math.round(q[0]), d = v.depth[i] * v.s; if (Math.abs(d - q[2]) > 0.08 * q[2]) continue;
      const edge = Math.min(q[0], w - q[0], q[1], h - q[1]) / w, s = (face * Math.min(1, edge * 12 + 0.1) * (v.sharp || 1)) / (0.4 * map.reach + q[2]);
      let j = 5; if (s <= score[t * 6 + 5]) continue;
      while (j > 0 && score[t * 6 + j - 1] < s) { score[t * 6 + j] = score[t * 6 + j - 1]; who[t * 6 + j] = who[t * 6 + j - 1]; j--; } score[t * 6 + j] = s; who[t * 6 + j] = k;
    }
  }
  const pick = new Int16Array(T); for (let t = 0; t < T; t++) pick[t] = who[t * 6];
  const edge = new Map(), next = new Int32Array(T * 3).fill(-1), n = pos.length / 3;
  for (let t = 0; t < T; t++) for (let e = 0; e < 3; e++) { const a = tri[t * 3 + e], b = tri[t * 3 + (e + 1) % 3], key = Math.min(a, b) * n + Math.max(a, b), o = edge.get(key); if (o == null) edge.set(key, t * 3 + e); else { next[t * 3 + e] = Math.floor(o / 3); next[o] = t; } }
  for (let round = 0; round < 12; round++) for (let t = 0; t < T; t++) {
    if (pick[t] < 0) continue; let best = -1, bs = -1;
    for (let j = 0; j < 6; j++) { const k = who[t * 6 + j]; if (k < 0) break; let s = score[t * 6 + j] / score[t * 6]; for (let e = 0; e < 3; e++) { const o = next[t * 3 + e]; if (o >= 0 && pick[o] === k) s += 0.45; } if (s > bs) { bs = s; best = k; } }
    pick[t] = best;
  }
  return { pick, V };
}

// Shape the painted surface for writing out. Corners are doubled where two pictures meet; `cols` and `rows` say how the
// pictures lie on the one big picture sheet. Triangles no picture saw properly get plain colours, borrowed from the ones beside
// them. `rgb(k, x, y)` gives the colour (0..255 each) of picture k of `V`. The result is centred and stands on y = 0.
export function dress(mesh, painted, map, rgb) {
  const { pos, tri } = mesh, { pick, V } = painted, { w, h } = map, T = tri.length / 3, n = pos.length / 3, cols = Math.ceil(Math.sqrt((V.length * h) / w)), rows = Math.ceil(V.length / cols);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], q = pos.slice();
  for (let i = 0; i < n; i++) { const y = q[i * 3 + 1]; q[i * 3 + 1] = y < 0.08 ? 0.02 : y; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[i * 3 + k]); hi[k] = Math.max(hi[k], q[i * 3 + k]); } }
  const mid = [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2]; for (let i = 0; i < n; i++) { q[i * 3] -= mid[0]; q[i * 3 + 2] -= mid[2]; }
  const nor = new Float32Array(n * 3);
  for (let t = 0; t < T; t++) { const [a, b, c] = [tri[t * 3] * 3, tri[t * 3 + 1] * 3, tri[t * 3 + 2] * 3], v = cross([q[b] - q[a], q[b + 1] - q[a + 1], q[b + 2] - q[a + 2]], [q[c] - q[a], q[c + 1] - q[a + 1], q[c + 2] - q[a + 2]]); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) nor[i + k] += v[k]; }
  for (let i = 0; i < n; i++) { const u = unit([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]]); nor.set(u, i * 3); }
  const P = { pos: [], nor: [], uv: [], idx: [] }, B = { pos: [], nor: [], col: [], idx: [] }, map1 = new Map(), map2 = new Map(), sum = new Float32Array(n * 3), cnt = new Uint16Array(n), bare = [];
  for (let t = 0; t < T; t++) {
    let k = pick[t]; const at3 = [], v = V[k];
    if (k >= 0) for (let e = 0; e < 3; e++) { const i = tri[t * 3 + e], s = see(v, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], w, h); if (!s) { k = -1; break; } at3.push(s); }
    if (k < 0) { bare.push(t); continue; }
    for (let e = 0; e < 3; e++) {
      const i = tri[t * 3 + e], key = i * 64 + k; let o = map1.get(key);
      if (o == null) { o = P.pos.length / 3; map1.set(key, o); P.pos.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); P.nor.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); P.uv.push(((k % cols) + (at3[e][0] + 0.5) / w) / cols, (Math.floor(k / cols) + (at3[e][1] + 0.5) / h) / rows); const c = rgb(k, at3[e][0], at3[e][1]); for (let j = 0; j < 3; j++) sum[i * 3 + j] += c[j]; cnt[i]++; }
      P.idx.push(o);
    }
  }
  const col = new Float32Array(n * 3).fill(-1); for (let i = 0; i < n; i++) if (cnt[i]) for (let j = 0; j < 3; j++) col[i * 3 + j] = sum[i * 3 + j] / cnt[i];
  for (let round = 0, left = true; round < 60 && left; round++) { left = false; for (const t of bare) { const c = [0, 0, 0]; let k = 0; for (let e = 0; e < 3; e++) { const i = tri[t * 3 + e]; if (col[i * 3] >= 0) { k++; for (let j = 0; j < 3; j++) c[j] += col[i * 3 + j]; } } if (!k) { left = true; continue; } for (let e = 0; e < 3; e++) { const i = tri[t * 3 + e]; if (col[i * 3] < 0) for (let j = 0; j < 3; j++) col[i * 3 + j] = c[j] / k; } } }
  const lin = (v) => { v = clamp(v < 0 ? 128 : v, 0, 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  for (const t of bare) for (let e = 0; e < 3; e++) { const i = tri[t * 3 + e]; let o = map2.get(i); if (o == null) { o = B.pos.length / 3; map2.set(i, o); B.pos.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); B.nor.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); B.col.push(lin(col[i * 3]), lin(col[i * 3 + 1]), lin(col[i * 3 + 2])); } B.idx.push(o); }
  return { parts: [P, B].filter((p) => p.idx.length), cols, rows, mid, size: [hi[0] - lo[0], hi[1], hi[2] - lo[2]], plain: { pos: q, tri }, triangles: T };
}

// The place seen straight from above, with the pictures on it: { w, h, px (RGBA; see-through where nothing was seen) }, `fine` dots a metre.
// Only what faces up and is lower than `top`, so a ceiling does not hide the room. `sheet` = the picture sheet { px, w, h }.
export function fromAbove(parts, sheet, size, { fine = 100, top = 1.9 } = {}) {
  const W = Math.max(1, Math.ceil(size[0] * fine)), H = Math.max(1, Math.ceil(size[2] * fine)), px = new Uint8ClampedArray(W * H * 4), high = new Float32Array(W * H).fill(-1e9), X = [0, 0, 0], Y = [0, 0, 0], Z = [0, 0, 0];
  const srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  for (const { pos, uv, col, idx } of parts) for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) { const i = idx[t + e] * 3; X[e] = (pos[i] + size[0] / 2) * fine; Y[e] = pos[i + 1]; Z[e] = (pos[i + 2] + size[2] / 2) * fine; }
    if (Math.max(Y[0], Y[1], Y[2]) > top) continue; const area = (Z[1] - Z[0]) * (X[2] - X[0]) - (X[1] - X[0]) * (Z[2] - Z[0]); if (area < 1e-6) continue; // faces down, or stands upright
    const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(W - 1, Math.ceil(Math.max(...X))), z0 = Math.max(0, Math.floor(Math.min(...Z))), z1 = Math.min(H - 1, Math.ceil(Math.max(...Z)));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cz = z + 0.5, a = ((Z[1] - cz) * (X[2] - cx) - (X[1] - cx) * (Z[2] - cz)) / area, b = ((Z[2] - cz) * (X[0] - cx) - (X[2] - cx) * (Z[0] - cz)) / area, c = 1 - a - b; if (a < -0.01 || b < -0.01 || c < -0.01) continue;
      const y = a * Y[0] + b * Y[1] + c * Y[2], o = z * W + x; if (y <= high[o]) continue; high[o] = y;
      for (let k = 0; k < 3; k++) if (col) px[o * 4 + k] = srgb(a * col[idx[t] * 3 + k] + b * col[idx[t + 1] * 3 + k] + c * col[idx[t + 2] * 3 + k]); else { const u = a * uv[idx[t] * 2] + b * uv[idx[t + 1] * 2] + c * uv[idx[t + 2] * 2], v = a * uv[idx[t] * 2 + 1] + b * uv[idx[t + 1] * 2 + 1] + c * uv[idx[t + 2] * 2 + 1]; px[o * 4 + k] = sheet.px[(Math.min(sheet.h - 1, Math.floor(v * sheet.h)) * sheet.w + Math.min(sheet.w - 1, Math.floor(u * sheet.w))) * 4 + k]; }
      px[o * 4 + 3] = 255;
    }
  }
  return { w: W, h: H, px };
}

// An ordinary .glb (glTF 2.0) holding the parts from dress() and the picture sheet as a JPEG. "Unlit": the light in the room
// is already in the pictures.
export function toGLB(parts, jpeg) {
  const views = [], acc = [], bits = []; let len = 0;
  const add = (data, target) => { const b = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (b.length % 4)) % 4; views.push({ buffer: 0, byteOffset: len, byteLength: b.length, ...(target ? { target } : {}) }); bits.push(b, new Uint8Array(pad)); len += b.length + pad; return views.length - 1; };
  const f32 = (a, k, box) => { const o = { bufferView: add(Float32Array.from(a), 34962), componentType: 5126, count: a.length / k, type: k === 2 ? 'VEC2' : 'VEC3' }; if (box) { o.min = [1e9, 1e9, 1e9]; o.max = [-1e9, -1e9, -1e9]; const f = Float32Array.from(a); for (let i = 0; i < f.length; i++) { o.min[i % 3] = Math.min(o.min[i % 3], f[i]); o.max[i % 3] = Math.max(o.max[i % 3], f[i]); } } acc.push(o); return acc.length - 1; };
  const prim = parts.map((p) => { const attributes = { POSITION: f32(p.pos, 3, true), NORMAL: f32(p.nor, 3) }; if (p.uv) attributes.TEXCOORD_0 = f32(p.uv, 2); else attributes.COLOR_0 = f32(p.col, 3); acc.push({ bufferView: add(Uint32Array.from(p.idx), 34963), componentType: 5125, count: p.idx.length, type: 'SCALAR' }); return { attributes, indices: acc.length - 1, material: p.uv ? 0 : 1 }; });
  const img = add(jpeg), flat = { metallicFactor: 0, roughnessFactor: 1 }, ext = { extensions: { KHR_materials_unlit: {} } };
  const json = { asset: { version: '2.0', generator: 'Swoopera space map' }, extensionsUsed: ['KHR_materials_unlit'], scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'space' }], meshes: [{ primitives: prim }],
    materials: [{ name: 'pictures', pbrMetallicRoughness: { ...flat, baseColorTexture: { index: 0 } }, ...ext }, { name: 'plain', pbrMetallicRoughness: flat, ...ext }], textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], images: [{ bufferView: img, mimeType: 'image/jpeg' }], buffers: [{ byteLength: len }], bufferViews: views, accessors: acc };
  let js = new TextEncoder().encode(JSON.stringify(json)); const jp = (4 - (js.length % 4)) % 4, out = new Uint8Array(28 + js.length + jp + len), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true); dv.setUint32(12, js.length + jp, true); dv.setUint32(16, 0x4e4f534a, true);
  out.fill(32, 20 + js.length, 20 + js.length + jp); out.set(js, 20); let o = 20 + js.length + jp; dv.setUint32(o, len, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const b of bits) { out.set(b, o); o += b.length; }
  return out;
}

// ---- the solid map: the place as a box of cells about 20 cm across. Each is solid, or air the camera saw through, or neither: nobody
// knows. The flight check reads it, so a drone may fly inside a room, and is told when it leaves the part that was filmed.
const text = (b) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const pack = (bits) => { const b = new Uint8Array(Math.ceil(bits.length / 8)); for (let i = 0; i < bits.length; i++) if (bits[i]) b[i >> 3] |= 1 << (i & 7); return text(b); };
const open = (text) => { const s = atob(text), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; };
export function solidMap(plain, vol, mid, size) {
  let cell = 0.2; while (((size[0] / cell) * (size[1] / cell) * (size[2] / cell)) > 160000) cell *= 1.15;
  const nx = Math.ceil(size[0] / cell) + 1, ny = Math.ceil(size[1] / cell) + 1, nz = Math.ceil(size[2] / cell) + 1, solid = new Uint8Array(nx * ny * nz), seen = new Uint8Array(nx * ny * nz), ox = -size[0] / 2, oz = -size[2] / 2;
  const id = (x, y, z) => { const i = Math.floor((x - ox) / cell), j = Math.floor(y / cell), k = Math.floor((z - oz) / cell); return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i; };
  const { pos, tri } = plain;
  for (let t = 0; t < tri.length; t += 3) for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3]]) { const g = (k) => pos[tri[t] * 3 + k] * a + pos[tri[t + 1] * 3 + k] * b + pos[tri[t + 2] * 3 + k] * c, y = g(1), o = id(g(0), y, g(2)); if (o >= 0 && y > 0.1) solid[o] = 1; }
  const cnt = new Uint16Array(seen.length);
  for (let k = 0; k < vol.nz; k++) for (let j = 0; j < vol.ny; j++) for (let i = 0; i < vol.nx; i++) if (vol.seen[(k * vol.ny + j) * vol.nx + i]) { const o = id(vol.lo[0] + i * vol.cell - mid[0], vol.lo[1] + j * vol.cell, vol.lo[2] + k * vol.cell - mid[2]); if (o >= 0) cnt[o]++; }
  const full = Math.max(1, (cell / vol.cell) ** 3 * 0.3); for (let i = 0; i < seen.length; i++) if (cnt[i] >= full) seen[i] = 1;
  return { cell: +cell.toFixed(4), nx, ny, nz, ox: +ox.toFixed(3), oz: +oz.toFixed(3), solid: pack(solid), seen: pack(seen) };
}
const opened = new WeakMap(), bitsOf = (m) => { let o = opened.get(m); if (!o) opened.set(m, (o = { solid: open(m.solid), seen: open(m.seen) })); return o; };
// Is anything solid within `margin` of (x, y, z)? In the place's own metres.
// `open`: boxes [x0, y0, z0, x1, y1, z1] that someone says are free, whatever the video showed
export function solidNear(m, x, y, z, margin = 0, open = null) {
  const { solid } = bitsOf(m), c = m.cell, i0 = Math.max(0, Math.floor((x - margin - m.ox) / c)), i1 = Math.min(m.nx - 1, Math.floor((x + margin - m.ox) / c)), j0 = Math.max(0, Math.floor((y - margin) / c)), j1 = Math.min(m.ny - 1, Math.floor((y + margin) / c)), k0 = Math.max(0, Math.floor((z - margin - m.oz) / c)), k1 = Math.min(m.nz - 1, Math.floor((z + margin - m.oz) / c));
  const gap = (v, o, i) => Math.max(0, o + i * c - v, v - (o + (i + 1) * c));
  for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = (k * m.ny + j) * m.nx + i; if ((solid[o >> 3] >> (o & 7)) & 1 && Math.hypot(gap(x, m.ox, i), gap(y, 0, j), gap(z, m.oz, k)) <= margin && !(open && open.some((b) => { const X = m.ox + (i + 0.5) * c, Y = (j + 0.5) * c, Z = m.oz + (k + 0.5) * c; return X >= b[0] && X <= b[3] && Y >= b[1] && Y <= b[4] && Z >= b[2] && Z <= b[5]; }))) return true; }
  return false;
}
// Was the air at (x, y, z) seen by the camera? null: outside the box altogether.
export function wasSeen(m, x, y, z) {
  const i = Math.floor((x - m.ox) / m.cell), j = Math.floor(y / m.cell), k = Math.floor((z - m.oz) / m.cell); if (i < 0 || j < 0 || k < 0 || i >= m.nx || j >= m.ny || k >= m.nz) return null;
  const o = (k * m.ny + j) * m.nx + i, b = bitsOf(m); return !!((b.seen[o >> 3] >> (o & 7)) & 1 || (b.solid[o >> 3] >> (o & 7)) & 1);
}
// Whoever held the camera walked here, so the air along the walk is free from the ground up, even where the camera never looked.
export function walkedThrough(m, path, reach = 0.25) {
  const seen = open(m.seen).slice(), { solid } = bitsOf(m), n = Math.ceil(reach / m.cell);
  const mark = (p) => { const i = Math.floor((p[0] - m.ox) / m.cell), k = Math.floor((p[2] - m.oz) / m.cell), top = Math.floor((p[1] + reach) / m.cell); for (let c = k - n; c <= k + n; c++) for (let a = i - n; a <= i + n; a++) { if (a < 0 || c < 0 || a >= m.nx || c >= m.nz || Math.hypot(m.ox + (a + 0.5) * m.cell - p[0], m.oz + (c + 0.5) * m.cell - p[2]) > reach + m.cell / 2) continue; for (let j = 0; j <= top && j < m.ny; j++) { const o = (c * m.ny + j) * m.nx + a; if (!((solid[o >> 3] >> (o & 7)) & 1)) seen[o >> 3] |= 1 << (o & 7); } } };
  for (let q = 0; q < path.length; q++) { mark(path[q]); if (!q) continue; const a = path[q - 1], b = path[q], len = Math.hypot(b[0] - a[0], b[2] - a[2]), s = Math.ceil(len / m.cell); if (len < 1.5) for (let i = 1; i < s; i++) mark([0, 1, 2].map((v) => a[v] + ((b[v] - a[v]) * i) / s)); }
  return { ...m, seen: text(seen) };
}
// Is there a ceiling somewhere above this point?
export function roofOver(m, x, y, z) {
  const i = Math.floor((x - m.ox) / m.cell), k = Math.floor((z - m.oz) / m.cell); if (i < 0 || k < 0 || i >= m.nx || k >= m.nz) return false;
  const { solid } = bitsOf(m); for (let j = Math.max(0, Math.ceil(y / m.cell)); j < m.ny; j++) { const o = (k * m.ny + j) * m.nx + i; if ((solid[o >> 3] >> (o & 7)) & 1) return true; }
  return false;
}
// Somewhere to stand: open floor with room round it, as far as can be from the points in `away` ([[x, z]]). null if there is none.
export function clearSpot(m, away = [], room = 0.45) {
  const g = floorPlan(m), n = Math.ceil(room / m.cell); let best = null, far = -1;
  for (let k = n; k < m.nz - n; k++) for (let i = n; i < m.nx - n; i++) {
    let ok = true; for (let b = -n; b <= n && ok; b++) for (let a = -n; a <= n; a++) if (g[(k + b) * m.nx + i + a] !== 1) { ok = false; break; } if (!ok) continue;
    const x = m.ox + (i + 0.5) * m.cell, z = m.oz + (k + 0.5) * m.cell, d = away.length ? Math.min(...away.map((p) => Math.hypot(p[0] - x, p[1] - z))) : -Math.hypot(x, z) + 1e6; if (d > far) { far = d; best = { x, z }; }
  }
  return best;
}
// The map from above, one number per cell: 0 not seen, 1 floor you can walk on, 2 furniture (solid below head height), 3 wall (solid at
// low, middle and high).
export function floorPlan(m) {
  const { solid, seen } = bitsOf(m), out = new Uint8Array(m.nx * m.nz), get = (b, i, j, k) => { const o = (k * m.ny + j) * m.nx + i; return (b[o >> 3] >> (o & 7)) & 1; };
  for (let k = 0; k < m.nz; k++) for (let i = 0; i < m.nx; i++) {
    let low = 0, high = 0, air = 0; for (let j = 0; j < m.ny && j * m.cell < 2.1; j++) { const y = (j + 0.5) * m.cell; if (get(solid, i, j, k)) { if (y < 1.2) low++; else high++; } else if (get(seen, i, j, k)) air++; }
    const cells = 2.1 / m.cell; out[k * m.nx + i] = low + high > 0.45 * cells && high ? 3 : low ? 2 : air ? 1 : 0;
  }
  return out;
}

// The size that suits several measured distances best, and how far the worst of them is off then. `list` = [{ gap: as mapped, real: metres }].
// Long ones count for more, because a click is off by as much on a short one.
export function bestSize(list) {
  const ok = list.filter((q) => q.gap > 0.05 && q.real > 0); if (!ok.length) return null;
  const size = ok.reduce((n, q) => n + q.gap * q.real, 0) / ok.reduce((n, q) => n + q.gap * q.gap, 0);
  return { size, off: Math.max(...ok.map((q) => Math.abs((q.gap * size) / q.real - 1))), n: ok.length };
}

// Is this video any good for a map? `look` = moments of it, in order: { t, moved: share of the width the view slid since the one before,
// light: 0 to 255, crisp: how much fine detail there is for the contrast }. Returns plain sentences, each with where it is worst.
export const POOR = { fast: 2, dark: 34, soft: 0.023 }; // set between a video that maps well and copies of it that were darkened, blurred and speeded up three times
export function footage(look) {
  if (look.length < 4) return []; const out = [], T = look[look.length - 1].t + 1e-6, clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const runs = (bad) => { const list = []; let a = -1; look.forEach((q, i) => { if (bad(q, i)) { if (a < 0) a = i; } else if (a >= 0) { list.push([a, i - 1]); a = -1; } }); if (a >= 0) list.push([a, look.length - 1]); return list; };
  const say = (kind, text, bad, share) => { const n = look.filter(bad).length / look.length; if (n < share) return; const r = runs(bad).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0]; out.push({ kind, share: n, text: n > 0.8 ? text : `${text}, most of all from ${clock(look[r[0]].t)} to ${clock(Math.min(T, look[r[1]].t + 1))}` }); };
  const speed = look.map((q, i) => { let s = 0, d = 0; for (let j = Math.max(1, i - 2); j <= Math.min(look.length - 1, i + 2); j++) { s += look[j].moved; d += look[j].t - look[j - 1].t; } return d ? s / d : 0; }); // over about half a second either way
  say('fast', 'The camera moves or turns quickly', (q) => speed[look.indexOf(q)] > POOR.fast, 0.15);
  say('dark', 'The picture is very dark', (q) => q.light < POOR.dark, 0.25);
  say('soft', 'The picture is blurred', (q) => q.crisp < POOR.soft, 0.3);
  if (look.reduce((n, q) => n + q.moved, 0) < 0.4) out.push({ kind: 'still', share: 1, text: 'The camera hardly moves, so there is little to measure from' });
  return out;
}
// How sharp a grey picture is, whatever its light and contrast: fine differences against coarse ones.
export function crispness(g, n) { let fine = 0, wide = 0; for (let y = 4; y < n - 4; y++) for (let x = 4; x < n - 4; x++) { const k = y * n + x; fine += Math.abs(4 * g[k] - g[k - 1] - g[k + 1] - g[k - n] - g[k + n]); wide += Math.abs(g[k + 4] - g[k - 4]) + Math.abs(g[k + 4 * n] - g[k - 4 * n]); } return wide ? fine / wide / 4 : 0; }
