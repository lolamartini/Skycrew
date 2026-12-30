// Swoopera film structure: scenes, the order of shots, and the transitions between them. Pure: no drawing.
//
// A film is a list of scenes; a scene is a bundle of shots with its own name and light (time of day).
// `project.scenes` holds the scenes in order. Every shot says which scene it belongs to (`shot.scene`), and
// `project.shots` is kept in film order: scene by scene, and inside a scene in the order they play.
// `shot.into` is the transition into that shot from the one before: { kind, time }. The first shot of a scene
// therefore carries the transition between scenes. `project.settings.ending` is how the film goes out.

import { uid, shotDuration } from './model.js';

export const TRANSITIONS = {
  cut: { label: 'Cut', icon: '▏', blurb: 'Straight to the next shot. The default, and usually the right choice.' },
  dissolve: { label: 'Dissolve', icon: '◐', blurb: 'The last picture melts into the next shot. Good for time passing.' },
  fade: { label: 'Dip to black', icon: '●', blurb: 'Fade out to black, then fade in. A full stop between chapters.' },
  white: { label: 'Dip to white', icon: '○', blurb: 'Fade out to white, then fade in. Dreamy, or a burst of light.' },
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (v) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };

export const newScene = (n, time = 17.5) => ({ id: uid(), name: `Scene ${n}`, time });

// Makes sure a film has at least one scene, every shot belongs to a real scene, and the shots are in film order.
// Films saved before scenes existed become one scene holding every shot.
export function tidyFilm(p) {
  if (!Array.isArray(p.scenes) || !p.scenes.length) p.scenes = [{ ...newScene(1, p.settings.time), name: 'Scene 1' }];
  const order = new Map(p.scenes.map((s, i) => [s.id, i]));
  for (const sc of p.scenes) if (!Number.isFinite(sc.time)) sc.time = p.settings.time;
  for (const sh of p.shots) if (!order.has(sh.scene)) sh.scene = p.scenes[0].id;
  const at = new Map(p.shots.map((s, i) => [s, i]));
  p.shots.sort((a, b) => order.get(a.scene) - order.get(b.scene) || at.get(a) - at.get(b));
  return p;
}

export const sceneShots = (p, sceneId) => p.shots.filter((s) => s.scene === sceneId);
export const sceneOf = (p, shot) => p.scenes.find((s) => s.id === (shot && shot.scene)) || p.scenes[0];
export const sceneDuration = (p, sceneId) => sceneShots(p, sceneId).reduce((n, s) => n + shotDuration(s), 0);
// The hour at a moment of a shot. A scene has one light, unless `until` says where it has moved to by the scene's end:
// then the sun travels evenly through the scene, across its cuts.
export function hourAt(p, shot, t = 0) {
  const sc = sceneOf(p, shot);
  if (!Number.isFinite(sc.until) || !shot) return sc.time;
  let before = 0, total = 0;
  for (const s of p.shots) if (s.scene === sc.id) { if (s === shot) before = total; total += shotDuration(s); }
  return sc.time + (sc.until - sc.time) * clamp((before + t) / (total || 1), 0, 1);
}
// Does a shot pick up exactly where the one before left off, with the drone still moving? Then the two are one move.
export function joined(a, b) {
  if (!a || !b || !(a.roll && a.roll.out && b.roll && b.roll.in) || !a.keys.length || !b.keys.length) return false;
  const p = a.keys[a.keys.length - 1], q = b.keys[0];
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.05 && Math.abs(p.pitch - q.pitch) < 0.5 && Math.abs(((p.yaw - q.yaw + 540) % 360) - 180) < 0.5;
}
export const filmDuration = (p) => p.shots.reduce((n, s) => n + shotDuration(s), 0);

// The transition into a shot, with sensible limits. Nothing can dissolve into the very first shot of a film,
// so there a dissolve means a fade in from black.
export function intoOf(p, shot) {
  const raw = shot.into || {}, first = p.shots[0] === shot;
  let kind = TRANSITIONS[raw.kind] ? raw.kind : 'cut';
  if (first && kind === 'dissolve') kind = 'fade';
  return { kind, time: kind === 'cut' ? 0 : clamp(Number(raw.time) || 1.5, 0.2, 6) };
}
// How the film ends: a cut, or a fade to black or white.
export function endingOf(p) {
  const raw = p.settings.ending || {}, kind = raw.kind === 'fade' || raw.kind === 'white' ? raw.kind : 'cut';
  return { kind, time: kind === 'cut' ? 0 : clamp(Number(raw.time) || 2, 0.2, 6) };
}
export function transitionLabel(tr, where = 'mid') {
  if (tr.kind === 'cut') return where === 'end' ? 'Cut to end' : 'Cut';
  const name = where === 'start' ? (tr.kind === 'white' ? 'Fade in from white' : 'Fade in') : where === 'end' ? (tr.kind === 'white' ? 'Fade to white' : 'Fade out') : TRANSITIONS[tr.kind].label;
  return `${name} · ${Math.round(tr.time * 10) / 10}s`;
}

