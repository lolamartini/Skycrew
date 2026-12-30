// Swoopera clip solver: works out how a camera moved from the pictures of a movie clip.
// Pure: no screen, no 3D library, no downloads. The app hands it grey pictures one at a time and gets back the
// camera's path, aim and lens, and the routes of any people it was asked to follow (see web/tests.html).
//
// How it works, in three steps:
//  1. `createTracker` finds a few hundred small details in the picture (corners of rocks, windows, branches)
//     and follows each one from frame to frame.
//  2. `solveClip` asks: where must those details be in space, and where must the camera have been, for them to
//     slide across the frame the way they did? It builds the answer up from two frames, adds the rest one at a
//     time, and keeps polishing all of it together ("bundle adjustment").
//  3. `placeClip` turns that answer, which has no metres and no "up" in it, into a flight in Swoopera's set.
//
// Camera convention inside this file: x right, y down, z forward; a point X in space is seen at
// f * (R X + t).xy / (R X + t).z from the middle of the picture, with the lens f in pixels.

// ---------------------------------------------------------------- small maths

const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul3 = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; };
const mulv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const tmulv = (A, v) => [A[0] * v[0] + A[3] * v[1] + A[6] * v[2], A[1] * v[0] + A[4] * v[1] + A[7] * v[2], A[2] * v[0] + A[5] * v[1] + A[8] * v[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const median = (a) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };
const quant = (a, q) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };
const r2 = (v) => Math.round(v * 100) / 100;

// A small turn (a vector whose direction is the axis and whose length is the angle) as a rotation matrix.
function expSO3(w) {
  const th = Math.hypot(w[0], w[1], w[2]);
  if (th < 1e-12) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1];
  const k = [w[0] / th, w[1] / th, w[2] / th], c = Math.cos(th), s = Math.sin(th), v = 1 - c;
  return [c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s,
    k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s,
    k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v];
}
// Keeps a rotation matrix a rotation after many small updates.
function tidyR(R) {
  const a = unit([R[0], R[1], R[2]]), b0 = [R[3], R[4], R[5]], d = dot(a, b0), b = unit([b0[0] - d * a[0], b0[1] - d * a[1], b0[2] - d * a[2]]), c = cross(a, b);
  return [...a, ...b, ...c];
}
// Solves A x = b for a symmetric positive matrix (n × n, stored row by row). Returns false if it cannot.
function cholSolve(A, b, n) {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] * A[j * n + k];
    if (!(d > 1e-14)) return false;
    d = Math.sqrt(d); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      const ri = i * n, rj = j * n;
      for (let k = 0; k < j; k++) s -= A[ri + k] * A[rj + k];
      A[ri + j] = s / d;
    }
  }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return true;
}
// The three axes of a symmetric 3 × 3 matrix, smallest first (Jacobi sweeps).
function eigSym3(M) {
  const a = [[M[0], M[1], M[2]], [M[1], M[4], M[5]], [M[2], M[5], M[8]]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      off += a[p][q] * a[p][q];
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
    }
    if (off < 1e-22) break;
  }
  return [0, 1, 2].map((i) => ({ val: a[i][i], vec: [v[0][i], v[1][i], v[2][i]] })).sort((p, q) => p.val - q.val);
}

// ---------------------------------------------------------------- step 1: following details across frames

function smooth(src, w, h) { // a light blur, so tracking is not thrown by grain
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const r = y * w; tmp[r] = src[r]; tmp[r + w - 1] = src[r + w - 1]; for (let x = 1; x < w - 1; x++) tmp[r + x] = (src[r + x - 1] + 2 * src[r + x] + src[r + x + 1]) * 0.25; }
  for (let x = 0; x < w; x++) { out[x] = tmp[x]; out[(h - 1) * w + x] = tmp[(h - 1) * w + x]; }
  for (let y = 1; y < h - 1; y++) { const r = y * w; for (let x = 0; x < w; x++) out[r + x] = (tmp[r - w + x] + 2 * tmp[r + x] + tmp[r + w + x]) * 0.25; }
  return out;
}
function halve(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 2 * y * w + 2 * x; out[y * W + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) * 0.25; }
  return out;
}
function level(img, w, h) { // a picture with its left-right and up-down slopes
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; gx[i] = (img[i + 1] - img[i - 1]) * 0.5; gy[i] = (img[i + w] - img[i - w]) * 0.5; }
  return { img, gx, gy, w, h };
}
function pyramid(gray, w, h, levels) {
  const out = [level(smooth(gray, w, h), w, h)];
  for (let l = 1; l < levels; l++) { const p = out[l - 1], W = p.w >> 1, H = p.h >> 1; out.push(level(halve(p.img, p.w, p.h), W, H)); }
  return out;
}
const bil = (a, w, h, x, y) => {
  if (x < 0) x = 0; else if (x > w - 1.001) x = w - 1.001;
  if (y < 0) y = 0; else if (y > h - 1.001) y = h - 1.001;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy;
};
// Follows one detail from picture A to picture B on one level of detail (Lucas-Kanade). `q` is the guess and
// is improved in place. Returns the average brightness difference that is left, or -1 if there is nothing to hold on to.
const T0 = new Float32Array(31 * 31), TX = new Float32Array(31 * 31), TY = new Float32Array(31 * 31);
function lk(A, B, px, py, q, half) {
  let gxx = 0, gxy = 0, gyy = 0, n = 0;
  for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) {
    const x = px + dx, y = py + dy, ix = bil(A.gx, A.w, A.h, x, y), iy = bil(A.gy, A.w, A.h, x, y);
    T0[n] = bil(A.img, A.w, A.h, x, y); TX[n] = ix; TY[n] = iy; n++;
    gxx += ix * ix; gxy += ix * iy; gyy += iy * iy;
  }
  const det = gxx * gyy - gxy * gxy;
  if (det < 1e-3 * n * n) return -1;
  let left = 0;
  for (let it = 0; it < 12; it++) {
    let bx = 0, by = 0, k = 0; left = 0;
    for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) {
      const d = T0[k] - bil(B.img, B.w, B.h, q[0] + dx, q[1] + dy);
      bx += d * TX[k]; by += d * TY[k]; left += Math.abs(d); k++;
    }
    const ux = (gyy * bx - gxy * by) / det, uy = (gxx * by - gxy * bx) / det;
    q[0] += ux; q[1] += uy;
    if (ux * ux + uy * uy < 4e-4) break;
  }
  return left / n;
}
function follow(P, Q, x, y, gx, gy, half, out) { // through every level, coarse to fine
  let qx = x + gx, qy = y + gy, left = -1;
  const q = [0, 0];
  for (let l = P.length - 1; l >= 0; l--) {
    const s = 1 / (1 << l); q[0] = qx * s; q[1] = qy * s;
    const r = lk(P[l], Q[l], x * s, y * s, q, half);
    if (r >= 0) { qx = q[0] / s; qy = q[1] / s; }
    if (l === 0) left = r;
  }
  out[0] = qx; out[1] = qy;
  return left;
}

