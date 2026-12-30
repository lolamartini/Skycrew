// "Fix it": finds the smallest change to a shot that makes one of the flight check's complaints go away. Pure.
// Each fix works on a copy and is checked with the real flight check before it is offered as done.

import { shotDuration, forScene, atPlace } from './model.js';
import { sampleShot, checkShot, checkView, tripOf, takeoffOf, retime, evenOut, clamp, groundAt } from './path.js';
import { buildMove } from './presets.js';
import { isPlace, insidePlace, unseenIn } from './outline.js';
import { fitMove, pullIn, roomAt } from './rooms.js';

const r1 = (v) => (Math.round(v * 10) / 10).toString(), r2 = (v) => Math.round(v * 100) / 100;
const SPEED = new Set(['fast', 'climb', 'descend', 'spin', 'accel']), RAISE = new Set(['low', 'hit', 'trees', 'close', 'tilt', 'building', 'wires']);
const ROOM = new Set(['left', 'unseen']);
export const canFix = (kind) => ROOM.has(kind) || SPEED.has(kind) || RAISE.has(kind) || kind === 'high' || kind === 'zoom';
export const fixLabel = (kind, room = false) => (room && (kind === 'hit' || kind === 'close') ? 'Make it fit the room' : kind === 'left' ? 'Bring it back inside' : kind === 'unseen' ? 'Keep to what was filmed' : SPEED.has(kind) ? 'Make it long enough' : kind === 'high' ? 'Bring it down' : kind === 'zoom' ? 'Keep to this lens' : 'Fly higher here');

