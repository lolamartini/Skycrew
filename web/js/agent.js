// What an AI agent can do with a film: the tools that tools/mcp.mjs offers over MCP (Model Context Protocol), and that the open app
// carries out when an agent works along (agentlink.js). Pure: a tool gets a copy of the film and gives back what to say about it.
//
// TOOLS is the list, with a JSON Schema for each tool's input. `runTool(project, name, args)` checks the input, works on a copy, and
// returns { project, changed, say, data, focus, fresh }. A tool that fails throws a plain sentence, and the film stays as it was.

import { KINDS, DRONES, ASPECTS, PACES, REPEATS, FIGURES, HAIR_STYLES, OUTFITS, uid, emptyProject, newThing, aspectOf, shotDuration, forScene, inScene, placeOf, rigOf, setPlace, pickDrone, lookOf } from './model.js';
import { TRANSITIONS, newScene, tidyFilm, sceneShots, filmDuration, intoOf, endingOf, moveShot, removeScene, copyScene } from './film.js';
import { PRESETS, defaults, buildMove, refreshLive, aimKeys } from './presets.js';
import { LOCATIONS, withPlace, scenery, knowMaps } from './terrain.js';
import { setWorld, worldNow, setPicture, sampleShot, checkShot, checkView, tripOf, evenOut, retime, routeOf, takeoffOf } from './path.js';
import { fixIssue, fixView, canFix } from './fixes.js';
import { fitMove } from './rooms.js';
import { ADAPTERS, canRun } from './exporters.js';
import { EXAMPLES } from './examples.js';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const copy = (v) => JSON.parse(JSON.stringify(v));
const ids = (list) => list.map((q) => q.id);

// ---------------------------------------------------------------- the list of tools

const S = (description, more = {}) => ({ type: 'string', description, ...more }), N = (description, minimum, maximum) => ({ type: 'number', description, ...(minimum != null ? { minimum } : {}), ...(maximum != null ? { maximum } : {}) });
const B = (description) => ({ type: 'boolean', description }), O = (properties, required = [], description) => ({ type: 'object', properties, required, additionalProperties: false, ...(description ? { description } : {}) });
const A = (items, description, more = {}) => ({ type: 'array', items, description, ...more }), orNull = (s) => ({ ...s, type: [s.type, 'null'] });
const FAR = 2000;

const ROUTE = A(O({ x: N('meters east', -FAR, FAR), z: N('meters south', -FAR, FAR), y: N('height above the ground, only for things that fly', 0, 500), wait: N('seconds to stand still here', 0, 600), pace: N('speed toward this point, m/s', 0.1, 60) }, ['x', 'z']),
  'Where it goes after its starting place, point by point. An empty list takes the route away.', { maxItems: 200 });
const THING = {
  name: S('What to call it'), x: N('meters east of the middle of the set', -FAR, FAR), z: N('meters SOUTH of the middle (north is negative)', -FAR, FAR), y: N('height above the ground, only for things that fly', 0, 500),
  size: N('1 is normal size', 0.05, 20), turn: N('compass degrees it faces: 0 north, 90 east', -360, 360), color: S('#rrggbb', { pattern: '^#[0-9a-fA-F]{6}$' }),
  figure: S('people', { enum: ids(FIGURES) }), hair: S('people', { enum: ids(HAIR_STYLES) }), hairColor: S('people: #rrggbb', { pattern: '^#[0-9a-fA-F]{6}$' }), skin: S('people: #rrggbb', { pattern: '^#[0-9a-fA-F]{6}$' }),
  glasses: S('people', { enum: ['none', 'rose', 'black'] }), outfit: S('women', { enum: ids(OUTFITS) }),
  route: ROUTE, pace: N(`m/s along the route: ${PACES.map((p) => `${p.v} ${p.label.toLowerCase()}`).join(', ')}`, 0.1, 60), delay: N('seconds before it sets off', 0, 3600), smooth: B('curve through the points and ease in and out of stops'),
  repeat: S('at the end of the route', { enum: Object.keys(REPEATS) }), scenes: A(S('scene id or name'), 'Only on set in these scenes. An empty list means every scene.'),
};
const KEYS = A(O({ t: N('seconds from the start of the shot', 0, 3600), x: N('meters east', -FAR, FAR), y: N('height in meters above the middle of the set, not above the ground below', -500, 1000), z: N('meters south (north is negative)', -FAR, FAR),
  yaw: N('compass heading of the camera; ignored when lookAt is used', -720, 720), pitch: N('tilt: 0 level, -90 straight down; ignored when lookAt is used', -90, 90), focal: N('lens, mm (35 mm equivalent)', 8, 400), bend: N('0 turn sharply at this point, 1 normal, 2 wide sweep', 0, 2) }, ['t', 'x', 'y', 'z']),
  'The path by hand: where the drone is and when. The first one is at t = 0. Replaces a ready-made move.', { minItems: 1, maxItems: 400 });