// Follows details through a clip. Give it each frame as grey values (0 to 255), `w` × `h`, in order.
// `tracks` is the result: each has the frame it was first seen in (`f0`) and where it was in every frame since.
// A `box` (see `addBox`) is a person or thing the user marked; it is followed too, and details inside it are
// kept out of `tracks`, because they move with the person and not with the world.
export function createTracker(w, h, opts = {}) {
  const want = opts.want || 520, cell = Math.max(8, Math.round(Math.max(w, h) / 44)), half = 7, edge = 10;
  let levels = 1; while (levels < 5 && Math.min(w, h) >> levels >= 36) levels++;
  const tracks = [], boxes = [], gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  let prev = null, live = [], frame = -1;
  const out = [0, 0], back = [0, 0];
  // moves (x, y) from the last picture to this one; null when the detail was lost. `mx, my` is how far it moved the frame before.
  function step(cur, x, y, mx, my) {
    const left = follow(prev, cur, x, y, mx, my, half, out);
    if (left < 0 || left > 22) return null;
    const nx = out[0], ny = out[1];
    if (!(nx > edge && ny > edge && nx < w - edge && ny < h - edge)) return null;
    if (follow(cur, prev, nx, ny, x - nx, y - ny, half, back) < 0) return null;
    if (Math.hypot(back[0] - x, back[1] - y) > 0.8) return null; // followed there and back again, it must land where it began
    return [nx, ny];
  }
  const inBox = (x, y) => boxes.some((b) => { const r = b.lost ? null : b.frames[b.frames.length - 1]; return r && x > r.x - r.w * 0.08 && x < r.x + r.w * 1.08 && y > r.y - r.h * 0.08 && y < r.y + r.h * 1.08; });
  function detect(cur) {
    const L = cur[0], n = w * h, sxx = new Float32Array(n), sxy = new Float32Array(n), syy = new Float32Array(n), tmp = new Float32Array(n);
    const sum5 = (get, dst) => { // adds up a 5 × 5 neighbourhood
      for (let y = 0; y < h; y++) { let s = 0; const r = y * w; for (let x = 0; x < w; x++) { s += get(r + x); if (x >= 5) s -= get(r + x - 5); if (x >= 2) tmp[r + x - 2] = s; } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = 0; y < h; y++) { s += tmp[y * w + x]; if (y >= 5) s -= tmp[(y - 5) * w + x]; if (y >= 2) dst[(y - 2) * w + x] = s; } }
    };
    sum5((i) => L.gx[i] * L.gx[i], sxx); sum5((i) => L.gx[i] * L.gy[i], sxy); sum5((i) => L.gy[i] * L.gy[i], syy);
    const taken = new Uint8Array(gw * gh);
    for (const i of live) { const T = tracks[i], k = T.x.length - 1; taken[((T.y[k] / cell) | 0) * gw + ((T.x[k] / cell) | 0)] = 1; }
    const best = [];
    for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
      if (taken[cy * gw + cx]) continue;
      let top = 0, bx = 0, by = 0;
      const x1 = Math.min(w - edge - 2, (cx + 1) * cell), y1 = Math.min(h - edge - 2, (cy + 1) * cell);
      for (let y = Math.max(edge + 2, cy * cell); y < y1; y++) for (let x = Math.max(edge + 2, cx * cell); x < x1; x++) {
        const i = y * w + x, a = sxx[i], b = sxy[i], c = syy[i], e = (a + c) / 2 - Math.sqrt(((a - c) * (a - c)) / 4 + b * b); // how strongly it is a corner
        if (e > top) { top = e; bx = x; by = y; }
      }
      if (top > 0 && !inBox(bx, by)) best.push({ e: top, x: bx, y: by });
    }
    if (!best.length) return 0;
    const strong = quant(best.map((b) => b.e), 0.9), floor = Math.max(strong * 0.04, 60);
    best.sort((a, b) => b.e - a.e);
    let born = 0;
    for (const b of best) {
      if (b.e < floor || live.length >= want) break;
      live.push(tracks.length); tracks.push({ f0: frame, x: [b.x], y: [b.y] }); born++;
    }
    return born;
  }
  function moveBox(cur, b) {
    const r = b.frames[b.frames.length - 1], dxs = [], dys = [], a = [], c = [];
    for (let j = 0; j < 9; j++) for (let i = 0; i < 7; i++) {
      const x = r.x + r.w * (0.22 + (0.56 * i) / 6), y = r.y + r.h * (0.08 + (0.84 * j) / 8), m = step(cur, x, y, b.vx || 0, b.vy || 0);
      if (m) { dxs.push(m[0] - x); dys.push(m[1] - y); a.push([x, y]); c.push(m); }
    }
    if (dxs.length < 8) { b.lost = true; return; }
    const dx = median(dxs), dy = median(dys), keep = [];
    for (let i = 0; i < dxs.length; i++) if (Math.hypot(dxs[i] - dx, dys[i] - dy) < Math.max(2, 0.03 * r.h)) keep.push(i); // the ones that moved with the crowd
    const grow = [];
    for (let i = 0; i < keep.length; i += 1) for (let j = i + 3; j < keep.length; j += 5) {
      const p = keep[i], q = keep[j], d0 = Math.hypot(a[p][0] - a[q][0], a[p][1] - a[q][1]);
      if (d0 > r.h * 0.2) grow.push(Math.hypot(c[p][0] - c[q][0], c[p][1] - c[q][1]) / d0);
    }
    const s = grow.length > 8 ? Math.min(1.04, Math.max(0.96, median(grow))) : 1, nw = r.w * s, nh = r.h * s;
    const nx = r.x + dx - (nw - r.w) / 2, ny = r.y + dy - (nh - r.h) / 2;
    if (nx + nw < edge || ny + nh < edge || nx > w - edge || ny > h - edge) { b.lost = true; return; }
    b.vx = dx; b.vy = dy; b.frames.push({ x: nx, y: ny, w: nw, h: nh });
  }
  return {
    w, h, tracks, boxes,
    get frame() { return frame; },
    // Mark a person or thing on the frame that was pushed last: a rectangle in pixels of the working picture.
    addBox(id, rect, kind = 'person') { boxes.push({ id, kind, f0: frame, frames: [{ ...rect }], lost: false }); live = live.filter((i) => { const T = tracks[i], k = T.x.length - 1; return !inBox(T.x[k], T.y[k]); }); },
    // Returns { frame, alive, born, cut }. `cut` means nearly everything was lost at once: the film cut to another shot.
    push(gray) {
      const cur = pyramid(gray, w, h, levels);
      frame++;
      let cut = false;
      if (prev) {
        const had = live.length, next = [];
        for (const i of live) {
          const T = tracks[i], k = T.x.length - 1, m = step(cur, T.x[k], T.y[k], k ? T.x[k] - T.x[k - 1] : 0, k ? T.y[k] - T.y[k - 1] : 0);
          if (m && !inBox(m[0], m[1])) { T.x.push(m[0]); T.y.push(m[1]); next.push(i); }
        }
        cut = had >= 40 && next.length < had * 0.12;
        if (cut) { frame--; return { frame, alive: live.length, born: 0, cut }; } // the picture after a cut is not kept
        live = next;
        for (const b of boxes) if (!b.lost) moveBox(cur, b);
      }
      const born = live.length < want * 0.9 || !prev ? detect(cur) : 0;
      prev = cur;
      return { frame, alive: live.length, born, cut };
    },
    // Everything the solver needs, as plain data.
    result(fps) { return { w, h, fps, frames: frame + 1, tracks: tracks.filter((T) => T.x.length >= 3), boxes: boxes.map((b) => ({ id: b.id, kind: b.kind, f0: b.f0, frames: b.frames })) }; },
  };
}

// ---------------------------------------------------------------- step 2: where was the camera?

const huberW = (r, d) => (r <= d ? 1 : d / r);
const huberC = (r, d) => (r <= d ? r * r : 2 * d * r - d * d);

// The details two frames share, measured from the middle of the picture.
function shared(S, a, b) {
  const idx = [], x1 = [], y1 = [], x2 = [], y2 = [];
  for (let i = 0; i < S.tr.length; i++) {
    const T = S.tr[i];
    if (T.f0 > a || T.f0 + T.n <= b) continue;
    idx.push(i); x1.push(T.x[a - T.f0]); y1.push(T.y[a - T.f0]); x2.push(T.x[b - T.f0]); y2.push(T.y[b - T.f0]);
  }
  return { n: idx.length, idx, x1, y1, x2, y2 };
}
// If the camera only turned between two frames (and perhaps zoomed), this finds the turn. `med` is how far the
// details still miss by: that leftover is the sign that the camera also moved.
function turnFit(P, f, R0, zoom) {
  let R = R0 ? R0.slice() : I3(), s = 1;
  const d = Math.max(1.5, f * 0.004), m = zoom ? 4 : 3, res = new Float64Array(P.n);
  for (let it = 0; it < 10; it++) {
    const A = new Float64Array(m * m), g = new Float64Array(m);
    for (let i = 0; i < P.n; i++) {
      const p = mulv(R, [P.x1[i] / f, P.y1[i] / f, 1]), z = p[2] > 0.05 ? p[2] : 0.05, fs = f * s, u = (fs * p[0]) / z, v = (fs * p[1]) / z;
      const ru = u - P.x2[i], rv = v - P.y2[i], wt = huberW(Math.hypot(ru, rv), d);
      const ju = [(-fs * p[0] * p[1]) / (z * z), fs + (fs * p[0] * p[0]) / (z * z), (-fs * p[1]) / z, u], jv = [-fs - (fs * p[1] * p[1]) / (z * z), (fs * p[0] * p[1]) / (z * z), (fs * p[0]) / z, v];
      for (let a = 0; a < m; a++) { g[a] -= wt * (ju[a] * ru + jv[a] * rv); for (let b = 0; b < m; b++) A[a * m + b] += wt * (ju[a] * ju[b] + jv[a] * jv[b]); }
    }
    for (let a = 0; a < m; a++) A[a * m + a] *= 1.0001;
    if (!cholSolve(A, g, m)) break;
    R = tidyR(mul3(expSO3(g), R));
    if (zoom) s *= Math.exp(Math.max(-0.3, Math.min(0.3, g[3])));
    if (Math.hypot(g[0], g[1], g[2]) < 1e-7) break;
  }
  for (let i = 0; i < P.n; i++) { const p = mulv(R, [P.x1[i] / f, P.y1[i] / f, 1]), z = p[2] > 0.05 ? p[2] : 0.05; res[i] = Math.hypot((f * s * p[0]) / z - P.x2[i], (f * s * p[1]) / z - P.y2[i]); }
  return { R, s, med: median(res) };
}
// Where two sight lines pass closest: the detail's place in space. Also the angle between the lines.
function meet(C1, d1, C2, d2) {
  const w0 = [C1[0] - C2[0], C1[1] - C2[1], C1[2] - C2[2]], a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), d = dot(d1, w0), e = dot(d2, w0), den = a * c - b * b;
  if (den < 1e-12 * a * c) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  return { X: [(C1[0] + s * d1[0] + C2[0] + t * d2[0]) / 2, (C1[1] + s * d1[1] + C2[1] + t * d2[1]) / 2, (C1[2] + s * d1[2] + C2[2] + t * d2[2]) / 2], s, t, angle: Math.acos(Math.min(1, Math.abs(b) / Math.sqrt(a * c))) };
}
const centre = (c) => { const C = tmulv(c.R, c.t); return [-C[0], -C[1], -C[2]]; };
const sight = (c, u, v) => tmulv(c.R, [u / c.f, v / c.f, 1]);
function project(c, X, o) {
  const p = mulv(c.R, X), z = p[2] + c.t[2];
  if (z < 1e-9) return false;
  o[0] = (c.f * (p[0] + c.t[0])) / z; o[1] = (c.f * (p[1] + c.t[1])) / z;
  return true;
}

