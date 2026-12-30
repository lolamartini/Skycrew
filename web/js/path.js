// Swoopera flight maths: turning keyframes into a smooth flight, and checking that a drone can fly it.
// Pure functions, no drawing, so they can be tested on their own (see web/tests.html).

import { strideOf } from './gait.js';
import { KINDS, dimsOf, shotDuration, fovs } from './model.js';
import { WALLS, modelHit, isPlace, unseenIn, roofIn, insidePlace } from './outline.js';

// The landscape the flight happens in. Flat until a location is set (see terrain.js).
let ground = () => 0, sceneryHit = null;
let world_ = null;
export const worldNow = () => world_;
export function setWorld(world) { world_ = world || null; ground = world ? world.ground : () => 0; sceneryHit = world ? world.hit : null; }
export const groundAt = (x, z) => ground(x, z);
// The shape of the picture (width divided by height), needed to know where in the frame a subject falls.
let picture = 16 / 9;
export function setPicture(aspect) { picture = aspect || 16 / 9; }

export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const norm360 = (d) => ((d % 360) + 360) % 360;

// ---- planned motion: people, cars, birds and bees move along a route of points
//
// A thing's route starts at its mark (x, z, and y = height above the ground for things that fly) and passes
// through `walk`: points { x, z, y?, wait?, pace? }. `pace` is metres a second (a point's own pace is the speed
// on the way to that point), `delay` is how long it waits before
// setting off, `smooth` rounds the corners, and `repeat` says what happens at the end: nothing ('once'),
// straight back to the start and round again ('loop'), or back the way it came ('ping').
const hermite = (p0, p1, p2, p3, s) => 0.5 * (2 * p1 + (p2 - p0) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s * s + (3 * p1 - p0 - 3 * p2 + p3) * s * s * s);
const routes = new WeakMap();
function signature(th) {
  let n = (th.size || 1) * 47 + th.x * 3 + th.z * 5 + (th.y || 0) * 7 + (th.pace || 1.4) * 11 + (th.smooth ? 13 : 0) + (th.repeat === 'loop' ? 17 : th.repeat === 'ping' ? 19 : 0) + th.walk.length * 23;
  for (let i = 0; i < th.walk.length; i++) { const p = th.walk[i]; n += (p.x * 29 + p.z * 31 + (p.y || 0) * 37 + (p.wait || 0) * 41 + (p.pace || 0) * 43) * (i + 1.5); }
  return n;
}
// The route as straight legs with the time each one starts, the time the thing arrives at each point, and the
// time one full pass takes. Worked out once and remembered until the thing changes.
export function routeOf(th) {
  if (!th.walk || !th.walk.length) return null;
  const sig = signature(th), had = routes.get(th);
  if (had && had.sig === sig) return had;
  const loop = th.repeat === 'loop', usual = th.pace || 1.4;
  const P = [{ x: th.x, z: th.z, y: th.y || 0, wait: 0 }, ...th.walk.map((p) => ({ x: p.x, z: p.z, y: p.y || 0, wait: p.wait || 0, pace: p.pace }))];
  if (loop) P.push({ ...P[0] });
  const n = P.length, at = (i) => (loop ? P[(((i % (n - 1)) + n - 1) % (n - 1))] : P[clamp(i, 0, n - 1)]);
  const legs = [], arrive = [];
  const tall = th.kind === 'person' ? th.size || 1 : 1; let C = 0; // C: how far through their strides they are, in radians
  let T = 0, D = 0, heading = null, run = 0, vLast = null; // `run`: index of the first leg since the last pause
  for (let i = 0; i < n - 1; i++) {
    const a = P[i], b = P[i + 1], v = Math.max(0.05, b.pace || usual);
    const cuts = th.smooth && n > 2 ? 24 : 1;
    // a curve arrives at a pause, and leaves it, in a straight line: nobody swerves towards where they will go next
    const p0 = a.wait > 0 ? { x: 2 * a.x - b.x, y: 2 * a.y - b.y, z: 2 * a.z - b.z } : at(i - 1), p3 = b.wait > 0 ? { x: 2 * b.x - a.x, y: 2 * b.y - a.y, z: 2 * b.z - a.z } : at(i + 2);
    let prev = a;
    for (let j = 1; j <= cuts; j++) {
      const s = j / cuts, q = j === cuts ? b : { x: hermite(p0.x, a.x, b.x, p3.x, s), y: Math.max(0, hermite(p0.y, a.y, b.y, p3.y, s)), z: hermite(p0.z, a.z, b.z, p3.z, s) };
      const len = Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
      if (len > 1e-6) {
        if (Math.hypot(q.x - prev.x, q.z - prev.z) > 1e-6) heading = norm360(Math.atan2(q.x - prev.x, -(q.z - prev.z)) / DEG);
        // on a smooth route a change of pace comes on gradually, over the first third of the way to the next point
        const k = Math.min(1, (s - 0.5 / cuts) / 0.34), vj = th.smooth && vLast != null && !(a.wait > 0) ? vLast + (v - vLast) * k * k * (3 - 2 * k) : v;
        legs.push({ a: prev, b: q, t0: T, dt: len / vj, heading, d0: D, len, c0: C, dc: (len * Math.PI * 2) / (strideOf(vj / tall) * tall) }); C += legs[legs.length - 1].dc;
        T += len / vj; D += len;
      }
      prev = q;
    }
    arrive.push(T); vLast = v;
    if (b.wait > 0 || i === n - 2) { for (let k = run; k < legs.length; k++) { legs[k].r0 = legs[run].t0; legs[k].r1 = T; } run = legs.length; }
    T += b.wait;
  }
  // on a smooth route a leg also knows the heading of the leg after it, so turns are gradual
  // (within one run; after a pause it keeps facing the way it arrived, and turns just before it sets off again)
  for (let k = 0; k < legs.length; k++) {
    const g = legs[k], nx = legs[k + 1] || (loop ? legs[0] : null);
    g.next = nx; g.h1 = nx && nx.heading != null && (nx.r0 === g.r0 || g.r1 === nx.t0) ? nx.heading : g.heading;
  }
  if (loop) arrive.pop();
  const R = { sig, legs, arrive, total: T };
  routes.set(th, R);
  return R;
}
// How big a thing is at time t. `grow` ({ to, start, time }) takes it steadily from its own size to another, so a tree
// can grow while the film runs.
export function sizeAt(th, t = 0) {
  const a = th.size || 1, g = th.grow;
  return g ? a + (g.to - a) * Math.min(1, Math.max(0, (t - (g.start || 0)) / (g.time > 0 ? g.time : 1e-9))) : a;
}
// Where a person or thing is at time t: x, z, y (height above the ground) and `heading`, the compass direction
// it is moving in (null if it never moves).
export function thingAt(th, t = 0) {
  const R = routeOf(th);
  if (!R || !R.legs.length) return { x: th.x, z: th.z, y: th.y || 0, heading: null, moving: false, dist: 0, step: 0, speed: 0, still: 1e9, until: 1e9 };
  let u = Math.max(0, t - (th.delay || 0)), back = false;
  if (th.repeat === 'loop') u %= R.total;
  else if (th.repeat === 'ping') { u %= 2 * R.total; if (u > R.total) { u = 2 * R.total - u; back = true; } }
  let g = legAt(R.legs, u);
  if (th.smooth && u > g.r0 && u < g.r1) { // ease away from a stop and into the next one, instead of jumping to full speed
    const span = g.r1 - g.r0, a = Math.min(0.45, 1.2 / span), v = 1 / (1 - a), q = (u - g.r0) / span;
    u = g.r0 + span * (q < a ? (v * q * q) / (2 * a) : q > 1 - a ? 1 - (v * (1 - q) * (1 - q)) / (2 * a) : v * (q - a / 2));
    g = legAt(R.legs, u);
  }
  const f = Math.min(1, (u - g.t0) / g.dt);
  let heading = g.heading;
  if (heading != null) {
    if (th.smooth) {
      heading = norm360(heading + angDiff(g.h1, heading) * f);
      if (f >= 1 && g.next && g.next.heading != null && g.next.t0 > u) { const w = Math.min(1, Math.max(0, 1 - (g.next.t0 - u) / 0.9)); heading = norm360(heading + angDiff(g.next.heading, heading) * w * w * (3 - 2 * w)); }
    }
    if (back) heading = norm360(heading + 180);
    // `face`: once it has arrived at the end of its route, it turns to this compass heading
    if (th.face != null && !th.repeat?.match(/loop|ping/) && u >= R.total) { const w = Math.min(1, (u - R.total) / 0.8); heading = norm360(heading + angDiff(th.face, heading) * w * w * (3 - 2 * w)); }
  }
  return { x: g.a.x + (g.b.x - g.a.x) * f, z: g.a.z + (g.b.z - g.a.z) * f, y: g.a.y + (g.b.y - g.a.y) * f, heading,
    moving: f < 1 && t > (th.delay || 0), dist: g.d0 + g.len * f, step: g.c0 + g.dc * f, speed: g.len / g.dt,
    // `still`: seconds since it stopped; `until`: seconds before it moves again (both 0 while it moves)
    still: f >= 1 ? u - (g.t0 + g.dt) : t > (th.delay || 0) ? 0 : 1e9, until: f >= 1 ? (g.next && !back ? Math.max(0, g.next.t0 - u) : 1e9) : t > (th.delay || 0) ? 0 : (th.delay || 0) - t }; // `dist`: metres travelled, for the walking stride
}
function legAt(legs, u) {
  let lo = 0, hi = legs.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (legs[m].t0 <= u) lo = m; else hi = m - 1; }
  return legs[lo];
}
// The point on a thing the camera looks at (chest height on a person), at time t.
export function aimAt(th, t = 0) {
  const p = thingAt(th, t), k = dimsOf(th);
  return { x: p.x, y: ground(p.x, p.z) + p.y + k.aim * sizeAt(th, t), z: p.z };
}