const MOVE = O({ id: S('which ready-made move', { enum: ids(PRESETS) }), target: S('id or name of who or what it is about'), numbers: { type: 'object', description: 'Any of the move\'s own numbers (get_options lists them), such as {"radius": 10, "time": 12}. Left out: a sensible size.', additionalProperties: { type: 'number' } } }, ['id'], 'A ready-made camera move, which keeps up when its target\'s route changes.');
const SHOT = {
  name: S('What to call it'), move: MOVE, keyframes: KEYS, lookAt: orNull(S('id or name: the camera stays on them all through. null lets go.')),
  watch: orNull(S('id or name: only check that they are in the picture')), clock: N('the moment of the scene\'s story (everyone\'s routes) at which the shot starts, in seconds', 0, 36000), carryOn: B('start the story clock where the shot before it ends'),
  duration: N('length in seconds: stretches or squeezes the whole move', 0.5, 600), into: O({ kind: S('transition into this shot', { enum: Object.keys(TRANSITIONS) }), time: N('seconds', 0.2, 6) }, ['kind']), evenSpeed: B('fly the whole path at one even speed'),
};
const RIG = { drone: S('drone profile', { enum: Object.keys(DRONES) }), ceiling: N('highest the drone may fly, m', 2, 500), floor: N('lowest, m', 0, 50), safeDistance: N('meters to keep from people', 0, 50) };
const SCENE = { name: S('What to call it'), time: N('hour of the day, 0 to 24 (17.5 is half past five)', 0, 24), until: orNull(N('the light moves to this hour by the end of the scene; null for a fixed hour', 0, 24)), title: B('show a title card'),
  words: O({ big: S('main line'), small: S('line below') }, [], 'Your own words on the title card'), place: S('where it is: a place id from get_options, or a real place already in the film'), ...RIG };
const which = { shot: S('shot id or name') };
const read = { readOnlyHint: true, openWorldHint: false }, edit = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, cut = { ...edit, destructiveHint: true };

export const TOOLS = [
  { name: 'get_film', title: 'Look at the film', annotations: read, description: 'The whole film in short: scenes, shots with their length and number of problems, and everyone and everything on set. Start here.', inputSchema: O({}) },
  { name: 'get_options', title: 'List what can be chosen', annotations: read, description: 'Everything that can be chosen: camera moves with their numbers, kinds of things, looks, drones, places, frame shapes, transitions, examples, and export formats.', inputSchema: O({}) },
  { name: 'get_shot', title: 'Look at one shot', annotations: read, description: 'One shot in full: its keyframes, where the drone is each second, and what the flight check says.', inputSchema: O(which, ['shot']) },
  { name: 'check_film', title: 'Flight check', annotations: read, description: 'Runs the flight check on every shot: speed, height, people, trees, walls, the way there and back, and whether the person a shot is about can be seen. It is a helper, not a guarantee.', inputSchema: O({}) },
  { name: 'new_film', title: 'Start a film', annotations: cut, description: 'Starts an empty film or opens an example. This puts away the film that is open; in the app it stays under Open.', inputSchema: O({ name: S('Name of the film'), example: S('open this example instead of an empty film', { enum: ids(EXAMPLES) }), place: S('where it is', { enum: Object.keys(LOCATIONS) }) }) },
  { name: 'edit_film', title: 'Change the film', annotations: edit, description: 'Changes the film\'s name, frame shape, ending, credits, and the drone and limits of its main place.', inputSchema: O({ name: S('Name of the film'), aspect: S('frame shape', { enum: ids(ASPECTS) }), ending: O({ kind: S('how it ends', { enum: ['cut', 'fade', 'white'] }), time: N('seconds', 0.2, 6) }, ['kind']), credits: S('end credits, one line each; empty for none'), ...RIG }) },
  { name: 'add_scene', title: 'Add a scene', annotations: edit, description: 'Adds a scene at the end, or a copy of another scene right after it.', inputSchema: O({ ...SCENE, copyOf: S('scene id or name to copy') }) },
  { name: 'edit_scene', title: 'Change a scene', annotations: edit, description: 'Changes a scene. The drone and limits belong to the place, so they change for every scene in the same place.', inputSchema: O({ scene: S('scene id or name'), ...SCENE }, ['scene']) },
  { name: 'remove_scene', title: 'Remove a scene', annotations: cut, description: 'Removes a scene and its shots.', inputSchema: O({ scene: S('scene id or name') }, ['scene']) },
  { name: 'add_thing', title: 'Put something on the set', annotations: edit, description: 'Puts a person, tree, building, car, cat, bird, or bumblebee on the set, with a route if it moves.', inputSchema: O({ kind: S('what it is', { enum: Object.keys(KINDS).filter((k) => k !== 'model') }), ...THING }, ['kind', 'x', 'z']) },
  { name: 'edit_thing', title: 'Change something on the set', annotations: edit, description: 'Moves or changes somebody or something. Ready-made moves about them are worked out again.', inputSchema: O({ thing: S('id or name'), ...THING }, ['thing']) },
  { name: 'remove_thing', title: 'Take something off the set', annotations: cut, description: 'Takes somebody or something off the set.', inputSchema: O({ thing: S('id or name') }, ['thing']) },
  { name: 'add_shot', title: 'Add a shot', annotations: edit, description: 'Adds a shot, from a ready-made move or from your own keyframes, and says what the flight check thinks of it.', inputSchema: O({ scene: S('scene id or name; the last scene if left out'), before: S('put it in front of this shot'), ...SHOT }) },
  { name: 'edit_shot', title: 'Change a shot', annotations: edit, description: 'Changes a shot. A move\'s numbers can be changed one at a time. New keyframes replace the path.', inputSchema: O({ ...which, scene: S('move it to this scene'), before: S('put it in front of this shot'), ...SHOT }, ['shot']) },
  { name: 'remove_shot', title: 'Remove a shot', annotations: cut, description: 'Removes a shot.', inputSchema: O(which, ['shot']) },
  { name: 'fix_shot', title: 'Fix a shot', annotations: edit, description: 'Tries the smallest changes that settle what the flight check found in a shot, and says what it did and what is left.', inputSchema: O(which, ['shot']) },
  { name: 'export_plan', title: 'Make a file for a drone', annotations: read, description: 'Gives the text of a drone file. "swoopera" is the open flight plan, "csv" a table; "mavlink" (ArduPilot) and "px4" are experimental missions for one shot and need edit_home. No plan from Swoopera has been flown on a real drone yet: a person must check it in a simulator first and be the pilot.', inputSchema: O({ format: S('kind of file', { enum: ids(ADAPTERS) }), shot: S('shot id or name, for formats that hold one shot') }, ['format']) },
  { name: 'edit_home', title: 'Where the set is on the map', annotations: edit, description: 'Sets the latitude and longitude of the middle of the set, which mission files need.', inputSchema: O({ lat: N('latitude', -90, 90), lon: N('longitude', -180, 180), scene: S('scene id or name, when the film is in several places') }, ['lat', 'lon']) },
];

