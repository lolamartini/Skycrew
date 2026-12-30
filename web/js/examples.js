// The films in the example gallery (New, in the app). Pure: each `make` only builds a project.

import { uid, emptyProject, COLORS } from './model.js';
import { yawPitchTo, setWorld, thingAt, aimAt, routeOf, DEG } from './path.js';
import { scenery } from './terrain.js';
import { demoFilm } from './demo.js';

const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

// "The Shade Tree": thirty seconds, sixty years, one camera move.
//
// A girl plants a tree. The drone starts beside her at knee height and spirals outward, and never stops: the years go
// by, but the camera is always exactly where it was, going exactly as fast. That is what a planned flight is for. Each
// scene is the next stretch of a single path (`FLIGHT` below), and the shots begin and end "already moving".
// The picture is as unbroken as the path: one tree grows the whole time, the sun crosses the sky once, and people stay
// where they stand while they melt from one age into the next.
const LENGTH = 30, CUTS = [0, 5.5, 9.5, 13.5, 17.5, 21.5, LENGTH], HOURS = [6.8, 8.6, 10.4, 13, 15.6, 17, 17.8];
// The one flight. T is the time in the film; the tree stands at the middle of the set.
const EASE_IN = 2, EASE_OUT = 4, WHOLE = LENGTH - (EASE_IN + EASE_OUT) / 2;
export function FLIGHT(T) {
  const left = LENGTH - T, done = T < EASE_IN ? (T * T) / (2 * EASE_IN) : left < EASE_OUT ? WHOLE - (left * left) / (2 * EASE_OUT) : T - EASE_IN / 2; // gently away, gently to rest
  const u = done / WHOLE, bearing = (30 + 420 * (1 - (1 - u) ** 1.2)) * DEG; // a little over once round it, quickest when close
  const away = 5 * Math.exp(1.98 * u), up = 1.15 + 13.5 * u ** 2.2; // ever wider, and late in the film ever higher
  const pose = { x: Math.sin(bearing) * away, y: up, z: -Math.cos(bearing) * away }, yp = yawPitchTo(pose, { x: 0, y: 0.6 + 8.2 * u ** 2, z: 0 });
  return { ...pose, yaw: yp.yaw, pitch: yp.pitch, focal: 24 + 22 * (1 - u) ** 2 };
}