// Two frames: how the camera turned (R) and which way it moved (t, no length yet), from the details they share.
function twoView(P, f, Rturn) {
  const n = P.n, a = new Array(n), b = new Array(n), d = Math.max(1.2, f * 0.003);
  for (let i = 0; i < n; i++) { a[i] = [P.x1[i] / f, P.y1[i] / f, 1]; b[i] = [P.x2[i] / f, P.y2[i] / f, 1]; }
  const res = (R, t, out) => { // how far each detail is from where the other frame says it should be, in pixels
    const E = mul3([0, -t[2], t[1], t[2], 0, -t[0], -t[1], t[0], 0], R);
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const l = mulv(E, a[i]), m = tmulv(E, b[i]), e = dot(b[i], l), r = (f * e) / Math.sqrt(l[0] * l[0] + l[1] * l[1] + m[0] * m[0] + m[1] * m[1] + 1e-18);
      out[i] = r; cost += huberC(Math.abs(r), d);
    }
    return cost;
  };
  const moveFor = (R) => { // with the turn known, the direction of travel is the one every pair of sight lines agrees on
    const wts = new Float64Array(n).fill(1);
    let t = [0, 0, 1];
    for (let pass = 0; pass < 4; pass++) {
      const M = new Array(9).fill(0), ns = [];
      for (let i = 0; i < n; i++) { const q = cross(mulv(R, a[i]), b[i]); ns.push(q); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r * 3 + c] += wts[i] * q[r] * q[c]; }
      t = eigSym3(M)[0].vec;
      const e = ns.map((q) => Math.abs(dot(q, t))), sc = median(e) * 3 + 1e-12;
      for (let i = 0; i < n; i++) wts[i] = 1 / (1 + (e[i] / sc) * (e[i] / sc));
    }
    return t;
  };
  const found = [];
  const r0 = new Float64Array(n), r1 = new Float64Array(n);
  // Three first guesses for the turn: all of the picture's shift was a turn; none of it was; or only the roll
  // about the lens was (sliding sideways looks just like panning, but nothing else looks like a roll).
  const roll = Math.atan2(Rturn[3] - Rturn[1], Rturn[0] + Rturn[4]);
  for (const start of [Rturn, I3(), expSO3([0, 0, roll])]) {
    let R = start.slice(), t = moveFor(R), cost = res(R, t, r0), lam = 1e-3;
    for (let it = 0; it < 40; it++) {
      const e1 = unit(cross(t, Math.abs(t[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])), e2 = cross(t, e1), h = 1e-6, J = [];
      const tryAt = (p) => [tidyR(mul3(expSO3([p[0], p[1], p[2]]), R)), unit([t[0] + p[3] * e1[0] + p[4] * e2[0], t[1] + p[3] * e1[1] + p[4] * e2[1], t[2] + p[3] * e1[2] + p[4] * e2[2]])];
      for (let k = 0; k < 5; k++) { const p = [0, 0, 0, 0, 0]; p[k] = h; const [Rk, tk] = tryAt(p); res(Rk, tk, r1); J.push(Float64Array.from(r1, (v, i) => (v - r0[i]) / h)); }
      const A = new Float64Array(25), g = new Float64Array(5);
      for (let i = 0; i < n; i++) { const wt = huberW(Math.abs(r0[i]), d); for (let p = 0; p < 5; p++) { g[p] -= wt * J[p][i] * r0[i]; for (let q = 0; q < 5; q++) A[p * 5 + q] += wt * J[p][i] * J[q][i]; } }
      for (let p = 0; p < 5; p++) A[p * 5 + p] = A[p * 5 + p] * (1 + lam) + 1e-9;
      if (!cholSolve(A, g, 5)) { lam *= 10; continue; }
      const [Rn, tn] = tryAt(g), c1 = res(Rn, tn, r1);
      if (c1 < cost) { const gain = cost - c1; R = Rn; t = tn; cost = c1; r0.set(r1); lam = Math.max(1e-7, lam / 3); if (gain < 1e-9 * (cost + 1e-9)) break; } else { lam *= 4; if (lam > 1e8) break; }
    }
    if (!found.some((q) => Math.abs(dot(q.t, t)) > 0.9994 && q.R.reduce((m, v, i) => Math.max(m, Math.abs(v - R[i])), 0) < 0.01)) found.push({ R, t, cost });
  }
  // The direction of travel could be forwards or backwards along the same line: the details must be in front of both cameras.
  // Flat ground can be explained by two different camera moves equally well, so every distinct answer is kept
  // (best first); the caller lets a third frame choose between them.
  const lowest = Math.min(...found.map((q) => q.cost));
  return found.filter((q) => q.cost < lowest * 1.5 + n * 0.02).sort((p, q) => p.cost - q.cost).map((best) => {
  let pick = null;
  for (const sgn of [1, -1]) {
    const c1 = { R: I3(), t: [0, 0, 0], f }, c2 = { R: best.R, t: [best.t[0] * sgn, best.t[1] * sgn, best.t[2] * sgn], f }, C2 = centre(c2), X = new Array(n).fill(null), o = [0, 0];
    let good = 0; const ang = [];
    for (let i = 0; i < n; i++) {
      const m = meet([0, 0, 0], a[i], C2, sight(c2, P.x2[i], P.y2[i]));
      if (!m || m.s <= 0 || m.t <= 0) continue;
      if (!project(c1, m.X, o) || Math.hypot(o[0] - P.x1[i], o[1] - P.y1[i]) > 3 * d) continue;
      if (!project(c2, m.X, o) || Math.hypot(o[0] - P.x2[i], o[1] - P.y2[i]) > 3 * d) continue;
      X[i] = m.X; good++; ang.push(m.angle);
    }
    if (!pick || good > pick.good) pick = { R: best.R, t: c2.t, X, good, angle: median(ang) };
  }
  return pick;
  });
}

// Finds one camera from details whose place in space is known. Improves `c` in place; returns how many agree.
function locate(c, X, U, V, d, freeLens) {
  const n = U.length, m = freeLens ? 7 : 6, o = [0, 0];
  const costOf = (cam) => { let s = 0; for (let i = 0; i < n; i++) s += project(cam, X[i], o) ? huberC(Math.hypot(o[0] - U[i], o[1] - V[i]), d) : 4 * d * d * 25; return s; };
  let cost = costOf(c), lam = 1e-3;
  for (let it = 0; it < 25; it++) {
    const A = new Float64Array(m * m), g = new Float64Array(m);
    for (let i = 0; i < n; i++) {
      const q = mulv(c.R, X[i]), x = q[0] + c.t[0], y = q[1] + c.t[1], z = q[2] + c.t[2];
      if (z < 1e-9) continue;
      const f = c.f, ru = (f * x) / z - U[i], rv = (f * y) / z - V[i], wt = huberW(Math.hypot(ru, rv), d), zz = z * z;
      const ju = [(-f * x * q[1]) / zz, (f * q[2]) / z + (f * x * q[0]) / zz, (-f * q[1]) / z, f / z, 0, (-f * x) / zz, x / z];
      const jv = [(-f * q[2]) / z - (f * y * q[1]) / zz, (f * y * q[0]) / zz, (f * q[0]) / z, 0, f / z, (-f * y) / zz, y / z];
      for (let a = 0; a < m; a++) { g[a] -= wt * (ju[a] * ru + jv[a] * rv); for (let b = 0; b < m; b++) A[a * m + b] += wt * (ju[a] * ju[b] + jv[a] * jv[b]); }
    }
    for (let a = 0; a < m; a++) A[a * m + a] = A[a * m + a] * (1 + lam) + 1e-12;
    if (!cholSolve(A, g, m)) { lam *= 10; if (lam > 1e9) break; continue; }
    const trial = { R: tidyR(mul3(expSO3(g), c.R)), t: [c.t[0] + g[3], c.t[1] + g[4], c.t[2] + g[5]], f: freeLens ? Math.max(c.f * 0.7, Math.min(c.f * 1.4, c.f + g[6])) : c.f }, c1 = costOf(trial);
    if (c1 < cost) { const gain = cost - c1; c.R = trial.R; c.t = trial.t; c.f = trial.f; cost = c1; lam = Math.max(1e-8, lam / 3); if (gain < 1e-7 * (cost + 1e-9)) break; } else { lam *= 4; if (lam > 1e9) break; }
  }
  let good = 0;
  for (let i = 0; i < n; i++) if (project(c, X[i], o) && Math.hypot(o[0] - U[i], o[1] - V[i]) < 3 * d) good++;
  return good;
}

