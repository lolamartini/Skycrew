// Skycrew data model: what a project is made of. No drawing code here.
//
// Coordinates: metres. x = east, y = up (altitude above the take-off ground), z = south (so north is -z).
// Heading (yaw): compass degrees, 0 = north, 90 = east. Tilt (pitch): 0 = level, -90 = straight down.
// Lens (focal): millimetres, "35 mm equivalent", the number photographers already know.

export const FORMAT = 'skycrew-project';
export const VERSION = 1;

export const uid = () => Math.random().toString(36).slice(2, 9);

// Things that can stand on the set. h = height, r = half-width, aim = the height the camera looks at.
export const KINDS = {
  person: { label: 'Person', h: 1.75, r: 0.4, aim: 1.5, icon: '🧍' },
  tree: { label: 'Tree', h: 8, r: 2.2, aim: 4.5, icon: '🌲' },
  block: { label: 'Building', h: 6, r: 4, aim: 3, icon: '🏠' },
  car: { label: 'Car', h: 1.5, r: 2.2, aim: 0.9, icon: '🚗' },
  cat: { label: 'Cat', h: 0.55, r: 0.25, aim: 0.3, icon: '🐈', soft: true },
  // `air`: it can be given a height and fly. `soft`: the flight check leaves it alone.
  bird: { label: 'Bird', h: 0.3, r: 0.75, aim: 0.1, icon: '🕊️', air: true, soft: true, y: 20 },
  bee: { label: 'Bumblebee', h: 0.22, r: 0.16, aim: 0.1, icon: '🐝', air: true, soft: true, y: 1.2 }, // drawn about fifteen times life size, so a camera can find it
  model: { label: '3D model', h: 3, r: 2, aim: 1.8, icon: '📦', air: true }, // an imported file; its real size is in thing.dims
};
// Height, half-width and aim height of a thing at size 1. Imported models carry their own measurements.
export const dimsOf = (th) => (th.kind === 'model' && th.dims ? { ...KINDS.model, h: th.dims.h, r: th.dims.r, aim: th.dims.h * 0.6 } : KINDS[th.kind] || KINDS.person);

// How a person looks. Women by default; every part can be chosen, and anything not chosen is picked from the
// person's id, so the same person always looks the same.
export const FIGURES = [{ id: 'woman', label: 'Woman' }, { id: 'man', label: 'Man' }];
export const HAIR_STYLES = [{ id: 'bun', label: 'Messy bun' }, { id: 'long', label: 'Long waves' }, { id: 'pony', label: 'High ponytail' }, { id: 'bob', label: 'Bob with a fringe' },
  { id: 'braids', label: 'Two plaits' }, { id: 'buns', label: 'Space buns' }, { id: 'curls', label: 'Curls' }, { id: 'pixie', label: 'Pixie cut' }, { id: 'crop', label: 'Short crop' }];
export const HAIR_COLORS = ['#2b2024', '#5a3a26', '#8a5a34', '#d9b36c', '#b5482f', '#e8e2dc', '#f2a7c3', '#3d261b'];
export const SKIN_TONES = ['#f6d3b8', '#e9b996', '#c98f68', '#a46c47', '#6f4a33', '#e3b48c'];
export const GLASSES = [{ id: 'no', label: 'None' }, { id: 'yes', label: 'Round, rose gold' }, { id: 'black', label: 'Big and round, black' }];
export const OUTFITS = [{ id: 'dress', label: 'Plain dress' }, { id: 'collar', label: 'Collar and buttons' }, { id: 'scarf', label: 'Scarf' }, { id: 'pinafore', label: 'Pinafore' }, { id: 'coat', label: 'Smart coat and pearls' }];
export function lookOf(th) {
  const n = [...String(th.id || '')].reduce((q, ch) => (q * 31 + ch.charCodeAt(0)) >>> 0, 7), figure = th.figure === 'man' ? 'man' : 'woman';
  const styles = figure === 'man' ? ['crop'] : ['long', 'pony', 'bob', 'bun', 'braids', 'buns', 'curls', 'pixie'];
  return { figure, hair: HAIR_STYLES.some((h) => h.id === th.hair) ? th.hair : styles[n % styles.length],
    hairColor: th.hairColor || HAIR_COLORS[(n >>> 3) % 6], skin: th.skin || SKIN_TONES[(n >>> 7) % 5], glasses: !!th.glasses,
    frames: th.frames === 'black' ? 'black' : 'rose', outfit: figure === 'woman' && OUTFITS.some((o) => o.id === th.outfit) ? th.outfit : 'dress' };
}

export const COLORS = ['#ff7a9c', '#ffc46b', '#7ad7c4', '#9aa8ff', '#f29be0', '#ffffff'];