const copy = (s) => JSON.parse(JSON.stringify(s));
// A shot of another length. A shot made from a move is worked out again, so it stays in step with whoever it follows.
export function lengthen(project, shot, secs) {
  if (shot.live) { shot.live.P.time = secs; const m = buildMove(project, shot.live, shot.clock || 0); if (m) shot.keys = m.keys; } else retime(shot, secs);
  evenOut(shot);
  return shot;
}
// Returns { shot, say } or null. `issue` is one of checkShot's: { kind, from, to }.
export function fixIssue(film, shot, issue) {
  const project = atPlace(film, shot.scene);
  const set = forScene(project, shot.scene), look = (s) => checkShot(sampleShot(s, project.things), set), has = (s, kinds) => look(s).filter((q) => kinds.has(q.kind)).length;
  const before = look(shot), { drone, settings } = project, dur = shotDuration(shot);
  // nothing new may go wrong, apart from speed, which has a fix of its own
  const kinds = new Set(before.map((q) => q.kind)), clean = (s, kind) => { const now = look(s); return !now.some((q) => q.kind === kind && !(q.to < issue.from - 0.3 || q.from > issue.to + 0.3)) && !now.some((q) => !kinds.has(q.kind) && !SPEED.has(q.kind)); };
  if (SPEED.has(issue.kind)) {
    const tryAt = (T) => lengthen(project, copy(shot), T), good = (T) => !has(tryAt(T), SPEED);
    let lo = dur, hi = Math.max(dur * 1.1, 1);
    while (!good(hi)) { lo = hi; hi *= 1.3; if (hi > 600) return null; }
    while (hi - lo > 0.06) { const m = (lo + hi) / 2; if (good(m)) hi = m; else lo = m; }
    let T = Math.ceil(hi * 10 - 1e-6) / 10; for (let i = 0; i < 20 && !good(T); i++) T = r2(T + 0.1);
    return good(T) ? { shot: tryAt(T), say: `The shot is now ${r1(T)} seconds long instead of ${r1(dur)}: the shortest this drone can fly it.` } : null;
  }
  // In a mapped room: a ready-made move is made again at the room's size; a shot shaped by hand is pulled in.
  const indoors = ROOM.has(issue.kind) || (['hit', 'close'].includes(issue.kind) && set.things.some((t) => t.solid !== false && isPlace(t)) && shot.keys.some((k) => roomAt(set.things, k.x, k.y, k.z)));
  if (indoors) {
    const count = (list) => list.filter((q) => q.kind !== 'zoom').reduce((n, q) => n + 0.1 + q.to - q.from, 0), had = count(before);
    if (shot.live) { const f = fitMove(project, shot.scene, shot.live.id, shot.live.target, shot.clock || 0); if (f.room) { const s = copy(shot); s.live.P = { ...f.P, time: Math.max(f.P.time, 1) }; const m = buildMove(project, s.live, s.clock || 0); if (m) { s.keys = m.keys; evenOut(s); const now = look(s); if (!now.some((q) => q.kind === issue.kind) && count(now) < had) return { shot: s, say: `The move now fits inside ${f.room.name}.` }; } } }
    if (shot.source && shot.source.kind === 'walk') { if (ROOM.has(issue.kind)) return null; }
    const p = pullIn(project, shot, new Set([issue.kind, ...ROOM, 'hit'])); if (p) return { shot: p.shot, say: `The path is pulled in to ${Math.round(p.k * 100)}% of its size${p.turn ? ' and swung round' : ''}, so it stays where the drone can fly.`, hand: true };
    if (ROOM.has(issue.kind)) return null;
  }
  if (issue.kind === 'zoom') {
    const s = copy(shot); for (const k of s.keys) k.focal = clamp(k.focal, drone.focalMin, drone.focalMax);
    return { shot: s, say: drone.focalMin === drone.focalMax ? `The whole shot now uses this drone's ${drone.focalMin} mm lens, without a zoom.` : `The zoom now stays between ${drone.focalMin} and ${drone.focalMax} mm.`, hand: !shot.live };
  }
  if (issue.kind === 'high') {
    for (let top = settings.ceiling; top > settings.floor + 1; top -= 0.5) { const s = copy(shot); for (const k of s.keys) k.y = Math.min(k.y, top); if (clean(s, 'high')) return { shot: s, say: `The highest point is now ${r1(top)} m.`, hand: true }; }
    return null;
  }
  if (!RAISE.has(issue.kind)) return null;
  // Inside a place mapped from a video, up may be a ceiling nobody filmed: a raised shot has to stay in air the camera saw.
  const places = set.things.filter((t) => t.solid !== false && isPlace(t)), inside = (s, t) => insidePlace(t, groundAt(t.x, t.z), s.x, s.y, s.z), was = places.length ? sampleShot(shot, project.things) : null;
  const sheltered = (s) => !places.length || sampleShot(s, project.things).every((q, i) => { const o = was[i]; return !o || q.y <= o.y + 0.01 || places.every((t) => !inside(o, t) || (inside(q, t) && !unseenIn(t, groundAt(t.x, t.z), q.x, q.y, q.z))); });
  // Raise the keyframes next to the trouble; if that is not enough, the whole shot.
  const near = shot.keys.map((k, i) => i).filter((i) => (shot.keys[i + 1] ? shot.keys[i + 1].t : Infinity) >= issue.from - 0.05 && (i ? shot.keys[i - 1].t : -Infinity) <= issue.to + 0.05);
  for (const which of [near, shot.keys.map((k, i) => i)]) for (let up = 0.5; up <= settings.ceiling; up += up < 6 ? 0.5 : 1) {
    const s = copy(shot); for (const i of which) s.keys[i].y = r2(s.keys[i].y + up);
    if (s.keys.some((k) => k.y > settings.ceiling)) break;
    evenOut(s);
    if (sheltered(s) && clean(s, issue.kind)) return { shot: s, say: `The drone now flies ${r1(up)} m higher ${which.length === shot.keys.length ? 'all through the shot' : 'there'}.`, hand: true };
  }
  return null;
}