// Polishes every camera and every detail together so the whole clip agrees ("bundle adjustment").
// cams: [{ R, t, f, fixed }]; pts: [{ X, obs: [{ c, u, v }] }]. lens: 'fixed' | 'shared' | 'each' (a zoom).
// `order` lists the cameras in the order they were filmed (for a zoom, so the lens changes smoothly).
function polish(cams, pts, o) {
  const d = o.d, K = cams.length, off = new Int32Array(K), lf = new Int32Array(K);
  let M = 0;
  for (let k = 0; k < K; k++) { off[k] = cams[k].fixed ? -1 : M; if (!cams[k].fixed) M += 6; }
  if (o.lens === 'shared') { lf.fill(M); M += 1; } else if (o.lens === 'each') { for (let k = 0; k < K; k++) lf[k] = M++; } else lf.fill(-1);
  let nObs = 0; for (const p of pts) nObs += p.obs.length;
  const W = new Float64Array(nObs * 21), Vi = new Float64Array(pts.length * 9), gp = new Float64Array(pts.length * 3), gi = new Int32Array(7), po = [0, 0];
  const f0 = cams[0].f, zw = o.zoomStiff ?? 2e4, zs = zw / 40; // a zoom may ramp, but not jerk
  const costOf = (cs, Xs) => {
    let s = 0;
    for (let j = 0; j < pts.length; j++) for (const ob of pts[j].obs) s += project(cs[ob.c], Xs[j], po) ? huberC(Math.hypot(po[0] - ob.u, po[1] - ob.v), d) : 100 * d * d;
    if (o.lens === 'each') for (let i = 1; i < o.order.length; i++) {
      const r = (cs[o.order[i]].f - cs[o.order[i - 1]].f) / f0; s += zs * r * r;
      if (i > 1) { const q = (cs[o.order[i]].f - 2 * cs[o.order[i - 1]].f + cs[o.order[i - 2]].f) / f0; s += zw * q * q; }
    }
    if (o.lens !== 'fixed' && o.lensHint) for (let k = 0; k < K; k++) { const r = Math.log(cs[k].f / o.lensHint); s += (o.hintW / K) * r * r; if (o.lens === 'shared') { s += (o.hintW * (K - 1) / K) * r * r; break; } }
    return s;
  };
  let lam = o.lam ?? 1e-3, cost = costOf(cams, pts.map((p) => p.X));
  for (let it = 0; it < o.iters; it++) {
    const A = new Float64Array(M * M), g = new Float64Array(M);
    let w = 0;
    for (let j = 0; j < pts.length; j++) {
      const X = pts[j].X; let v0 = 0, v1 = 0, v2 = 0, v3 = 0, v4 = 0, v5 = 0, g0 = 0, g1 = 0, g2 = 0;
      for (const ob of pts[j].obs) {
        const c = cams[ob.c], R = c.R, q0 = R[0] * X[0] + R[1] * X[1] + R[2] * X[2], q1 = R[3] * X[0] + R[4] * X[1] + R[5] * X[2], q2 = R[6] * X[0] + R[7] * X[1] + R[8] * X[2];
        const x = q0 + c.t[0], y = q1 + c.t[1], z = q2 + c.t[2], base = w * 21; w++;
        if (z < 1e-9) { W.fill(0, base, base + 21); continue; }
        const f = c.f, zz = z * z, ru = (f * x) / z - ob.u, rv = (f * y) / z - ob.v, wt = huberW(Math.hypot(ru, rv), d);
        const ju = [(-f * x * q1) / zz, (f * q2) / z + (f * x * q0) / zz, (-f * q1) / z, f / z, 0, (-f * x) / zz, x / z];
        const jv = [(-f * q2) / z - (f * y * q1) / zz, (f * y * q0) / zz, (f * q0) / z, 0, f / z, (-f * y) / zz, y / z];
        const a0 = f / z, a2u = (-f * x) / zz, a2v = (-f * y) / zz; // the detail's own three numbers
        const pu = [a0 * R[0] + a2u * R[6], a0 * R[1] + a2u * R[7], a0 * R[2] + a2u * R[8]], pv = [a0 * R[3] + a2v * R[6], a0 * R[4] + a2v * R[7], a0 * R[5] + a2v * R[8]];
        const co = off[ob.c]; for (let a = 0; a < 6; a++) gi[a] = co < 0 ? -1 : co + a; gi[6] = lf[ob.c];
        for (let a = 0; a < 7; a++) {
          const ia = gi[a];
          W[base + a * 3] = wt * (ju[a] * pu[0] + jv[a] * pv[0]); W[base + a * 3 + 1] = wt * (ju[a] * pu[1] + jv[a] * pv[1]); W[base + a * 3 + 2] = wt * (ju[a] * pu[2] + jv[a] * pv[2]);
          if (ia < 0) continue;
          g[ia] -= wt * (ju[a] * ru + jv[a] * rv);
          for (let b = 0; b < 7; b++) { const ib = gi[b]; if (ib >= 0) A[ia * M + ib] += wt * (ju[a] * ju[b] + jv[a] * jv[b]); }
        }
        v0 += wt * (pu[0] * pu[0] + pv[0] * pv[0]); v1 += wt * (pu[0] * pu[1] + pv[0] * pv[1]); v2 += wt * (pu[0] * pu[2] + pv[0] * pv[2]);
        v3 += wt * (pu[1] * pu[1] + pv[1] * pv[1]); v4 += wt * (pu[1] * pu[2] + pv[1] * pv[2]); v5 += wt * (pu[2] * pu[2] + pv[2] * pv[2]);
        g0 -= wt * (pu[0] * ru + pv[0] * rv); g1 -= wt * (pu[1] * ru + pv[1] * rv); g2 -= wt * (pu[2] * ru + pv[2] * rv);
      }
      v0 = v0 * (1 + lam) + 1e-12; v3 = v3 * (1 + lam) + 1e-12; v5 = v5 * (1 + lam) + 1e-12;
      const c00 = v3 * v5 - v4 * v4, c01 = v2 * v4 - v1 * v5, c02 = v1 * v4 - v2 * v3, det = v0 * c00 + v1 * c01 + v2 * c02, id = Math.abs(det) > 1e-300 ? 1 / det : 0;
      const b9 = j * 9; Vi[b9] = c00 * id; Vi[b9 + 1] = c01 * id; Vi[b9 + 2] = c02 * id; Vi[b9 + 3] = c01 * id; Vi[b9 + 4] = (v0 * v5 - v2 * v2) * id; Vi[b9 + 5] = (v1 * v2 - v0 * v4) * id; Vi[b9 + 6] = c02 * id; Vi[b9 + 7] = (v1 * v2 - v0 * v4) * id; Vi[b9 + 8] = (v0 * v3 - v1 * v1) * id;
      gp[j * 3] = g0; gp[j * 3 + 1] = g1; gp[j * 3 + 2] = g2;
    }
    if (o.lens === 'each') for (let i = 1; i < o.order.length; i++) { // a zoom changes smoothly
      const ids = [lf[o.order[i]], lf[o.order[i - 1]]], cf = [1, -1], r = (cams[o.order[i]].f - cams[o.order[i - 1]].f) / f0;
      for (let p = 0; p < 2; p++) { g[ids[p]] -= (zs * r * cf[p]) / f0; for (let q = 0; q < 2; q++) A[ids[p] * M + ids[q]] += (zs * cf[p] * cf[q]) / (f0 * f0); }
      if (i < 2) continue;
      const id3 = [lf[o.order[i]], lf[o.order[i - 1]], lf[o.order[i - 2]]], c3 = [1, -2, 1], q2 = (cams[o.order[i]].f - 2 * cams[o.order[i - 1]].f + cams[o.order[i - 2]].f) / f0;
      for (let p = 0; p < 3; p++) { g[id3[p]] -= (zw * q2 * c3[p]) / f0; for (let q = 0; q < 3; q++) A[id3[p] * M + id3[q]] += (zw * c3[p] * c3[q]) / (f0 * f0); }
    }
    if (o.lens !== 'fixed' && o.lensHint) for (let k = 0; k < K; k++) { // a gentle pull towards a sensible lens, for clips that cannot tell
      const i = lf[k], f = cams[k].f, wt = o.lens === 'shared' ? o.hintW : o.hintW / K, r = Math.log(f / o.lensHint);
      A[i * M + i] += wt / (f * f); g[i] -= (wt * r) / f;
      if (o.lens === 'shared') break;
    }
    for (let a = 0; a < M; a++) A[a * M + a] = A[a * M + a] * (1 + lam) + 1e-10;
    w = 0; // fold the details into the cameras' equations (the Schur complement)
    const Y = new Float64Array(21), gis = [];
    for (let j = 0; j < pts.length; j++) {
      const obs = pts[j].obs, w0 = w, b9 = j * 9;
      gis.length = 0;
      for (const ob of obs) { const co = off[ob.c]; gis.push(co, lf[ob.c]); }
      for (let a = 0; a < obs.length; a++, w++) {
        const base = w * 21;
        for (let r = 0; r < 7; r++) for (let c = 0; c < 3; c++) Y[r * 3 + c] = W[base + r * 3] * Vi[b9 + c] + W[base + r * 3 + 1] * Vi[b9 + 3 + c] + W[base + r * 3 + 2] * Vi[b9 + 6 + c];
        const ca = gis[a * 2], fa = gis[a * 2 + 1];
        for (let r = 0; r < 7; r++) {
          const ia = r < 6 ? (ca < 0 ? -1 : ca + r) : fa;
          if (ia < 0) continue;
          g[ia] -= Y[r * 3] * gp[j * 3] + Y[r * 3 + 1] * gp[j * 3 + 1] + Y[r * 3 + 2] * gp[j * 3 + 2];
          for (let b = 0; b < obs.length; b++) {
            const bb = (w0 + b) * 21, cb = gis[b * 2], fb = gis[b * 2 + 1];
            for (let s = 0; s < 7; s++) { const ib = s < 6 ? (cb < 0 ? -1 : cb + s) : fb; if (ib >= 0) A[ia * M + ib] -= Y[r * 3] * W[bb + s * 3] + Y[r * 3 + 1] * W[bb + s * 3 + 1] + Y[r * 3 + 2] * W[bb + s * 3 + 2]; }
          }
        }
      }
    }
    if (!cholSolve(A, g, M)) { lam *= 10; if (lam > 1e10) break; continue; }
    // the cameras' changes are in g; now each detail's own change
    const nc = cams.map((c, k) => {
      const co = off[k], fi = lf[k], nf = fi < 0 ? c.f : Math.max(c.f * 0.6, Math.min(c.f * 1.6, c.f + g[fi]));
      return co < 0 ? { ...c, f: nf } : { ...c, R: tidyR(mul3(expSO3([g[co], g[co + 1], g[co + 2]]), c.R)), t: [c.t[0] + g[co + 3], c.t[1] + g[co + 4], c.t[2] + g[co + 5]], f: nf };
    });
    const nX = new Array(pts.length);
    w = 0;
    for (let j = 0; j < pts.length; j++) {
      let e0 = gp[j * 3], e1 = gp[j * 3 + 1], e2 = gp[j * 3 + 2];
      for (const ob of pts[j].obs) {
        const base = w * 21, co = off[ob.c], fi = lf[ob.c]; w++;
        for (let r = 0; r < 7; r++) { const ia = r < 6 ? (co < 0 ? -1 : co + r) : fi; if (ia < 0) continue; const dv = g[ia]; e0 -= W[base + r * 3] * dv; e1 -= W[base + r * 3 + 1] * dv; e2 -= W[base + r * 3 + 2] * dv; }
      }
      const b9 = j * 9, X = pts[j].X;
      nX[j] = [X[0] + Vi[b9] * e0 + Vi[b9 + 1] * e1 + Vi[b9 + 2] * e2, X[1] + Vi[b9 + 3] * e0 + Vi[b9 + 4] * e1 + Vi[b9 + 5] * e2, X[2] + Vi[b9 + 6] * e0 + Vi[b9 + 7] * e1 + Vi[b9 + 8] * e2];
    }
    const c1 = costOf(nc, nX);
    if (c1 < cost) {
      const gain = (cost - c1) / (cost + 1e-12);
      for (let k = 0; k < K; k++) { cams[k].R = nc[k].R; cams[k].t = nc[k].t; cams[k].f = nc[k].f; }
      for (let j = 0; j < pts.length; j++) pts[j].X = nX[j];
      cost = c1; lam = Math.max(1e-9, lam / 3);
      if (gain < (o.stop ?? 1e-6)) break;
    } else { lam *= 4; if (lam > 1e10) break; }
  }
  return { cost, lam };
}

const HINT = 0.02; // how firmly a solve is held to its lens guess: lightly, so that a clip which shows the lens can overrule it
const pause = (tick, part, text) => (tick ? tick(part, text) : null);