// maxAccel: m/s², how hard it can speed up or brake; tiltUp: degrees the camera can look above level; minutes: time in the air.
// Generic drone profiles. The numbers are round, editable starting points, not any maker's specification.
export const DRONES = {
  cine: { name: 'Camera drone (zoom lens)', maxSpeed: 15, maxClimb: 5, maxDescent: 3, maxYawRate: 100, focalMin: 24, focalMax: 70, maxAccel: 6, tiltUp: 30, minutes: 25 },
  compact: { name: 'Compact drone (fixed lens)', maxSpeed: 12, maxClimb: 4, maxDescent: 3, maxYawRate: 100, focalMin: 24, focalMax: 24, maxAccel: 5, tiltUp: 20, minutes: 25 },
  tele: { name: 'Heavy lifter (long zoom)', maxSpeed: 17, maxClimb: 6, maxDescent: 4, maxYawRate: 80, focalMin: 24, focalMax: 160, maxAccel: 5, tiltUp: 30, minutes: 20 },
  fpv: { name: 'FPV / cinewhoop (wide lens)', maxSpeed: 25, maxClimb: 10, maxDescent: 8, maxYawRate: 250, focalMin: 16, focalMax: 16, maxAccel: 14, tiltUp: 45, minutes: 7 },
  indoor: { name: 'Small indoor drone (slow)', maxSpeed: 1.5, maxClimb: 0.8, maxDescent: 0.6, maxYawRate: 90, focalMin: 24, focalMax: 24, maxAccel: 2, tiltUp: 20, minutes: 10 },
};

// Choosing the indoor drone also brings the distances down to a room's size, and choosing another puts them back, unless they were set by hand.
const NEAR = { safeDistance: 1, floor: 0.3, ceiling: 5 }, OPEN = { safeDistance: 3, floor: 1, ceiling: 120 };
export function pickDrone(project, id) {
  const was = project.drone.profile, s = project.settings, from = was === 'indoor' ? NEAR : OPEN, to = id === 'indoor' ? NEAR : OPEN;
  Object.assign(project.drone, { profile: id }, DRONES[id]);
  if ((was === 'indoor') !== (id === 'indoor')) for (const k of Object.keys(to)) if (id === 'indoor' ? s[k] > to[k] : s[k] === from[k]) s[k] = to[k];
}

export const ASPECTS = [
  { id: '2.39', label: 'Cinema 2.39:1', v: 2.39 },
  { id: '1.85', label: 'Cinema 1.85:1', v: 1.85 },
  { id: '16:9', label: 'Video 16:9', v: 16 / 9 },
  { id: '4:3', label: 'Classic 4:3', v: 4 / 3 },
  { id: '1:1', label: 'Square 1:1', v: 1 },
  { id: '9:16', label: 'Vertical 9:16', v: 9 / 16 },
];
export const aspectOf = (project) => (ASPECTS.find((a) => a.id === project.settings.aspect) || ASPECTS[2]).v;

export function lensName(f) {
  if (f < 20) return 'ultra-wide';
  if (f < 35) return 'wide';
  if (f < 60) return 'normal';
  if (f < 100) return 'portrait';
  return 'telephoto';
}

// Field of view in radians for a lens and a frame shape. 36 mm is the long side of the frame.
export function fovs(focal, aspect) {
  const long = 2 * Math.atan(18 / focal);
  if (aspect >= 1) return { h: long, v: 2 * Math.atan(Math.tan(long / 2) / aspect) };
  return { v: long, h: 2 * Math.atan(Math.tan(long / 2) * aspect) };
}

export function newThing(kind, x, z, n) {
  const t = { id: uid(), kind, name: `${KINDS[kind].label} ${n}`, x, z, size: 1, color: COLORS[(n - 1) % COLORS.length] };
  if (KINDS[kind].y) t.y = KINDS[kind].y;
  return t;
}

export function emptyProject() {
  return {
    format: FORMAT, version: VERSION, name: 'Untitled film',
    settings: { aspect: '2.39', ceiling: 120, floor: 1, safeDistance: 3, home: { lat: null, lon: null }, location: 'alpine', time: 17.5 },
    drone: { profile: 'cine', ...DRONES.cine },
    things: [], shots: [],
  };
}

