// Swoopera hair: the one place where the little people get more detail than they strictly need.
//
// The figures are deliberately simple, so their hair carries their character. Every style is sculpted from the same
// three pieces, all measured from the middle of the head (a ball 0.2 m in radius, face towards -z):
//   - a scalp: a shell that sits just outside the head and ends in a real hairline (high on the forehead, down
//     past the ears, lower at the nape), with fine grooves so it reads as combed strands. It can never cut into
//     the head, because every point of it is further out than the head is.
//   - locks: tapering ribbons of hair that follow a path (a fringe, a tail, a stray wisp), ridged along their length.
//   - extras: buns coiled from locks, plaits, curls, and the ribbons, scrunchies and flowers that go with them.
// Hair is coloured corner by corner in greys (grooves dark, a band of shine near the crown); the hair colour is
// the material's own colour, so one shape serves every colour. Accessories come back as a second shape, which
// the stage paints in the colour of the person's clothes.
//
// Each style is built once, the first time someone wears it, and shared by everyone who does.

import * as THREE from 'three';

const V3 = THREE.Vector3, DEG = Math.PI / 180, HEAD = 0.2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// A point on or around the head: `turn` degrees round from the face (90 = her left), `down` degrees from the crown.
const P = (turn, down, r = 0.216) => new V3(r * Math.sin(down * DEG) * Math.sin(turn * DEG), r * Math.cos(down * DEG), -r * Math.sin(down * DEG) * Math.cos(turn * DEG));

function builder() {
  const pos = [], nor = [], col = [], idx = [];
  return {
    count: () => pos.length / 3,
    vert(p, n, shade) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(shade, shade, shade); },
    quad(a, b, c, d) { idx.push(a, b, c, a, c, d); },
    // any ready-made three.js shape, moved into place
    add(geometry, matrix, shade = 1) {
      const base = pos.length / 3, g = geometry.clone().applyMatrix4(matrix), p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(shade, shade, shade); }
      for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    },
    done() {
      if (!idx.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx); g.computeBoundingSphere();
      return g;
    },
  };
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const at = (p, s = 1, rx = 0, ry = 0, rz = 0, sy = s, sz = s) => M.compose(p, Q.setFromEuler(E.set(rx, ry, rz)), new V3(s, sy, sz)).clone();
const BALL = new THREE.SphereGeometry(1, 12, 9), RING = new THREE.TorusGeometry(1, 0.32, 8, 20);
// A scrunchie: a ring lying flat against the head at point p.
const scrunchie = (T, p, size) => T.add(RING, new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), p.clone().normalize()), new V3(size, size, size)));