// ---------------------------------------------------------------- checking what came in

const kindName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
export function checkInput(schema, v, at = '') {
  const here = at || 'the input', types = [].concat(schema.type || []), k = kindName(v);
  if (types.length && !types.includes(k)) throw new Error(`${here} should be ${types.join(' or ')}, not ${k}.`);
  if (k === 'null') return;
  if (schema.enum && !schema.enum.includes(v)) throw new Error(`${here} should be one of: ${schema.enum.join(', ')}.`);
  if (k === 'number') { if (!Number.isFinite(v)) throw new Error(`${here} is not a number.`); if (schema.minimum != null && v < schema.minimum) throw new Error(`${here} should be at least ${schema.minimum}.`); if (schema.maximum != null && v > schema.maximum) throw new Error(`${here} should be at most ${schema.maximum}.`); }
  if (k === 'string') { if (v.length > 5000) throw new Error(`${here} is too long.`); if (schema.pattern && !new RegExp(schema.pattern).test(v)) throw new Error(`${here} should look like ${schema.description}.`); }
  if (k === 'array') { if (schema.maxItems != null && v.length > schema.maxItems) throw new Error(`${here} has more than ${schema.maxItems} entries.`); if (v.length < (schema.minItems || 0)) throw new Error(`${here} needs at least ${schema.minItems}.`); v.forEach((q, i) => checkInput(schema.items, q, `${at || 'item'}[${i}]`)); }
  if (k === 'object') {
    for (const q of schema.required || []) if (v[q] === undefined) throw new Error(`${at ? at + '.' : ''}${q} is missing.`);
    for (const [q, w] of Object.entries(v)) {
      const inner = Object.hasOwn(schema.properties || {}, q) ? schema.properties[q] : schema.additionalProperties;
      if (inner === false || inner === undefined) throw new Error(`There is no “${q}” here. Possible: ${Object.keys(schema.properties || {}).join(', ') || 'nothing'}.`);
      if (inner !== true && w !== undefined) checkInput(inner, w, at ? `${at}.${q}` : q);
    }
  }
}

function find(list, key, what) {
  const byId = list.find((q) => q.id === key); if (byId) return byId;
  const low = String(key).trim().toLowerCase(), named = list.filter((q) => String(q.name).trim().toLowerCase() === low);
  if (named.length === 1) return named[0];
  if (named.length) throw new Error(`There are ${named.length} ${what}s called “${key}”. Use the id: ${ids(named).join(', ')}.`);
  throw new Error(`There is no ${what} “${key}”. There ${list.length === 1 ? 'is' : 'are'}: ${list.map((q) => `${q.name} (${q.id})`).join(', ') || 'none'}.`);
}

// ---------------------------------------------------------------- what the flight check says