// Move, raise or turn a whole shot: every keyframe, and the recording it came from. `turn` is in degrees, clockwise from
// above, about `pivot` (the middle of the keyframes unless given).
export function shiftShot(shot, { dx = 0, dy = 0, dz = 0, turn = 0 }, pivot = middleOf(shot)) {
  const c = Math.cos(turn * DEG), s = Math.sin(turn * DEG), r = (v) => Math.round(v * 1000) / 1000;
  const put = (x, z) => [r(pivot.x + (x - pivot.x) * c - (z - pivot.z) * s + dx), r(pivot.z + (x - pivot.x) * s + (z - pivot.z) * c + dz)];
  for (const k of shot.keys) { [k.x, k.z] = put(k.x, k.z); k.y = r(k.y + dy); k.yaw = r(norm360(k.yaw + turn)); }
  if (shot.source) for (const q of shot.source.samples) { [q[1], q[3]] = put(q[1], q[3]); q[2] = r(q[2] + dy); q[4] = r(norm360(q[4] + turn)); }
  return shot;
}
export function middleOf(shot) {
  const m = (k) => { const v = shot.keys.map((q) => q[k]); return (Math.min(...v) + Math.max(...v)) / 2; };
  return shot.keys.length ? { x: m('x'), y: m('y'), z: m('z') } : { x: 0, y: 0, z: 0 };
}

// Smallest signed difference between two headings, in degrees.
export const angDiff = (a, b) => ((((a - b + 540) % 360) + 360) % 360) - 180; // the short way from b to a, -180 to 180, whatever the size of the angles

export function dirFromYawPitch(yaw, pitch) {
  const y = yaw * DEG, p = pitch * DEG;
  return { x: Math.sin(y) * Math.cos(p), y: Math.sin(p), z: -Math.cos(y) * Math.cos(p) };
}