// The scalp. `line(turn)` gives how far down the hair grows at each side of the head, in degrees from the crown.
function scalp(B, { line, grooves = 30, swirl = 0.5, puff = 0.012, shine = 1 }) {
  const NU = 64, NV = 18, base = B.count(), p = new V3(), n = new V3();
  for (let i = 0; i <= NU; i++) {
    const turn = (i / NU) * 360, edge = line(turn);
    for (let j = 0; j <= NV; j++) {
      const down = (j / NV) * edge, ridge = Math.sin((turn * DEG) * grooves + down * DEG * swirl * 6);
      const r = HEAD + 0.009 + puff * Math.cos(Math.min(90, down) * DEG) ** 2 + 0.0035 * ridge * smooth(0, 14, down);
      p.copy(P(turn, down, r)); n.copy(p).normalize();
      const gloss = 1 + 0.3 * shine * Math.exp(-(((down - 38) / 11) ** 2));
      B.vert(p, n, (0.8 + 0.14 * ridge * smooth(0, 14, down)) * gloss * (1 - 0.12 * smooth(60, 130, down)));
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = base + i * (NV + 1) + j, b = a + NV + 1; B.quad(a, a + 1, b + 1, b); }
}
// Hairlines: how far down the hair grows, from the forehead (turn 0) round to the nape (turn 180).
const hairline = (front, side, back) => (turn) => { const a = (1 - Math.cos(turn * DEG)) / 2; return front + (side - front) * smooth(0.04, 0.5, a) + (back - side) * smooth(0.5, 1, a); };

// A lock: a ribbon of hair along a path, widest near its root and tapering to a point, with ridges along it.
// `w` is its half-width; `flat` how thin it is compared with its width; `hub` the point it bulges away from.
function lock(B, pts, w, { flat = 0.42, root = 0.55, blunt = 0, hub = null, shade = 1, segs = 14 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts), SIDES = 9, base = B.count();
  const p = new V3(), t = new V3(), n = new V3(), b = new V3(), out = new V3(), v = new V3(), nn = new V3();
  for (let i = 0; i <= segs; i++) {
    const s = i / segs;
    curve.getPoint(s, p); curve.getTangent(s, t);
    if (hub) out.subVectors(p, hub); else out.set(p.x, Math.max(0, p.y) * 1.0, p.z); // away from the head, or straight out from the neck below it
    if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
    n.copy(out).addScaledVector(t, -out.dot(t));
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0).addScaledVector(t, -t.y);
    n.normalize(); b.crossVectors(t, n);
    const taper = (root + (1 - root) * smooth(0, 0.22, s)) * Math.max(0.02, (1 - s ** 3) ** 0.7 * (1 - blunt) + blunt * (s < 0.97 ? 1 : 0.05));
    const glow = 1 + 0.28 * Math.exp(-(((s - 0.3) / 0.16) ** 2));
    for (let j = 0; j < SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2, ridge = 1 + 0.14 * Math.cos(3 * a), ca = Math.cos(a), sa = Math.sin(a);
      v.copy(p).addScaledVector(b, ca * w * taper * ridge).addScaledVector(n, sa * w * flat * taper * ridge + w * flat * taper * 0.9);
      nn.set(0, 0, 0).addScaledVector(b, ca * flat).addScaledVector(n, sa).normalize();
      B.vert(v, nn, shade * (0.78 + 0.16 * Math.cos(3 * a)) * glow * (1 - 0.2 * s));
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < SIDES; j++) { const a = base + i * SIDES + j, c = base + i * SIDES + ((j + 1) % SIDES); B.quad(a, c, c + SIDES, a + SIDES); }
}

// ---- pieces shared by several styles ---------------------------------------------------------------------

// A fringe swept across the forehead from a parting, stopping above the eyes.
function sweptFringe(B, R, part = 24, from = -62, to = 52, n = 9) {
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1), end = from + (to - from) * f, drop = 60 + 9 * Math.sin(f * Math.PI) + R() * 4;
    lock(B, [P(part, 9, 0.224), P(part + (end - part) * 0.45, 30, 0.231), P(end * 0.9 + part * 0.1, drop - 14, 0.229), P(end, drop, 0.224)], 0.03 + R() * 0.008, { flat: 0.3, root: 0.8 });
  }
}
// A straight fringe cut level across the brow.
function bluntFringe(B, R, half = 52, n = 11) {
  for (let i = 0; i < n; i++) { const turn = -half + (2 * half * i) / (n - 1); lock(B, [P(turn * 0.35, 7, 0.224), P(turn * 0.8, 34, 0.232), P(turn, 64 + R() * 2.5, 0.226)], 0.028, { flat: 0.32, root: 0.8, blunt: 0.75 }); }
}
// A few short wisps on the forehead and two long strands framing the face.
function wisps(B, R, long = true) {
  for (const turn of [-34, -14, 10, 30]) lock(B, [P(turn * 0.7, 30, 0.222), P(turn, 46, 0.226), P(turn + 5, 55 + R() * 5, 0.223)], 0.01, { flat: 0.5, root: 0.7 });
  if (long) for (const sg of [-1, 1]) {
    const a = P(sg * 52, 92, 0.222);
    lock(B, [P(sg * 26, 24, 0.223), P(sg * 46, 56, 0.229), a, new V3(a.x * 1.04, -0.09, a.z * 1.02), new V3(a.x * 1.0, -0.16, a.z * 1.12)], 0.014, { flat: 0.55, root: 0.7 });
  }
}
// A loose strand that leaves the head at (turn, down) and hangs `len` metres in a soft corkscrew, staying just
// clear of the face and neck all the way down.
let LOOSE = null, loosed = 0; // while a style is being built: loose strands go into a shape of their own, so they can sway
function tendril(B, R, turn, down, len, w = 0.011, twist = 1) {
  if (LOOSE) { B = LOOSE; loosed++; }
  const top = P(turn, down, 0.232), u = new V3(top.x, 0, top.z).normalize(), t = new V3(-u.z, 0, u.x), pts = [P(turn, Math.max(8, down - 9), 0.226), top], ph = R() * 6.28, N = 9; // the root is short, tucked under the hair above it
  for (let i = 1; i <= N; i++) {
    const y = top.y - (len * i) / N, a = ph + i * 1.25 * twist, amp = 0.012 + 0.016 * (i / N), r = Math.max(0.125, Math.sqrt(Math.max(0, 0.04 - y * y))) + 0.028;
    pts.push(new V3().addScaledVector(u, r + amp * Math.cos(a)).addScaledVector(t, amp * Math.sin(a)).setY(y));
  }
  lock(B, pts, w, { flat: 0.55, root: 0.7, segs: 30 });
}
// Hair gathered up: a broad lock combed from the hairline at (turn, down) over the curve of the head to the point
// `to`, lifting a little off the scalp on the way. Laid side by side these make a swept-up, sculpted head of hair.
function sweep(B, turn, down, to, w, shade = 1) {
  const a = P(turn, down, 1), b = to.clone().normalize(), ang = a.angleTo(b), pts = [];
  for (let i = 0; i <= 5; i++) {
    const s = i / 5, k = Math.sin(ang);
    pts.push(a.clone().multiplyScalar(Math.sin((1 - s) * ang) / k).addScaledVector(b, Math.sin(s * ang) / k).multiplyScalar(0.229 + 0.02 * Math.sin(Math.PI * Math.min(1, s * 1.15))));
  }
  lock(B, pts, w, { flat: 0.3, root: 0.9, shade, segs: 18 });
}
// A bun coiled from three locks round a core, with stray ends sticking out of it.
function bun(B, R, c, size, strays = 7) {
  const up = c.clone().normalize(), e1 = new V3(1, 0, 0).addScaledVector(up, -up.x).normalize(), e2 = new V3().crossVectors(up, e1);
  B.add(BALL, at(c, size * 0.95, 0, 0, 0, size * 0.88, size * 0.95), 0.8);
  for (let k = 0; k < 4; k++) { // bands of hair wound round the ball, each at its own slant
    const pts = [], tilt = (k - 1.5) * 0.5;
    for (let i = 0; i <= 12; i++) { const s = i / 12, a = k * 1.7 + s * 5.4; pts.push(c.clone().addScaledVector(e1, Math.cos(a) * size * 0.8).addScaledVector(e2, Math.sin(a) * size * 0.8 * Math.cos(tilt)).addScaledVector(up, Math.sin(a) * size * 0.72 * Math.sin(tilt) + (s - 0.5) * size * 0.35)); }
    lock(B, pts, size * 0.27, { flat: 0.4, root: 0.15, hub: c, segs: 28 });
  }
  for (let i = 0; i < strays; i++) { // loose ends
    const a = R() * 6.28, dir = new V3().addScaledVector(e1, Math.cos(a)).addScaledVector(e2, Math.sin(a)).addScaledVector(up, 0.3 + R() * 0.8).normalize(), len = size * (0.5 + R() * 0.6);
    const bend = new V3().crossVectors(dir, up).multiplyScalar((R() - 0.5) * len * 1.2);
    lock(B, [c.clone().addScaledVector(dir, size * 0.8), c.clone().addScaledVector(dir, size * 0.8 + len * 0.55).addScaledVector(bend, 0.4), c.clone().addScaledVector(dir, size * 0.8 + len).add(bend).addScaledVector(up, -len * 0.35)], 0.0075, { flat: 0.7, root: 1, hub: c, segs: 8 });
  }
}
// A bow: two loops, a knot and two tails.
function bow(T, c, s, ry = 0) {
  for (const sg of [-1, 1]) { T.add(BALL, at(c.clone().add(new V3(sg * s * 0.95, 0, 0).applyAxisAngle(new V3(0, 1, 0), ry)), s, 0, ry, sg * 0.35, s * 0.62, s * 0.34)); T.add(BALL, at(c.clone().add(new V3(sg * s * 0.5, -s * 1.0, 0).applyAxisAngle(new V3(0, 1, 0), ry)), s * 0.3, 0, ry, sg * 0.45, s * 0.75, s * 0.14)); }
  T.add(BALL, at(c, s * 0.36));
}
function flower(T, c, s) { for (let i = 0; i < 5; i++) T.add(BALL, at(c.clone().add(new V3(Math.cos(i * 1.257) * s, Math.sin(i * 1.257) * s, 0).applyQuaternion(Q.setFromUnitVectors(new V3(0, 0, 1), c.clone().normalize()))), s * 0.62), 1); T.add(BALL, at(c.clone().multiplyScalar(1.03), s * 0.5), 1.6); }