export function lookInto(p, sh) {
  return withPlace(p, sh.scene, (here) => {
    const set = forScene(p, sh.scene), samples = sampleShot(sh, here.things), trip = tripOf(set, sh, samples);
    const say = (q) => ({ ...(q.from != null ? { from: r1(q.from), to: r1(q.to) } : {}), kind: q.kind || q.about || 'note', says: q.message || q.text || '' });
    return { samples, issues: checkShot(samples, set), trip, notes: checkView(samples, set, sh), say, minutes: trip.minutes ?? null };
  });
}
function verdict(p, sh) {
  const q = lookInto(p, sh), problems = q.issues.map(q.say), wayThere = (q.trip.issues || []).map(q.say), picture = q.notes.map(q.say);
  return { ok: !problems.length && !wayThere.length, problems, wayThereAndBack: wayThere, picture };
}
const inShort = (v) => { const n = v.problems.length + v.wayThereAndBack.length; return `${n ? `The flight check has ${n} problem${n > 1 ? 's' : ''}: ${[...v.problems, ...v.wayThereAndBack].slice(0, 4).map((q) => q.says).join(' ')}` : 'The flight check finds no problem.'}${v.picture.length ? ` About the picture: ${v.picture.slice(0, 3).map((q) => q.says).join(' ')}` : ''}`; };

const sceneCard = (p, sc) => ({ id: sc.id, name: sc.name, place: placeOf(p, sc.id), placeName: scenery(placeOf(p, sc.id)).L.name, time: r2(sc.time), ...(sc.until != null ? { until: r2(sc.until) } : {}), ...(sc.title ? { title: true } : {}) });
const nameOf = (p, id) => (p.things.find((t) => t.id === id) || {}).name;
function thingCard(p, t) {
  const L = t.kind === 'person' ? lookOf(t) : null, out = { id: t.id, kind: t.kind, name: t.name, x: r2(t.x), z: r2(t.z), ...(t.y ? { y: t.y } : {}), size: t.size, ...(t.turn ? { turn: t.turn } : {}), color: t.color };
  if (L) out.look = { figure: L.figure, hair: L.hair, glasses: L.glasses ? L.frames : 'none', outfit: L.outfit };
  if (t.walk && t.walk.length) { const R = routeOf(t); out.route = t.walk; Object.assign(out, { pace: t.pace || 1.4, delay: t.delay || 0, repeat: t.repeat || 'once' }); if (R && Number.isFinite(R.total)) out.routeSeconds = r1(R.total); }
  if (t.scenes) out.scenes = t.scenes;
  return out;
}

// ---------------------------------------------------------------- the tools themselves

function placeId(p, v) {
  if (LOCATIONS[v] || (p.maps && p.maps[v])) return v;
  const low = v.toLowerCase(), all = [...Object.keys(LOCATIONS), ...Object.keys(p.maps || {})], hit = all.find((id) => scenery(id).L.name.toLowerCase() === low);
  if (hit) return hit;
  throw new Error(`There is no place “${v}”. There are: ${all.map((id) => `${id} (${scenery(id).L.name})`).join(', ')}.`);
}
function setRig(p, sceneId, a) {
  const rig = rigOf(p, sceneId);
  if (a.drone) pickDrone(rig, a.drone);
  for (const k of ['ceiling', 'floor', 'safeDistance']) if (a[k] !== undefined) rig.settings[k] = a[k];
  if (rig.settings.floor >= rig.settings.ceiling) throw new Error('The lowest height has to be below the highest.');
}
function setScene(p, sc, a) {
  if (a.place) { const id = placeId(p, a.place); if (id !== placeOf(p, sc.id)) { setPlace(p, sc.id, id); if (a.time === undefined && !sceneShots(p, sc.id).length) sc.time = scenery(id).L.time; } }
  for (const k of ['name', 'time']) if (a[k] !== undefined) sc[k] = a[k];
  if (a.until === null) delete sc.until; else if (a.until !== undefined) sc.until = a.until;
  if (a.title !== undefined) { if (a.title) sc.title = true; else delete sc.title; }
  if (a.words) { sc.words = { ...(sc.words || {}), ...a.words }; sc.title = a.title !== false; }
  setRig(p, sc.id, a);
}
function setThing(p, t, a) {
  const K = KINDS[t.kind], person = t.kind === 'person';
  for (const k of ['figure', 'hair', 'hairColor', 'skin', 'glasses', 'outfit']) if (a[k] !== undefined && !person) throw new Error(`${k} is for people, and ${t.name} is a ${K.label.toLowerCase()}.`);
  if (!K.air && (a.y || (a.route || []).some((q) => q.y))) throw new Error(`A ${K.label.toLowerCase()} stays on the ground, so it cannot have a height (y).`);
  if (a.x !== undefined || a.z !== undefined) { // the route goes along with whoever is moved, unless a new one is given
    const dx = (a.x ?? t.x) - t.x, dz = (a.z ?? t.z) - t.z; t.x += dx; t.z += dz;
    if (t.walk && !a.route) for (const q of t.walk) { q.x = r2(q.x + dx); q.z = r2(q.z + dz); }
  }
  for (const k of ['name', 'y', 'size', 'turn', 'color', 'figure', 'hair', 'hairColor', 'skin', 'outfit', 'pace', 'delay', 'smooth', 'repeat']) if (a[k] !== undefined) t[k] = a[k];
  if (a.glasses !== undefined) { t.glasses = a.glasses !== 'none'; if (t.glasses) t.frames = a.glasses; else delete t.frames; }
  if (a.route) { if (a.route.length) t.walk = copy(a.route); else for (const k of ['walk', 'pace', 'delay', 'smooth', 'repeat']) delete t[k]; }
  if (a.scenes) { if (a.scenes.length) t.scenes = [...new Set(a.scenes.map((q) => find(p.scenes, q, 'scene').id))]; else delete t.scenes; }
}
const shotBefore = (p, sh) => p.shots[p.shots.indexOf(sh) - 1];

