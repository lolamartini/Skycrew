// Ready-made camera moves. Each one builds a shot around a chosen person or thing on the set.
// `P` holds the numbers the user picked; `c` is the point the move is centered on; `drone` gives the lens range.

import { withPlace } from './terrain.js';
import { clamp, thingAt, groundAt, poseAt, evenOut } from './path.js';

const DEG = Math.PI / 180;
// A point `dist` meters from the center, in compass direction `bearing`.
const at = (c, bearing, dist) => ({ x: c.x + Math.sin(bearing * DEG) * dist, z: c.z - Math.cos(bearing * DEG) * dist });
const r2 = (v) => Math.round(v * 100) / 100;
const key = (t, p, y, focal, yaw = 0, pitch = 0) => ({ t: r2(t), x: r2(p.x), y: r2(y), z: r2(p.z), yaw: r2(yaw), pitch: r2(pitch), focal: r2(focal) });
const wide = (drone) => clamp(24, drone.focalMin, drone.focalMax);

const from = { key: 'from', label: 'Camera starts to the', unit: '°', min: 0, max: 345, step: 15, def: 180, compass: true };
// Where the subject is `t` seconds into the shot, so a move can travel with someone who is walking.
const where = (c, target, clock) => (target && target.walk && target.walk.length ? (t) => thingAt(target, t + clock) : () => c);
const time = (def) => ({ key: 'time', label: 'Length', unit: 's', min: 3, max: 60, step: 1, def });

export const PRESETS = [
  {
    id: 'orbit', name: 'Orbit', icon: '◯', blurb: 'Circle around your subject, camera always on them. If they walk, the circle goes with them.',
    params: [{ key: 'radius', label: 'Distance', unit: 'm', min: 4, max: 60, step: 1, def: 12 },
      { key: 'height', label: 'Height', unit: 'm', min: 1.5, max: 40, step: 0.5, def: 5 },
      { key: 'sweep', label: 'How far round', unit: '°', min: 90, max: 360, step: 45, def: 360 }, from, time(24)],
    build(c, P, drone, target, clock = 0) {
      const n = Math.round(P.sweep / 45), who = where(c, target, clock);
      const keys = [];
      for (let i = 0; i <= n; i++) keys.push(key((P.time * i) / n, at(who((P.time * i) / n), P.from + (P.sweep * i) / n, P.radius), P.height, wide(drone)));
      return { lookAt: true, keys };
    },
  },
  {
    id: 'reveal', name: 'Reveal', icon: '↗', blurb: 'Start close and low, then pull back and rise to show the whole place.',
    params: [{ key: 'far', label: 'Ends this far away', unit: 'm', min: 10, max: 120, step: 1, def: 30 },
      { key: 'height', label: 'Ends this high', unit: 'm', min: 4, max: 100, step: 1, def: 16 }, from, time(12)],
    build(c, P, drone) {
      const f = wide(drone);
      const a = Math.min(4.5, Math.max(P.far * 0.45, Math.min(1.15, P.far * 0.6))), y = Math.min(1.8, P.height * 0.6);
      return { lookAt: true, keys: [key(0, at(c, P.from, a), y, f), key(P.time * 0.45, at(c, P.from, a + (P.far - a) * 0.3), y + (P.height - y) * 0.25, f),
        key(P.time, at(c, P.from, P.far), P.height, f)] };
    },
  },
  {
    id: 'follow', name: 'Follow', icon: '➜', blurb: 'Chase behind someone as they move. Give the person a walk path first (select them, then "＋ Add a point" under Movement).',
    params: [{ key: 'dist', label: 'Distance behind', unit: 'm', min: 3.5, max: 30, step: 0.5, def: 7 },
      { key: 'height', label: 'Height', unit: 'm', min: 1.5, max: 30, step: 0.5, def: 3.5 }, time(14)],
    build(c, P, drone, target, clock = 0) {
      const n = Math.max(2, Math.round(P.time / 2)), keys = [];
      for (let i = 0; i <= n; i++) {
        const t = (P.time * i) / n, p = target ? thingAt(target, t + clock) : { x: c.x, z: c.z, heading: 0 };
        keys.push(key(t, at(p, (p.heading ?? 0) + 180, P.dist), P.height, wide(drone)));
      }
      return { lookAt: true, keys };
    },
  },
  {
    id: 'push', name: 'Push in', icon: '→', blurb: 'Glide straight toward your subject.',
    params: [{ key: 'far', label: 'Starts this far away', unit: 'm', min: 10, max: 120, step: 1, def: 30 },
      { key: 'near', label: 'Stops this close', unit: 'm', min: 3.5, max: 20, step: 0.5, def: 5 },
      { key: 'height', label: 'Height', unit: 'm', min: 1.5, max: 30, step: 0.5, def: 2.5 }, from, time(10)],
    build(c, P, drone, target, clock = 0) {
      const f = wide(drone), who = where(c, target, clock);
      return { lookAt: true, keys: [key(0, at(c, P.from, P.far), P.height, f), key(P.time, at(who(P.time), P.from, P.near), P.height, f)] };
    },
  },
  {
    id: 'crane', name: 'Crane up', icon: '↑', blurb: 'Rise straight up while the camera stays on your subject.',
    params: [{ key: 'dist', label: 'Distance', unit: 'm', min: 4, max: 40, step: 1, def: 8 },
      { key: 'height', label: 'Rises to', unit: 'm', min: 4, max: 100, step: 1, def: 18 }, from, time(8)],
    build(c, P, drone) {
      const f = wide(drone);
      return { lookAt: true, keys: [key(0, at(c, P.from, P.dist), Math.min(1.6, P.height * 0.5), f), key(P.time, at(c, P.from, P.dist), P.height, f)] };
    },
  },
  {
    id: 'track', name: 'Side slide', icon: '⇄', blurb: 'Slide sideways past your subject, like a dolly on rails.',
    params: [{ key: 'dist', label: 'Distance', unit: 'm', min: 4, max: 40, step: 1, def: 9 },
      { key: 'length', label: 'Slide length', unit: 'm', min: 4, max: 80, step: 1, def: 24 },
      { key: 'height', label: 'Height', unit: 'm', min: 1.5, max: 30, step: 0.5, def: 2.5 }, from, time(10)],
    build(c, P, drone, target, clock = 0) {
      const f = wide(drone), mid = at(where(c, target, clock)(P.time / 2), P.from, P.dist);
      const a = at(mid, P.from + 90, P.length / 2), b = at(mid, P.from - 90, P.length / 2);
      return { lookAt: true, keys: [key(0, a, P.height, f), key(P.time / 2, mid, P.height, f), key(P.time, b, P.height, f)] };
    },
  },
  {
    id: 'flyover', name: "Bird's eye", icon: '▽', blurb: 'Fly over the top with the camera pointing straight down.',
    params: [{ key: 'height', label: 'Height', unit: 'm', min: 8, max: 110, step: 1, def: 28 },
      { key: 'length', label: 'Travel', unit: 'm', min: 0, max: 150, step: 5, def: 50 }, from, time(12)],
    build(c, P, drone) {
      const f = wide(drone), head = (P.from + 180) % 360;
      return { lookAt: false, keys: [key(0, at(c, P.from, P.length / 2), P.height, f, head, -90), key(P.time, at(c, P.from + 180, P.length / 2), P.height, f, head, -90)] };
    },
  },
  {
    id: 'dollyzoom', name: 'Dolly zoom', icon: '⊙', blurb: 'The "vertigo" effect: fly back while zooming in, so the background swells. Needs a zoom lens.',
    needsZoom: true,
    params: [{ key: 'near', label: 'Starts this close', unit: 'm', min: 3.5, max: 15, step: 0.5, def: 5 },
      { key: 'height', label: 'Height', unit: 'm', min: 1.5, max: 10, step: 0.5, def: 1.8 }, from, time(8)],
    build(c, P, drone, target, clock = 0) {
      const f0 = drone.focalMin, f1 = Math.min(drone.focalMax, f0 * (P.far ? Math.max(1, Math.min(4, P.far / P.near)) : 4)), far = (P.near * f1) / f0;
      const keys = [], who = where(c, target, clock);
      for (let i = 0; i <= 4; i++) keys.push(key((P.time * i) / 4, at(who((P.time * i) / 4), P.from, P.near + ((far - P.near) * i) / 4), P.height, f0 + ((f1 - f0) * i) / 4));
      return { lookAt: true, keys };
    },
  },
];