// Heading and tilt needed to look from one point at another. yaw is null when looking straight up or down.
export function yawPitchTo(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const h = Math.hypot(dx, dz);
  return { yaw: h < 1e-6 ? null : norm360(Math.atan2(dx, -dz) / DEG), pitch: Math.atan2(dy, h) / DEG };
}

// Heading and tilt that put a target somewhere other than the middle of the picture. `u` and `v` run from -1 to 1
// across and up the frame (so -1/3 is the left third line). Exact at any tilt: the camera direction is solved so
// that the target lands on that spot.
export function aimPlaced(from, to, focal, u, v) {
  const yp = yawPitchTo(from, to);
  if (yp.yaw === null || (!u && !v)) return yp;
  const f = fovs(focal, picture), a = u * Math.tan(f.h / 2), b = v * Math.tan(f.v / 2);
  const pitch = Math.asin(clamp((Math.sin(yp.pitch * DEG) * Math.sqrt(1 + a * a + b * b)) / Math.sqrt(1 + b * b), -1, 1)) - Math.atan(b);
  return { yaw: norm360(yp.yaw - Math.atan2(a, Math.cos(pitch) - b * Math.sin(pitch)) / DEG), pitch: pitch / DEG };
}
// Where a point falls in the picture of a pose: u, v from -1 to 1 inside the frame, `ahead` in metres.
export function inPicture(pose, p) {
  const y = pose.yaw * DEG, t = pose.pitch * DEG, dx = p.x - pose.x, dy = p.y - pose.y, dz = p.z - pose.z;
  const ahead = dx * Math.sin(y) * Math.cos(t) + dy * Math.sin(t) - dz * Math.cos(y) * Math.cos(t), f = fovs(pose.focal, picture);
  const right = dx * Math.cos(y) + dz * Math.sin(y), up = -dx * Math.sin(y) * Math.sin(t) + dy * Math.cos(t) + dz * Math.cos(y) * Math.sin(t);
  return { ahead, u: right / ahead / Math.tan(f.h / 2), v: up / ahead / Math.tan(f.v / 2) };
}

// Smooth curve through values at given times (cubic Hermite, Catmull-Rom tangents).
// The first and last tangents are zero, so every move starts and ends gently, unless `roll` ({ in, out }) says the
// drone is already moving when the shot begins, or still moving when it ends: then the curve carries straight on.
// `bend` scales the tangent at each knot: 1 is natural, 0 makes the path stop and turn there, 2 sweeps wide.
function curve(times, vals, t, bend, roll) {
  const n = times.length;
  if (n === 0) return 0;
  if (n === 1 || t <= times[0]) return vals[0];
  if (t >= times[n - 1]) return vals[n - 1];
  let i = 0;
  while (i < n - 2 && times[i + 1] <= t) i++;
  const h = times[i + 1] - times[i];
  if (h <= 0) return vals[i + 1];
  const mid = (j) => ((vals[j + 1] - vals[j - 1]) / (times[j + 1] - times[j - 1])) * (bend ? bend[j] : 1);
  const edge = (j, k) => { const s = (vals[k] - vals[j]) / (times[k] - times[j]); return n < 3 ? s : 2 * s - mid(k); }; // the slope a smooth curve would have at its end
  const tan = (j) => (j === 0 ? (roll && roll.in ? edge(0, 1) : 0) : j === n - 1 ? (roll && roll.out ? edge(n - 1, n - 2) : 0) : mid(j));
  const s = (t - times[i]) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * vals[i] + (s3 - 2 * s2 + s) * h * tan(i)
    + (-2 * s3 + 3 * s2) * vals[i + 1] + (s3 - s2) * h * tan(i + 1);
}

// Prepared arrays for one shot, so the curve isn't rebuilt for every sample.
export function prepare(shot) {
  if (shot.flow && shot.keys.length > 1) { const F = flowOf(shot); if (F) return F; }
  return arrays(shot);
}
function arrays(shot) {
  const k = shot.keys;
  const yaw = [];
  for (let i = 0; i < k.length; i++) yaw.push(i ? yaw[i - 1] + angDiff(k[i].yaw, k[i - 1].yaw) : k[i].yaw);
  return {
    t: k.map((a) => a.t), x: k.map((a) => a.x), y: k.map((a) => a.y), z: k.map((a) => a.z),
    focal: k.map((a) => a.focal), pitch: k.map((a) => a.pitch), yaw, bend: k.map((a) => a.bend ?? 1), roll: shot.roll,
  };
}

