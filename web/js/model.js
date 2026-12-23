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
  model: { label: '3D model', h: 3, r: 2, aim: 1.8, icon: '📦' }, // an imported file; its real size is in thing.dims
};
// Height, half-width and aim height of a thing at size 1. Imported models carry their own measurements.
export const dimsOf = (th) => (th.kind === 'model' && th.dims ? { ...KINDS.model, h: th.dims.h, r: th.dims.r, aim: th.dims.h * 0.6 } : KINDS[th.kind] || KINDS.person);

export const COLORS = ['#ff7a9c', '#ffc46b', '#7ad7c4', '#9aa8ff', '#f29be0', '#ffffff'];

// Generic drone profiles. The numbers are round, editable starting points, not any maker's specification.
export const DRONES = {
  cine: { name: 'Camera drone (zoom lens)', maxSpeed: 15, maxClimb: 5, maxDescent: 3, maxYawRate: 100, focalMin: 24, focalMax: 70 },
  compact: { name: 'Compact drone (fixed lens)', maxSpeed: 12, maxClimb: 4, maxDescent: 3, maxYawRate: 100, focalMin: 24, focalMax: 24 },
  tele: { name: 'Heavy lifter (long zoom)', maxSpeed: 17, maxClimb: 6, maxDescent: 4, maxYawRate: 80, focalMin: 24, focalMax: 160 },
  fpv: { name: 'FPV / cinewhoop (wide lens)', maxSpeed: 25, maxClimb: 10, maxDescent: 8, maxYawRate: 250, focalMin: 16, focalMax: 16 },
};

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
  return { id: uid(), kind, name: `${KINDS[kind].label} ${n}`, x, z, size: 1, color: COLORS[(n - 1) % COLORS.length] };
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
  p.settings = { ...emptyProject().settings, ...p.settings };
  return p;
}
// How fast people on the set move, in metres a second.
export const PACES = [{ v: 0.8, label: 'Stroll' }, { v: 1.4, label: 'Walk' }, { v: 3, label: 'Jog' }, { v: 5.5, label: 'Run' }, { v: 8, label: 'Bike' }, { v: 14, label: 'Car' }];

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