function setShot(p, sh, a, isNew) {
  if (a.move && a.keyframes) throw new Error('A shot is made from a move or from keyframes, not both.');
  if (a.name !== undefined) sh.name = a.name;
  const seen = (key) => { const t = find(p.things, key, 'thing'); if (!inScene(t, sh.scene)) throw new Error(`${t.name} is not on set in this scene. Change its scenes first, with edit_thing.`); return t; };
  if (a.carryOn) { const b = shotBefore(p, sh); if (!b || b.scene !== sh.scene) throw new Error('There is no shot before it in the same scene to carry on from.'); sh.clock = r2((b.clock || 0) + shotDuration(b)); }
  if (a.clock !== undefined) sh.clock = a.clock;
  if (a.into) { if (a.into.kind === 'cut') delete sh.into; else sh.into = { kind: a.into.kind, time: a.into.time ?? 1.5 }; }
  if (a.watch === null) delete sh.watch; else if (a.watch !== undefined) sh.watch = seen(a.watch).id;
  if (a.evenSpeed !== undefined) { if (a.evenSpeed) sh.flow = sh.flow || { in: 2, out: 2 }; else delete sh.flow; }
  if (a.move) {
    const M = PRESETS.find((q) => q.id === a.move.id), was = sh.live && sh.live.id === M.id ? sh.live : null, target = a.move.target !== undefined ? seen(a.move.target).id : was ? was.target : null;
    const rig = rigOf(p, sh.scene);
    if (M.needsZoom && rig.drone.focalMax <= rig.drone.focalMin) throw new Error(`${M.name} needs a zoom lens, and the ${rig.drone.name} has none. Choose the drone "cine" or "tele" first.`);
    const P = was ? { ...was.P } : withPlace(p, sh.scene, (here) => { const f = fitMove(here, sh.scene, M.id, target, sh.clock || 0); return (f && f.P) || defaults(M); });
    for (const [k, v] of Object.entries(a.move.numbers || {})) {
      const q = M.params.find((w) => w.key === k); if (!q) throw new Error(`${M.name} has no number “${k}”. It has: ${M.params.map((w) => w.key).join(', ')}.`);
      const lo = k === 'time' ? 0.5 : k === 'length' ? 0 : Math.min(0.3, q.min), hi = k === 'from' ? 360 : q.max * 3;
      if (v < lo || v > hi) throw new Error(`${k} should be between ${lo} and ${hi}${q.unit}.`);
      P[k] = v;
    }
    sh.live = { id: M.id, P, target }; delete sh.was; delete sh.source; delete sh.flow; delete sh.roll;
    const m = withPlace(p, sh.scene, (here) => buildMove(here, sh.live, sh.clock || 0)); if (!m) throw new Error('That move could not be made here.');
    sh.keys = m.keys; sh.lookAt = m.lookAt;
    if (isNew && a.name === undefined) sh.name = target ? `${M.name}: ${nameOf(p, target)}` : M.name;
  }
  const byHand = () => { if (sh.live) { sh.was = sh.live; delete sh.live; } };
  if (a.keyframes) {
    const list = copy(a.keyframes).sort((q, w) => q.t - w.t), lens = rigOf(p, sh.scene).drone.focalMin;
    if (list[0].t !== 0) throw new Error('The first keyframe has to be at t = 0.');
    list.forEach((k, i) => { if (i && k.t - list[i - 1].t < 0.05) throw new Error(`Two keyframes are at the same moment (${k.t} s).`); const b = list[i - 1] || {}; k.yaw = k.yaw ?? b.yaw ?? 0; k.pitch = k.pitch ?? b.pitch ?? 0; k.focal = k.focal ?? b.focal ?? Math.max(24, lens); });
    byHand(); delete sh.source; sh.keys = list;
  }
  if (a.lookAt === null) { byHand(); sh.lookAt = null; delete sh.place; } else if (a.lookAt !== undefined) { const t = seen(a.lookAt); if (sh.live && sh.live.target !== t.id) byHand(); sh.lookAt = t.id; }
  if (!sh.keys.length) throw new Error('A shot needs a move or keyframes.');
  if (a.duration !== undefined) { if (sh.live) { sh.live.P.time = a.duration; sh.keys = withPlace(p, sh.scene, (here) => buildMove(here, sh.live, sh.clock || 0)).keys; } else { if (sh.keys.length < 2) throw new Error('A shot of one keyframe has no length to change. Give it a second one.'); retime(sh, a.duration); } }
  const eye = sh.lookAt && p.things.find((t) => t.id === sh.lookAt); if (eye) withPlace(p, sh.scene, () => aimKeys(sh, eye));
  evenOut(sh);
}
function place(p, sh, a) { // which scene, and in front of which shot
  const before = a.before ? find(p.shots, a.before, 'shot') : null, sc = a.scene ? find(p.scenes, a.scene, 'scene').id : before ? before.scene : sh.scene;
  if (before && before.scene !== sc) throw new Error(`${before.name} is in another scene.`);
  if (a.before || sc !== sh.scene) moveShot(p, sh.id, sc, before ? before.id : null);
}