// ---- even speed: `shot.flow` = { in, out }
// The keyframes then say where the drone goes, not when. It gathers speed over the first `in` seconds, keeps one speed
// all the way, and slows down over the last `out` seconds. The path is measured once, as a table of distance along
// it; a moment of the shot becomes a distance, and the distance a place on the path. A turn on the spot or a zoom
// counts as a little distance, so it takes time as well.
const FINE = 24, flows = new WeakMap();
// Share of the way covered at time t, of a move of T seconds that eases in over a and out over b.
function covered(t, T, a, b) {
  const c = 1 / (T - a / 2 - b / 2), ramp = (x, w) => { const q = clamp(x / w, 0, 1); return c * w * (q * q * q - (q * q * q * q) / 2); };
  if (t <= 0) return 0;
  if (t >= T) return 1;
  if (a > 0 && t < a) return ramp(t, a);
  if (b > 0 && t > T - b) return 1 - ramp(T - t, b);
  return c * (t - a / 2);
}
export function easesOf(shot) { // the two easing times, as long as the shot has room for them
  const T = shotDuration(shot), f = shot.flow || {}, roll = shot.roll || {};
  let a = roll.in ? 0 : Math.max(0.2, f.in ?? 2), b = roll.out ? 0 : Math.max(0.2, f.out ?? 2);
  if (a + b > T * 0.95) { const k = (T * 0.95) / (a + b); a *= k; b *= k; }
  return [a, b];
}
function flowOf(shot) {
  const K = shot.keys, sig = [shot.lookAt ? 1 : 0, shot.flow.in, shot.flow.out, shot.roll && shot.roll.in ? 1 : 0, shot.roll && shot.roll.out ? 1 : 0, K.length, K[0].t, shotDuration(shot)];
  for (const k of K) sig.push(k.x, k.y, k.z, k.yaw, k.pitch, k.focal, k.bend ?? 1);
  const had = flows.get(shot);
  if (had && had.sig.length === sig.length && had.sig.every((v, i) => v === sig[i])) return had.F;
  const p = arrays(shot), aims = !shot.lookAt, n = K.length;
  const gap = (dx, dy, dz, yaw, pitch, focal) => Math.max(Math.hypot(dx, dy, dz), aims ? 0.05 * Math.abs(yaw) : 0, aims ? 0.05 * Math.abs(pitch) : 0, 0.08 * Math.abs(focal));
  p.t = [0]; for (let i = 1; i < n; i++) p.t.push(p.t[i - 1] + Math.max(1e-3, gap(p.x[i] - p.x[i - 1], p.y[i] - p.y[i - 1], p.z[i] - p.z[i - 1], p.yaw[i] - p.yaw[i - 1], p.pitch[i] - p.pitch[i - 1], p.focal[i] - p.focal[i - 1])));
  p.roll = { in: true, out: true };
  const us = [0], ds = [0]; let last = null;
  for (let i = 0; i < n - 1; i++) for (let j = i ? 1 : 0; j <= FINE; j++) {
    const u = p.t[i] + ((p.t[i + 1] - p.t[i]) * j) / FINE, q = ['x', 'y', 'z'].map((c) => curve(p.t, p[c], u, p.bend, p.roll)).concat(['yaw', 'pitch', 'focal'].map((c) => curve(p.t, p[c], u, null, p.roll)));
    if (last) { us.push(u); ds.push(ds[ds.length - 1] + gap(...q.map((v, c) => v - last[c]))); }
    last = q;
  }
  const total = ds[ds.length - 1];
  const F = total < 0.05 ? null : { ...p, us, ds, total, T: shotDuration(shot), ease: easesOf(shot) };
  flows.set(shot, { sig, F });
  return F;
}
const between = (from, to, v) => { let lo = 0, hi = from.length - 1; if (v <= from[0]) return to[0]; if (v >= from[hi]) return to[hi]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (from[m] <= v) lo = m; else hi = m; } return to[lo] + ((to[hi] - to[lo]) * (v - from[lo])) / (from[hi] - from[lo] || 1); };
// Writes into the keyframes the moments at which the drone passes them, so the timeline tells the truth.
export function evenOut(shot) {
  const K = shot.keys;
  if (!shot.flow || K.length < 3) return shot;
  const F = flowOf(shot); if (!F) return shot;
  for (let i = 1; i < K.length - 1; i++) {
    const want = F.ds[i * FINE] / F.total; let lo = 0, hi = F.T;
    for (let n = 0; n < 40; n++) { const m = (lo + hi) / 2; if (covered(m, F.T, ...F.ease) < want) lo = m; else hi = m; }
    K[i].t = clamp(Math.round(hi * 1000) / 1000, K[i - 1].t + 0.01, F.T - 0.01 * (K.length - 1 - i));
  }
  return shot;
}

// Where the drone is, where it points and how far it is zoomed at time t.
// `shot.clock` is how far into everyone's planned motion the shot begins, so a story can carry on across shots.
export function poseAt(shot, at, things, prep) {
  if (!(at === at)) at = 0; // not a number: an emptied box, a clock that has not started
  const p = prep || prepare(shot), t = p.us ? between(p.ds, p.us, covered(at, p.T, ...p.ease) * p.total) : at;
  const pos = { x: curve(p.t, p.x, t, p.bend, p.roll), y: curve(p.t, p.y, t, p.bend, p.roll), z: curve(p.t, p.z, t, p.bend, p.roll) };
  const focal = clamp(curve(p.t, p.focal, t, null, p.roll), 8, 400);
  let yaw = norm360(curve(p.t, p.yaw, t, null, p.roll));
  let pitch = clamp(curve(p.t, p.pitch, t, null, p.roll), -90, 45);
  const target = shot.lookAt && things.find((th) => th.id === shot.lookAt);
  if (target) {
    const spot = shot.place, yp = aimPlaced(pos, aimAt(target, at + (shot.clock || 0)), focal, spot ? spot.x / 3 : 0, spot ? spot.y / 3 : 0); // `place`: which third of the picture they sit on
    if (yp.yaw !== null) yaw = yp.yaw;
    pitch = yp.pitch;
  }
  return { ...pos, yaw, pitch, focal };
}

// The whole shot as a list of moments, with speeds worked out.
export function sampleShot(shot, things, dt = 0.1) {
  const dur = shotDuration(shot);
  if (!shot.keys.length) return [];
  const prep = prepare(shot);
  const n = Math.max(1, Math.ceil(dur / dt - 1e-9));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.min(dur, i * dt);
    out.push({ t, w: t + (shot.clock || 0), ...poseAt(shot, t, things, prep) });
  }
  return speeds(out);
}
function speeds(out) {
  for (const s of out) { s.hSpeed = s.vSpeed = s.speed = s.yawRate = s.accel = s.vx = s.vz = 0; }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const d = b.t - a.t;
    if (d <= 0) continue;
    const s = out[i];
    s.vx = (b.x - a.x) / d; s.vz = (b.z - a.z) / d;
    s.hSpeed = Math.hypot(s.vx, s.vz);
    s.vSpeed = (b.y - a.y) / d;
    s.speed = Math.hypot(s.hSpeed, s.vSpeed);
    s.yawRate = angDiff(b.yaw, a.yaw) / d;
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], d = b.t - a.t;
    if (d > 0.05) out[i].accel = Math.hypot(b.vx - a.vx, b.vSpeed - a.vSpeed, b.vz - a.vz) / d;
  }
  return out;
}