// ---- the styles ------------------------------------------------------------------------------------------

const STYLES = {
  // Pulled up into a knot that is coming undone: stray ends, loose strands by the face, a scrunchie and a hair stick.
  bun(B, T, R) {
    scalp(B, { line: hairline(50, 97, 118), grooves: 38, swirl: 0.15, puff: 0.02 });
    wisps(B, R, false);
    // the hair is combed up from the hairline all the way round and gathered into the bun
    const edge = hairline(50, 97, 118), knot = P(180, 20, 1);
    for (const [turn, w] of [[52, 0.05], [76, 0.055], [100, 0.058], [124, 0.058], [146, 0.055], [166, 0.05]]) for (const sg of [-1, 1]) sweep(B, sg * turn, edge(turn) - 5, knot, w, 0.92 + 0.14 * R());
    sweep(B, 180, edge(180) - 5, knot, 0.05, 1.02);
    // twisty wisps that have escaped it: two by each cheek, one behind each ear, and soft curls along the nape
    for (const sg of [-1, 1]) { tendril(B, R, sg * 50, 60, 0.27, 0.012, sg); tendril(B, R, sg * 66, 66, 0.2, 0.009, -sg); tendril(B, R, sg * 104, 84, 0.17, 0.009, sg); tendril(B, R, sg * 138, 104, 0.12, 0.008, -sg); tendril(B, R, sg * 164, 110, 0.1, 0.0075, sg); }
    tendril(B, R, 180, 112, 0.085, 0.0075);
    sweptFringe(B, R, 20, -66, 58, 11); // a full fringe swept to both sides of a parting, down to the brow
    const c = P(180, 20, 0.305);
    bun(B, R, c, 0.118, 12);
    scrunchie(T, P(180, 20, 0.228), 0.062);
    const stick = new THREE.CylinderGeometry(0.008, 0.005, 0.36, 6);
    T.add(stick, at(c.clone().add(new V3(0, 0.012, 0)), 1, 0.25, 0, 1.05)); T.add(BALL, at(c.clone().add(new V3(-0.156, 0.102, 0.0)), 0.018));
  },
  // Long loose waves down the back, a fringe swept to one side.
  long(B, T, R) {
    scalp(B, { line: hairline(50, 100, 124), swirl: 0.6 });
    sweptFringe(B, R);
    for (let i = 0; i < 17; i++) {
      const f = i / 16, turn = 78 + f * 204, sx = Math.sin(turn * DEG), back = -Math.cos(turn * DEG), ph = R() * 6, len = 0.5 + 0.14 * Math.sin(f * Math.PI) + R() * 0.05;
      const pts = [P(turn, 26, 0.226), P(turn, 62, 0.236), P(turn, 96, 0.238)];
      for (let k = 1; k <= 5; k++) { const y = -0.03 - (len * k) / 5, wave = 0.02 * Math.sin(k * 1.5 + ph); pts.push(new V3(sx * (0.205 - 0.012 * k) + wave, y, 0.1 + back * 0.12 + 0.022 * k * smooth(0, 3, k) + Math.abs(sx) * 0.02 + wave * 0.5)); }
      lock(B, pts, 0.045 + R() * 0.012, { flat: 0.34, root: 0.7, segs: 22 });
    }
    for (const sg of [-1, 1]) { const a = P(sg * 62, 94, 0.226); lock(B, [P(sg * 40, 26, 0.226), P(sg * 58, 60, 0.236), a, new V3(a.x * 1.03, -0.1, a.z * 0.9), new V3(a.x * 0.98, -0.17, a.z * 0.75)], 0.026, { flat: 0.4, root: 0.7 }); }
    flower(T, P(-74, 52, 0.243), 0.024);
  },
  // A high ponytail that swings out and down, tied with a ribbon bow.
  pony(B, T, R) {
    scalp(B, { line: hairline(50, 97, 118), grooves: 38, swirl: 0.15, puff: 0.008 });
    sweptFringe(B, R, -20, 58, -50, 8);
    const c = P(180, 34, 0.232);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * 6.28, ox = Math.cos(a) * 0.03, oy = Math.sin(a) * 0.03, ph = R() * 6, len = 0.36 + R() * 0.1;
      lock(B, [c.clone(), new V3(ox * 0.6, c.y + 0.07 + oy * 0.5, c.z + 0.07), new V3(ox * 1.5, c.y + 0.03 + oy, c.z + 0.15), new V3(ox * 1.8 + 0.012 * Math.sin(ph), c.y - len * 0.5 + oy, c.z + 0.17), new V3(ox * 1.3 + 0.02 * Math.sin(ph + 2), c.y - len + oy, c.z + 0.13 + 0.03 * Math.cos(ph))], 0.024, { flat: 0.9, root: 0.6, segs: 20, hub: new V3(0, c.y - 0.15, c.z + 0.12) });
    }
    scrunchie(T, P(180, 34, 0.236), 0.04);
    bow(T, c.clone().add(new V3(0, 0.05, 0.03)), 0.055);
  },
  // A bob cut level with the jaw, ends turned under, with a straight fringe and a clip.
  bob(B, T, R) {
    scalp(B, { line: hairline(50, 96, 112), swirl: 0.3, puff: 0.016 });
    bluntFringe(B, R);
    for (let i = 0; i < 23; i++) {
      const turn = 58 + (i / 22) * 244, end = P(turn, 108, 0.25);
      lock(B, [P(turn, 20, 0.226), P(turn, 56, 0.242), P(turn, 88, 0.252), end, new V3(end.x * 0.9, end.y - 0.035, end.z * 0.9)], 0.04, { flat: 0.34, root: 0.7, blunt: 0.6, segs: 16 });
    }
    T.add(BALL, at(P(-56, 50, 0.246), 0.03, 0, 0.9, 0.5, 0.011, 0.011)); T.add(BALL, at(P(-50, 57, 0.245), 0.03, 0, 0.8, 0.5, 0.011, 0.011));
  },
  // Two plaits brought forward over the shoulders, each finished with a bow.
  braids(B, T, R) {
    scalp(B, { line: hairline(50, 99, 120), grooves: 34, swirl: 0.1 });
    sweptFringe(B, R, 0, -56, 56, 9);
    for (const sg of [-1, 1]) {
      const top = P(sg * 100, 104, 0.226);
      for (let k = 0; k < 11; k++) {
        const f = k / 10, y = top.y - 0.03 - f * 0.4, x = sg * (0.19 - 0.075 * smooth(0, 0.5, f)), z = top.z - 0.19 * smooth(0, 0.45, f), s = 0.04 * (1 - 0.35 * f);
        B.add(BALL, at(new V3(x + (k % 2 ? 0.014 : -0.014), y, z), s, 0.3, 0, k % 2 ? 0.7 : -0.7, s * 0.8, s * 0.82), 0.82 + 0.3 * (k % 2));
      }
      const end = new V3(sg * 0.115, top.y - 0.46, top.z - 0.19);
      lock(B, [end.clone().add(new V3(0, 0.02, 0)), end.clone().add(new V3(0, -0.04, -0.005)), end.clone().add(new V3(sg * 0.01, -0.09, 0.0))], 0.024, { flat: 0.8, root: 1, hub: new V3(end.x, end.y - 0.04, end.z + 0.2) });
      bow(T, end.clone().add(new V3(0, 0, -0.022)), 0.036);
    }
  },
  // Two buns high on the head, with wisps and long strands by the face.
  buns(B, T, R) {
    scalp(B, { line: hairline(50, 98, 120), grooves: 36, swirl: 0.1, puff: 0.008 });
    bluntFringe(B, R, 44, 9); wisps(B, R, true);
    for (const sg of [-1, 1]) { const c = P(sg * 105, 36, 0.292); bun(B, R, c, 0.078, 4); scrunchie(T, P(sg * 105, 36, 0.23), 0.05); }
  },
  // A cloud of curls held back by a band.
  curls(B, T, R) {
    scalp(B, { line: hairline(52, 96, 116), grooves: 0, puff: 0.01, shine: 0 });
    const line = hairline(50, 104, 126);
    for (let i = 0; i < 150; i++) {
      const y = 1 - (i + 0.5) / 150 * 1.62, down = Math.acos(Math.max(-1, y)) / DEG, turn = (i * 137.508) % 360;
      if (down > line(turn)) continue;
      const big = 0.05 + R() * 0.028, r = 0.235 + 0.045 * smooth(10, 70, down) * (1 - 0.5 * smooth(95, 125, down)) + R() * 0.012;
      B.add(BALL, at(P(turn, down, r), big, R() * 3, R() * 3, 0, big * 0.9, big), 0.72 + R() * 0.42);
    }
    for (let i = 0; i < 9; i++) { const turn = -50 + i * 12.5; B.add(BALL, at(P(turn, 50 + R() * 6, 0.232), 0.036 + R() * 0.012), 0.8 + R() * 0.35); }
    T.add(new THREE.TorusGeometry(0.236, 0.017, 6, 40, Math.PI * 1.25), at(new V3(0, 0.035, -0.01), 1, 1.18, 0, -Math.PI * 0.125));
    bow(T, P(-58, 44, 0.275), 0.04, 0.9);
  },
  // Short and feathered, with a flower tucked over one ear.
  pixie(B, T, R) {
    scalp(B, { line: hairline(50, 90, 108), swirl: 0.9, puff: 0.014 });
    for (let i = 0; i < 12; i++) { const f = i / 11, end = -66 + f * 118; lock(B, [P(30, 10, 0.224), P(30 + (end - 30) * 0.5, 30, 0.234), P(end, 52 + 10 * Math.sin(f * 3.1) + R() * 5, 0.228)], 0.027, { flat: 0.34, root: 0.85 }); }
    for (let i = 0; i < 16; i++) { const turn = 70 + (i / 15) * 220, edge = hairline(50, 90, 108)(turn); lock(B, [P(turn, edge - 34, 0.226), P(turn + 4, edge - 12, 0.234), P(turn + 9, edge + 6 + R() * 5, 0.236)], 0.024, { flat: 0.4, root: 0.9 }); }
    flower(T, P(-80, 60, 0.243), 0.026);
  },
  // A short crop, brushed up and across at the front.
  crop(B, T, R) {
    scalp(B, { line: hairline(48, 84, 104), swirl: 0.7, puff: 0.014 });
    for (let i = 0; i < 10; i++) { const f = i / 9, end = -50 + f * 96; lock(B, [P(end * 0.5, 22, 0.224), P(end * 0.8, 36, 0.24), P(end + 8, 44 + R() * 5, 0.25)], 0.027, { flat: 0.4, root: 0.9, segs: 9 }); }
  },
};

const cache = new Map();
// The shapes for a hairstyle: `hair` (take the hair colour) and `trim` (ribbons and the like, or null).
export function hairGeometry(style) {
  const id = STYLES[style] ? style : 'crop';
  if (!cache.has(id)) {
    const B = builder(), T = builder();
    LOOSE = builder(); loosed = 0;
    STYLES[id](B, T, rng(id.length * 977 + id.charCodeAt(0)));
    cache.set(id, { hair: B.done(), trim: T.done(), loose: loosed ? LOOSE.done() : null }); // `loose`: strands that hang free of the head
    LOOSE = null;
  }
  return cache.get(id);
}
