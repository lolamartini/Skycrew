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
  const add = (kind, name, x, z, extra = {}) => { const t = { id: uid(), kind, name, x, z, size: 1, color: COLORS[5], ...extra }; p.things.push(t); return t; };
  // Mira waits at the forest edge, walks, breaks into a jog across the meadow, and slows for the last steps.
  const mira = add('person', 'Mira', 64, 22, { color: '#ffc46b', hair: 'bun', hairColor: '#5a3a26', skin: '#e9b996', glasses: true,
    pace: 3, delay: 24, smooth: true, walk: [{ x: 52, z: 18, pace: 1.4 }, { x: 20, z: 6 }, { x: -12, z: -4 }, { x: -36, z: -10 }, { x: -45.5, z: -7.5, pace: 1.4 }] });
  // Sam is at the cabin, and steps out when Mira comes into view.
  const sam = add('person', 'Sam', -50, -7, { color: '#7ad7c4', figure: 'man', hair: 'crop', hairColor: '#2b2024', skin: '#c98f68', glasses: false,
    pace: 1.4, delay: 66, walk: [{ x: -47.4, z: -7.3 }] });
  // The bumblebee potters about near Mira, hangs in the air beside her, then makes for the cabin and, later, the eaves.
  const bee = add('bee', 'Bumblebee', 59.2, 26.4, { y: 0.9, pace: 0.8, smooth: true, walk: [
    { x: 60.6, z: 24.6, y: 1.25 }, { x: 62.1, z: 23.9, y: 0.95 }, { x: 61.9, z: 23.3, y: 1.4 }, { x: 61.4, z: 22.2, y: 1.55, wait: 8 },
    { x: 40, z: 14, y: 3, pace: 5.5 }, { x: -20, z: -4, y: 2.5, pace: 5.5 }, { x: -52.5, z: -5.5, y: 0.9, pace: 5.5, wait: 0 },
    { x: -53.6, z: -7.8, y: 1.7, pace: 0.8 }, { x: -55.3, z: -9.1, y: 2.5, pace: 0.8, wait: 2.5 }, { x: -55.7, z: -9.6, y: 4.3, pace: 0.8 }] });
  bee.walk[6].wait = r2(88 - routeOf(bee).arrive[6]); // it rests by the door until the story clock reads 88 s
  add('bird', 'Bird over the lake', -150, 10, { y: 14, pace: 8, smooth: true, repeat: 'loop', walk: [{ x: -110, z: -30, y: 11 }, { x: -150, z: -75, y: 16 }, { x: -195, z: -30, y: 13 }] });
  add('block', 'Cabin', -56, -14, { turn: 270 }); // its porch and door face east, across the meadow
  add('tree', 'Pine by the cabin', -65, -5, { size: 1.5 }); add('tree', 'Pine behind the cabin', -63, -25, { size: 1.2 });
  add('tree', 'Lone pine', 16, -11, { size: 1.3 }); add('tree', 'Young pine', 6.5, -14.5, { size: 0.9 }); add('tree', 'South pine', -24, 16, { size: 1.1 });

  // ---- scenes
  const scene = (name, time, title = false) => { const s = { id: uid(), name, time, title }; p.scenes.push(s); return s.id; };
  p.scenes = [];
  const light = scene('The last of the light', 17.2, true), run = scene('Run', 17.45), waiting = scene('Someone waiting', 17.8), dark = scene('Before dark', 18.2, true);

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
  shot(light, 'How far it is', 16, [K(0, 68.6, 23.6, 2.3, 24, 287, -3), K(5, 69.4, 23.9, 12, 24, 287, -7), K(12, 70.4, 24.2, 34, 24, 287, -12)]);

  // II. Run
  shot(run, 'Setting off', 30, along(mira, 30, 8, 2, (q, d, s) => [q.x, q.z, 16 - 9 * s, 35, 250 + 50 * s, -90]), null, { kind: 'dissolve', time: 1.6 });
  shot(run, 'Into the sun', 38, along(mira, 38, 7, 4, (q, d, s) => [q.x - d.x * 6.2, q.z - d.z * 6.2, 1.3 + 0.9 * s, 24]), mira);
  shot(run, 'Between the pines', 45, along(mira, 45, 7, 2, (q, d) => [q.x - d.z * 23, q.z + d.x * 23, 1.7, 70]), mira);
  shot(run, 'Nearly there', 52, along(mira, 52, 7, 4, (q, d, s) => [q.x + d.x * (16 - 9 * s), q.z + d.z * (16 - 9 * s), 1.6 + 1.6 * s, 35 + 15 * s]), mira);

  // III. Someone waiting
  const from = (c, bearing, dist) => [c.x + Math.sin(bearing * DEG) * dist, c.z - Math.cos(bearing * DEG) * dist];
  shot(waiting, 'Sam', 54, [0, 1, 2, 3, 4].map((i) => K(1.5 * i, ...from(sam, 98, 5 + 2.4 * i), 1.75, 24 + 11.5 * i)), sam);
  shot(waiting, 'The last steps', 62, [K(0, -54.2, -4.2, 2.5, 40), K(5, -53.6, -3.8, 2.3, 40), K(10, -52.9, -3.4, 2.1, 42)], mira);
  const met = thingAt(mira, 74);
  shot(waiting, 'Home', 74, [0, 1, 2, 3, 4].map((i) => K(3.5 * i, ...from(met, 100 + 22.5 * i, 6.5), 1.8 + 0.15 * i, 50)), mira, { kind: 'dissolve', time: 1.2 });

  // IV. Before dark
  shot(dark, 'Home, too', 91, along(bee, 91, 11.5, 4, (q, d, s) => [q.x + 0.8, q.z + 3.6, 1.2 + q.y * 0.6, 70]), bee, { kind: 'fade', time: 2 });
  shot(dark, 'Before dark', 104, [K(0, -41, -6, 1.9, 24, 288, -3), K(8, -29.6, -2.3, 6, 24, 288, -5), K(24, 63.6, 28, 45, 24, 288, -9)], null, { kind: 'dissolve', time: 1.5 });
  p.settings.ending = { kind: 'fade', time: 3 };
  return p;
}

// The starter film of Skycrew 0.1 to 0.3, if nobody added or removed anything: three preset shots around "Hero".
export function looksLikeOldDemo(p) {
  return !p.scenes && p.name === 'My first film' && p.things.length === 9 && p.shots.length === 3
    && p.shots[0].name === 'Orbit · Hero' && p.shots[1].name === 'Reveal · Hero' && p.shots[2].name === 'Follow · Runner';
}