const f1 = (v) => (Math.round(v * 10) / 10).toString();

// A shot that begins or ends on the move needs room to get up to speed and to stop. This gives the whole flight: a
// straight run-up from a standstill, the shot, and a straight run-out, with times counted from the start of the run-up.
// `pre` and `post` are their lengths in seconds (0 for a shot that starts or ends at rest).
export function wholeFlight(shot, things, maxAccel = 6, dt = 0.1) {
  const dur = shotDuration(shot), roll = shot.roll || {}, plain = { samples: sampleShot(shot, things, dt), pre: 0, post: 0 };
  if (shot.keys.length < 2 || !(roll.in || roll.out)) return plain;
  const prep = prepare(shot), h = 0.02, at = (t) => poseAt(shot, t, things, prep), clock = shot.clock || 0;
  const end = (t, s) => { const a = at(t), b = at(t + s * h), d = (k) => ((b[k] - a[k]) * s) / h; return { a, x: d('x'), y: d('y'), z: d('z'), yaw: (angDiff(b.yaw, a.yaw) * s) / h }; };
  const time = (v) => { const T = Math.max(1, Math.hypot(v.x, v.y, v.z) / (0.45 * maxAccel)); return Math.ceil(T / dt) * dt; };
  const A = roll.in ? end(0, 1) : null, B = roll.out ? end(dur, -1) : null, pre = A ? time(A) : 0, post = B ? time(B) : 0;
  const off = (v, u, T, s) => { const m = s * (u - (u * u) / (2 * T)); return { ...v.a, x: v.a.x + v.x * m, y: v.a.y + v.y * m, z: v.a.z + v.z * m, yaw: norm360(v.a.yaw + v.yaw * m) }; };
  const total = pre + dur + post, n = Math.max(1, Math.ceil(total / dt - 1e-9)), out = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.min(total, i * dt), q = t < pre - 1e-9 ? off(A, pre - t, pre, -1) : t > pre + dur + 1e-9 ? off(B, t - pre - dur, post, 1) : at(Math.min(dur, t - pre));
    out.push({ t, w: t - pre + clock, ...q });
  }
  return { samples: speeds(out), pre, post };
}