export function shadeTree() {
  const p = emptyProject();
  setWorld(scenery('coast'));
  p.name = 'The Shade Tree'; p.settings.location = 'coast'; p.settings.ending = { kind: 'fade', time: 1.8 };
  p.settings.takeoff = { x: 22, z: 24 }; // out to the south-east, so the way there and back never crosses the grown tree
  p.scenes = [];
  // Things are on set only in the scenes they are listed for: everyone here is the same few people at different ages.
  const add = (kind, name, bearing, dist, extra = {}) => { const t = { id: uid(), kind, name, x: r2(Math.sin(bearing * DEG) * dist), z: r2(-Math.cos(bearing * DEG) * dist), size: 1, color: COLORS[5], ...extra }; p.things.push(t); return t; };
  const ring = (from, dist, step = 60, y) => Array.from({ length: 5 }, (_, i) => ({ x: r2(Math.sin((from + step * (i + 1)) * DEG) * dist), z: r2(-Math.cos((from + step * (i + 1)) * DEG) * dist), ...(y ? { y: y + 0.12 * ((i % 2) * 2 - 1) } : {}) })); // a loop round the tree
  const ana = { color: '#ffc46b', hairColor: '#3d261b', skin: '#e3b48c', outfit: 'collar' }, june = { color: '#7ad7c4', hairColor: '#b5482f', skin: '#f6d3b8', outfit: 'scarf', hair: 'long' }, kit = { color: '#ff7a9c', hairColor: '#5a3a26', skin: '#e9b996', hair: 'buns', outfit: 'pinafore' };
  const grown = { hair: 'bun', glasses: true, frames: 'black' }, A = [190, 1.9], J = [213, 1.9], toJune = 292, toAna = 112; // the two places by the tree that are always theirs
  add('block', 'The house', 292, 34, { turn: 112 });
  const tree = add('tree', 'The tree', 0, 0, { size: 0.1, style: 'round', variant: 2, grow: { to: 1.6, start: 2, time: LENGTH - 4 } });
  const cat = (name, from, dist) => add('cat', name, from, dist, { pace: 1.3, smooth: true, repeat: 'loop', walk: ring(from, dist) });

  const YEARS = [
    { name: 'Year one', cast: () => [add('person', 'Ana, seven', ...A, { ...ana, hair: 'braids', size: 0.56, turn: 10 }), add('bee', 'Bee', 60, 0.75, { y: 0.85, pace: 0.6, smooth: true, repeat: 'loop', walk: ring(60, 0.75, -60, 0.85) })] },
    { name: 'Year six', cast: () => [add('person', 'Ana, twelve', ...A, { ...ana, hair: 'pony', size: 0.8, turn: 10 }), cat('Pepper', 200, 2.4)] },
    { name: 'Year fifteen', cast: () => [add('person', 'Ana, twenty-one', ...A, { ...ana, ...grown, turn: toJune }), add('person', 'June', 292, 6.6, { ...june, pace: 2.4, delay: CUTS[2] + 0.2, smooth: true, walk: [{ x: r2(Math.sin(J[0] * DEG) * J[1]), z: r2(-Math.cos(J[0] * DEG) * J[1]) }], face: toAna })] },
    { name: 'Year twenty', cast: () => [add('person', 'Ana, twenty-six', ...A, { ...ana, ...grown, turn: toJune }), add('person', 'June', ...J, { ...june, turn: toAna })] },
    { name: 'Year thirty', cast: () => [add('person', 'Ana, thirty-six', ...A, { ...ana, ...grown, turn: toJune }), add('person', 'June', ...J, { ...june, hair: 'bob', turn: toAna }),
      add('person', 'Kit, five', 20, 3.4, { ...kit, size: 0.52, pace: 2.2, smooth: true, repeat: 'loop', walk: ring(20, 3.4) }), cat('Pepper the second', 80, 3.4)] },
    { name: 'Year sixty', cast: () => [add('person', 'Ana, sixty-seven', ...A, { ...ana, ...grown, hairColor: '#e8e2dc', turn: toJune }), add('person', 'June', ...J, { ...june, hair: 'bob', hairColor: '#e8e2dc', turn: toAna }),
      add('person', 'Kit, thirty-five', 60, 4.6, { ...kit, hair: 'bun', turn: 27 }), add('person', 'Kit’s girl, seven', 46, 5.6, { color: '#ffc46b', hair: 'braids', hairColor: '#5a3a26', skin: '#e9b996', size: 0.56, turn: 185 }),
      add('tree', 'The next one', 53, 5.2, { size: 0.1, style: 'round', variant: 2 }), add('cat', 'Pepper the third', 96, 4.4, { turn: 100 }),
      add('bird', 'Gull', 300, 12, { y: 13, pace: 6, smooth: true, repeat: 'loop', walk: ring(300, 12, 60, 13) }), add('bird', 'Gull', 318, 14, { y: 14.4, pace: 6.4, smooth: true, repeat: 'loop', walk: ring(318, 14, 60, 14.4) })] },
  ];
  YEARS.forEach((y, i) => {
    const sc = { id: uid(), name: y.name, time: HOURS[i], until: HOURS[i + 1], title: true }, from = CUTS[i], length = CUTS[i + 1] - from, n = Math.round(length / 0.5), first = p.things.length;
    p.scenes.push(sc);
    y.cast(); for (const t of p.things.slice(first)) t.scenes = [sc.id];
    const keys = Array.from({ length: n + 1 }, (_, k) => { const t = (length * k) / n, q = FLIGHT(from + t); return { t: r2(t), x: r3(q.x), y: r3(q.y), z: r3(q.z), yaw: r3(q.yaw), pitch: r3(q.pitch), focal: r3(q.focal) }; });
    p.shots.push({ id: uid(), scene: sc.id, name: y.name, lookAt: null, watch: tree.id, clock: from, keys, roll: { in: i > 0, out: i < YEARS.length - 1 }, into: i ? { kind: 'dissolve', time: 1.2 } : { kind: 'fade', time: 1.2 } });
  });
  return p;
}