export function validProject(p) {
  return !!p && p.format === FORMAT && Array.isArray(p.shots) && Array.isArray(p.things) && !!p.drone && !!p.settings;
}
// Fills in anything a film saved by an older Skycrew doesn't have yet.
export function upgrade(p) {
  const fresh = emptyProject().settings;
  p.settings = { ...fresh, ...p.settings };
  p.drone = { ...(DRONES[p.drone.profile] || DRONES.cine), ...p.drone };
  mend(p, fresh);
  return p;
}
// A film file is plain text that anyone, or any other program, may have written or edited. Whatever would stop Skycrew
// from drawing is put right here, once, when the film is opened: numbers that are not numbers, keyframes out of order,
// a shot with nothing in it, a camera kept on somebody who is no longer on the set.
function mend(p, fresh) {
  const num = Number.isFinite, S = p.settings, base = DRONES[p.drone.profile] || DRONES.cine;
  if (typeof p.name !== 'string') p.name = 'Untitled film';
  for (const k of ['ceiling', 'floor', 'safeDistance', 'time']) if (!num(S[k]) || S[k] < 0) S[k] = fresh[k];
  if (S.time > 24) S.time = fresh.time;
  if (!S.home || typeof S.home !== 'object') S.home = { lat: null, lon: null };
  if (!num(S.home.lat) || !num(S.home.lon) || Math.abs(S.home.lat) > 90 || Math.abs(S.home.lon) > 180) S.home = { ...S.home, lat: null, lon: null };
  for (const k of Object.keys(base)) if (typeof base[k] === 'number' && !(num(p.drone[k]) && p.drone[k] >= 0)) p.drone[k] = base[k];
  p.things = p.things.filter((t) => t && typeof t === 'object' && KINDS[t.kind] && num(t.x) && num(t.z));
  const ids = new Set();
  for (const t of p.things) {
    if (!t.id || ids.has(t.id)) t.id = uid(); ids.add(t.id);
    if (!(num(t.size) && t.size > 0)) t.size = 1;
    if (typeof t.name !== 'string') t.name = KINDS[t.kind].label;
    if (t.walk !== undefined) { t.walk = Array.isArray(t.walk) ? t.walk.filter((q) => q && num(q.x) && num(q.z)) : []; if (!t.walk.length) delete t.walk; }
    if (t.pace !== undefined && !(num(t.pace) && t.pace > 0)) delete t.pace;
  }
  if (p.scenes !== undefined) { // scenes: real ones, each with its own name tag
    const tags = new Set();
    p.scenes = Array.isArray(p.scenes) ? p.scenes.filter((q) => q && typeof q === 'object' && typeof q.id === 'string' && q.id && !tags.has(q.id) && tags.add(q.id)) : [];
    for (const q of p.scenes) { if (typeof q.name !== 'string') q.name = 'Scene'; if (!num(q.time) || q.time < 0 || q.time > 24) q.time = S.time; if (q.until !== undefined && !(num(q.until) && q.until >= 0 && q.until <= 24)) delete q.until; }
    for (const t of p.things) if (t.scenes !== undefined) { t.scenes = Array.isArray(t.scenes) ? t.scenes.filter((id) => tags.has(id)) : []; if (!t.scenes.length) delete t.scenes; } // on set in no scene at all would be gone for good
  }
  const seen = new Set();
  p.shots = p.shots.filter((sh) => sh && typeof sh === 'object' && Array.isArray(sh.keys));
  for (const sh of p.shots) {
    if (!sh.id || seen.has(sh.id)) sh.id = uid(); seen.add(sh.id);
    if (typeof sh.name !== 'string') sh.name = 'Shot';
    const keys = sh.keys.filter((k) => k && num(k.t) && num(k.x) && num(k.y) && num(k.z)).sort((a, b) => a.t - b.t), ok = [];
    for (const k of keys) {
      if (ok.length && k.t - ok[ok.length - 1].t < 0.005) continue; // two keyframes at one moment: the first one stays
      if (!num(k.yaw)) k.yaw = ok.length ? ok[ok.length - 1].yaw : 0;
      if (!num(k.pitch)) k.pitch = ok.length ? ok[ok.length - 1].pitch : 0;
      if (!(num(k.focal) && k.focal > 0)) k.focal = ok.length ? ok[ok.length - 1].focal : 24;
      ok.push(k);
    }
    if (ok.length && ok[0].t !== 0) { const t0 = ok[0].t; for (const k of ok) k.t = Math.round((k.t - t0) * 100) / 100; }
    const whole = ok.length === sh.keys.length && ok.every((k, i) => k === sh.keys[i]);
    if (!whole) { sh.keys = ok; delete sh.live; delete sh.flow; } // what is left is flown as it stands
    if (sh.lookAt && !ids.has(sh.lookAt)) sh.lookAt = null;
  }
  p.shots = p.shots.filter((sh) => sh.keys.length > 0);
}
// How fast people on the set move, in metres a second.
export const PACES = [{ v: 0.4, label: 'Drift' }, { v: 0.8, label: 'Stroll' }, { v: 1.4, label: 'Walk' }, { v: 3, label: 'Jog' }, { v: 5.5, label: 'Run' }, { v: 8, label: 'Bike' }, { v: 14, label: 'Car' }];
export const REPEATS = { once: 'Stops at the end', loop: 'Goes round again', ping: 'Turns back' };

// Who is on set in a scene. A thing with no `scenes` list is there for the whole film; otherwise only in the scenes listed.
export const inScene = (th, sceneId) => !Array.isArray(th.scenes) || !sceneId || th.scenes.includes(sceneId);
export const forScene = (project, sceneId) => (project.things.every((t) => inScene(t, sceneId)) ? project : { ...project, things: project.things.filter((t) => inScene(t, sceneId)) });

export const shotDuration = (shot) => (shot.keys.length ? shot.keys[shot.keys.length - 1].t : 0);

// Files (imported 3D models) travel inside a saved film as text. These turn bytes into that text and back.
export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function base64ToBytes(text) {
  const s = atob(text), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
// The 3D-model files a film needs: one storage id per file, however many times it stands on the set.
export const modelIds = (project) => [...new Set(project.things.filter((t) => t.kind === 'model' && t.model).map((t) => t.model))];