// The way there and back. `about` is what tripOf says the trouble is about.
export const canFixTrip = (q) => q.about === 'pad' || q.about === 'in' || q.about === 'out';
export const tripLabel = (q) => (q.about === 'pad' ? 'Move the take-off spot' : q.about === 'in' ? 'Start from a standstill' : 'Stop at the end');
// A better take-off spot: { x, z } from which this shot has no take-off or landing trouble and no other shot of the film
// gets into more trouble than it had. The nearest such spot to the one in use; null if there is none.
export function findPad(film, shot) {
  const project = atPlace(film, shot.scene);
  const T = takeoffOf(project), path = new Map(project.shots.filter((s) => s.keys.length).map((s) => [s, sampleShot(s, project.things)]));
  const trouble = (s, takeoff) => { const set = forScene(project, s.scene); return tripOf({ ...set, settings: { ...set.settings, takeoff } }, s, path.get(s)).issues.filter((q) => q.about === 'pad').length; };
  const before = new Map([...path.keys()].map((s) => [s, trouble(s, { x: T.x, z: T.z })])), y0 = (x, z) => groundAt(x, z);
  for (let d = 3; d <= 60; d += d < 18 ? 3 : 6) for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6, x = Math.round((T.x + Math.sin(a) * d) * 10) / 10, z = Math.round((T.z - Math.cos(a) * d) * 10) / 10;
    if (Math.abs(y0(x + 2, z) - y0(x, z)) + Math.abs(y0(x, z + 2) - y0(x, z)) > 0.5) continue; // not level
    if (!trouble(shot, { x, z }) && [...before].every(([s, n]) => s === shot || trouble(s, { x, z }) <= n)) return { x, z };
  }
  return null;
}

// The picture: someone who should be seen is outside it, or hidden. `note` is one of checkView's.
export const viewLabel = (note, shot) => (note.kind === 'absent' ? 'Put them in this scene' : note.kind === 'hidden' ? 'Find a clear view' : shot.lookAt ? 'Bring them into the picture' : 'Keep the camera on them');
export function fixView(film, shot, note) {
  const project = atPlace(film, shot.scene);
  const set = forScene(project, shot.scene), id = shot.lookAt || shot.watch, who = project.things.find((t) => t.id === id);
  if (!who) return null;
  if (note.kind === 'absent') return who.scenes ? { scene: shot.scene, who: who.id, say: `${who.name} is on set in this scene now.` } : null;
  const flight = (s) => new Set(checkShot(sampleShot(s, project.things), set).map((q) => q.kind)), had = flight(shot);
  const over = (q) => !(q.to < note.from - 0.3 || q.from > note.to + 0.3), long = (list) => list.reduce((n, q) => n + q.to - q.from, 0), was = long(checkView(sampleShot(shot, project.things), set, shot));
  const good = (s) => { const seen = checkView(sampleShot(s, project.things), set, s); return !seen.some(over) && long(seen) < was && [...flight(s)].every((k) => had.has(k)); };
  if (note.kind === 'out') {
    const s = copy(shot);
    if (!s.lookAt) { s.lookAt = id; delete s.watch; if (good(s)) return { shot: s, say: `The camera now stays on ${who.name} all through the shot.` }; }
    if (s.place) { delete s.place; if (good(s)) return { shot: s, say: `${who.name} is back in the centre of the picture.` }; }
    for (let k = 0; k < 8; k++) { for (const q of s.keys) q.focal = Math.max(project.drone.focalMin, Math.round(q.focal * 0.85)); if (good(s)) return { shot: s, say: `The lens is wider, so ${who.name} stays in the picture.`, hand: true }; }
    return null;
  }
  const all = shot.keys.map((k, i) => i), near = all.filter((i) => (shot.keys[i + 1] ? shot.keys[i + 1].t : Infinity) >= note.from - 0.05 && (i ? shot.keys[i - 1].t : -Infinity) <= note.to + 0.05);
  for (const far of [1, 2, 3, 4, 6, 8, 11, 14]) for (const which of near.length === all.length ? [all] : [near, all]) for (const [side, up] of [[0, 1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7]]) {
    const s = copy(shot);
    for (const i of which) { const k = s.keys[i], a = (k.yaw * Math.PI) / 180; k.x = r2(k.x + Math.cos(a) * side * far); k.z = r2(k.z + Math.sin(a) * side * far); k.y = r2(k.y + up * far); }
    if (s.keys.some((k) => k.y > project.settings.ceiling)) continue;
    evenOut(s);
    if (good(s)) return { shot: s, say: `The drone now flies ${[up ? `${r1(up * far)} m higher` : '', side ? `${r1(Math.abs(side) * far)} m further ${side > 0 ? 'right' : 'left'}` : ''].filter(Boolean).join(' and ')}, where nothing hides ${who.name}.`, hand: true };
  }
  return null;
}