// What lies over the picture at time t of a shot while the film plays, each from 0 (nothing) to 1 (all):
// `black` and `white` are the dips, `ghost` is the outgoing picture of a dissolve, `title` is the scene's
// title card. `last` says playback stops after this shot (only one scene is being played); the film's ending
// is only used after the film's real last shot.
export function overlayAt(p, shot, t, last = false) {
  const i = p.shots.indexOf(shot), dur = shotDuration(shot), next = last ? null : p.shots[i + 1];
  const a = intoOf(p, shot), b = next ? intoOf(p, next) : i === p.shots.length - 1 ? endingOf(p) : { kind: 'cut', time: 0 };
  const out = { black: 0, white: 0, ghost: 0, title: 0, credits: 0 };
  const dip = (kind, level) => { const k = kind === 'white' ? 'white' : 'black'; out[k] = Math.max(out[k], ease(level)); };
  if (a.kind === 'dissolve') out.ghost = 1 - ease(t / Math.min(a.time, dur));
  else if (a.kind !== 'cut') { const len = Math.min(i === 0 ? a.time : a.time / 2, dur / 2); dip(a.kind, 1 - t / len); }
  if (b.kind === 'fade' || b.kind === 'white') { const len = Math.min(next ? b.time / 2 : b.time, dur / 2); dip(b.kind, 1 - (dur - t) / len); }
  const sc = sceneOf(p, shot);
  if (sc.title && sceneShots(p, sc.id)[0] === shot) out.title = Math.min(ease((t - 0.5) / 0.9), ease((Math.min(4.2, dur - 0.3) - t) / 0.9));
  if (i === p.shots.length - 1 && creditsOf(p).length) out.credits = Math.min(ease(t - (dur - creditTime(p, dur))), b.kind === 'cut' ? 1 : ease((dur - t) / 0.7)); // still readable while the film goes dark behind them
  return out;
}

// The words of a scene's title card. `sc.words` = { big, small } are the user's own; without them the film's first scene
// shows the film's name with the scene beneath, and every other scene is a quiet chapter line.
export function titleOf(p, sc) {
  const w = sc.words || {}, opening = !!p.shots.length && p.shots[0].scene === sc.id, no = roman(p.scenes.indexOf(sc) + 1);
  const big = w.big || (opening ? p.name : sc.name), small = w.small || (w.big ? '' : opening ? `${no} · ${sc.name}` : no);
  return { opening, big, small, fit: Math.min(1, (opening ? 38 : 70) / Math.max(1, big.length)) }; // `fit` shrinks a long line so it stays in the picture
}
// End credits: lines of text over the darkening end of the last shot.
export const creditsOf = (p) => ((p.settings.credits && p.settings.credits.text) || '').split('\n').map((l) => l.trim()).join('\n').trim().split('\n').filter((l, i, all) => l || all.length > 1);
export const creditTime = (p, dur) => Math.min(clamp(Number(p.settings.credits && p.settings.credits.time) || 5, 1, 20), dur);

// A copy of a scene with its shots, placed right after it. Whoever is only on set in some scenes is on set in the copy too.
export function copyScene(p, sceneId) {
  const i = p.scenes.findIndex((s) => s.id === sceneId);
  if (i < 0) return null;
  const twin = (o) => ({ ...JSON.parse(JSON.stringify(o)), id: uid() }), sc = { ...twin(p.scenes[i]), name: `${p.scenes[i].name} copy` };
  p.scenes.splice(i + 1, 0, sc);
  for (const s of sceneShots(p, sceneId)) p.shots.push({ ...twin(s), scene: sc.id });
  for (const th of p.things) if (th.scenes && th.scenes.includes(sceneId)) th.scenes.push(sc.id);
  tidyFilm(p);
  return sc;
}

// Move a shot to a scene, in front of another shot (or to the end of the scene when `beforeId` is not given).
export function moveShot(p, shotId, sceneId, beforeId = null) {
  const sh = p.shots.find((s) => s.id === shotId);
  if (!sh || !p.scenes.some((s) => s.id === sceneId) || shotId === beforeId) return false;
  p.shots.splice(p.shots.indexOf(sh), 1);
  sh.scene = sceneId;
  const before = beforeId && p.shots.find((s) => s.id === beforeId && s.scene === sceneId);
  if (before) p.shots.splice(p.shots.indexOf(before), 0, sh); else p.shots.push(sh);
  tidyFilm(p);
  return true;
}
// Move a shot one place earlier (-1) or later (+1) in the film, crossing into the neighbouring scene at an edge.
export function nudgeShot(p, shotId, step) {
  const sh = p.shots.find((s) => s.id === shotId);
  if (!sh) return false;
  const mine = sceneShots(p, sh.scene), k = mine.indexOf(sh), si = p.scenes.findIndex((s) => s.id === sh.scene);
  if (step < 0) {
    if (k > 0) return moveShot(p, shotId, sh.scene, mine[k - 1].id);
    return si > 0 && moveShot(p, shotId, p.scenes[si - 1].id);
  }
  if (k < mine.length - 1) return moveShot(p, shotId, sh.scene, mine[k + 2] ? mine[k + 2].id : null);
  if (si >= p.scenes.length - 1) return false;
  const nextFirst = sceneShots(p, p.scenes[si + 1].id)[0];
  return moveShot(p, shotId, p.scenes[si + 1].id, nextFirst ? nextFirst.id : null);
}
export function moveScene(p, sceneId, step) {
  const i = p.scenes.findIndex((s) => s.id === sceneId), j = i + step;
  if (i < 0 || j < 0 || j >= p.scenes.length) return false;
  p.scenes.splice(j, 0, p.scenes.splice(i, 1)[0]);
  tidyFilm(p);
  return true;
}
// Remove a scene and the shots in it. A film always keeps at least one scene.
export function removeScene(p, sceneId) {
  if (p.scenes.length < 2) return false;
  p.scenes = p.scenes.filter((s) => s.id !== sceneId);
  p.shots = p.shots.filter((s) => s.scene !== sceneId);
  // whoever was on set only in that scene leaves with it; the others are no longer listed for it
  p.things = p.things.filter((t) => !Array.isArray(t.scenes) || (t.scenes = t.scenes.filter((q) => q !== sceneId)).length);
  return true;
}
export const roman = (n) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][n - 1] || String(n);