// The whole solve. `clip` is what `createTracker(...).result(fps)` gives. Options:
//   focal35: the lens in millimetres if it is known (otherwise it is worked out)
//   zoom: true if the lens zooms during the shot
// `tick(part, text)` is called now and then with progress from 0 to 1; it may return a promise, so the page can breathe.
// Returns { ok, mode, cams, points, report }: `cams[i]` is the camera of frame i ({ R, t, f }) or null,
// `mode` is 'path' (the camera travelled) or 'turn' (it only turned, as on a tripod).
export async function solveClip(clip, opts = {}, tick = null) {
  const sol = await solveWhole(clip, opts, tick && opts.check !== false ? (p, t) => tick(p * 0.72, t) : tick);
  if (!sol.ok || sol.mode !== 'path' || opts.check === false || clip.tracks.length < 80) { if (tick) await tick(1, 'Done'); return sol; }
  // A second opinion. A solve can fit its details closely and still be wrong (a flat wall filling the frame, or a
  // background so far off that it hardly shifts). So the details are dealt into two piles that share nothing, each
  // pile is solved on its own with the lens already found, and the two camera paths are compared.
  const rep = sol.report, paths = [];
  for (let k = 0; k < 2; k++) {
    const r = await solveWhole({ ...clip, tracks: clip.tracks.filter((_, i) => i % 2 === k) }, { ...opts, focal35: rep.lens35, quick: true }, tick ? (p, t) => tick(0.72 + 0.14 * (k + p), 'Checking the answer a second way') : null);
    paths.push(r.ok && r.mode === 'path' ? fromFirst(r.cams) : null);
  }
  if (paths[0] && paths[1]) {
    let worst = 0;
    for (const [i, a] of paths[0].at) { const b = paths[1].at.get(i); if (b) worst = Math.max(worst, Math.hypot(a[0] / paths[0].len - b[0] / paths[1].len, a[1] / paths[0].len - b[1] / paths[1].len, a[2] / paths[0].len - b[2] / paths[1].len)); }
    rep.steady = Math.round(worst * 1000) / 10; // how far apart the two paths get, as a percentage of the path's length
    if (rep.steady > 12) rep.notes.push(`solved a second time from different details, the camera path came out ${rep.steady > 60 ? 'quite different' : `about ${Math.round(rep.steady)}% different`}, so treat this move as a rough sketch`);
  } else {
    rep.steady = null;
    rep.notes.push('half of the details on their own do not show that the camera travelled at all, so the path is a rough guess');
  }
  if (rep.steady == null || rep.steady > 12) rep.weak = true;
  if (tick) await tick(1, 'Done');
  return sol;
}
function fromFirst(cams) { // where every camera is, seen from the first one, and how long the path is
  const at = new Map(); let first = null, prev = null, len = 0;
  cams.forEach((c, i) => {
    if (!c) return;
    const C = centre(c);
    if (!first) first = { R: c.R, C };
    const v = [C[0] - first.C[0], C[1] - first.C[1], C[2] - first.C[2]], p = mulv(first.R, v);
    if (prev) len += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    at.set(i, p); prev = p;
  });
  return { at, len: len || 1e-9 };
}
async function solveWhole(clip, opts, tick) {
  const { w, h } = clip, long = Math.max(w, h), n = clip.frames;
  const S = { tr: clip.tracks.map((T) => ({ f0: T.f0, n: T.x.length, x: T.x.map((v) => v - w / 2), y: T.y.map((v) => v - h / 2) })) };
  const fail = (why) => ({ ok: false, why, report: { frames: n, solved: 0, notes: [why] } });
  if (n < 5) return fail('The clip is too short: I need at least five frames.');
  const perFrame = (f) => S.tr.reduce((c, T) => c + (T.f0 <= f && T.f0 + T.n > f ? 1 : 0), 0);
  if (median(Array.from({ length: n }, (_, f) => perFrame(f))) < 30) return fail('There is too little detail in the picture to follow: I found fewer than 30 things that hold still. Mist, water, sky and blur all do this.');

  // Key frames: only pictures that differ enough from the last one are worth solving in full.
  let keys = [];
  for (let gap = opts.gap || 0.03; ; gap *= 1.35) {
    keys = [0];
    let last = 0;
    for (let f = 1; f < n; f++) {
      const P = shared(S, last, f), mv = median(P.x1.map((x, i) => Math.hypot(P.x2[i] - x, P.y2[i] - P.y1[i])));
      if (P.n < (opts.keep || 0.55) * perFrame(last) || P.n < 40 || mv > gap * long || f === n - 1) { const k = (P.n < 40 && f - 1 > last) ? f - 1 : f; keys.push(k); last = k; if (k !== f) f--; }
    }
    if (keys.length <= 64 || gap > 0.4) break;
  }
  const done = async (r) => { const out = r.finish && !opts.quick ? await r.finish() : r; delete r.finish; delete out.finish; return out; };
  if (opts.focal35) return done(await solveOnce(S, clip, keys, opts, (opts.focal35 * long) / 36, tick ? (p, t) => tick(p * 0.9, t) : null));
  // The lens is not known. A solve can settle on a wrong lens if it starts far from the right one, so it is run
  // from different guesses. If they end up agreeing, the lens was truly measured. If not, the clip cannot tell
  // (a camera that never turns, or flat ground filling the frame), and it is solved once more with the usual
  // wide lens taken as given, which keeps the path steady.
  const runs = [], agree = (list) => list.length >= 2 && Math.max(...list.map((r) => r.report.lens35)) / Math.min(...list.map((r) => r.report.lens35)) < 1.25; // the guesses are three times apart
  const fair = (r, best) => r.ok && r.mode === 'path' && r.report.solved >= 0.9 * best.report.solved && r.report.rms < best.report.rms * 1.25 + 0.05;
  const score = (r) => (r.report.solved / n > 0.97 ? 1 : r.report.solved / n) * 1000 - r.report.rms * 10 - (r.report.weak ? 3 : 0);
  let best = null, sure = false;
  for (const [i, mm] of [30, 55, 18].entries()) {
    const r = await solveOnce(S, clip, keys, opts, (mm * long) / 36, tick ? (p, t) => tick(((i + p) / 4) * 0.9, t) : null);
    runs.push(r);
    if (i === 0 && (r.mode === 'turn' || (!r.ok && !r.mode))) return done(r); // a turn in place measures its own lens
    const paths = runs.filter((q) => q.ok && q.mode === 'path');
    if (!paths.length) continue;
    best = paths.reduce((a, b) => (score(b) > score(a) ? b : a));
    sure = paths.some((q) => q !== best && fair(q, best) && agree([q, best])); // two different starting guesses arrived at the same lens
    if (sure) break;
  }
  if (!best) return done(runs[0]);
  if (!sure && !opts.zoom) {
    const r = await solveOnce(S, clip, keys, { ...opts, focal35: 30 }, (30 * long) / 36, tick ? (p, t) => tick(((3 + p) / 4) * 0.9, t) : null);
    if (r.ok && r.mode === 'path' && r.report.solved >= 0.97 * best.report.solved && r.report.rms <= best.report.rms * 1.08 + 0.02) best = r;
    else sure = true; // the assumed lens fits clearly worse, so the clip does tell lenses apart after all
    best.report.lensKnown = false;
  }
  const lk = best.report.lensKnown; best = await done(best); if (lk === false) best.report.lensKnown = false;
  best.report.lensSure = sure;
  if (!sure) best.report.notes.push(opts.zoom ? 'the zoom is a best guess: set the lens the clip starts on if you know it' : 'the lens could not be measured from this clip (the camera has to turn while it travels for that), so I assumed a wide one: set it if you know it');
  return best;
}
async function solveOnce(S, clip, keys, opts, lens0, tick) {
  const { w, h } = clip, long = Math.max(w, h), n = clip.frames, d = Math.max(1, long / 640), notes = [];
  const fail = (why) => ({ ok: false, why, report: { frames: n, solved: 0, notes: [why] } });
  const perFrame = (f) => S.tr.reduce((c, T) => c + (T.f0 <= f && T.f0 + T.n > f ? 1 : 0), 0);
  await pause(tick, 0.02, 'Looking for the first two views');

  // Did the camera travel at all? Compare each key frame with later ones: after undoing a pure turn, what is left?
  const turns = new Map(), turnOf = (a, b) => { const key = a * 100003 + b; if (!turns.has(key)) turns.set(key, turnFit(shared(S, a, b), lens0, null, !!opts.zoom)); return turns.get(key); };
  let init = null, tried = 0;
  const strong = (opts.strong || 0.025) * long, faint = Math.max(2.2 * d, 0.004 * long);
  for (let s = 0; s < keys.length - 1 && !init && tried < 40; s++) {
    const cands = [];
    for (let j = s + 1; j < keys.length; j++) {
      const P = shared(S, keys[s], keys[j]);
      if (P.n < 50) break;
      const fit = turnOf(keys[s], keys[j]);
      cands.push({ j, P, fit });
      if (fit.med > strong) break;
    }
    cands.sort((a, b) => b.fit.med - a.fit.med);
    for (const c of cands.slice(0, 3)) {
      if (c.fit.med < faint) break;
      tried++;
      const tvs = twoView(c.P, lens0, c.fit.R).filter((tv) => tv.good >= 30 && tv.good >= 0.6 * c.P.n && tv.angle > 0.004);
      if (!tvs.length) continue;
      let tv = tvs[0];
      if (tvs.length > 1) { // ask a third key frame which of the answers it can live with
        const m = keys[c.j + 1] ?? keys[s - 1] ?? keys[(s + c.j) >> 1], votes = tvs.map((q) => {
          const X = [], U = [], V = [];
          c.P.idx.forEach((ti, i) => { const T = S.tr[ti]; if (q.X[i] && m >= T.f0 && m < T.f0 + T.n) { X.push(q.X[i]); U.push(T.x[m - T.f0]); V.push(T.y[m - T.f0]); } });
          if (X.length < 12) return 0;
          const cam = m > keys[s] ? { R: q.R.slice(), t: q.t.slice(), f: lens0 } : { R: I3(), t: [0, 0, 0], f: lens0 };
          return locate(cam, X, U, V, d, false) / X.length;
        });
        tv = tvs[votes.indexOf(Math.max(...votes))];
      }
      init = { s, j: c.j, P: c.P, tv }; break;
    }
  }
  if (!init) return turnOnly(S, clip, keys, lens0, opts, notes, turnOf);

  // The first two cameras and the details they share.
  const cams = new Map(), pts = [], ptOf = new Int32Array(S.tr.length).fill(-1), o2 = [0, 0];
  const A = keys[init.s], B = keys[init.j];
  cams.set(A, { R: I3(), t: [0, 0, 0], f: lens0, fixed: true, frame: A });
  cams.set(B, { R: init.tv.R, t: init.tv.t, f: lens0, frame: B });
  init.P.idx.forEach((ti, i) => { if (init.tv.X[i]) { ptOf[ti] = pts.length; pts.push({ ti, X: init.tv.X[i], obs: [] }); } });
  const obsOf = (T, f) => (f >= T.f0 && f < T.f0 + T.n ? [T.x[f - T.f0], T.y[f - T.f0]] : null);
  const lensMode = () => (opts.focal35 && !opts.zoom ? 'fixed' : cams.size < 5 ? 'fixed' : opts.zoom ? 'each' : 'shared');
  const hint = opts.focal35 ? null : lens0;
  function bundle(iters, stop) {
    const list = [...cams.values()].sort((a, b) => a.frame - b.frame), at = new Map(list.map((c, i) => [c.frame, i]));
    for (const p of pts) { p.obs = []; const T = S.tr[p.ti]; for (const c of list) { if (p.bad && p.bad.has(c.frame)) continue; const ob = obsOf(T, c.frame); if (ob) p.obs.push({ c: at.get(c.frame), u: ob[0], v: ob[1] }); } }
    const use = pts.filter((p) => p.obs.length >= 2);
    polish(list, use, { d, iters, stop, lens: lensMode(), order: list.map((_, i) => i), lensHint: hint, hintW: HINT * use.reduce((c, p) => c + p.obs.length, 0) });
    // drop sightings that do not fit, and details that ended up behind a camera
    for (const p of use) for (const ob of p.obs) { const c = list[ob.c]; if (!project(c, p.X, o2) || Math.hypot(o2[0] - ob.u, o2[1] - ob.v) > 4 * d) (p.bad ||= new Set()).add(c.frame); }
    for (let j = pts.length - 1; j >= 0; j--) { const p = pts[j], left = p.obs.filter((ob) => !(p.bad && p.bad.has(list[ob.c].frame))).length; if (left < 2) { ptOf[p.ti] = -2; pts.splice(j, 1); } }
    pts.forEach((p, j) => { ptOf[p.ti] = j; });
  }
  function grow() { // give a place in space to details that two solved key frames now both see
    const list = [...cams.values()].sort((a, b) => a.frame - b.frame);
    for (let ti = 0; ti < S.tr.length; ti++) {
      if (ptOf[ti] !== -1) continue;
      const T = S.tr[ti]; let ca = null, cb = null;
      for (const c of list) if (c.frame >= T.f0 && c.frame < T.f0 + T.n) { if (!ca) ca = c; cb = c; }
      if (!ca || ca === cb) continue;
      const pa = obsOf(T, ca.frame), pb = obsOf(T, cb.frame), m = meet(centre(ca), sight(ca, pa[0], pa[1]), centre(cb), sight(cb, pb[0], pb[1]));
      if (!m || m.s <= 0 || m.t <= 0 || m.angle < 0.012) continue;
      if (!project(ca, m.X, o2) || Math.hypot(o2[0] - pa[0], o2[1] - pa[1]) > 2.5 * d) continue;
      if (!project(cb, m.X, o2) || Math.hypot(o2[0] - pb[0], o2[1] - pb[1]) > 2.5 * d) continue;
      ptOf[ti] = pts.length; pts.push({ ti, X: m.X, obs: [] });
    }
  }
  function place(f, near, free) { // find the camera of frame f, starting from a neighbour that is already known
    const X = [], U = [], V = [];
    for (const p of pts) { const ob = obsOf(S.tr[p.ti], f); if (ob) { X.push(p.X); U.push(ob[0]); V.push(ob[1]); } }
    if (X.length < 12) return null;
    const P = shared(S, near.frame, f), rel = P.n >= 20 ? turnFit(P, near.f, null, false).R : I3();
    let best = null;
    for (const start of [{ R: mul3(rel, near.R), t: mulv(rel, near.t) }, { R: near.R.slice(), t: near.t.slice() }]) {
      const c = { ...start, f: near.f, frame: f }, good = locate(c, X, U, V, d, free);
      if (!best || good > best.good) best = { c, good };
      if (good > 0.7 * X.length) break;
    }
    return best.good >= 12 && best.good >= 0.35 * X.length ? best.c : null;
  }
  bundle(12, 1e-7);
  const order = [];
  for (let k = init.s + 1; k < keys.length; k++) if (k !== init.j) order.push(k);
  for (let k = init.s - 1; k >= 0; k--) order.push(k);
  let done = 0, lostAfter = null, lostBefore = null;
  const nearest = (f) => { let near = null; for (const c of cams.values()) if (!near || Math.abs(c.frame - f) < Math.abs(near.frame - f)) near = c; return near; };
  // Adds the camera of frame f. If it is too big a step from what is known, a frame halfway there is solved first.
  function reach(f, depth) {
    const near = nearest(f), c = place(f, near, false);
    if (c) { cams.set(f, c); grow(); bundle(cams.size <= 8 || cams.size % 3 === 0 ? 6 : 2, 1e-5); return true; }
    const mid = Math.round((near.frame + f) / 2);
    if (depth >= 4 || mid === f || mid === near.frame) return false;
    return reach(mid, depth + 1) && reach(f, depth + 1);
  }
  for (const k of order) {
    const f = keys[k];
    if ((lostAfter != null && f > lostAfter) || (lostBefore != null && f < lostBefore)) continue;
    if (!reach(f, 0)) { if (f > B) lostAfter = f; else if (f < A) lostBefore = f; continue; }
    done++;
    await pause(tick, 0.05 + (0.7 * done) / order.length, `Solving the camera: view ${cams.size} of ${keys.length}`);
  }
  grow(); bundle(30, 1e-7); grow(); bundle(20, 1e-7);
  await pause(tick, 0.8, 'Filling in every frame');

  // Every frame between the key frames.
  const all = new Array(n).fill(null), keyCams = [...cams.values()].sort((a, b) => a.frame - b.frame), first = keyCams[0].frame, last = keyCams[keyCams.length - 1].frame;
  for (const c of keyCams) all[c.frame] = { R: c.R, t: c.t, f: c.f };
  for (let f = first + 1; f < last; f++) {
    if (all[f]) continue;
    const prev = { ...all[f - 1] || keyCams.find((c) => c.frame > f), frame: f - 1 };
    if (opts.zoom) { const a = keyCams.filter((c) => c.frame < f).pop(), b = keyCams.find((c) => c.frame > f), s = (f - a.frame) / (b.frame - a.frame); prev.f = a.f + (b.f - a.f) * s; }
    if (!all[f - 1]) prev.frame = keyCams.find((c) => c.frame > f).frame;
    const c = place(f, prev, false);
    if (c) all[f] = { R: c.R, t: c.t, f: c.f };
  }
  // One last polish with many more frames than the key frames: every extra sighting averages out a little wobble.
  // It is slow, so it is only done on the answer that is kept (`finish`).
  const result = async (full) => {
  if (full) {
    const step = Math.max(1, Math.ceil((last - first + 1) / 110)), list = [], at = new Map();
    for (let f = first; f <= last; f++) if (all[f] && ((f - first) % step === 0 || cams.has(f))) { at.set(f, list.length); list.push({ ...all[f], frame: f, fixed: f === A }); }
    if (list.length > keyCams.length) {
      await pause(tick, 0.9, 'Polishing');
      for (const p of pts) { p.obs = []; const T = S.tr[p.ti]; for (const c of list) { const ob = obsOf(T, c.frame); if (ob && project(c, p.X, o2) && Math.hypot(o2[0] - ob[0], o2[1] - ob[1]) < 4 * d) p.obs.push({ c: at.get(c.frame), u: ob[0], v: ob[1] }); } }
      const use = pts.filter((p) => p.obs.length >= 2), mode = opts.focal35 && !opts.zoom ? 'fixed' : opts.zoom ? 'each' : 'shared';
      polish(list, use, { d, iters: 6, stop: 1e-6, lens: mode, order: list.map((_, i) => i), lensHint: hint, hintW: HINT * use.reduce((c, p) => c + p.obs.length, 0), zoomStiff: 2e4 * Math.min(400, ((last - first) / Math.max(1, keyCams.length - 1) / step) ** 3) });
      for (const c of list) { all[c.frame] = { R: c.R, t: c.t, f: c.f }; const k = cams.get(c.frame); if (k) { k.R = c.R; k.t = c.t; k.f = c.f; } }
      for (let f = first + 1, g = first; f < last; f++) if (all[f]) { if (at.has(f)) { g = f; continue; } const c = place(f, { ...all[g], frame: g }, false); g = f; if (c) all[f] = { R: c.R, t: c.t, f: opts.zoom ? all[f].f : c.f }; }
    }
  }
  // How good is it?
  const errs = [], angs = [];
  for (const p of pts) {
    const T = S.tr[p.ti]; let ca = null, cb = null;
    for (const c of keyCams) { const ob = obsOf(T, c.frame); if (!ob || (p.bad && p.bad.has(c.frame))) continue; if (project(c, p.X, o2)) errs.push((o2[0] - ob[0]) ** 2 + (o2[1] - ob[1]) ** 2); if (!ca) ca = c; cb = c; }
    if (ca && cb && ca !== cb) { const m = meet(centre(ca), sight(ca, ...obsOf(T, ca.frame)), centre(cb), sight(cb, ...obsOf(T, cb.frame))); if (m) angs.push(m.angle); }
  }
  const solved = all.filter(Boolean).length, rms = Math.sqrt(errs.reduce((s, v) => s + v, 0) / Math.max(1, errs.length)), lens = median(keyCams.map((c) => c.f));
  const report = { frames: n, solved, first, last, keyFrames: keyCams.length, points: pts.length, rms: r2(rms / d), parallax: r2((median(angs) * 180) / Math.PI), lens35: r2((lens * 36) / long), lensKnown: !!opts.focal35, notes };
  if (first > 0 || last < n - 1) notes.push(`only frames ${first + 1} to ${last + 1} of ${n} could be solved`);
  if (report.parallax < 1.5) notes.push('the background barely shifts in this clip, so distances are a rough guess');
  if (report.rms > 1.5) notes.push('the details do not agree well, so treat the path as a sketch');
  report.weak = report.parallax < 1.5 || report.rms > 1.5 || pts.length < 40; report.lensSure = !!opts.focal35;
  return { ok: true, mode: 'path', w, h, fps: clip.fps, cams: all.slice(), points: pts.map((p) => p.X), report };
  };
  const res = await result(false);
  res.finish = () => { notes.length = 0; return result(true); };
  return res;
}

