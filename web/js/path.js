// Skycrew flight maths: turning keyframes into a smooth flight, and checking that a drone can fly it.
// Pure functions, no drawing, so they can be tested on their own (see web/tests.html).

import { KINDS, dimsOf, shotDuration } from './model.js';
import { modelHit } from './outline.js';

// The landscape the flight happens in. Flat until a location is set (see terrain.js).
let ground = () => 0, sceneryHit = null;
export function setWorld(world) { ground = world ? world.ground : () => 0; sceneryHit = world ? world.hit : null; }
export const groundAt = (x, z) => ground(x, z);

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
  let n = th.x * 3 + th.z * 5 + (th.y || 0) * 7 + (th.pace || 1.4) * 11 + (th.smooth ? 13 : 0) + (th.repeat === 'loop' ? 17 : th.repeat === 'ping' ? 19 : 0) + th.walk.length * 23;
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
        legs.push({ a: prev, b: q, t0: T, dt: len / vj, heading, d0: D, len });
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
// Where a person or thing is at time t: x, z, y (height above the ground) and `heading`, the compass direction
// it is moving in (null if it never moves).
export function thingAt(th, t = 0) {
  const R = routeOf(th);
  if (!R || !R.legs.length) return { x: th.x, z: th.z, y: th.y || 0, heading: null, moving: false, dist: 0, speed: 0, still: 1e9, until: 1e9 };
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
    moving: f < 1 && t > (th.delay || 0), dist: g.d0 + g.len * f, speed: g.len / g.dt,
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
  return { x: p.x, y: ground(p.x, p.z) + p.y + k.aim * (th.size || 1), z: p.z };
}

// Smallest signed difference between two headings, in degrees.
export const angDiff = (a, b) => ((a - b + 540) % 360) - 180;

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

// Smooth curve through values at given times (cubic Hermite, Catmull-Rom tangents).
// The first and last tangents are zero, so every move starts and ends gently.
// `bend` scales the tangent at each knot: 1 is natural, 0 makes the path stop and turn there, 2 sweeps wide.
function curve(times, vals, t, bend) {
  const n = times.length;
  if (n === 0) return 0;
  if (n === 1 || t <= times[0]) return vals[0];
  if (t >= times[n - 1]) return vals[n - 1];
  let i = 0;
  while (i < n - 2 && times[i + 1] <= t) i++;
  const h = times[i + 1] - times[i];
  if (h <= 0) return vals[i + 1];
  const tan = (j) => (j === 0 || j === n - 1 ? 0 : ((vals[j + 1] - vals[j - 1]) / (times[j + 1] - times[j - 1])) * (bend ? bend[j] : 1));
  const s = (t - times[i]) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * vals[i] + (s3 - 2 * s2 + s) * h * tan(i)
    + (-2 * s3 + 3 * s2) * vals[i + 1] + (s3 - s2) * h * tan(i + 1);
}

// Prepared arrays for one shot, so the curve isn't rebuilt for every sample.
export function prepare(shot) {
  const k = shot.keys;
  const yaw = [];
  for (let i = 0; i < k.length; i++) yaw.push(i ? yaw[i - 1] + angDiff(k[i].yaw, k[i - 1].yaw) : k[i].yaw);
  return {
    t: k.map((a) => a.t), x: k.map((a) => a.x), y: k.map((a) => a.y), z: k.map((a) => a.z),
    focal: k.map((a) => a.focal), pitch: k.map((a) => a.pitch), yaw, bend: k.map((a) => a.bend ?? 1),
  };
}

// Where the drone is, where it points and how far it is zoomed at time t.
// `shot.clock` is how far into everyone's planned motion the shot begins, so a story can carry on across shots.
export function poseAt(shot, t, things, prep) {
  const p = prep || prepare(shot);
  const pos = { x: curve(p.t, p.x, t, p.bend), y: curve(p.t, p.y, t, p.bend), z: curve(p.t, p.z, t, p.bend) };
  const focal = clamp(curve(p.t, p.focal, t), 8, 400);
  let yaw = norm360(curve(p.t, p.yaw, t));
  let pitch = clamp(curve(p.t, p.pitch, t), -90, 45);
  const target = shot.lookAt && things.find((th) => th.id === shot.lookAt);
  if (target) {
    const yp = yawPitchTo(pos, aimAt(target, t + (shot.clock || 0)));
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
    out.push({ t, w: t + (shot.clock || 0), ...poseAt(shot, t, things, prep), hSpeed: 0, vSpeed: 0, speed: 0, yawRate: 0 });
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const d = b.t - a.t;
    if (d <= 0) continue;
    const s = out[i];
    s.hSpeed = Math.hypot(b.x - a.x, b.z - a.z) / d;
    s.vSpeed = (b.y - a.y) / d;
    s.speed = Math.hypot(s.hSpeed, s.vSpeed);
    s.yawRate = angDiff(b.yaw, a.yaw) / d;
  }
  return out;
}

const f1 = (v) => (Math.round(v * 10) / 10).toString();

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
      const base0 = ground(th.x, th.z), reach = Math.hypot(r, r), still = !(th.walk && th.walk.length) && !(th.y > 0);
      const inside = th.kind === 'model' && th.shape && still
        ? (s) => Math.abs(s.x - th.x) < reach && Math.abs(s.z - th.z) < reach && modelHit(th, base0, s.x, s.y, s.z, 1)
        : (s) => { const p = thingAt(th, when(s)), base = ground(p.x, p.z) + p.y; return Math.abs(s.x - p.x) < r && Math.abs(s.z - p.z) < r && s.y < base + k.h * sz + 1 && (p.y < 1 || s.y > base - 1); };
      tests.push({ kind: 'hit', v: (s) => (inside(s) ? 1 : 0),
        bad: (v) => v > 0, msg: () => `The path goes through ${th.name}. Move a keyframe around or above it.` });
    }
  }
  if (sceneryHit) tests.push({ kind: 'trees', v: (s) => (sceneryHit(s.x, s.y, s.z) ? 1 : 0), bad: (v) => v > 0,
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
  if (d <= 0 || newDuration <= 0) return;
  for (const k of shot.keys) k.t = r2((k.t * newDuration) / d);
}

// For drones: east / north / up in metres from the take-off point.
export const toENU = (p) => ({ e: p.x, n: -p.z, u: p.y });
// Small-area conversion from metres to latitude and longitude. Fine across a film set, not across a country.
export function toLatLon(home, e, n) {
  const lat = home.lat + n / 111320;
  const lon = home.lon + e / (111320 * Math.cos(home.lat * DEG));
  return { lat, lon };
}