const RUN = {
  get_film(p) {
    let t = 0;
    const scenes = p.scenes.map((sc) => ({ ...sceneCard(p, sc), drone: rigOf(p, sc.id).drone.profile, shots: sceneShots(p, sc.id).map((sh) => { const v = verdict(p, sh), d = shotDuration(sh), out = { id: sh.id, name: sh.name, startsAt: r1(t), seconds: r1(d), into: intoOf(p, sh).kind, clock: sh.clock || 0, ...(sh.live ? { move: sh.live.id } : {}), ...(sh.lookAt ? { lookAt: nameOf(p, sh.lookAt) } : {}), problems: v.problems.length + v.wayThereAndBack.length, pictureNotes: v.picture.length }; t += d; return out; }) }));
    const { settings: s } = p;
    return { say: `“${p.name}”: ${p.scenes.length} scene${p.scenes.length > 1 ? 's' : ''}, ${p.shots.length} shot${p.shots.length === 1 ? '' : 's'}, ${r1(filmDuration(p))} seconds.`,
      data: { name: p.name, seconds: r1(filmDuration(p)), aspect: s.aspect, ending: endingOf(p).kind, limits: { ceiling: s.ceiling, floor: s.floor, safeDistance: s.safeDistance }, home: s.home, scenes, things: p.things.map((q) => thingCard(p, q)) } };
  },
  get_options(p) {
    return { say: 'Everything that can be chosen.', data: {
      moves: PRESETS.map((m) => ({ id: m.id, name: m.name, about: m.blurb, needsZoom: !!m.needsZoom, numbers: m.params.map((q) => ({ key: q.key, means: q.label, unit: q.unit, usual: [q.min, q.max], standard: q.def })) })),
      kinds: Object.entries(KINDS).filter(([k]) => k !== 'model').map(([id, k]) => ({ id, name: k.label, height: k.h, flies: !!k.air })), hair: ids(HAIR_STYLES), outfits: ids(OUTFITS), paces: PACES,
      drones: Object.entries(DRONES).map(([id, d]) => ({ id, ...d })), dronesNote: 'Generic profiles, not any maker\'s specification.', aspects: ids(ASPECTS), transitions: Object.keys(TRANSITIONS),
      places: [...Object.keys(LOCATIONS), ...Object.keys(p.maps || {})].map((id) => ({ id, name: scenery(id).L.name, real: !!(p.maps && p.maps[id]) })), examples: EXAMPLES.map((e) => ({ id: e.id, name: e.name, length: e.length, about: e.blurb })),
      exports: ADAPTERS.map((a) => ({ id: a.id, name: a.name, about: a.blurb, oneShot: a.scope === 'shot', needsHome: !!a.needsHome, experimental: !!a.experimental })) } };
  },
  get_shot(p, a) {
    const sh = find(p.shots, a.shot, 'shot'), q = lookInto(p, sh), v = verdict(p, sh), T = withPlace(p, sh.scene, (here) => takeoffOf(here));
    const path = q.samples.filter((s, i) => i % 10 === 0 || i === q.samples.length - 1).map((s) => ({ t: r1(s.t), x: r2(s.x), y: r2(s.y), z: r2(s.z), heading: r1(s.yaw), tilt: r1(s.pitch), lens: r1(s.focal), speed: r1(s.speed) }));
    return { say: `${sh.name}, ${r1(shotDuration(sh))} seconds. ${inShort(v)}`, data: { id: sh.id, name: sh.name, scene: sh.scene, seconds: r1(shotDuration(sh)), clock: sh.clock || 0, into: intoOf(p, sh), lookAt: sh.lookAt ? { id: sh.lookAt, name: nameOf(p, sh.lookAt) } : null, ...(sh.live ? { move: { id: sh.live.id, target: sh.live.target, numbers: sh.live.P } } : {}), keyframes: sh.keys, takeOff: { x: r1(T.x), z: r1(T.z) }, eachSecond: path, check: v }, focus: { shot: sh.id } };
  },
  check_film(p) {
    const list = p.shots.map((sh) => ({ id: sh.id, name: sh.name, ...verdict(p, sh) })), bad = list.filter((q) => !q.ok), dim = list.filter((q) => q.picture.length);
    return { say: !list.length ? 'There are no shots yet.' : `${bad.length ? `${bad.length} of ${list.length} shots need attention: ${bad.map((q) => q.name).join(', ')}.` : `All ${list.length} shots pass the flight check.`}${dim.length ? ` Notes about the picture in: ${dim.map((q) => q.name).join(', ')}.` : ''} The check knows nothing about wind, GPS error, or what is not on the set. The person flying is the pilot.`, data: { shots: list } };
  },
  new_film(p, a) {
    if (a.example && a.place) throw new Error('An example already has a place. Open it first, then change its scenes.');
    const ex = a.example && EXAMPLES.find((q) => q.id === a.example), film = tidyFilm(ex ? ex.make() : emptyProject());
    if (a.name) film.name = a.name;
    if (a.place) { film.settings.location = a.place; film.settings.time = film.scenes[0].time = LOCATIONS[a.place].time; }
    delete film.id;
    return { film, say: `“${film.name}” is open${ex ? '' : ', with an empty set'}.`, fresh: true, changed: true };
  },
  edit_film(p, a) {
    if (a.name !== undefined) p.name = a.name || 'Untitled film';
    if (a.aspect) p.settings.aspect = a.aspect;
    if (a.ending) p.settings.ending = { kind: a.ending.kind, time: a.ending.time ?? 2 };
    if (a.credits !== undefined) { if (a.credits.trim()) p.settings.credits = { ...(p.settings.credits || {}), text: a.credits }; else delete p.settings.credits; }
    const own = p.scenes.find((s) => !s.location); setRig(p, own ? own.id : null, a);
    return { say: 'The film is changed.' };
  },
  add_scene(p, a) {
    let sc;
    if (a.copyOf) sc = copyScene(p, find(p.scenes, a.copyOf, 'scene').id);
    else { const last = p.scenes[p.scenes.length - 1]; sc = newScene(p.scenes.length + 1, last.time); if (last.location) sc.location = last.location; p.scenes.push(sc); }
    setScene(p, sc, a);
    return { say: `${sc.name} is added.`, data: { scene: sceneCard(p, sc) }, focus: { scene: sc.id } };
  },
  edit_scene(p, a) { const sc = find(p.scenes, a.scene, 'scene'); setScene(p, sc, a); return { say: `${sc.name} is changed.`, data: { scene: sceneCard(p, sc) }, focus: { scene: sc.id } }; },
  remove_scene(p, a) { const sc = find(p.scenes, a.scene, 'scene'); if (!removeScene(p, sc.id)) throw new Error('A film keeps at least one scene.'); return { say: `${sc.name} and its shots are removed.` }; },
  add_thing(p, a) {
    const t = newThing(a.kind, 0, 0, p.things.filter((q) => q.kind === a.kind).length + 1), { kind, ...rest } = a;
    setThing(p, t, rest); p.things.push(t);
    return { say: `${t.name} is on the set.`, data: { thing: thingCard(p, t) }, focus: { thing: t.id } };
  },
  edit_thing(p, a) { const t = find(p.things, a.thing, 'thing'); setThing(p, t, a); return { say: `${t.name} is changed.`, data: { thing: thingCard(p, t) }, focus: { thing: t.id }, recheck: p.shots.filter((s) => s.lookAt === t.id || s.watch === t.id || (s.live && s.live.target === t.id)) }; },
  remove_thing(p, a) {
    const t = find(p.things, a.thing, 'thing'); p.things = p.things.filter((q) => q !== t);
    const loose = p.shots.filter((s) => s.lookAt === t.id || (s.live && s.live.target === t.id));
    for (const s of p.shots) { if (s.live && s.live.target === t.id) delete s.live; if (s.lookAt === t.id) { s.lookAt = null; delete s.place; } if (s.watch === t.id) delete s.watch; }
    return { say: `${t.name} is off the set.${loose.length ? ` The camera no longer follows anyone in ${loose.map((s) => s.name).join(', ')}; the path stays as it was.` : ''}` };
  },
  add_shot(p, a) {
    if (!a.move && !a.keyframes) throw new Error('A shot needs a move or keyframes.');
    const before = a.before ? find(p.shots, a.before, 'shot') : null, sc = a.scene ? find(p.scenes, a.scene, 'scene') : before ? p.scenes.find((s) => s.id === before.scene) : p.scenes[p.scenes.length - 1];
    const sh = { id: uid(), name: `Shot ${p.shots.length + 1}`, scene: sc.id, lookAt: null, keys: [] };
    p.shots.push(sh); tidyFilm(p); place(p, sh, { ...a, scene: sc.id }); setShot(p, sh, a, true);
    return { shot: sh, say: `${sh.name} is added, ${r1(shotDuration(sh))} seconds.` };
  },
  edit_shot(p, a) { const sh = find(p.shots, a.shot, 'shot'); place(p, sh, a); setShot(p, sh, a, false); return { shot: sh, say: `${sh.name} is changed, ${r1(shotDuration(sh))} seconds.` }; },
  remove_shot(p, a) { const sh = find(p.shots, a.shot, 'shot'); p.shots = p.shots.filter((q) => q !== sh); return { say: `${sh.name} is removed.` }; },
  fix_shot(p, a) {
    const sh = find(p.shots, a.shot, 'shot'), said = [], tried = new Set(), late = (k) => /fast|climb|descend|spin|accel/.test(k);
    const take = (r) => { if (r.hand && sh.live) { sh.was = sh.live; delete sh.live; } sh.keys = r.shot.keys; if (sh.live && r.shot.live) sh.live = r.shot.live; for (const k of ['lookAt', 'watch', 'place']) if (r.shot[k] === undefined) delete sh[k]; else sh[k] = r.shot[k]; said.push(r.say); };
    withPlace(p, sh.scene, () => {
      for (let n = 0; n < 12; n++) { // where it flies first, how long it takes last, because a detour takes longer
        const q = lookInto(p, sh).issues.filter((i) => canFix(i.kind) && !tried.has(i.kind)).sort((x, y) => late(x.kind) - late(y.kind))[0]; if (!q) break;
        const r = fixIssue(p, sh, q); if (r) take(r); else tried.add(q.kind);
      }
      for (const note of lookInto(p, sh).notes) { const r = fixView(p, sh, note); if (r && r.shot) { take(r); break; } if (r && r.who) { const t = p.things.find((q) => q.id === r.who); if (t.scenes && !t.scenes.includes(r.scene)) t.scenes.push(r.scene); said.push(r.say); break; } }
    });
    return { shot: sh, say: said.length ? said.join(' ') : lookInto(p, sh).issues.length + lookInto(p, sh).notes.length ? 'No small change was found that helps.' : 'Nothing in the shot itself needed fixing.', changed: said.length > 0 };
  },
  export_plan(p, a) {
    const ad = ADAPTERS.find((q) => q.id === a.format), one = ad.scope === 'shot'; if (one && !a.shot) throw new Error(`This kind of file holds one shot: say which.`);
    const sh = one ? find(p.shots, a.shot, 'shot') : null; if (!p.shots.length) throw new Error('There are no shots to export.');
    if (!canRun(ad, p, sh)) throw new Error('This kind of file needs to know where the set is on the map: use edit_home first.');
    const list = sh ? [sh] : p.shots, bad = list.filter((s) => !verdict(p, s).ok);
    const f = sh ? withPlace(p, sh.scene, (here) => ad.run(here, sh)) : ad.run(p, sh), warn = sh && ad.warn ? ad.warn(p, sh) : '';
    return { say: `${f.filename}. ${bad.length ? `CAREFUL: the flight check still has problems in ${bad.map((s) => s.name).join(', ')}. ` : ''}${warn ? warn + ' ' : ''}Nothing from Swoopera has been flown on a real drone yet. Try it in a simulator first, and have a person fly.`, data: { file: f.filename, text: f.text }, file: f };
  },
  edit_home(p, a) { const sc = a.scene ? find(p.scenes, a.scene, 'scene') : p.scenes[0], rig = rigOf(p, sc.id); rig.settings.home = { ...(rig.settings.home || {}), lat: a.lat, lon: a.lon }; return { say: `The middle of the set is at ${a.lat}, ${a.lon}.` }; },
};