// ---- finding the cuts in a longer film, so that one shot can be picked out of it
// How different two small grey pictures are (the same size, 0 to 255): about 0 for neighbours within one shot,
// towards 1 across a cut. It is measured against how bright the pictures are, so a cut between two dark shots counts.
export function pictureGap(a, b) {
  let diff = 0, light = 0;
  for (let i = 0; i < a.length; i++) { diff += Math.abs(a[i] - b[i]); light += a[i] + b[i]; }
  return diff / (light / 2 + 6 * a.length);
}
// `gaps[i]` is the pictureGap between sample i - 1 and sample i (gaps[0] is not used). Returns the samples that
// start a new shot: a jump that stands well clear of the movement on either side of it.
export function findCuts(gaps) {
  const cuts = [];
  for (let i = 1; i < gaps.length; i++) {
    const near = [];
    for (let j = Math.max(1, i - 6); j <= Math.min(gaps.length - 1, i + 6); j++) if (j !== i) near.push(gaps[j]);
    near.sort((x, y) => x - y);
    const calm = near.length ? near[Math.floor((near.length - 1) / 2)] : 0; // the lower middle: another cut close by does not hide this one
    if (gaps[i] > 0.25 && gaps[i] > 3 * calm + 0.04) cuts.push(i);
  }
  return cuts.filter((i) => !cuts.some((j) => j !== i && Math.abs(j - i) <= 2 && (gaps[j] > gaps[i] || (gaps[j] === gaps[i] && j < i)))); // a cut caught halfway through a frame shows twice: keep the bigger jump
}