// Looks for parts of the flight a real drone couldn't or shouldn't fly. Returns plain-language problems.
export function checkShot(samples, project) {
  const { drone, settings, things } = project;
  const tests = [
    { kind: 'fast', v: (s) => s.hSpeed, bad: (v) => v > drone.maxSpeed + 0.05,
      msg: (p) => `Too fast: ${f1(p)} m/s, this drone manages ${f1(drone.maxSpeed)}. Make the shot longer or the move shorter.` },
    { kind: 'climb', v: (s) => s.vSpeed, bad: (v) => v > drone.maxClimb + 0.05,
      msg: (p) => `Climbing too fast: ${f1(p)} m/s (limit ${f1(drone.maxClimb)}). Give the climb more time.` },
    { kind: 'descend', v: (s) => -s.vSpeed, bad: (v) => v > drone.maxDescent + 0.05,
      msg: (p) => `Coming down too fast: ${f1(p)} m/s (limit ${f1(drone.maxDescent)}). Give the descent more time.` },
    { kind: 'spin', v: (s) => Math.abs(s.yawRate), bad: (v) => v > drone.maxYawRate + 0.5,
      msg: (p) => `Turning too fast: ${Math.round(p)}° per second (limit ${Math.round(drone.maxYawRate)}). The picture would whip round.` },
    { kind: 'accel', v: (s) => s.accel || 0, bad: (v) => v > (drone.maxAccel || 1e9) + 0.05,
      msg: (p) => `Speeding up, turning or stopping too hard: ${f1(p)} m/s² (limit ${f1(drone.maxAccel)}). Make the shot longer or the move gentler.` },
    { kind: 'tilt', v: (s) => s.pitch, bad: (v) => v > (drone.tiltUp ?? 90) + 0.5,
      msg: (p) => `The camera has to look up ${Math.round(p)}°, and this drone's camera stops at ${Math.round(drone.tiltUp)}°. Fly higher or further away.` },
    { kind: 'high', v: (s) => s.y, bad: (v) => v > settings.ceiling + 0.01,
      msg: (p) => `Too high: ${f1(p)} m, above your ${settings.ceiling} m ceiling.` },
    { kind: 'low', v: (s) => ground(s.x, s.z) - s.y, bad: (v) => -v < settings.floor - 0.01,
      msg: (p) => (p > 0 ? 'The path goes into the hillside. Raise it or move it.' : `Too low: ${f1(-p)} m above the ground (your minimum is ${settings.floor} m).`) },
    { kind: 'zoom', v: (s) => Math.max(s.focal - drone.focalMax, drone.focalMin - s.focal), bad: (v) => v > 0.5,
      msg: () => `The lens can't do this zoom: this drone covers ${drone.focalMin}–${drone.focalMax} mm.` },
  ];
  for (const th of things) {
    const k = dimsOf(th), sz = th.size || 1;
    if (th.solid === false || (KINDS[th.kind] && KINDS[th.kind].soft && th.solid !== true)) continue; // a backdrop, or a bird or bee
    const when = (s) => (s.w ?? s.t);
    if (th.kind === 'person') {
      tests.push({ kind: 'close', v: (s) => { const p = thingAt(th, when(s)); return -Math.hypot(s.x - p.x, s.z - p.z, Math.max(0, s.y - ground(p.x, p.z) - k.h * sz)); },
        bad: (v) => -v < settings.safeDistance,
        msg: (p) => `Too close to ${th.name}: ${f1(-p)} m (keep at least ${settings.safeDistance} m from people).` });
    } else {
      const r = k.r * sz + 1;
      // An imported model with an outline (standing still) is tested against its real shape; everything else is an
      // upright box that moves with the thing.
      const base0 = ground(th.x, th.z), reach = Math.hypot(r, r), still = !(th.walk && th.walk.length) && !(th.y > 0), walls = settings.wallDistance ?? WALLS;
      const inside = th.kind === 'model' && th.shape && still
        ? (s) => Math.abs(s.x - th.x) < reach && Math.abs(s.z - th.z) < reach && modelHit(th, base0, s.x, s.y, s.z, isPlace(th) ? walls : 1)
        : (s) => { const p = thingAt(th, when(s)), base = ground(p.x, p.z) + p.y, z = th.grow ? sizeAt(th, when(s)) : sz, r = k.r * z + 1; return Math.abs(s.x - p.x) < r && Math.abs(s.z - p.z) < r && s.y < base + k.h * z + 1 && (p.y < 1 || s.y > base - 1); };
      tests.push({ kind: 'hit', v: (s) => (inside(s) ? 1 : 0),
        bad: (v) => v > 0, msg: () => isPlace(th) ? `Too close to something solid in ${th.name}: keep at least ${Math.round(walls * 100)} cm from walls and furniture.` : `The path goes through ${th.name}. Move a keyframe around or above it.` });
    }
  }
  for (const th of things) if (th.solid !== false && isPlace(th) && !(th.walk && th.walk.length)) { const base0 = ground(th.x, th.z); tests.push({ kind: 'unseen', v: (s) => (unseenIn(th, base0, s.x, s.y, s.z) ? 1 : 0), bad: (v) => v > 0, msg: () => `This part of ${th.name} was never in the video, so nobody knows what is there. Stay where the camera saw, or check it yourself.` }); }
  // A shot in a mapped room should stay in it: outside, there may be real walls and rooms that no video has shown. A shot counts as
  // being in a room if it is ever inside one, or if somebody on set is.
  const rooms = things.filter((th) => th.solid !== false && isPlace(th) && !(th.walk && th.walk.length)).map((th) => ({ th, g: ground(th.x, th.z) })), inAny = (x, y, z) => rooms.some((r) => insidePlace(r.th, r.g, x, y, z));
  if (rooms.length && (samples.some((s) => inAny(s.x, s.y, s.z)) || things.some((th) => th.kind === 'person' && inAny(th.x, ground(th.x, th.z) + 1, th.z)))) {
    const gap = 0.35, name = rooms.length === 1 ? rooms[0].th.name : 'the rooms'; // a doorway between two rooms is not outside
    tests.push({ kind: 'left', v: (s) => (inAny(s.x, s.y, s.z) || (rooms.length > 1 && [[gap, 0], [-gap, 0], [0, gap], [0, -gap]].some(([a, b]) => inAny(s.x + a, s.y, s.z + b))) ? 0 : 1), bad: (v) => v > 0,
      msg: () => `The drone is outside ${name} here. The video never showed what is there, and the real place may have a wall or ceiling in the way.` });
  }
  const met = new Map(), meets = (s) => { if (!met.has(s)) met.set(s, sceneryHit(s.x, s.y, s.z)); return met.get(s); }; // a real place says what is in the way
  if (world_ && world_.real) {
    tests.push({ kind: 'building', v: (s) => ({ building: 1, guess: 2 }[meets(s)] || 0), bad: (v) => v > 0, msg: (p) => `The path goes into a building, or within 2 m of one.${p > 1 ? ' Its height is not on the map, so Swoopera guessed it: look at the real one.' : ''}` });
    tests.push({ kind: 'wires', v: (s) => (meets(s) === 'wires' ? 1 : 0), bad: (v) => v > 0, msg: () => 'A power line or cable runs here, and the path comes close to it or under it. Wires are hard to see and this is where many drones are lost: stay well away.' });
    tests.push({ kind: 'trees', v: (s) => (meets(s) === 'trees' ? 1 : 0), bad: (v) => v > 0, msg: () => 'The path goes through trees. The wood is real, but where each tree stands is made up: go over it, or look at the place first.' });
  } else if (sceneryHit) tests.push({ kind: 'trees', v: (s) => (sceneryHit(s.x, s.y, s.z) ? 1 : 0), bad: (v) => v > 0,
    msg: () => 'The path goes through the trees around the set. Raise it above them or move it.' });
  const issues = [];
  for (const test of tests) {
    let open = null;
    for (const s of samples) {
      const v = test.v(s);
      if (test.bad(v)) {
        if (!open) open = { kind: test.kind, from: s.t, to: s.t, peak: v };
        open.to = s.t;
        open.peak = Math.max(open.peak, v);
      } else if (open) { issues.push({ ...open, message: test.msg(open.peak) }); open = null; }
    }
    if (open) issues.push({ ...open, message: test.msg(open.peak) });
  }
  return issues.sort((a, b) => a.from - b.from);
}

// ---- the parts of a flight that are not the shot: taking off, getting to the start, and coming home

// Where the drone takes off and lands: the spot chosen on the set, or else the clear, level spot nearest the middle.
export function takeoffOf(project) {
  const own = project.settings.takeoff;
  if (own && Number.isFinite(own.x) && Number.isFinite(own.z)) return { x: own.x, z: own.z, y: ground(own.x, own.z), chosen: true };
  const safe = Math.max(6, (project.settings.safeDistance || 0) + 3), marks = [];
  for (const th of project.things) {
    const k = KINDS[th.kind];
    if (th.solid === false || (k && k.soft)) continue;
    const r = th.kind === 'person' ? safe : dimsOf(th).r * (th.size || 1) * 1.5 + 4, R = routeOf(th);
    marks.push([th.x, th.z, r]);
    if (R) for (const g of R.legs) for (let i = 1, n = Math.max(1, Math.ceil(g.len / 4)); i <= n; i++) marks.push([g.a.x + ((g.b.x - g.a.x) * i) / n, g.a.z + ((g.b.z - g.a.z) * i) / n, r]);
  }
  for (let d = 0; d <= 90; d += 3) for (let i = 0, n = d ? 16 : 1; i < n; i++) {
    const a = ((180 + (i * 360) / n) % 360) * DEG, x = Math.round(Math.sin(a) * d * 10) / 10, z = Math.round(-Math.cos(a) * d * 10) / 10, y = ground(x, z);
    if (Math.abs(ground(x + 2, z) - y) + Math.abs(ground(x, z + 2) - y) > 0.5 || (sceneryHit && sceneryHit(x, y + 1, z)) || (world_ && world_.wet && world_.wet(x, z))) continue;
    if (marks.every((m) => Math.hypot(m[0] - x, m[1] - z) >= m[2])) return { x, z, y, chosen: false };
  }
  return { x: 0, z: 0, y: ground(0, 0), chosen: false };
}

