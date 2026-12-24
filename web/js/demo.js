// The example film Skycrew opens with: "Home before dark". Pure: it only builds a project.
//
// A small story told with the camera, in four scenes. Mira is out at the edge of the forest when the light
// starts to go. A bumblebee finds her first; then she sees how far the cabin is, and runs. Sam is waiting.
// Everyone, the bee included, gets home before dark.
//
// It is also a tour of what Skycrew can do: scenes with their own light, transitions, planned routes for
// people and creatures (with pauses, changes of speed and heights), a story clock that carries movement from
// one shot to the next, long and wide lenses, a top-down shot, a dolly zoom, and a long pull-back to finish.

import { uid, emptyProject, COLORS } from './model.js';
import { thingAt, aimAt, yawPitchTo, routeOf, setWorld, DEG } from './path.js';
import { scenery } from './terrain.js';

const r2 = (v) => Math.round(v * 100) / 100;

export function demoFilm() {
  const p = emptyProject(), world = scenery('alpine'), ground = world.ground;
  setWorld(world);
  p.name = 'Home before dark';
  p.settings.location = 'alpine';

  // ---- the set
  const HOME = 104.5; // the story clock when the two of them turn for the cabin
  const add = (kind, name, x, z, extra = {}) => { const t = { id: uid(), kind, name, x, z, size: 1, color: COLORS[5], ...extra }; p.things.push(t); return t; };
  // Mira waits at the forest edge, walks, breaks into a jog across the meadow, and slows for the last steps.
  const mira = add('person', 'Mira', 64, 22, { color: '#ffc46b', hair: 'bun', hairColor: '#3d261b', skin: '#e3b48c', glasses: true, frames: 'black', outfit: 'collar',
    pace: 3, delay: 24, smooth: true, walk: [{ x: 52, z: 18, pace: 1.4 }, { x: 20, z: 6 }, { x: -12, z: -4 }, { x: -36, z: -10 }, { x: -45.5, z: -7.5, pace: 1.4 },
      { x: -50.6, z: -13.5, pace: 1.3 }, { x: -52.3, z: -13.25, y: 0.22, pace: 1.3 }, { x: -54.5, z: -13.1, y: 0.22, pace: 1.2 }, { x: -55.6, z: -13.45, y: 0.22, pace: 1 }], face: 0 }); // ...and, at the end, up the porch steps and indoors
  // Sam is at the cabin, and steps out to meet her when Mira comes into view.
  const sam = add('person', 'Sam', -50, -7, { color: '#7ad7c4', hair: 'curls', hairColor: '#2b2024', skin: '#c98f68', glasses: false, outfit: 'coat',
    pace: 1.4, delay: 66, smooth: true, walk: [{ x: -46.22, z: -7.42 },
      { x: -51.2, z: -12.7, pace: 1.3 }, { x: -52.5, z: -13.05, y: 0.22, pace: 1.3 }, { x: -54.4, z: -13.15, y: 0.22, pace: 1.2 }, { x: -55.3, z: -13.8, y: 0.22, pace: 1 }, { x: -55.6, z: -14.17, y: 0.22, pace: 1 }], face: 180 });
  // They stand together until the last shot, then walk home side by side: Sam first through the door, Mira a step behind.
  sam.walk[0].wait = r2(HOME - sam.delay - routeOf(sam).arrive[0]); mira.walk[4].wait = r2(HOME + 0.7 - mira.delay - routeOf(mira).arrive[4]);
  // The bumblebee potters about near Mira, hangs in the air beside her, then makes for the cabin and, later, the eaves.
  const bee = add('bee', 'Marigold', 59.2, 26.4, { y: 0.9, pace: 0.8, smooth: true, walk: [
    { x: 60.6, z: 24.6, y: 1.25 }, { x: 62.1, z: 23.9, y: 0.95 }, { x: 61.9, z: 23.3, y: 1.4 }, { x: 61.4, z: 22.2, y: 1.55, wait: 8 },
    { x: 40, z: 14, y: 3, pace: 5.5 }, { x: -20, z: -4, y: 2.5, pace: 5.5 }, { x: -49.4, z: -8.7, y: 1.9, pace: 5.5 },
    { x: -50.3, z: -8.3, y: 1.6, pace: 0.8 }, // she finds Sam and keeps her company...
    { x: -45.85, z: -8.6, y: 2.15, pace: 1.5 }, // ...goes with her to meet Mira, and watches Mira come
    { x: -54.6, z: -9.3, y: 1.5, pace: 1.5 }, { x: -56.2, z: -9.4, y: 1.9, pace: 0.7, wait: 3 }, { x: -56.9, z: -9.0, y: 3.9, pace: 0.7 }, // along the wall to the lit window, up to the roses on the gable
    // and then she flutters round the house while the evening comes down
    { x: -53.6, z: -9.5, y: 4.6, pace: 1.4 }, { x: -51.2, z: -12.4, y: 3.5, pace: 1.4 }, { x: -51.5, z: -16.4, y: 4.3, pace: 1.5 }, { x: -55, z: -18.8, y: 5.3, pace: 1.5 }, { x: -59.6, z: -17.4, y: 6.3, pace: 1.5 },
    { x: -60.8, z: -13, y: 5.6, pace: 1.5 }, { x: -58.6, z: -9.5, y: 4.9, pace: 1.5 }, { x: -54, z: -9.2, y: 5.6, pace: 1.5 }, { x: -51.2, z: -13, y: 6.4, pace: 1.5 }, { x: -53, z: -17.6, y: 6.9, pace: 1.5 }, { x: -57, z: -18, y: 7.2, pace: 1.4 }] });
  bee.walk[7].wait = r2(66.2 - routeOf(bee).arrive[7]); bee.walk[8].wait = r2(87 - routeOf(bee).arrive[8]); // she leaves with Sam, and leaves the two of them alone at 87 s
  add('bird', 'Bird over the lake', -150, 10, { y: 14, pace: 8, smooth: true, repeat: 'loop', walk: [{ x: -110, z: -30, y: 11 }, { x: -150, z: -75, y: 16 }, { x: -195, z: -30, y: 13 }] });
  // Biscuit the cat washes on the porch, comes down to wait for them by the path, then follows them indoors to her cushion by the fire.
  const cat = add('cat', 'Biscuit', -52.48, -12.32, { y: 0.22, pace: 1.1, delay: 99, smooth: true, face: 126, walk: [{ x: -50.9, z: -11.2 }, // clear of the path the two of them take
    { x: -52.3, z: -13.2, y: 0.22, pace: 1.7 }, { x: -54.1, z: -13.1, y: 0.22, pace: 1.7 }, { x: -54.55, z: -14.2, y: 0.22, pace: 1.3 }, { x: -55.15, z: -15.3, y: 0.22, pace: 1.1 }, { x: -56.75, z: -14.75, y: 0.22, pace: 1 }] }); // indoors she goes round them, not between
  cat.walk[0].wait = r2(HOME + 7.5 - cat.delay - routeOf(cat).arrive[0]); // she sets off at Mira's heels, so the door is still open for her
  add('block', 'Cabin', -56, -14, { turn: 270 }); // its porch and door face east, across the meadow
  add('tree', 'Pine by the cabin', -65, -5, { size: 1.5 }); add('tree', 'Pine behind the cabin', -63, -25, { size: 1.2 });
  add('tree', 'Lone pine', 16, -11, { size: 0.8 }); add('tree', 'Young pine', 3.5, -17.5, { size: 0.9 }); add('tree', 'South pine', -24, 16, { size: 1.1 });

  // ---- scenes
  const scene = (name, time, title = false) => { const s = { id: uid(), name, time, title }; p.scenes.push(s); return s.id; };
  p.scenes = [];
  const light = scene('The last of the light', 17.2, true), run = scene('Run', 17.45, true), waiting = scene('Someone waiting', 17.8, true), dark = scene('Before dark', 18.2, true);

  // ---- shots. `up` is height above the ground under the drone, so the numbers read the same on a slope.
  const K = (t, x, z, up, focal, yaw = 0, pitch = 0) => ({ t: r2(t), x: r2(x), y: r2(ground(x, z) + up), z: r2(z), yaw: r2(yaw), pitch: r2(pitch), focal });
  const shot = (sceneId, name, clock, keys, lookAt = null, into = null) => {
    const sh = { id: uid(), scene: sceneId, name, lookAt: lookAt ? lookAt.id : null, clock, keys };
    if (into) sh.into = into;
    if (lookAt) for (const k of keys) { const yp = yawPitchTo(k, aimAt(lookAt, k.t + clock)); if (yp.yaw !== null) k.yaw = r2(yp.yaw); k.pitch = r2(yp.pitch); }
    p.shots.push(sh);
    return sh;
  };
  // Keyframes that travel with someone: `place(position, heading, s)` says where the drone is relative to
  // them, with s running from 0 at the start of the shot to 1 at the end.
  const along = (th, clock, length, n, place) => Array.from({ length: n + 1 }, (_, i) => {
    const t = (length * i) / n, q = thingAt(th, clock + t), h = (q.heading ?? 0) * DEG, [x, z, up, focal, yaw, pitch] = place(q, { x: Math.sin(h), z: -Math.cos(h) }, i / n);
    return K(t, x, z, up, focal, yaw, pitch);
  });

  // I. The last of the light
  shot(light, 'A bumblebee', 0, along(bee, 0, 9, 3, (q) => [q.x - 1.4, q.z - 3.6, 1.35, 70]), bee, { kind: 'fade', time: 2 });
  shot(light, 'Mira', 9, [K(0, 59.6, 17.6, 1.45, 50), K(3.5, 58.4, 19.2, 1.55, 55), K(7, 58, 20.7, 1.65, 60)], mira);
  shot(light, 'How far it is', 16, [K(0, 68.6, 23.6, 2.3, 24, 287, -3), K(3.8, 70.3, 24.2, 5.5, 24, 287, -14), K(10.5, 70.9, 24.4, 26, 24, 287, -13)]);

  // II. Run
  const pass = thingAt(mira, 35.4); // low in the grass beside her path: she comes towards us, breaks into a run, and is gone
  shot(run, 'Setting off', 30, [K(0, pass.x + 1.3, pass.z + 4.1, 1.05, 28), K(8, pass.x + 0.3, pass.z + 3.8, 1.3, 28)], mira, { kind: 'dissolve', time: 1.6 });
  shot(run, 'Into the sun', 38, along(mira, 38, 7, 4, (q, d, s) => [q.x - d.x * 6.2, q.z - d.z * 6.2, 1.3 + 0.9 * s, 24]), mira);
  shot(run, 'Between the pines', 45, along(mira, 45, 7, 2, (q, d) => [q.x - d.z * 23, q.z + d.x * 23, 1.7, 70]), mira);
  shot(run, 'Nearly there', 52, along(mira, 52, 7, 4, (q, d, s) => [q.x + d.x * (16 - 9 * s), q.z + d.z * (16 - 9 * s), 1.6 + 1.6 * s, 35 + 15 * s]), mira);

  // III. Someone waiting
  const from = (c, bearing, dist) => [c.x + Math.sin(bearing * DEG) * dist, c.z - Math.cos(bearing * DEG) * dist];
  shot(waiting, 'Sam', 54, [0, 1, 2, 3, 4].map((i) => K(1.5 * i, ...from(sam, 98, 5 + 2.4 * i), 1.75, 24 + 11.5 * i)), sam);
  shot(waiting, 'The last steps', 62, [K(0, -53.6, -5.4, 2.0, 40), K(5, -53.1, -5.2, 1.95, 40), K(10, -52.6, -5.0, 1.9, 42)], mira);
  const m1 = thingAt(mira, 74), s1 = thingAt(sam, 74), met = { x: (m1.x + s1.x) / 2, z: (m1.z + s1.z) / 2 }, mid = (k) => { const yp = yawPitchTo(k, { x: met.x, y: ground(met.x, met.z) + 1.25, z: met.z }); k.yaw = r2(yp.yaw); k.pitch = r2(yp.pitch); return k; };
  shot(waiting, 'Home', 74, [0, 1, 2, 3, 4].map((i) => mid(K(3.5 * i, ...from(met, 222 - 19 * i, 5.6 - 0.25 * i), 1.5 + 0.08 * i, 50))), null, { kind: 'dissolve', time: 1.2 });

  // IV. Before dark
  shot(dark, 'Home, too', 91, along(bee, 91, 8.5, 4, (q, d, s) => [q.x - 1.5 - 0.4 * s, q.z + 3.4, 0.9 + q.y * 0.7, 70]), bee, { kind: 'fade', time: 2 });
  shot(dark, 'Before dark', 104, [K(0, -41, -6, 1.9, 24, 288, -3), K(9.5, -37.4, -4.8, 2.7, 24, 288, -3.5), K(16, -21, 0.5, 11, 24, 288, -6), K(24, 36, 19, 32, 24, 288, -9)], null, { kind: 'dissolve', time: 1.5 });
  p.settings.ending = { kind: 'fade', time: 3 };
  return p;
}

// The starter film of Skycrew 0.1 to 0.3, if nobody added or removed anything: three preset shots around "Hero".
export function looksLikeOldDemo(p) {
  return !p.scenes && p.name === 'My first film' && p.things.length === 9 && p.shots.length === 3
    && p.shots[0].name === 'Orbit · Hero' && p.shots[1].name === 'Reveal · Hero' && p.shots[2].name === 'Follow · Runner';
}