// A camera that only turned (a tripod, or a drone hovering and panning): there is no path to find, so the result
// is a turn in place, with the zoom if asked.
function turnOnly(S, clip, keys, lens0, opts, notes, turnOf0) {
  const n = clip.frames, all = new Array(n).fill(null), long = Math.max(clip.w, clip.h);
  // A turn does show the lens, if it is wide enough: with the wrong lens the details do not swing round together.
  let lensSure = false, turnOf = turnOf0;
  if (!opts.focal35 && !opts.zoom) {
    const pairs = [];
    for (let k = 0; k < keys.length - 1; k++) { let j = k + 1; while (j + 1 < keys.length && shared(S, keys[k], keys[j + 1]).n >= 40) j++; pairs.push(shared(S, keys[k], keys[j])); k = Math.max(k, j - 1); }
    const miss = (f) => pairs.reduce((s, P) => s + turnFit(P, f, null, false).med, 0) / pairs.length;
    let best = null; const tries = [];
    for (let mm = 14; mm < 210; mm *= 1.12) { const m = miss((mm * long) / 36); tries.push([mm, m]); if (!best || m < best[1]) best = [mm, m]; }
    const floor = Math.max(0.25, best[1] * 1.6), okay = tries.filter((t) => t[1] < floor).map((t) => t[0]);
    if (Math.max(...okay) / Math.min(...okay) < 1.5 && best[0] > 15 && best[0] < 180) { lens0 = (best[0] * long) / 36; lensSure = true; const memo = new Map(); turnOf = (a, b) => { const key = a * 100003 + b; if (!memo.has(key)) memo.set(key, turnFit(shared(S, a, b), lens0, null, false)); return memo.get(key); }; }
  }
  let R = I3(), f = lens0, lastKey = 0, miss = [];
  all[0] = { R, t: [0, 0, 0], f };
  for (let k = 1; k < keys.length; k++) {
    const fit = turnOf(keys[k - 1], keys[k]), base = all[keys[k - 1]];
    if (shared(S, keys[k - 1], keys[k]).n < 15) break;
    R = tidyR(mul3(fit.R, base.R)); f = base.f * fit.s; all[keys[k]] = { R, t: [0, 0, 0], f }; lastKey = keys[k]; miss.push(fit.med);
  }
  for (let fr = 1; fr < lastKey; fr++) {
    if (all[fr]) continue;
    let a = fr; while (!all[a]) a--;
    const P = shared(S, a, fr);
    if (P.n < 15) continue;
    const fit = turnFit(P, all[a].f, null, !!opts.zoom);
    all[fr] = { R: tidyR(mul3(fit.R, all[a].R)), t: [0, 0, 0], f: all[a].f * fit.s };
  }
  notes.push('the camera turns on the spot in this clip (or the background is too far away to show that it moved), so it comes in as a turn in place');
  if (!opts.focal35 && !lensSure) notes.push('the turn is too small to show the lens, so I assumed a wide one: set it if you know it');
  const solved = all.filter(Boolean).length;
  return { ok: solved >= 3, mode: 'turn', w: clip.w, h: clip.h, fps: clip.fps, cams: all, points: [],
    report: { frames: n, solved, first: 0, last: lastKey, keyFrames: keys.length, points: 0, rms: r2(median(miss) / Math.max(1, long / 640)), parallax: 0, lens35: r2((lens0 * 36) / long), lensKnown: !!opts.focal35, lensSure: lensSure || !!opts.focal35, notes, weak: false } };
}

// ---------------------------------------------------------------- step 3: into Swoopera's set

// Which way is up in the solve? Film cameras are held level, so "up" is the direction none of the cameras'
// sideways axes lean into. When the camera never turns, that leaves the tilt open; then the ground seen in the
// clip (the widest flat spread of details below the camera) settles it, and failing that the camera is taken as level.
function findUp(sol, list) {
  const M = new Array(9).fill(0), meanUp = [0, 0, 0], r0 = [list[0].R[0], list[0].R[1], list[0].R[2]];
  for (const c of list) { const r = [c.R[0], c.R[1], c.R[2]]; for (let i = 0; i < 3; i++) { meanUp[i] -= c.R[3 + i]; for (let j = 0; j < 3; j++) M[i * 3 + j] += r[i] * r[j]; } }
  const e = eigSym3(M), spread = e[1].val / list.length, mu = unit(meanUp);
  let up = e[0].vec, sure = spread > 0.004;
  if (dot(up, mu) < 0) up = up.map((v) => -v);
  if (sure) return { up, sure, how: 'turn' };
  // not enough turning: any "up" at right angles to the sideways axis would do. Look for the ground.
  const side = unit(r0), flat = (v) => { const k = dot(v, side); return unit([v[0] - k * side[0], v[1] - k * side[1], v[2] - k * side[2]]); };
  const P = sol.points;
  if (P.length >= 40) {
    let best = null, seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, C0 = centre(list[0]);
    const depth = P.map((X) => Math.hypot(X[0] - C0[0], X[1] - C0[1], X[2] - C0[2])), tol = median(depth) * 0.02;
    for (let it = 0; it < 250; it++) {
      const a = P[(rnd() * P.length) | 0], b = P[(rnd() * P.length) | 0], c = P[(rnd() * P.length) | 0];
      let nrm = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      if (Math.hypot(...nrm) < 1e-12) continue;
      nrm = unit(nrm);
      if (dot(nrm, [C0[0] - a[0], C0[1] - a[1], C0[2] - a[2]]) < 0) nrm = nrm.map((v) => -v); // the camera is above the ground
      if (Math.abs(dot(nrm, side)) > 0.35 || dot(nrm, mu) < -0.2) continue; // the ground does not lean sideways, and is not overhead
      let cnt = 0; for (const X of P) if (Math.abs(dot(nrm, [X[0] - a[0], X[1] - a[1], X[2] - a[2]])) < tol) cnt++;
      // a flat thing that faces the camera square on could be a wall, or the ground seen from straight above: the ground gets the benefit of the doubt, a little less so
      const sc = cnt * (0.55 + 0.45 * Math.min(1, Math.max(0, dot(nrm, mu)) * 3));
      if (!best || sc > best.sc) best = { cnt, sc, nrm };
    }
    if (best && best.cnt > 0.3 * P.length) return { up: flat(best.nrm), sure: false, how: 'ground' };
  }
  return { up: flat(mu), sure: false, how: 'level' };
}