// The whole trip round a shot: straight up from take-off, across at a height that clears everything, down to the
// first point; and the same way home. `issues` are plain-language problems; `seconds` is the time the trip adds.
export function tripOf(project, shot, samples) {
  const T = takeoffOf(project), { drone, settings } = project;
  if (!samples.length) return { takeoff: T, height: T.y + 10, seconds: 0, issues: [] };
  const F = shot.roll ? wholeFlight(shot, project.things, drone.maxAccel) : { samples, pre: 0, post: 0 }, clock = (shot.clock || 0) - F.pre;
  const a = F.samples[0], b = F.samples[F.samples.length - 1];
  const roof = project.things.find((th) => th.solid !== false && isPlace(th) && F.samples.some((s, i) => (i % 5 === 0 || i === F.samples.length - 1) && roofIn(th, ground(th.x, th.z), s.x, s.y, s.z)));
  if (roof) return { takeoff: T, height: b.y, seconds: b.t, issues: drone.profile === 'indoor' ? [] : [{ kind: 'trip', about: 'indoors', message: `This shot is indoors, in ${roof.name}. Satellite positioning does not work under a roof, so the drone files are no use here: fly it by hand, slowly, with someone watching the drone.` }], pre: F.pre, post: F.post, from: a, indoors: true };
  const line = (p, q, w) => { const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z))); return Array.from({ length: n + 1 }, (_, i) => ({ t: i, w, x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n, z: p.z + ((q.z - p.z) * i) / n, hSpeed: 0, vSpeed: 0, yawRate: 0, pitch: 0, focal: drone.focalMin })); };
  const checked = { close: 1, hit: 1, trees: 1, high: 1, unseen: 1 }, wrong = (l) => checkShot(l, project).filter((q) => checked[q.kind]);
  const across = (h) => [[{ x: T.x, y: h, z: T.z }, { x: a.x, y: h, z: a.z }, clock], [{ x: b.x, y: h, z: b.z }, { x: T.x, y: h, z: T.z }, clock + b.t]].map((q) => line(...q));
  const top = Math.max(settings.ceiling, a.y, b.y), clear = (h) => across(h).every((l) => l.every((s) => s.y > ground(s.x, s.z) + 3) && !wrong(l).length);
  let h = Math.min(top, Math.max(a.y, b.y, T.y + 10)), good = clear(h);
  while (!good && h < top) { h = Math.min(top, h + 3); good = clear(h); }
  const inDoors = project.things.find((th) => th.solid !== false && isPlace(th) && F.samples.some((s, i) => i % 5 === 0 && insidePlace(th, ground(th.x, th.z), s.x, s.y, s.z)));
  const issues = inDoors ? [{ kind: 'trip', about: 'indoors', message: `This shot is inside ${inDoors.name}. If that is under a roof, satellite positioning does not work there: leave the drone files alone and fly it by hand. The video did not show a ceiling, so Swoopera cannot tell.` }] : [], say = (when, list, about) => { for (const q of list) { const message = `${when}: ${q.message[0].toLowerCase()}${q.message.slice(1)}`; if (!issues.some((o) => o.message === message)) issues.push({ kind: 'trip', about, message }); } };
  const up = { x: T.x, y: h, z: T.z };
  if (!good) issues.push({ kind: 'trip', about: 'pad', message: 'There is no clear way between the take-off spot and this shot under your ceiling. Move the take-off spot.' });
  if (F.pre) say('Getting up to speed before the shot', checkShot(F.samples.filter((s) => s.t < F.pre), project), 'in');
  if (F.post) say('Slowing down after the shot', checkShot(F.samples.filter((s) => s.t > b.t - F.post), project), 'out');
  say('Taking off', wrong(line({ x: T.x, y: T.y, z: T.z }, up, clock)), 'pad');
  say('Coming down to the first point', wrong(line({ x: a.x, y: h, z: a.z }, a, clock)));
  say('Climbing away at the end', wrong(line(b, { x: b.x, y: h, z: b.z }, clock + b.t)));
  say('Landing', wrong(line(up, { x: T.x, y: T.y, z: T.z }, clock + b.t)), 'pad');
  if (inDoors && drone.profile === 'indoor') return { takeoff: T, height: b.y, seconds: b.t, issues: [], pre: F.pre, post: F.post, from: a, indoors: true }; // set up for indoors: flown by hand, so no trip to plan
  const v = Math.min(5, drone.maxSpeed), climb = Math.max(0.5, drone.maxClimb * 0.5), sink = Math.max(0.5, drone.maxDescent * 0.5);
  const seconds = (h - T.y + h - b.y) / climb + (h - a.y + h - T.y) / sink + (Math.hypot(a.x - T.x, a.z - T.z) + Math.hypot(b.x - T.x, b.z - T.z)) / v + 10;
  const mins = (seconds + b.t) / 60;
  if (drone.minutes && mins > drone.minutes * 0.7) issues.push({ kind: 'trip', message: `Battery: about ${f1(mins)} minutes in the air with the trip there and back. Keep it under ${f1(drone.minutes * 0.7)} (70% of this drone's ${f1(drone.minutes)}).` });
  return { takeoff: T, height: h, seconds: seconds + F.pre + F.post, issues, pre: F.pre, post: F.post, from: a };
}