// The ground under the math belongs to whoever is drawing, so it is put back afterward.
const stand = (p) => { knowMaps(p); setPicture(aspectOf(p)); setWorld(scenery(p.settings.location)); };
export function runTool(project, name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name); if (!tool) throw new Error(`There is no tool “${name}”.`);
  checkInput(tool.inputSchema, args);
  return within(project, tool.annotations.readOnlyHint, (p) => RUN[name](p, args));
}
// Brings a real place (made by gatherPlace in realmap.js) into the film and puts a scene there, or the whole film.
export const useMap = (project, sceneKey, d) => within(project, false, (p) => {
  const id = 'map-' + uid(), sc = sceneKey ? find(p.scenes, sceneKey, 'scene') : null; p.maps = { ...(p.maps || {}), [id]: d }; knowMaps(p); setPlace(p, sc ? sc.id : null, id);
  return { say: `${sc ? sc.name : 'The film'} is now at ${d.name || 'a real place'}: ${d.count} buildings${d.guessed ? `, ${d.guessed} of them with a guessed height` : ''}. Wires, trees, and new buildings may be missing from the map, and a map is not permission to fly.`, data: { place: id } };
});
function within(project, reads, fn) {
  const was = worldNow(), pic = aspectOf(project); let p = copy(project);
  try {
    tidyFilm(p); stand(p);
    const { film, shot, recheck, changed, ...out } = fn(p);
    if (film) p = film;
    if (!reads) { tidyFilm(p); stand(p); refreshLive(p); }
    if (shot) { const v = verdict(p, shot); out.say += ' ' + inShort(v); out.data = { shot: { id: shot.id, name: shot.name, scene: shot.scene, seconds: r1(shotDuration(shot)), keyframes: shot.keys.length }, check: v }; out.focus = { shot: shot.id }; }
    if (recheck && recheck.length) { const bad = recheck.filter((s) => !verdict(p, s).ok); out.say += bad.length ? ` The flight check now has problems in ${bad.map((s) => s.name).join(', ')}.` : ' The shots about them pass the flight check.'; }
    return { project: reads ? project : p, changed: !reads && changed !== false, ...out };
  } finally { setPicture(pic); setWorld(was); }
}