// "The Getaway": a car chase in the desert, and why it was happening. Where "The Shade Tree" is one long move, this is
// the opposite: short shots, high speed, and a different angle every time. The drone leads, follows, circles, and looks
// straight down on two moving cars, all on one story clock, so the chase carries on from shot to shot.
export function getaway() {
  const p = emptyProject();
  setWorld(scenery('desert'));
  p.name = 'The Getaway'; p.settings.location = 'desert'; p.settings.ending = { kind: 'fade', time: 1.6 };
  const scene = (name, time) => ({ id: uid(), name, time, title: true });
  const chase = scene('The chase', 16.9), out = scene('Out of petrol', 17.2), pepper = scene('You forgot Pepper', 17.6);
  p.scenes = [chase, out, pepper];
  const add = (kind, name, x, z, scenes, extra) => { const t = { id: uid(), kind, name, x, z, size: 1, color: COLORS[5], scenes: scenes.map((s) => s.id), ...extra }; p.things.push(t); return t; };
  const rosa = { color: '#ffc46b', hair: 'curls', hairColor: '#2b2024', skin: '#c98f68', glasses: true, frames: 'black', outfit: 'scarf' }, bea = { color: '#7ad7c4', hair: 'long', hairColor: '#b5482f', skin: '#f6d3b8', glasses: false, outfit: 'collar' };
  const road = [[-18, 44], [20, 36], [46, 12], [42, -22], [12, -40], [-14, -26], [-28, -8]].map(([x, z]) => ({ x, z, pace: 10.5 }));
  const red = add('car', 'Red car', -56, 32, [chase, out], { color: '#d8402f', open: true, rider: rosa, smooth: true, pace: 10.5, walk: [...road, { x: -42, z: 4, pace: 8 }] });
  const teal = add('car', 'Teal car', -56, 32, [chase, out], { color: '#2a9d9a', open: true, rider: bea, cat: true, smooth: true, pace: 10.5, delay: 1.3, walk: [...road, { x: -34.5, z: -6.5, pace: 6 }] });
  const stop = Math.ceil(routeOf(red).total * 10) / 10; // the moment the red car rolls to a halt

  const shot = (sc, name, clock, keys, on, extra = {}) => {
    const sh = { id: uid(), scene: sc.id, name, lookAt: on ? on.id : null, clock: r2(clock), keys: keys.map((k) => ({ t: r2(k[0]), x: r3(k[1]), y: r3(k[2]), z: r3(k[3]), yaw: k[5] ?? 0, pitch: k[6] ?? 0, focal: r2(k[4]) })), roll: { in: true, out: true }, ...extra };
    if (on) for (const k of sh.keys) { const yp = yawPitchTo(k, aimAt(on, k.t + sh.clock)); k.yaw = r2(yp.yaw ?? 0); k.pitch = r2(yp.pitch); }
    p.shots.push(sh);
  };
  // Keyframes that travel with a car. `place(s)` gives [compass angle off the car's nose, distance, height, lens].
  // The nose is taken to turn evenly over the shot: a drone far out to one side cannot copy every twitch of the wheel.
  const ride = (car, clock, length, n, place) => Array.from({ length: n + 1 }, (_, i) => {
    const h0 = thingAt(car, clock).heading, turn = ((thingAt(car, clock + length).heading - h0 + 540) % 360) - 180;
    const t = (length * i) / n, q = thingAt(car, clock + t), [round, dist, up, focal] = place(i / n), a = (h0 + (turn * i) / n + round) * DEG;
    return [t, q.x + Math.sin(a) * dist, up, q.z - Math.cos(a) * dist, focal];
  });

  // I. The chase
  const by = thingAt(red, 5), n = (by.heading + 90) * DEG;
  shot(chase, 'Here they come', 2, [[0, by.x + Math.sin(n) * 8.4, 1.1, by.z - Math.cos(n) * 8.4, 46], [4.6, by.x + Math.sin(n) * 7.8, 1.5, by.z - Math.cos(n) * 7.8, 30]], red, { into: { kind: 'fade', time: 0.8 } });
  shot(chase, 'On her tail', 6.6, ride(red, 6.6, 3.2, 4, (s) => [158 + 14 * s, 9.5 - 2 * s, 2.8 - 0.6 * s, 24]), red);
  shot(chase, 'In the mirror', 9.8, ride(red, 9.8, 3.4, 4, (s) => [14 - 8 * s, 11 - s, 1.7, 48]), red);
  const over = [0, 1.7, 3.4].map((t) => { const a = thingAt(red, 13.2 + t), b = thingAt(teal, 13.2 + t); return [t, (a.x + b.x) / 2, 27 - 1.6 * t, (a.z + b.z) / 2, 28]; }), along = Math.atan2(over[2][1] - over[0][1], -(over[2][3] - over[0][3])) / DEG;
  shot(chase, 'From above', 13.2, over.map((k) => [...k, r2((along + 270) % 360), -89]), null, { watch: red.id }); // the road runs across the wide picture
  shot(chase, 'Side by side', 16.6, ride(teal, 16.6, 3.2, 4, (s) => [-82 + 6 * s, 20 - 2 * s, 1.6, 70]), teal, { place: { x: 1, y: 0 } });
  shot(chase, 'Right round them', 19.8, ride(red, 19.8, 4.2, 4, (s) => [130 - 85 * s, 10, 3.4 - s, 26]), red);

  // II. Out of petrol: a dolly zoom. She stays the same size while the car behind her swells
  const end = thingAt(red, stop), nose = (end.heading + 12) * DEG;
  shot(out, 'Out of petrol', stop - 0.5, [0, 1, 2, 3, 4].map((i) => { const c = thingAt(red, stop - 0.5 + i * 1.1), d = [7, 9.4, 12, 14.2, 15.4][i]; return [i * 1.1, c.x + Math.sin(nose) * d, 1.9, c.z - Math.cos(nose) * d, 24 * (d / 7)]; }), red, { roll: { in: true, out: false } });

  // III. The same place a minute later, everyone on foot
  const at = (car) => { const q = thingAt(car, 999); return [r2(q.x), r2(q.z), r2(q.heading)]; }, [rx, rz, rh] = at(red), [tx, tz, th] = at(teal);
  add('car', 'Red car, parked', rx, rz, [pepper], { color: '#d8402f', open: true, turn: rh }); add('car', 'Teal car, parked', tx, tz, [pepper], { color: '#2a9d9a', open: true, turn: th });
  const R = add('person', 'Rosa', rx + 3.2, rz + 0.6, [pepper], { ...rosa, turn: 49 }), B = add('person', 'Bea', tx + 3.6, tz + 2.2, [pepper], { ...bea, pace: 2.8, delay: 4.6, smooth: true, walk: [{ x: rx + 3.75, z: rz + 0.12 }], turn: 215 });
  const cat = add('cat', 'Pepper', tx + 3.0, tz + 3.0, [pepper], { pace: 1.6, delay: 0.6, smooth: true, walk: [{ x: rx + 3.9, z: rz + 1.3 }] });
  shot(pepper, 'Pepper', 0, [[0, rx + 9.2, 1.1, rz - 1.4, 50], [2.5, rx + 8.6, 1.1, rz - 0.2, 46], [5, rx + 7.9, 1.15, rz + 1.2, 40]], cat, { roll: { in: false, out: true } });
  // It starts close on the three of them and ends with the whole canyon. The aim lifts off them slowly, to let the sky in.
  const home = [[0, 118, 6.4, 1.6, 42], [3.6, 106, 7.4, 1.8, 38], [7, 82, 17, 5, 28], [11, 66, 38, 13, 24]].map(([t, round, away, y, f], i) => {
    const cx = rx + 3.5, cz = rz + 0.4, k = { x: cx + Math.sin(round * DEG) * away, y, z: cz - Math.cos(round * DEG) * away }, q = yawPitchTo(k, { x: cx, y: 1.15 + [0, 0, 2.2, 7][i], z: cz });
    return [t, k.x, k.y, k.z, f, r2(q.yaw), r2(q.pitch)];
  });
  shot(pepper, 'The way home', 6.8, home, null, { watch: R.id });
  return p;
}

export const EXAMPLES = [
  { id: 'getaway', name: 'The Getaway', length: '42 seconds', blurb: 'Two cars, one desert, and a very good reason for the chase. Fast cuts from every angle: leading, following, circling, straight down, and a dolly zoom.', make: getaway },
  { id: 'shade', name: 'The Shade Tree', length: '30 seconds', blurb: 'A girl plants a tree, and one unbroken camera move carries us through the next sixty years. The years melt past and the move never breaks, which takes a flight that can be repeated exactly.', make: shadeTree, view: { p: [44, 34, 40], t: [0, 3, 0] } },
  { id: 'home', name: 'Home before dark', length: '75 seconds', blurb: 'Four scenes and twelve shots that tell a small story, with people, a cat, a bird, and a bumblebee on planned routes. Good for taking apart.', make: demoFilm },
];