export const defaults = (preset, params = preset.params) => Object.fromEntries(params.map((p) => [p.key, p.def]));
export const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassName = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// ---- live moves: a shot made from a move remembers it in `shot.live` = { id, P, target }, and its keyframes are
// worked out again whenever the person's route, the story clock, or the numbers change. Shaping a keyframe by hand
// ends that (the app moves `live` to `was`, so it can be switched back on).
const TRAVELS = { orbit: 1, follow: 1, push: 1, dollyzoom: 1 };
export function buildMove(project, live, clock = 0) {
  const preset = PRESETS.find((p) => p.id === live.id), target = project.things.find((t) => t.id === live.target);
  if (!preset || (live.target && !target)) return null;
  const c = target ? thingAt(target, clock) : { x: 0, z: 0, y: 0 }, P = { ...defaults(preset), ...live.P };
  const built = preset.build(c, P, project.drone, target, clock), lift = (p) => groundAt(p.x, p.z) + (p.y || 0);
  for (const k of built.keys) k.y = r2(k.y + lift(target && TRAVELS[live.id] ? thingAt(target, k.t + clock) : c)); // the subject may stand on a hill, or fly
  if (built.lookAt) aimKeys({ keys: built.keys, clock }, target || { id: '-', kind: 'person', x: 0, z: 0 });
  return { keys: built.keys, lookAt: built.lookAt && target ? target.id : null };
}
// Store in each keyframe the heading and tilt that look at someone, so letting go of them doesn't make the picture jump.
export function aimKeys(shot, target) {
  const sh = { ...shot, lookAt: target.id }, poses = shot.keys.map((k) => poseAt(sh, k.t, [target]));
  shot.keys.forEach((k, i) => { k.yaw = r2(poses[i].yaw); k.pitch = r2(poses[i].pitch); });
}
export function refreshLive(project) {
  for (const sh of project.shots) {
    const m = sh.live && withPlace(project, sh.scene, (p) => buildMove(p, sh.live, sh.clock || 0));
    if (!m) { if (sh.live) delete sh.live; evenOut(sh); continue; }
    sh.keys = m.keys; evenOut(sh);
    const eye = m.lookAt || sh.lookAt ? project.things.find((t) => t.id === (sh.lookAt || sh.live.target)) : null;
    if (eye) aimKeys(sh, eye);
  }
}
