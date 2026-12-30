// Swoopera locations: the landscape around the set. Pure maths, no drawing.
//
// Every location is made from a seed, so the same place is always the same shape, on every computer.
// The middle of every location is a flat meadow (the set), about 60 m in every direction, at height 0.
// Beyond it the land rises and falls; `ground(x, z)` gives its height anywhere, and the flight check uses it.

import { manyPlaces, placeOf, atPlace } from './model.js';
import { setWorld, worldNow } from './path.js';
import { placeWorld, soundPlace } from './realmap.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export function hash(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(ix, iz, seed), hash(ix + 1, iz, seed), u), lerp(hash(ix, iz + 1, seed), hash(ix + 1, iz + 1, seed), u), v);
}
// Soft, cloud-like noise between 0 and 1.
export function fbm(x, z, seed, octaves = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < octaves; i++) { s += a * noise(x * f, z * f, seed + i); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
// Sharp-crested noise between 0 and 1, for mountain ridges.
function ridged(x, z, seed, octaves = 5) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < octaves; i++) { const v = 1 - Math.abs(2 * noise(x * f, z * f, seed + i) - 1); s += a * v * v; n += a; a *= 0.5; f *= 2.1; }
  return s / n;
}

export const LOCATIONS = {
  alpine: {
    name: 'Alpine valley', seed: 11, flat: 60, hills: 16, peaks: 420, peakFrom: 240, peakTo: 1150,
    lake: { x: -165, z: -80, r: 120, depth: 11 }, water: -3, snowLine: 170, time: 17.5,
    colors: { grass: '#6d9a52', grass2: '#93ad62', rock: '#8a857f', snow: '#f6f8fc', sand: '#b7ab88', water: '#2c6d8c' },
    trees: { style: 'pine', count: 1100, maxHeight: 150, color: '#3f6f4b' }, rocks: 140,
    sky: { rayleigh: 1.4, mie: 0.004, clouds: 0.38 },
  },
  desert: {
    name: 'Desert canyon', seed: 23, flat: 60, hills: 5, mesas: 80, water: null, snowLine: 1e9, time: 17.4,
    colors: { grass: '#cf9562', grass2: '#deb07f', rock: '#a55a38', snow: '#fff', sand: '#deb07f', water: '#2c6d8c' },
    trees: { style: 'shrub', count: 420, maxHeight: 40, color: '#7f8c50' }, rocks: 320,
    sky: { rayleigh: 0.9, mie: 0.003, clouds: 0.1 },
  },
  coast: {
    name: 'Island coast', seed: 37, flat: 60, hills: 10, island: { from: 170, to: 430, drop: 27 }, peaks: 150, peakFrom: 750, peakTo: 1350,
    water: -1.5, snowLine: 1e9, time: 9,
    colors: { grass: '#78aa58', grass2: '#9bbb66', rock: '#8e8a7b', snow: '#fff', sand: '#e6d6a6', water: '#1c7fa6' },
    trees: { style: 'round', count: 650, maxHeight: 60, color: '#4c8c4a' }, rocks: 90,
    sky: { rayleigh: 1.1, mie: 0.004, clouds: 0.5 },
  },
};
LOCATIONS.plain = { // nothing but level ground: for places mapped from a video, which bring their own surroundings
  name: 'Plain ground', seed: 5, flat: 1e6, hills: 0, water: null, snowLine: 1e9, time: 13,
  colors: { grass: '#8d8a86', grass2: '#94918c', rock: '#8a857f', snow: '#fff', sand: '#b7ab88', water: '#2c6d8c' },
  trees: { style: 'round', count: 0, maxHeight: 1, color: '#4c8c4a' }, rocks: 0,
  sky: { rayleigh: 1.1, mie: 0.004, clouds: 0.3 },
};
export const TREE_SHAPES = { pine: { h: 8.4, r: 2.3 }, round: { h: 7, r: 2.6 }, shrub: { h: 1.1, r: 1.1 } };

function makeGround(L) {
  const s = L.seed;
  return (x, z) => {
    const d = Math.hypot(x, z), mask = smooth(L.flat, L.flat * 2.8, d);
    if (mask === 0) return 0;
    let h = (fbm(x / 210, z / 210, s, 4) - 0.45) * 2 * L.hills;
    if (L.mesas) {
      const m = fbm(x / 340, z / 340, s + 70, 4), far = smooth(130, 280, d);
      h += (smooth(0.5, 0.545, m) + smooth(0.6, 0.63, m) * 0.6) * L.mesas * far;
    }
    if (L.island) h -= smooth(L.island.from, L.island.to, d) * L.island.drop;
    if (L.peaks) h += ridged(x / 640, z / 640, s + 50, 5) * L.peaks * smooth(L.peakFrom, L.peakTo, d);
    if (L.lake) {
      const q = Math.hypot(x - L.lake.x, z - L.lake.z) / L.lake.r;
      if (q < 1) h = lerp(h, -L.lake.depth, (1 - q * q) ** 2);
    }
    return h * mask;
  };
}

