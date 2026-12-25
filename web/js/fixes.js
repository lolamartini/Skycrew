// "Fix it": finds the smallest change to a shot that makes one of the flight check's complaints go away. Pure.
// Each fix works on a copy and is checked with the real flight check before it is offered as done.

import { shotDuration, forScene } from './model.js';
import { sampleShot, checkShot, retime, evenOut, clamp, groundAt } from './path.js';
import { buildMove } from './presets.js';

const r1 = (v) => (Math.round(v * 10) / 10).toString(), r2 = (v) => Math.round(v * 100) / 100;
const SPEED = new Set(['fast', 'climb', 'descend', 'spin', 'accel']), RAISE = new Set(['low', 'hit', 'trees', 'close', 'tilt']);
export const canFix = (kind) => SPEED.has(kind) || RAISE.has(kind) || kind === 'high' || kind === 'zoom';
export const fixLabel = (kind) => (SPEED.has(kind) ? 'Make it long enough' : kind === 'high' ? 'Bring it down' : kind === 'zoom' ? 'Keep to this lens' : 'Fly higher here');

const copy = (s) => JSON.parse(JSON.stringify(s));
// A shot of another length. A shot made from a move is worked out again, so it stays in step with whoever it follows.
export function lengthen(project, shot, secs) {
  if (shot.live) { shot.live.P.time = secs; const m = buildMove(project, shot.live, shot.clock || 0); if (m) shot.keys = m.keys; } else retime(shot, secs);
  evenOut(shot);
  return shot;
}
// Returns { shot, say } or null. `issue` is one of checkShot's: { kind, from, to }.
export function fixIssue(project, shot, issue) {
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
  if (issue.kind === 'zoom') {
    const s = copy(shot); for (const k of s.keys) k.focal = clamp(k.focal, drone.focalMin, drone.focalMax);
    return { shot: s, say: drone.focalMin === drone.focalMax ? `The whole shot now uses this drone's ${drone.focalMin} mm lens, without a zoom.` : `The zoom now stays between ${drone.focalMin} and ${drone.focalMax} mm.`, hand: !shot.live };
  }
  if (issue.kind === 'high') {
    for (let top = settings.ceiling; top > settings.floor + 1; top -= 0.5) { const s = copy(shot); for (const k of s.keys) k.y = Math.min(k.y, top); if (clean(s, 'high')) return { shot: s, say: `The highest point is now ${r1(top)} m.`, hand: true }; }
    return null;
  }
  if (!RAISE.has(issue.kind)) return null;
  // Raise the keyframes next to the trouble; if that is not enough, the whole shot.
  const near = shot.keys.map((k, i) => i).filter((i) => (shot.keys[i + 1] ? shot.keys[i + 1].t : Infinity) >= issue.from - 0.05 && (i ? shot.keys[i - 1].t : -Infinity) <= issue.to + 0.05);
  for (const which of [near, shot.keys.map((k, i) => i)]) for (let up = 0.5; up <= settings.ceiling; up += up < 6 ? 0.5 : 1) {
    const s = copy(shot); for (const i of which) s.keys[i].y = r2(s.keys[i].y + up);
    if (s.keys.some((k) => k.y > settings.ceiling)) break;
    evenOut(s);
    if (clean(s, issue.kind)) return { shot: s, say: `The drone now flies ${r1(up)} m higher ${which.length === shot.keys.length ? 'all through the shot' : 'there'}.`, hand: true };
  }
  return null;
}