// ---- can the audience see them? Not about safety: these are notes about the picture.

// True if something solid stands between the camera and a point.
function blockedBy(from, to, things, when, skip) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = Math.hypot(dx, dy, dz), n = Math.ceil(len / (things.some((o) => isPlace(o.th)) ? 0.15 : 0.6));
  for (let i = 1; i < n - 1; i++) {
    const f = i / n, x = from.x + dx * f, y = from.y + dy * f, z = from.z + dz * f, g = ground(x, z);
    if (y < g - 0.1) return 'the hillside';
    if (world_ && world_.real) { const what = sceneryHit(x, y, z, 0); if (what) return what === 'trees' ? 'the trees' : 'a building'; }
    else if (sceneryHit && Math.hypot(x, z) > 74 && sceneryHit(x, y + 1, z)) return 'the trees';
    for (const o of things) {
      if (o.th === skip) continue;
      const h = y - o.base;
      if (h < 0 || h > o.h) continue;
      const ax = Math.abs(x - o.x), az = Math.abs(z - o.z);
      if (o.th.kind === 'tree' ? Math.hypot(ax, az) < o.r * 0.85 * (1 - h / o.h) : o.th.kind === 'model' && o.th.shape && !(o.th.walk && o.th.walk.length) ? modelHit(o.th, o.base, x, y, z, 0) : ax < o.r * 0.85 && az < o.r * 0.85) return o.th.name;
    }
  }
  return null;
}
// `shot.lookAt` is who the camera is kept on; with a hand-aimed camera `shot.watch` says who should stay in the picture.
export function checkView(samples, project, shot) {
  const who = project.things.find((t) => t.id === (shot.lookAt || shot.watch));
  if (!who) return (shot.lookAt || shot.watch) && samples.length ? [{ kind: 'absent', from: 0, to: 0, message: 'The person this shot is about is not in this scene. Add them to the scene, or keep the camera on someone else.' }] : [];
  const solid = project.things.filter((t) => t !== who && t.solid !== false && (t.kind === 'tree' || t.kind === 'block' || t.kind === 'car' || t.kind === 'model'));
  const out = [];
  let open = null;
  const close = () => { if (open && open.to - open.from >= 0.4) out.push(open); open = null; };
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i], w = s.w ?? s.t, p = aimAt(who, w), q = inPicture(s, p);
    const boxes = solid.map((th) => { const a = thingAt(th, w), k = dimsOf(th), z = sizeAt(th, w); return { th, x: a.x, z: a.z, base: ground(a.x, a.z) + a.y, h: k.h * z, r: k.r * z }; });
    const lost = q.ahead <= 0 || Math.abs(q.u) > 1 || Math.abs(q.v) > 1, by = lost ? null : blockedBy(s, p, boxes, w, who);
    const kind = lost ? 'out' : by ? 'hidden' : null;
    if (open && open.kind === kind && open.by === by) open.to = s.t;
    else {
      close();
      if (kind) open = { kind, by, from: s.t, to: s.t, message: lost ? `${who.name} is out of the picture.` : `${who.name} is hidden behind ${by}.` };
    }
  }
  close();
  return out;
}

// Turns a recorded flight (many samples) into a few keyframes that fly nearly the same path.
// Adds the worst-fitting moment as a keyframe until the path is within `tol` metres.
export function simplify(samples, tol = 0.4, maxKeys = 40) {
  if (samples.length < 2) return samples.map(toKey);
  const idx = [0, samples.length - 1];
  for (;;) {
    const shot = { keys: idx.map((i) => toKey(samples[i])), lookAt: null };
    if (shot.keys.length >= maxKeys) return shot.keys;
    const prep = prepare(shot);
    let worst = -1, err = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i], p = poseAt(shot, s.t, [], prep);
      const e = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) + Math.abs(angDiff(p.yaw, s.yaw)) / 12
        + Math.abs(p.pitch - s.pitch) / 12 + Math.abs(Math.log(p.focal / s.focal)) * 4;
      if (e > err && !idx.includes(i)) { err = e; worst = i; }
    }
    if (worst < 0 || err < tol) return shot.keys;
    idx.push(worst);
    idx.sort((a, b) => a - b);
  }
}
const r2 = (v) => Math.round(v * 100) / 100;
function toKey(s) {
  return { t: r2(s.t), x: r2(s.x), y: r2(s.y), z: r2(s.z), yaw: r2(s.yaw), pitch: r2(s.pitch), focal: r2(s.focal) };
}

// Stretch or squeeze a shot to a new length.
export function retime(shot, newDuration) {
  const d = shotDuration(shot);
  if (!(d > 0) || !(newDuration > 0)) return;
  for (const k of shot.keys) k.t = r2((k.t * newDuration) / d);
  for (let i = 1; i < shot.keys.length; i++) if (shot.keys[i].t <= shot.keys[i - 1].t) shot.keys[i].t = r2(shot.keys[i - 1].t + 0.01); // squeezed very short, two keyframes must still not share a moment
}

// For drones: east / north / up in metres from the take-off point.
export const toENU = (p) => ({ e: p.x, n: -p.z, u: p.y });
// Small-area conversion from metres to latitude and longitude. Fine across a film set, not across a country.
export function toLatLon(home, e, n) {
  const K = metresPerDegree(home.lat);
  return { lat: home.lat + n / K.lat, lon: home.lon + e / K.lon };
}
// The Earth is not quite a ball, so a degree is not equally long everywhere: up to 0.7% matters on a map (WGS 84, series form).
export function metresPerDegree(lat) {
  const a = lat * DEG;
  return { lat: 111132.954 - 559.822 * Math.cos(2 * a) + 1.175 * Math.cos(4 * a), lon: 111412.84 * Math.cos(a) - 93.5 * Math.cos(3 * a) + 0.118 * Math.cos(5 * a) };
}