// Trees and rocks sprinkled over the landscape, away from the meadow. Always the same for a location.
function scatter(L, ground) {
  let n = L.seed * 7919;
  const rnd = () => hash(n++, 17, L.seed);
  const shape = TREE_SHAPES[L.trees.style], trees = [], rocks = [];
  const wet = L.water == null ? -1e9 : L.water + 0.8;
  for (let tries = 0; trees.length < L.trees.count && tries < L.trees.count * 12; tries++) {
    const a = rnd() * Math.PI * 2, d = 78 + rnd() ** 1.7 * 900, x = Math.cos(a) * d, z = Math.sin(a) * d, y = ground(x, z);
    if (y < wet || y > L.trees.maxHeight) continue;
    if (fbm(x / 95, z / 95, L.seed + 9, 3) < 0.46 + (L.trees.style === 'shrub' ? -0.1 : 0)) continue; // clumps and clearings
    if (Math.abs(ground(x + 3, z) - y) + Math.abs(ground(x, z + 3) - y) > 3.6) continue; // too steep
    trees.push({ x, y, z, s: 0.75 + rnd() * 1.0, turn: rnd() * 6.28, tint: rnd() });
  }
  for (let tries = 0; rocks.length < L.rocks && tries < L.rocks * 8; tries++) {
    const a = rnd() * Math.PI * 2, d = 70 + rnd() ** 1.5 * 700, x = Math.cos(a) * d, z = Math.sin(a) * d, y = ground(x, z);
    if (y < wet - 1.5) continue;
    rocks.push({ x, y, z, s: 0.5 + rnd() ** 2 * 3.2, turn: rnd() * 6.28, tint: rnd() });
  }
  // A coarse grid so the flight check can ask "is there a tree here?" without looking at every tree.
  const CELL = 24, grid = new Map();
  for (const t of trees) {
    if (shape.h * t.s < 2) continue;
    const key = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(t);
  }
  const hit = (x, y, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(cx + i + ',' + (cz + j));
      if (!list) continue;
      for (const t of list) if (y < t.y + shape.h * t.s + 1 && Math.hypot(x - t.x, z - t.z) < shape.r * t.s + 1) return true;
    }
    return false;
  };
  return { trees, rocks, hit };
}

const cache = new Map();
// Everything about a location: its settings (L), the ground height function, its trees and rocks, and a tree test.
export function scenery(id) {
  const key = LOCATIONS[id] || cache.has(id) ? id : 'alpine';
  if (!cache.has(key)) {
    const L = LOCATIONS[key], ground = makeGround(L);
    cache.set(key, { id: key, L, ground, ...scatter(L, ground) });
  }
  return cache.get(key);
}

// Makes the real places of a film known, so that scenery() can give them. A map that cannot be read is left out, and its scenes go back to the valley.
export function knowMaps(p) {
  for (const id of Object.keys(p.maps || {})) {
    if (cache.has(id) && cache.get(id).real) continue;
    const d = p.maps[id];
    if (LOCATIONS[id] || !soundPlace(d)) { delete p.maps[id]; continue; }
    d.name = typeof d.name === 'string' && d.name ? d.name : 'A real place';
    cache.set(id, placeWorld(id, d, TREE_SHAPES));
  }
  if (p.maps && !Object.keys(p.maps).length) delete p.maps;
  const lost = (id) => !!id && !LOCATIONS[id] && !(p.maps && p.maps[id]);
  if (lost(p.settings.location)) p.settings.location = 'alpine';
  for (const s of p.scenes || []) if (lost(s.location) || s.location === p.settings.location) delete s.location;
  return p;
}
// Does something with the landscape of one scene under it, and puts back the one there was. `fn` gets the film as it is at that place.
// A film in one place is left as it is: whoever asks has set its landscape already.
export function withPlace(project, sceneId, fn) {
  if (!manyPlaces(project)) return fn(project);
  const was = worldNow(); setWorld(scenery(placeOf(project, sceneId)));
  try { return fn(atPlace(project, sceneId)); } finally { setWorld(was); }
}

// A simple sun for lighting a scene: rises in the east at 6, due south at noon, sets in the west at 18.
// This is for choosing a look, not a forecast: real sun times depend on the date and place.
export function sunAt(hours) {
  const az = 90 + (hours - 6) * 15, el = Math.max(-14, 62 * Math.sin((Math.PI * (hours - 6)) / 12));
  return { azimuth: ((az % 360) + 360) % 360, elevation: el };
}
export function timeName(hours) {
  const e = sunAt(hours).elevation, h = Math.floor(hours), m = Math.round((hours - h) * 60);
  const clock = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const mood = e < -6 ? 'night' : e < 0 ? 'blue hour' : e < 13 ? 'golden hour' : hours < 11 ? 'morning' : hours < 14 ? 'midday' : 'afternoon';
  return `${clock} · ${mood}`;
}