const DEG = Math.PI / 180;
// Turns a solve into a flight. Options (all optional):
//   tilt: the camera's tilt in the first frame, in degrees (0 level, -90 straight down), if the guess is wrong
//   travel: metres the camera travels in the clip   |  one of these three sets the size;
//   height: metres above the ground at the start     |  with none, the camera travels 2 m a second
//   scale: metres for each unit of the solve         |
//   heading: compass heading of the first frame (default 0, north)
//   x, z: where the first frame goes on the set (default: so that what the clip looks at is at the middle of the set)
// Returns { samples, info, world }: samples are ten a second, like a flight log; `world(X)` moves a solved point
// into the set; `info` holds the numbers to show: tilt, travel, height, scale, and what could not be told.
export function placeClip(sol, o = {}) {
  const frames = [];
  sol.cams.forEach((c, i) => { if (c) frames.push({ ...c, i, C: centre(c) }); });
  const first = frames[0], found = findUp(sol, frames);
  let up = found.up;
  const side0 = unit([first.R[0], first.R[1], first.R[2]]), fw0 = [first.R[6], first.R[7], first.R[8]];
  const tiltFound = Math.asin(Math.max(-1, Math.min(1, dot(fw0, up)))) / DEG;
  if (o.tilt != null && Number.isFinite(o.tilt)) { // lean "up" about the first camera's sideways axis until the first frame has the asked tilt
    const a = (o.tilt - tiltFound) * DEG, R = expSO3(side0.map((v) => -v * a));
    up = unit(mulv(R, up));
  }
  let north = [fw0[0] - dot(fw0, up) * up[0], fw0[1] - dot(fw0, up) * up[1], fw0[2] - dot(fw0, up) * up[2]];
  if (Math.hypot(...north) < 0.12) { const t = [-first.R[3], -first.R[4], -first.R[5]]; north = [t[0] - dot(t, up) * up[0], t[1] - dot(t, up) * up[1], t[2] - dot(t, up) * up[2]]; } // looking straight down: the top of the picture is "ahead"
  north = unit(north);
  const east = cross(north, up), C0 = first.C, hd = (o.heading || 0) * DEG, ch = Math.cos(hd), sh = Math.sin(hd);
  // local: east, up, north of the first frame's own heading
  const local = (X) => { const v = [X[0] - C0[0], X[1] - C0[1], X[2] - C0[2]]; return [dot(v, east), dot(v, up), dot(v, north)]; };
  // how far the camera travels, measured along a slightly smoothed path so that frame-to-frame wobble does not count as distance
  const span = Math.max(1, Math.round(sol.fps * 0.3)), soft = frames.map((_, i) => { const k = Math.min(span, i, frames.length - 1 - i), a = i - k, b = i + k, m = [0, 0, 0]; for (let j = a; j <= b; j++) for (let k = 0; k < 3; k++) m[k] += frames[j].C[k] / (b - a + 1); return m; });
  let travelU = 0; for (let i = 1; i < frames.length; i++) travelU += Math.hypot(soft[i][0] - soft[i - 1][0], soft[i][1] - soft[i - 1][1], soft[i][2] - soft[i - 1][2]);
  // the ground: the low edge of what the camera saw below itself
  const below = sol.points.map((X) => local(X)[1]).filter((y) => y < 0), heightU = below.length >= 20 && below.length > 0.25 * sol.points.length ? -quant(below, 0.12) : null;
  const dur = (frames[frames.length - 1].i - first.i) / sol.fps, turn = sol.mode === 'turn' || !(travelU > 1e-9);
  // A person who was marked is a ruler. Their feet are on the ground and their head is `tall` metres above it,
  // so the two sight lines give the camera's height above the ground in metres, whatever the size of the solve.
  let eye = null, eyeUp = 0;
  if (o.person && o.person.box) {
    const b = o.person.box, got = [];
    b.frames.slice(0, 8).forEach((r, k) => {
      const c = sol.cams[b.f0 + k]; if (!c) return;
      const down = (py) => { const dW = sight(c, r.x + r.w / 2 - sol.w / 2, py - sol.h / 2); return -dot(dW, up) / Math.hypot(dot(dW, east), dot(dW, north)); }, tf = down(r.y + r.h), th = down(r.y);
      if (tf > 0.01 && tf - th > 0.01) got.push(((o.person.tall || 1.7) * tf) / (tf - th) - 0 * k);
    });
    if (got.length) { eye = median(got); eyeUp = local(sol.cams[b.f0] ? centre(sol.cams[b.f0]) : C0)[1]; } // eyeUp: how far that frame's camera is above the first one, in solve units
  }
  let scale = 1, sizeBy = 'guess';
  if (!turn) {
    if (o.scale > 0) { scale = o.scale; sizeBy = 'scale'; }
    else if (o.by === 'person' && eye && heightU && heightU + eyeUp > 1e-9) { scale = eye / (heightU + eyeUp); sizeBy = 'person'; }
    else if (o.by === 'height' && o.height > 0 && heightU) { scale = o.height / heightU; sizeBy = 'height'; }
    else if (o.travel > 0) { scale = o.travel / travelU; sizeBy = 'travel'; }
    else scale = (2 * dur) / travelU;
  }
  const heightBy = o.height > 0 ? 'you' : eye && sizeBy !== 'person' ? 'person' : heightU && !turn ? 'ground' : eye ? 'person' : 'guess';
  const height = heightBy === 'you' ? o.height : heightBy === 'person' ? Math.max(0.3, eye - (turn ? 0 : eyeUp * scale)) : heightBy === 'ground' ? heightU * scale : o.heightDefault ?? 3;
  // where on the set: by default the nearer half of what the clip looks at is centred on the middle of the set
  let ox = o.x, oz = o.z;
  const toSet = (l) => { const e = l[0] * scale, nn = l[2] * scale; return [e * ch + nn * sh, l[1] * scale, -(nn * ch - e * sh)]; };
  if (ox == null || oz == null) {
    ox = 0; oz = 0;
    if (sol.points.length >= 20 && !turn) {
      const L = sol.points.map((X) => toSet(local(X))), far = median(L.map((p) => Math.hypot(p[0], p[2]))), nearer = L.filter((p) => Math.hypot(p[0], p[2]) <= far);
      const mx = median(nearer.map((p) => p[0])), mz = median(nearer.map((p) => p[2]));
      if (Math.hypot(mx, mz) < 250) { ox = -mx; oz = -mz; }
    }
  }
  const world = (X) => { const p = toSet(local(X)); return { x: p[0] + ox, y: p[1] + height, z: p[2] + oz }; };
  const long = Math.max(sol.w, sol.h), raw = frames.map((c) => {
    const p = world(c.C), fw = [c.R[6], c.R[7], c.R[8]], e = dot(fw, east), nn = dot(fw, north), u = dot(fw, up);
    let yaw;
    if (Math.hypot(e, nn) > 0.05) yaw = Math.atan2(e, nn) / DEG; else { const t = [-c.R[3], -c.R[4], -c.R[5]]; yaw = Math.atan2(dot(t, east), dot(t, north)) / DEG; }
    return { t: (c.i - first.i) / sol.fps, x: p.x, y: p.y, z: p.z, yaw: yaw + (o.heading || 0), pitch: Math.asin(Math.max(-1, Math.min(1, u))) / DEG, focal: (c.f * 36) / long,
      roll: Math.asin(Math.max(-1, Math.min(1, dot([c.R[0], c.R[1], c.R[2]], up)))) / DEG };
  });
  for (let i = 1; i < raw.length; i++) raw[i].yaw = raw[i - 1].yaw + ((((raw[i].yaw - raw[i - 1].yaw) % 360) + 540) % 360) - 180; // no jumps at north
  const samples = [];
  for (let t = 0, i = 0; t <= dur + 1e-6; t += 0.1) {
    while (i < raw.length - 2 && raw[i + 1].t < t) i++;
    const a = raw[i], b = raw[Math.min(raw.length - 1, i + 1)], f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0, mix = (k) => a[k] + (b[k] - a[k]) * f;
    samples.push({ t: r2(t), x: r2(mix('x')), y: r2(mix('y')), z: r2(mix('z')), yaw: r2((((mix('yaw') % 360) + 360) % 360)), pitch: r2(Math.max(-90, Math.min(45, mix('pitch')))), focal: r2(Math.max(8, Math.min(400, mix('focal')))) });
  }
  const tilt = o.tilt != null && Number.isFinite(o.tilt) ? o.tilt : tiltFound;
  return { samples, world, frames: frames.map((c) => c.i), first: first.i,
    info: { turn, tilt: r2(tilt), tiltHow: found.how, travel: r2(travelU * scale), height: r2(height), heightBy, sizeBy, groundSeen: heightU != null, personSeen: eye != null, scale, duration: r2(dur), roll: r2(median(raw.map((q) => Math.abs(q.roll)))),
      lens: r2(median(raw.map((q) => q.focal))), lensFrom: r2(raw[0].focal), lensTo: r2(raw[raw.length - 1].focal) },
    // the ground under a point of the picture in frame i (pixels of the working picture), or null if that sight line never lands
    groundUnder(i, px, py) {
      const c = sol.cams[i]; if (!c) return null;
      const C = local(centre(c)), dW = sight(c, px - sol.w / 2, py - sol.h / 2), dl = [dot(dW, east), dot(dW, up), dot(dW, north)], floor = -(height / scale);
      if (dl[1] > -0.02 * Math.hypot(...dl)) return null;
      const k = (floor - C[1]) / dl[1], p = toSet([C[0] + k * dl[0], 0, C[2] + k * dl[2]]);
      return { x: p[0] + ox, z: p[2] + oz, far: k * Math.hypot(...dl) * scale };
    },
  };
}

// A person the tracker followed, as a planned walk on the set. `placed` is what `placeClip` returned.
// Their feet are taken to be at the bottom of the box, on the ground. Returns the fields a thing needs
// ({ x, z, walk, pace, delay }) and `seen`, the seconds of the shot they were followed for; or null.
export function boxRoute(clip, placed, box, clock = 0) {
  const pts = [];
  box.frames.forEach((r, k) => {
    const i = box.f0 + k, g = placed.groundUnder(i, r.x + r.w / 2, r.y + r.h);
    if (g && g.far < 400) pts.push({ t: (i - placed.first) / clip.fps, x: g.x, z: g.z });
  });
  if (pts.length < 3) return null;
  const sm = pts.map((p, i) => { // a short average: the bottom of a followed box wobbles with every step (shorter towards the ends, so they stay put)
    const reach = Math.min(0.3, p.t - pts[0].t, pts[pts.length - 1].t - p.t) + 1e-6;
    let x = 0, z = 0, n = 0;
    for (let j = 0; j < pts.length; j++) if (Math.abs(pts[j].t - p.t) <= reach) { x += pts[j].x; z += pts[j].z; n++; }
    return { t: p.t, x: x / n, z: z / n };
  });
  const t0 = sm[0].t, t1 = sm[sm.length - 1].t, at = (t) => { let i = 0; while (i < sm.length - 2 && sm[i + 1].t < t) i++; const a = sm[i], b = sm[i + 1], f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))); return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }; };
  const stepT = Math.max(0.5, Math.min(1.5, (t1 - t0) / 3)), start = at(t0), walk = [];
  let prev = start, tp = t0;
  for (let t = t0 + stepT; t < t1 + stepT - 1e-6; t += stepT) {
    const tt = Math.min(t, t1), p = at(tt), len = Math.hypot(p.x - prev.x, p.z - prev.z), dt = tt - tp;
    if (dt < 0.05) break;
    if (len < 0.12 * dt) { if (walk.length) walk[walk.length - 1].wait = r2((walk[walk.length - 1].wait || 0) + dt); else walk.push({ x: r2(start.x + 0.02), z: r2(start.z), pace: 0.4, wait: r2(Math.max(0, dt - 0.05)) }); } // standing still
    else { walk.push({ x: r2(p.x), z: r2(p.z), pace: r2(Math.max(0.05, len / dt)) }); prev = p; }
    tp = tt;
  }
  if (!walk.length) return { x: r2(start.x), z: r2(start.z), walk: [], pace: 1.4, delay: r2(clock + t0), seen: [r2(t0), r2(t1)] };
  return { x: r2(start.x), z: r2(start.z), walk, pace: walk[0].pace, delay: r2(clock + t0), seen: [r2(t0), r2(t1)] };
}
