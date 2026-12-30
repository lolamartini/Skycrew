// Swoopera app: the screen (lists, inspector, timeline, dialogs) and the glue between the pieces.
// model.js = what a project is · path.js = flight maths · presets.js = ready-made moves
// stage.js = 3D drawing · fly.js = flying by hand · exporters.js = files for drones · outline.js = model shapes

import { moveOld } from './formerly.js'; // first: it moves what an earlier version stored
import { uid, KINDS, dimsOf, COLORS, DRONES, ASPECTS, PACES, REPEATS, aspectOf, lensName, newThing, emptyProject, validProject, upgrade, shotDuration, bytesToBase64, base64ToBytes, modelIds, lookOf, inScene, forScene, placeOf, rigOf, droneOf, atPlace, setPlace, manyPlaces, FIGURES, HAIR_STYLES, HAIR_COLORS, SKIN_TONES, GLASSES, OUTFITS, pickDrone } from './model.js';
import { outlineFill } from './outline.js';
import { clamp, poseAt, sampleShot, checkShot, simplify, retime, yawPitchTo, dirFromYawPitch, aimAt, thingAt, routeOf, groundAt, setWorld, setPicture, takeoffOf, tripOf, checkView, easesOf } from './path.js';
import { hourAt, joined, TRANSITIONS, newScene, tidyFilm, sceneShots, sceneOf, sceneDuration, filmDuration, intoOf, endingOf, transitionLabel, overlayAt, moveShot, nudgeShot, moveScene, removeScene, roman } from './film.js';
import { demoFilm, looksLikeOldDemo } from './demo.js';
import { EXAMPLES } from './examples.js';
import { runTool, useMap } from './agent.js';
import { startAgentLink } from './agentlink.js';
import { scenery, knowMaps, LOCATIONS, timeName } from './terrain.js';
import { createMapImport } from './mapui.js';
import { CREDIT } from './realmap.js';
import { PRESETS, defaults, compassName, buildMove, aimKeys, refreshLive } from './presets.js';
import { peaksOf, findBeats, shotStart, marksIn, snapTo, beatMarks } from './music.js';
import { shotSheet, planSVG } from './sheet.js';
import { createFeel, feelFor, rumble } from './dualsense.js';
import { ADAPTERS, canRun } from './exporters.js';
import { createStage } from './stage.js';
import { createFly, LAYOUTS } from './fly.js';
import { parseFlightLog, splitAt, smoothTolerance } from './flightlog.js';
import { createClipImport } from './clipui.js';
import { createSpaceImport } from './spaceui.js';
import { isPlace } from './outline.js';
import { throughDoor, around, paramsFor, fitMove, roomOf, pickUp, setDown, beside, edgesOf, snapRoom } from './rooms.js';
import { createTools } from './roomtools.js';
import { clearSpot } from './space.js';
import { canFix, fixLabel, fixIssue, canFixTrip, tripLabel, findPad, viewLabel, fixView } from './fixes.js';
import { planAt, wayTo, sayWay, compareFlight } from './practice.js';
import { shiftShot, middleOf, wholeFlight, metresPerDegree } from './path.js';
import { titleOf, creditsOf, creditTime, copyScene } from './film.js';
import { loudness } from './music.js';
import { shelf, filmCard, ago } from './films.js';
import { writeMp4 } from './mp4.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (v) => Math.round(v * 100) / 100;
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const STORE = 'swoopera-project';
const SEEN = 'swoopera-seen', SEEN_NOW = '0.4-story', EARLIER = STORE + '-before-0.4'; // see the start-up code at the bottom
const IDLE = { x: 0, y: 3, z: 14, yaw: 0, pitch: -5, focal: 24, speed: 0 };

const S = { project: null, sceneId: null, board: false, shotId: null, t: 0, selKey: null, selThing: null, selWalk: null, playAll: false, mode: 'plan', view: 'director', playing: false, rec: null, flyPose: null, poseDirty: true };
const derived = new Map();
let history = [], hi = -1, drag = null, lastT = -1, lastLook = '', padSeen = null;
// Controller choices belong to this computer, not to the film, so they live in the browser's own storage.
const PAD = { layout: 'game', invertY: false, overlay: true, move: 1, look: 1, zoom: 1, rumble: true, rumbleLevel: 0.5, triggers: true, count: true, warn: true };
let filmFrom = null; // the big picture before a film took it over
let panel = '', panelsShown = ''; // phones: which panel is open under the picture
let viewBefore = 'director'; // the big picture before Fly mode took it over
try { Object.assign(PAD, JSON.parse(localStorage.getItem('swoopera-pad')) || {}); } catch { /* keep the defaults */ }
if (!LAYOUTS[PAD.layout]) PAD.layout = 'game';
// The phone layout (the last part of styles.css asks the same question), and whether fingers do the pointing.
const PHONE = matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)'), TOUCH = matchMedia('(pointer: coarse)');
// Wind is also a per-computer choice: it makes Swoopera redraw continuously, which slower computers may not like.
const WIND = { on: localStorage.getItem('swoopera-wind') === 'on' }; // off unless switched on
const BOARD = { on: localStorage.getItem('swoopera-board') !== 'off' }; // the storyboard strip, shown unless hidden
const savePad = () => { try { localStorage.setItem('swoopera-pad', JSON.stringify(PAD)); } catch { /* not saved, still works */ } renderChrome(); };
const PAD_ART = `<svg viewBox="0 0 200 120" aria-hidden="true"><path d="M52 22h96c22 0 34 16 40 44 5 24 4 44-10 44-12 0-18-12-28-26H50c-10 14-16 26-28 26-14 0-15-20-10-44 6-28 18-44 40-44z" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.55)" stroke-width="2"/>
  <rect x="36" y="10" width="34" height="9" rx="4" class="hl"/><rect x="130" y="10" width="34" height="9" rx="4" class="hl"/>
  <circle cx="72" cy="72" r="13" class="hl"/><circle cx="128" cy="72" r="13" class="hl"/>
  <path d="M44 40h8v-8h8v8h8v8h-8v8h-8v-8h-8z" fill="rgba(255,255,255,.3)"/>
  <circle cx="150" cy="30" r="5" class="hl"/><circle cx="150" cy="58" r="5" class="hl"/><circle cx="136" cy="44" r="5" fill="rgba(255,255,255,.3)"/><circle cx="164" cy="44" r="5" fill="rgba(255,255,255,.3)"/></svg>`;
function padOverlay() {
  const L = LAYOUTS[PAD.layout], chip = (k, what) => `<div><kbd>${k}</kbd><span>${what}</span></div>`;
  return `<div class="pad"><div class="pad-col">${chip('L2', 'Zoom out')}${chip('L1', L.l1)}${chip('Left stick', L.left)}</div>${PAD_ART}
    <div class="pad-col right">${chip('R2', 'Zoom in')}${chip('R1', L.r1)}${chip('△', 'Record')}${chip('✕', 'Keyframe')}${chip('□', 'Rehearse')}${chip('○', 'Try again')}${chip('D-pad ↑', 'Practise')}${chip('Right stick', L.right)}</div></div>
    <div class="pad-foot">${L.name} layout · change it below the picture · <kbd>H</kbd> hides this</div>`;
}

const shot = () => S.project.shots.find((s) => s.id === S.shotId) || null;
const thing = (id) => S.project.things.find((t) => t.id === id) || null;
const scene = () => S.project.scenes.find((s) => s.id === S.sceneId) || S.project.scenes[0];
const SOURCE_WORD = { log: 'real flight', clip: 'clip', walk: 'walk', sim: 'recording' }; // where a shot's original came from
const clockOf = (sh) => (sh && sh.clock) || 0; // how far into everyone's planned movement a shot starts
const storyNow = () => (S.rec ? S.rec.clock + S.rec.t : S.t + clockOf(shot()) + (S.mode === 'fly' ? FLY.t : 0)); // the moment of the story on screen

// Flying with the actors: `on` while a rehearsal runs, `t` how far into it, `count` seconds left before a take starts,
// `home` where the drone was when the rehearsal or take began, `last` what the drone was too near a moment ago.
const FLY = { on: false, t: 0, count: 0, home: null, last: '', look: 0, prac: null };

// ---------------------------------------------------------------- project

function bake(sh, target) { // store the heading and tilt that look at the target, so unlocking the camera doesn't jump
  aimKeys(sh, target);
}
function makeShot(preset, targetId, P) {
  const live = { id: preset.id, P: { ...defaults(preset), ...P }, target: thing(targetId) ? targetId : null }, target = thing(targetId), clock = clockOf(shot()); // a new shot starts on the same clock as the one you were looking at
  const built = buildMove(atPlace(S.project, S.sceneId), live, clock);
  const sh = { id: uid(), scene: S.sceneId, name: preset.name + (target ? ' · ' + target.name : ''), lookAt: built.lookAt, keys: built.keys, live };
  if (clock) sh.clock = clock;
  return sh;
}
// A shot made from a move keeps itself up to date (`live`, see presets.js) until someone shapes a keyframe by hand.
function byHand(sh) {
  if (!sh || !sh.live) return;
  sh.was = sh.live; delete sh.live;
  toast(`This shot is now shaped by hand, so it no longer changes by itself. "Make it a ${(PRESETS.find((p) => p.id === sh.was.id) || {}).name} again" is in the panel on the right.`);
}

// Timing a keyframe yourself ends "Even all the way"; the keyframes keep the times they had.
function ownTime(sh) {
  if (!sh.flow || S.selKey === sh.keys.length - 1) return; // the last keyframe only sets the length
  delete sh.flow; toast('You are timing the keyframes yourself again, so the speed is no longer even.');
}
function recompute(all = true) {
  setPicture(aspectOf(S.project)); refreshLive(S.project);
  const live = new Set();
  for (const s of S.project.shots) {
    live.add(s.id);
    if (!all && s.id !== S.shotId && derived.has(s.id)) continue;
    setWorld(scenery(placeOf(S.project, s.scene))); // every shot over its own ground
    const samples = sampleShot(s, S.project.things);
    const walk = s.source && s.source.kind === 'walk'; // your own walk was filmed with a phone, whose lens says nothing about the drone's
    derived.set(s.id, { samples, issues: checkShot(samples, forScene(S.project, s.scene)).filter((q) => !walk || q.kind !== 'zoom') });
  }
  for (const id of derived.keys()) if (!live.has(id)) derived.delete(id);
  standHere();
}
const standHere = () => setWorld(scenery(placeOf(S.project, S.sceneId)));
// The drone and the limits of the place the open scene is at. A film in one place has one of each.
const rig = () => rigOf(S.project, S.sceneId);
const D = () => derived.get(S.shotId) || { samples: [], issues: [] };
// The slower checks (the way there and back, and whether the subject can be seen) run only after a finished change,
// and only for shots they could have changed.
const deeper = new Map(), NOTHING = { trip: { issues: [] }, notes: [] };
let padAt = { x: 0, y: 0, z: 0 };
const pads = new Map(); // place -> its take-off spot
function padHere() { const loc = placeOf(S.project, S.sceneId); if (!pads.has(loc)) pads.set(loc, takeoffOf(atPlace(S.project, S.sceneId))); return pads.get(loc); }
function deepCheck() {
  const p = S.project, rest = JSON.stringify([p.things, p.drone, p.settings, p.scenes.map((q) => [q.id, q.location])]);
  for (const s of p.shots) {
    const sig = JSON.stringify([s.keys, s.lookAt, s.watch, s.place, s.roll, s.flow, s.clock, s.scene]) + rest;
    if (deeper.has(s.id) && deeper.get(s.id).sig === sig) continue;
    setWorld(scenery(placeOf(p, s.scene)));
    const q = forScene(p, s.scene), list = (derived.get(s.id) || { samples: [] }).samples;
    deeper.set(s.id, { sig, trip: tripOf(q, s, list), notes: checkView(list, q, s) });
  }
  for (const id of deeper.keys()) if (!p.shots.some((s) => s.id === id)) deeper.delete(id);
  pads.clear(); standHere(); padAt = padHere();
}
const deepOf = (id) => deeper.get(id) || NOTHING;
const toFix = (id) => (derived.get(id) || { issues: [] }).issues.length + deepOf(id).trip.issues.length;
// The small mark on every shot: a tick, a ! for something the drone can't or shouldn't fly, an i for a note about the picture.
const dot = (id) => { const n = toFix(id), m = deepOf(id).notes.length; return `<span class="dot ${n ? 'bad' : m ? 'note' : 'ok'}" title="${n ? `${n} thing${n > 1 ? 's' : ''} to fix` : m ? 'Flyable, with a note about the picture' : 'Looks flyable'}">${n ? '!' : m ? 'i' : '✓'}</span>`; };

function syncStage() {
  const d = D(); tools.check();
  stage.setScene(S.sceneId); padAt = padHere();
  stage.sync(S.project, shot(), d.samples, d.issues, { key: S.selKey, thing: S.selThing, walk: S.selWalk, pad: S.selPad, shot: S.selShot, draw: S.draw, tool: tools.grip, at: padAt }, storyNow());
  const look = placeOf(S.project, S.sceneId) + '@' + scene().time; // every scene has its own light
  if (look !== lastLook) { lastLook = look; lastHour = null; stage.setTime(scene().time, true); }
  S.poseDirty = true;
}
// Quick update while something is being dragged: no list rebuilds.
function light(all = false) { recompute(all); syncStage(); renderTimeline(); renderChecks(); }
function full() { recompute(true); if (!(S.playAll && S.playing)) deepCheck(); renderAll(); syncStage(); }
// A finished change: remember it for undo, save it, redraw everything.
// What is safe where. The film is kept in this browser after every change; `KEPT.file` is the film as it was last
// written to or read from a file, so the Save button can show when the two differ.
const KEPT = { file: null, failed: false };
function markFile(j) {
  if (KEPT.file === null) KEPT.file = j; // the film this session started with counts as saved
  const b = document.querySelector('#save');
  if (b) { const d = j !== KEPT.file; b.classList.toggle('unsaved', d); b.title = d ? 'There are changes since you last saved a file. Your work is also kept in this browser, on this computer only.' : 'Save the film as a file'; }
}
// The film is kept in the browser after every change. If another Swoopera window has saved since, this one stops, so that
// neither quietly wipes out the other's work, and asks which film to keep.
const OTHER = { on: false };
function autosave(j) {
  if (OTHER.on) { KEPT.failed = true; return; }
  try { localStorage.setItem(STORE, j); KEPT.failed = false; } catch { KEPT.failed = true; /* storage full or blocked: the film still works, it just isn't auto-saved */ }
}
// "Your films" (films.js): each film goes on the shelf from its first change on. An example nobody has touched stays off it.
const SHELF = { born: null, timer: 0, ok: true, saved: '' }, FRESH = 'swoopera-fresh';
// the first picture of the storyboard strip, if it has been drawn
function drawnBoard() { const c = document.querySelector('#board canvas'); try { return c && c.width && c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] ? c : null; } catch { return null; } }
function shelve(j, now) {
  clearTimeout(SHELF.timer);
  if (!j || j === SHELF.born || j === SHELF.saved || (OTHER.on && JSON.parse(j).id === S.project.id)) return Promise.resolve();
  if (!now) { SHELF.timer = setTimeout(() => shelve(j, true), 900); return Promise.resolve(); }
  const p = JSON.parse(j), first = p.shots.find((s) => s.keys.length), th = first && thumbs.get(first.id);
  let picture = null;
  const pic = th ? th.canvas : drawnBoard();
  if (pic) try { const c = document.createElement('canvas'); c.width = 168; c.height = Math.round((168 * pic.height) / pic.width); if (c.height > 110) { c.width = Math.round((110 * pic.width) / pic.height); c.height = 110; } c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height); picture = c.toDataURL('image/jpeg', 0.75); } catch { /* no picture */ }
  SHELF.saved = j;
  return shelf.put(filmCard(p, j, Date.now(), picture)).then(() => { SHELF.ok = true; }, () => { SHELF.ok = false; SHELF.saved = ''; });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) shelve(history[hi], true); });
const idIn = (j) => { try { return JSON.parse(j).id; } catch { return null; } };
window.addEventListener('storage', (e) => { if (e.key === STORE && e.newValue && e.newValue !== history[hi] && idIn(e.newValue) === S.project.id) { /* two windows on two different films do not get in each other's way */ OTHER.on = true; KEPT.failed = true; $('#other').hidden = false; } });
$('#other').onclick = (e) => {
  const b = e.target.closest('[data-other]'); if (!b) return;
  let theirs = null;
  if (b.dataset.other === 'theirs') { try { theirs = JSON.parse(localStorage.getItem(STORE)); } catch { /* not readable */ } if (!validProject(theirs)) return toast('The other film could not be read.'); }
  OTHER.on = false; $('#other').hidden = true;
  if (theirs) loadProject(theirs, "This is the other window's film. Undo brings back the one that was here."); else { autosave(history[hi]); toast('This film is the one kept in the browser now. The other window will ask before it saves again.'); }
};
function commit() {
  tidyFilm(S.project); standHere(); setPicture(aspectOf(S.project)); refreshLive(S.project);
  CARGO = null; const j = JSON.stringify(S.project);
  if (j !== history[hi]) { history = history.slice(0, hi + 1); history.push(j); if (history.length > 120) history.shift(); hi = history.length - 1; }
  markFile(j);
  autosave(j); shelve(j);
  full(); ensureModels(); ensureTune();
}
function travel(step) {
  if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = 0; commit(); }
  if (hi + step < 0 || hi + step >= history.length) return;
  hi += step; CARGO = null;
  S.project = knowMaps(JSON.parse(history[hi]));
  markFile(history[hi]);
  autosave(history[hi]); shelve(history[hi]);
  fixSelection(); full(); ensureModels(); ensureTune();
}
// The shot you are on decides the scene tab; an empty scene tab simply has no shot selected.
function fixSelection() {
  const p = S.project;
  if (shot()) S.sceneId = shot().scene;
  else {
    if (!p.scenes.some((q) => q.id === S.sceneId)) S.sceneId = p.scenes[0].id;
    const first = sceneShots(p, S.sceneId)[0];
    S.shotId = first ? first.id : null;
  }
  const sh = shot();
  if (!sh || S.selKey == null || S.selKey >= sh.keys.length) S.selKey = null;
  if (!thing(S.selThing)) S.selThing = null;
  if (!S.selThing || !(thing(S.selThing).walk || [])[S.selWalk]) S.selWalk = null;
  S.t = clamp(S.t, 0, sh ? shotDuration(sh) : 0);
}
// `fresh`: an example or an empty film, which joins "Your films" only once something in it is changed.
function loadProject(p, note, fresh = false) {
  shelve(history[hi], true); // the film being left is on the shelf before the next one arrives
  if (fresh || !p.id) p.id = uid() + uid();
  KEPT.file = null; // a film just opened or started is the saved one
  S.project = knowMaps(tidyFilm(upgrade(p))); S.shotId = null; S.sceneId = null; S.selKey = null; S.selThing = null; S.t = 0; S.playing = false; S.playAll = false;
  if (fresh) SHELF.born = JSON.stringify(S.project);
  fixSelection(); commit();
  if (fresh) SHELF.born = history[hi], clearTimeout(SHELF.timer);
  try { if (fresh) localStorage.setItem(FRESH, S.project.id); else localStorage.removeItem(FRESH); } catch { /* only matters after a reload */ }
  if (placeOf(S.project, S.sceneId) === 'plain') lookAtPlace();
  if (note) toast(note);
}
function gotoShot(id) {
  S.shotId = id; S.selKey = null; S.t = 0; S.playing = false; S.playAll = false; S.board = false;
  fixSelection(); full();
}
function gotoScene(id) {
  S.sceneId = id; S.shotId = null; S.selKey = null; S.t = 0; S.playing = false; S.playAll = false; S.board = false;
  fixSelection(); full();
}

// ---------------------------------------------------------------- lists

// A cut in a film that is playing must be quick. The picture changes at once; the panels round it follow, one each frame.
let later = [];
function quickCut() {
  const sc = scene();
  if (Number.isFinite(sc.until)) lastLook = placeOf(S.project, sc.id) + '@' + sc.time; // slideLight sees to a light that moves
  syncStage(); renderFilmBar();
  $('#hud-name').textContent = shot().name;
  later = [renderInspector, renderShots, renderScene, renderThings, renderChecks, renderTimeline, renderTabs, renderBoard, renderChrome];
}
let warmed = '';
function warmFilm() { // once for each film: what its cuts will need is made before it starts
  const p = S.project, hours = {}; let n = 0;
  for (const [i, q] of p.scenes.entries()) if (!i || !Number.isFinite(q.until) || !hours[placeOf(p, q.id)]) { const at = hours[placeOf(p, q.id)] = hours[placeOf(p, q.id)] || []; if (!at.includes(q.time) && n++ < 8) at.push(q.time); }
  const key = JSON.stringify(hours) + '|' + p.things.map((t) => t.id);
  if (key === warmed) return;
  warmed = key; stage.warm(hours); lastLook = ''; syncStage();
}
function renderAll() {
  later = [];
  $('#proj-name').value = S.project.name;
  $('#aspect').value = S.project.settings.aspect;
  $('#undo').disabled = hi <= 0; $('#redo').disabled = hi >= history.length - 1;
  renderSpots(); renderTabs(); if (S.board) renderFilm(); renderShots(); renderBoard(); renderThings(); renderScene(); renderInspector(); renderChecks(); renderTimeline(); renderChrome();
}
function renderShots() {
  $('#shots-title').textContent = scene().name;
  $('#shots').innerHTML = sceneShots(S.project, S.sceneId).map((s, i) => {
    return `<div class="card ${s.id === S.shotId ? 'on' : ''}" data-shot="${s.id}" role="button" tabindex="0">
      <span class="num">${i + 1}</span><span class="nm">${esc(s.name)}</span>
      <span class="dur">${f1(shotDuration(s))}s</span>
      ${dot(s.id)}
      <button class="x" data-dup="${s.id}" title="Duplicate">⧉</button><button class="x" data-del="${s.id}" title="Delete shot">✕</button></div>`;
  }).join('') || '<p class="hint">No shots in this scene yet. Press <b>＋ New shot</b> to pick a camera move.</p>';
}
// The storyboard: one picture per shot, taken through the drone camera halfway through the shot.
// A picture is only retaken when something it shows has changed, and the stage takes them one per frame.
const boardPics = new Map();
function renderBoard() { 
  const el = $('#board'), p = S.project, a = aspectOf(p), h = 54, w = Math.round(clamp(h * a, 30, 150));
  document.body.dataset.board = BOARD.on ? 'on' : 'off';
  if (!BOARD.on) return;
  const list = sceneShots(p, scene().id);
  const world = JSON.stringify([p.things.filter((t) => inScene(t, scene().id)), placeOf(p, scene().id), scene().time, p.settings.aspect, modelIds(p).map((id) => stage.hasModel(id))]);
  const live = new Set();
  for (const sh of p.shots) live.add(sh.id);
  el.replaceChildren(...list.map((sh, i) => {
    let pic = boardPics.get(sh.id);
    if (!pic) { pic = { canvas: document.createElement('canvas'), sig: '' }; pic.canvas.style.cssText = `width:${w}px;height:${h}px`; boardPics.set(sh.id, pic); }
    const sig = JSON.stringify([sh.keys, sh.lookAt, sh.place, sh.roll, sh.flow, sh.clock || 0]) + world;
    if (sig !== pic.sig && !S.playAll && !S.video) { // never while a film plays or records: a picture costs a draw
      pic.sig = sig;
      pic.canvas.width = w * 2; pic.canvas.height = h * 2;
      pic.canvas.style.width = w + 'px'; pic.canvas.style.height = h + 'px';
      const t = shotDuration(sh) / 2;
      if (sh.keys.length) stage.snapshot(pic.canvas, poseAt(sh, t, p.things), a, t + (sh.clock || 0));
    }
    const n = toFix(sh.id), b = document.createElement('button');
    b.className = 'cell' + (sh.id === S.shotId ? ' on' : ''); b.dataset.shot = sh.id;
    b.title = `${sh.name}: the drone camera halfway through the shot${n ? `. ${n} thing${n > 1 ? 's' : ''} to fix` : ''}`;
    b.innerHTML = `<span class="cap"><b>${i + 1}</b><span class="nm">${esc(sh.name)}</span>${dot(sh.id)}</span><em>${f1(shotDuration(sh))}s</em>`;
    b.prepend(pic.canvas);
    return b;
  }));
  if (!list.length) el.innerHTML = '<p class="hint">No shots in this scene yet. Each shot you make appears here as a picture.</p>';
  for (const id of boardPics.keys()) if (!live.has(id)) boardPics.delete(id);
}
function renderThings() {
  $('#things').innerHTML = S.project.things.map((t) => `<div class="card slim ${t.id === S.selThing ? 'on' : ''} ${inScene(t, S.sceneId) ? '' : 'away'}" data-thing="${t.id}" role="button" tabindex="0" ${inScene(t, S.sceneId) ? '' : 'title="Not in this scene"'}>
    <span class="ico">${KINDS[t.kind].icon}</span><span class="nm">${esc(t.name)}</span>
    ${(t.walk || []).length ? '<span class="moves" title="Has planned movement">➜</span>' : ''}${t.kind === 'person' || t.kind === 'car' ? `<span class="sw" style="background:${esc(t.color)}"></span>` : ''}</div>`).join('') || '<p class="hint">Your set is empty.</p>';
}

const placesOf = () => [...Object.entries(LOCATIONS).map(([id, L]) => [id, L.name]), ...Object.entries(S.project.maps || {}).map(([id, d]) => [id, `📍 ${d.name}`]), ['+map', '＋ A real place, from a map…']];
function renderScene() {
  const sc = scene();
  $('#scene').innerHTML = `${row('Name', `<input type="text" id="scene-name" value="${esc(sc.name)}">`)}
    ${row('Light in this scene', `<input type="range" id="tod" min="5" max="19.5" step="0.05" value="${sc.time}"><output>${timeName(sc.time)}</output>`)}
    <label class="onoff" title="The sun travels while the scene plays, like a time lapse"><input type="checkbox" id="tod-moves" ${Number.isFinite(sc.until) ? 'checked' : ''}> The light moves during the scene</label>
    ${Number.isFinite(sc.until) ? row('Light at its end', `<input type="range" id="tod2" min="5" max="19.5" step="0.05" value="${sc.until}"><output>${timeName(sc.until)}</output>`) : ''}
    <label class="onoff" title="When the film plays, the scene's name appears in the corner of its first shot for a few seconds. The film's first scene shows the film's name too."><input type="checkbox" id="scene-title" ${sc.title ? 'checked' : ''}> Show a title</label>
    ${sc.title ? `<div class="words">${titleWords(sc)}</div>` : ''}
    ${row(S.project.scenes.length > 1 ? 'Where this scene is' : 'Location', `<select id="loc">${placesOf().map(([id, name]) => `<option value="${id}" ${id === placeOf(S.project, sc.id) ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`)}
    ${S.project.maps && S.project.maps[placeOf(S.project, sc.id)] ? `<p class="hint">Real map data. If you show the film or pictures from it, credit the makers: ${esc(CREDIT)}</p>` : ''}
    ${manyPlaces(S.project) ? `<button class="mini quiet" id="loc-all" title="Puts every scene of the film at this place">Use this place for the whole film</button><p class="hint">People and props come along to every place. Select one under On set to choose its scenes.</p>` : ''}
    <label class="onoff" title="Trees sway and loose strands of hair flutter. Turn it off if Swoopera feels slow or your laptop gets warm."><input type="checkbox" id="wind" ${WIND.on ? 'checked' : ''}> Wind in the trees</label>
    <button id="speed" class="mini quiet" title="Times how long this computer takes to draw the picture">⏱ Measure drawing speed</button>`;
}

// ---------------------------------------------------------------- inspector

const row = (label, inner) => `<label class="row"><span>${label}</span>${inner}</label>`;
const slider = (f, label, v, min, max, step, out) => row(label, `<input type="range" data-f="${f}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${out}</output>`);
const num = (c, label, v, min, max, step, unit) => row(label, `<input type="number" data-c="${c}" min="${min}" max="${max}" step="${step}" value="${v}"><em>${unit}</em>`);
const outText = {
  'key.y': (v) => `${f1(v)} m`, 'key.focal': (v) => `${Math.round(v)} mm · ${lensName(v)}`,
  'key.yaw': (v) => `${Math.round(v)}° · ${compassName(v)}`, 'key.pitch': (v) => `${Math.round(v)}°`, 'thing.size': (v) => `× ${f1(v)}`, 'thing.turn': (v) => `${Math.round(v)}°`,
  'thing.growTo': (v) => `× ${f1(v)}`, 'thing.y': (v) => `${f1(v)} m up`, 'pt.y': (v) => `${f1(v)} m up`,
  'key.bend': (v) => (v < 0.15 ? 'stop and turn' : v < 0.75 ? 'tight' : v <= 1.25 ? 'natural' : 'wide sweep'),
  'shot.flowIn': (v) => `${f1(v)} s`, 'shot.flowOut': (v) => `${f1(v)} s`,
  'shot.smooth': (v) => (v < 3 ? 'faithful' : v < 7 ? 'smooth' : 'flowing'),
};

// A move that is following someone who walks has their timing, so its speed is not for evening out.
const paced = (sh) => !!(!sh.flow && sh.live && sh.live.target && thing(sh.live.target) && (thing(sh.live.target).walk || []).length);
function renderInspector() {
  if (S.draw && S.draw !== S.selThing) { S.draw = null; document.body.dataset.draw = 'off'; $('#draw-bar').hidden = true; }
  queueMicrotask(renderPanels);
  if (S.selShot && (S.selKey != null || S.selThing || S.selPad || !shot() || S.selShot !== S.shotId)) S.selShot = null; // choosing anything else lets go of the whole shot
  const p = S.project, sh = shot(), { drone: d, settings: set } = rig(), th = thing(S.selThing);
  let h = '';
  if (th) {
    const K = KINDS[th.kind], pts = th.walk || [], R = routeOf(th);
    const canMove = th.kind !== 'tree' && th.kind !== 'block', pt = S.selWalk != null ? pts[S.selWalk] : null;
    const swatches = (attr, list, cur) => `<span class="swatches">${list.map((c) => `<button class="sw ${c === cur ? 'on' : ''}" ${attr}="${c}" style="background:${c}"></button>`).join('')}</span>`;
    h += `<section><h2>${K.icon} ${K.label}</h2>
      ${row('Name', `<input type="text" data-c="thing.name" value="${esc(th.name)}">`)}
      ${th.kind === 'model' ? `${num('thing.size', 'Scale', th.size || 1, 0.01, 1000, 0.1, '×')}
        ${isPlace(th) ? row('Look', `<select data-c="thing.look"><option value="dressed" ${th.look === 'dressed' ? 'selected' : ''}>Simple shapes, with the pictures</option><option value="simple" ${th.look === 'simple' ? 'selected' : ''}>Simple shapes, plain colours</option><option value="film" ${th.look !== 'simple' && th.look !== 'dressed' ? 'selected' : ''}>As filmed</option></select>`) : ''}
        ${row('Flight check', `<select data-c="thing.solid"><option value="yes" ${th.solid !== false ? 'selected' : ''}>Keep the drone out of it</option><option value="no" ${th.solid === false ? 'selected' : ''}>Ignore it (a backdrop)</option></select>`)}
        ${isPlace(th) ? tools.panel(th) : ''}
        <p class="hint">${f1(dimsOf(th).r * 2 * (th.size || 1))} m across and ${f1(dimsOf(th).h * (th.size || 1))} m tall. ${th.shape && th.shape.vox ? '</p><details class="about"><summary>About mapped places</summary><p class="hint">The flight check knows the walls and furniture to about 20 cm, and which parts the camera never saw, so a drone can fly inside. That is the same in every look. Simple shapes keeps the sizes and tidies the rest: straight walls, a flat floor, a box for each big piece of furniture. Small things are left out. Moving, turning or resizing the room takes along whoever stands in it and the shots flown in it.</p></details><p class="hint">' : th.shape
          ? `The flight check follows its outline (the coral cage), which fills about ${Math.max(1, Math.round(outlineFill(th.shape) * 100))}% of the box around it, so the drone may pass through gaps and under arches.`
          : 'The flight check treats it as a box that size. Choose the file again to give it a closer outline.'}</p>
        ${stage.hasModel(th.model) ? '' : `<p class="warn">The file for this model (${esc(th.file || 'unknown')}) isn't on this computer, so it shows as a coral outline.</p>`}<button data-act="relink">Choose the file again</button>`
    : slider('thing.size', 'Size', th.size || 1, th.kind === 'tree' ? 0.1 : 0.5, 3, 0.1, outText['thing.size'](th.size || 1))}
      ${th.kind !== 'tree' && (!pts.length || th.kind === 'model') ? slider('thing.turn', th.kind === 'model' ? 'Turn' : 'Facing', th.turn || 0, 0, 359, 1, th.kind === 'model' ? outText['thing.turn'](th.turn || 0) : outText['key.yaw'](th.turn || 0)) : ''}
      ${K.air ? slider('thing.y', 'Height', th.y || 0, 0, 60, 0.1, outText['thing.y'](th.y || 0)) : ''}
      ${th.kind === 'car' ? row('Paint', `<span class="swatches">${COLORS.map((c) => `<button class="sw ${c === th.color ? 'on' : ''}" data-color="${c}" data-field="color" style="background:${c}"></button>`).join('')}</span>`) : ''}
      ${th.kind === 'person' ? (() => {
        const L = lookOf(th), sw = (field, list, cur) => `<span class="swatches">${list.map((c) => `<button class="sw ${c === cur ? 'on' : ''}" data-color="${c}" data-field="${field}" style="background:${c}"></button>`).join('')}</span>`;
        const pick = (field, list, cur) => `<select data-c="thing.${field}">${list.map((o) => `<option value="${o.id}" ${o.id === cur ? 'selected' : ''}>${o.label}</option>`).join('')}</select>`;
        return row('Clothes', sw('color', COLORS, th.color)) + row('Figure', pick('figure', FIGURES, L.figure))
          + row('Hair', pick('hair', L.figure === 'man' ? HAIR_STYLES.slice().reverse() : HAIR_STYLES, L.hair)) + row('Hair colour', sw('hairColor', HAIR_COLORS, L.hairColor))
          + row('Skin', sw('skin', SKIN_TONES, L.skin)) + row('Glasses', pick('glasses', GLASSES, !L.glasses ? 'no' : L.frames === 'black' ? 'black' : 'yes'))
          + (L.figure === 'woman' ? row('Outfit', pick('outfit', OUTFITS, L.outfit)) : '');
      })() : ''}
      ${th.kind === 'car' ? row('Roof', `<select data-c="thing.open"><option value="no">Closed</option><option value="yes" ${th.open ? 'selected' : ''}>Open top</option></select>`) : ''}
      ${th.kind === 'tree' ? row('Kind', `<select data-c="thing.style"><option value="pine">Pine</option><option value="round" ${th.style === 'round' ? 'selected' : ''}>Leafy</option></select>`) + `<label class="onoff"><input type="checkbox" data-c="thing.grows" ${th.grow ? 'checked' : ''}> Grows during the film</label>` + (th.grow ? `${slider('thing.growTo', 'Grows to', th.grow.to, 0.1, 3, 0.1, outText['thing.size'](th.grow.to))}${num('thing.growStart', 'Starts after', th.grow.start || 0, 0, 3600, 0.5, 's')}${num('thing.growTime', 'Takes', th.grow.time, 0.5, 3600, 0.5, 's')}<p class="hint">Size above is how big it starts. Times are on the story clock (see <b>Story clock</b> under Shot).</p>` : '') : ''}
      ${th.kind === 'bee' ? '<p class="hint">Drawn about fifteen times life size, so a drone camera can find it.</p>' : ''}
      <p class="hint">Drag the arrows in the 3D view to move it.${pts.length ? ' Before it sets off, that moves its starting mark; once it is on its way, the whole route comes too.' : ''}</p>
      ${p.scenes.length > 1 ? `<div class="row"><span>On set in</span><span class="chips">${p.scenes.map((q, i) => `<button class="${inScene(th, q.id) ? 'on' : ''}" data-inscene="${q.id}" title="${esc(q.name)}: ${inScene(th, q.id) ? 'here. Click to take it out of this scene.' : 'not here. Click to put it in this scene.'}">${roman(i + 1)}</button>`).join('')}<button data-inscene="only" title="Take it out of every other scene">Only this scene</button></span></div>` : ''}
      ${canMove && !isPlace(th) ? `<h2 class="sub2">Movement</h2>
        ${pts.length ? `${row('Pace', paceSelect('thing.pace', th.pace || 1.4))}
          ${num('thing.delay', 'Sets off after', th.delay || 0, 0, 3600, 0.5, 's')}
          ${row('At the end', `<select data-c="thing.repeat">${Object.entries(REPEATS).map(([id, name]) => `<option value="${id}" ${id === (th.repeat || 'once') ? 'selected' : ''}>${name}</option>`).join('')}</select>`)}
          ${!th.repeat || th.repeat === 'once' ? row('Then faces', `<select data-c="thing.face" title="Which way they turn once they have arrived at the last point"><option value="">The way they came</option>${[0, 45, 90, 135, 180, 225, 270, 315].concat(th.face != null && th.face % 45 ? [th.face] : []).map((a) => `<option value="${a}" ${a === th.face ? 'selected' : ''}>${compassName(a)}${a % 45 ? ` (${Math.round(a)}°)` : ''}</option>`).join('')}</select>`) : ''}
          <label class="onoff" title="The route becomes one flowing curve. It still passes through every point and arrives at the same times."><input type="checkbox" data-c="thing.smooth" ${th.smooth ? 'checked' : ''}> Smooth: round the corners, ease in and out of stops</label>
          <div class="route">${pts.map((q, i) => `<button class="pt ${i === S.selWalk ? 'on' : ''}" data-pt="${i}"><b>${i + 1}</b><span>${R ? 'arrives ' + fmtT(R.arrive[i] + (th.delay || 0)) : ''}${q.wait ? ` · waits ${f1(q.wait)}s` : ''}${K.air ? ` · ${f1(q.y || 0)} m up` : ''}</span></button>`).join('')}</div>
          ${pt ? `<div class="ptbox">${row('Speed to here', paceSelect('pt.pace', pt.pace || 0, 'The usual pace'))}
            ${num('pt.wait', 'Pause here', pt.wait || 0, 0, 3600, 0.5, 's')}
            ${K.air ? slider('pt.y', 'Height', pt.y || 0, 0, 60, 0.1, outText['pt.y'](pt.y || 0)) : ''}
            <button data-act="del-walk">Remove point ${S.selWalk + 1}</button></div>` : '<p class="hint">Pick a point above, or a white disc in the 3D view, to move it or to set a pause, a speed or a height there.</p>'}` : `<p class="hint">Stays where it is. Add a point and it will travel there; add more to plan a whole route.</p>`}
        <div class="pair"><button data-act="draw-walk" class="${S.draw ? 'on' : ''}" title="Click on the ground, one place after another">${S.draw ? '✓ Done drawing' : '✎ Draw a route'}</button><button data-act="add-walk">＋ Add a point</button>${pts.length ? '<button data-act="clear-walk">Stay still</button>' : ''}</div>
        ${pts.length ? `<p class="hint">One pass takes ${fmtT(R.total)}. Times are on the story clock: each shot says where on that clock it starts (see <b>Story clock</b> under Shot), so movement can carry on from one shot to the next.</p>` : ''}` : ''}
      <div class="pair"><button data-act="dup-thing" title="Ctrl+D">⧉ Duplicate</button><button data-act="del-thing" class="danger">Remove from set</button></div></section>`;
  }
  if (sh) {
    const k = S.selKey != null ? sh.keys[S.selKey] : null;
    h += `<section><h2>Shot</h2>
      ${row('Name', `<input type="text" data-c="shot.name" value="${esc(sh.name)}">`)}
      ${row('Keep camera on', `<select data-c="shot.lookAt"><option value="">Nobody (aim by hand)</option>${p.things.filter((t) => inScene(t, sh.scene) || t.id === sh.lookAt).map((t) => `<option value="${t.id}" ${t.id === sh.lookAt ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
      ${sh.lookAt ? `<div class="row placer"><span>Place them</span><span class="grid9" role="group" aria-label="Where they sit in the picture">${[1, 0, -1].map((y) => [-1, 0, 1].map((x) => { const at = sh.place || { x: 0, y: 0 }, name = [['Lower', 'Middle', 'Upper'][y + 1], ['left', 'centre', 'right'][x + 1]].join(' '); return `<button data-place="${x},${y}" class="${at.x === x && at.y === y ? 'on' : ''}" title="${name}" aria-label="${name}"></button>`; }).join('')).join('')}</span></div>`
        : row('Should stay in view', `<select data-c="shot.watch"><option value="">Don't check</option>${p.things.filter((t) => inScene(t, sh.scene)).map((t) => `<option value="${t.id}" ${t.id === sh.watch ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
      ${num('shot.duration', 'Length', f1(shotDuration(sh)), 1, 600, 0.5, 's')}
      ${row('Starts', `<select data-c="shot.rollIn" title="Already moving: the drone gets up to speed before the shot begins, so the cut comes mid-move"><option value="no">From a standstill</option><option value="yes" ${sh.roll && sh.roll.in ? 'selected' : ''}>Already moving</option></select>`)}
      ${row('Ends', `<select data-c="shot.rollOut" title="Still moving: the drone slows down after the shot is over"><option value="no">At a standstill</option><option value="yes" ${sh.roll && sh.roll.out ? 'selected' : ''}>Still moving</option></select>`)}
      <p class="hint">Changing the length stretches the whole move: longer means slower and smoother.</p>
      ${sh.keys.length > 1 && paced(sh) ? row('Speed', `<em class="wide">keeps pace with ${esc(thing(sh.live.target).name)}</em>`) : sh.keys.length > 1 ? row('Speed', `<select data-c="shot.flow" title="Even: the drone keeps one speed along the whole path, and the keyframes only say where it goes"><option value="no">As the keyframes say</option><option value="yes" ${sh.flow ? 'selected' : ''}>Even all the way</option></select>`) : ''}
      ${sh.flow ? `${sh.roll && sh.roll.in ? '' : slider('shot.flowIn', 'Gathers speed over', sh.flow.in ?? 2, 0.5, 8, 0.5, outText['shot.flowIn'](sh.flow.in ?? 2))}${sh.roll && sh.roll.out ? '' : slider('shot.flowOut', 'Slows down over', sh.flow.out ?? 2, 0.5, 8, 0.5, outText['shot.flowOut'](sh.flow.out ?? 2))}
        <p class="hint">The keyframes say where the drone goes; Swoopera works out when. ${(() => { const [a, b] = easesOf(sh), want = (sh.roll && sh.roll.in ? 0 : sh.flow.in ?? 2) + (sh.roll && sh.roll.out ? 0 : sh.flow.out ?? 2); return a + b < want - 0.05 ? 'This shot is too short for easing that long, so both are shortened to fit. ' : ''; })()}Sliding a keyframe along the timeline goes back to timing them yourself.</p>` : ''}
      ${row('Comes in with', `<select data-c="shot.intoKind">${Object.entries(TRANSITIONS).map(([id, T]) => `<option value="${id}" ${id === intoOf(p, sh).kind ? 'selected' : ''}>${T.label}</option>`).join('')}</select>`)}
      ${p.things.some((t) => (t.walk || []).length) ? `${num('shot.clock', 'Story clock', sh.clock || 0, 0, 3600, 0.5, 's')}
        <p class="hint">How far into everyone's planned movement this shot starts. At 0 they are on their marks.</p>
        ${p.shots.indexOf(sh) > 0 ? '<button data-act="carry-on" title="Start this shot at the moment the shot before it ends">Carry on from the shot before</button>' : ''}` : ''}
      ${sh.keys.length ? S.selShot ? `<div class="ptbox"><b>The whole shot</b><p class="hint">Drag the arrows in the picture to move it. ${sh.lookAt && thing(sh.lookAt) ? `Turning goes round ${esc(thing(sh.lookAt).name)}.` : 'Turning goes round its middle.'}</p>
        <div class="pair">${[[-15, '⟲ 15°'], [-5, '⟲ 5°'], [5, '5° ⟳'], [15, '15° ⟳']].map(([a, t]) => `<button data-turn="${a}" title="Turn the whole shot">${t}</button>`).join('')}</div>
        <div class="pair"><button data-lift="1">↑ Raise 1 m</button><button data-lift="-1">↓ Lower 1 m</button></div><button data-act="shot-done">Done</button></div>`
        : '<button data-act="whole-shot" title="Move, turn or raise every keyframe together">✥ Move the whole shot</button>' : ''}
      <button data-act="split" title="Move the playhead to the moment first">✂ Cut into two shots here</button>
      ${sh.live ? liveBox(sh) : sh.was && PRESETS.some((q) => q.id === sh.was.id) && (!sh.was.target || thing(sh.was.target)) ? `<p class="hint">Shaped by hand.</p><button data-act="relive" title="Works the keyframes out again from the move, and keeps them up to date. Changes made by hand are lost; Undo brings them back.">Make it a ${PRESETS.find((q) => q.id === sh.was.id).name} again</button>` : ''}
      ${sh.source ? `<h2 class="sub2">Shape the flight</h2>
        ${slider('shot.smooth', 'Smoothness', sh.smooth ?? 2.5, 0, 10, 0.5, outText['shot.smooth'](sh.smooth ?? 2.5))}
        <p class="hint">${sh.keys.length} knots. Slide right for a smoother, simpler path, left to follow the ${SOURCE_WORD[sh.source.kind] || 'recording'} more closely. The faint white line is ${sh.source.kind === 'clip' ? 'the camera move as it was worked out from the clip' : 'the flight as it was flown'}. Sliding redraws the path from it, so do this before moving knots by hand.</p>
        <p class="hint">Then shape it: <b>＋ Keyframe</b> adds a knot at the playhead, drag knots in the 3D view, and each knot has a <b>Bend</b>. Duplicate the shot (⧉) to keep a variation.</p>
        ${sh.source.kind === 'sim' ? '<button data-act="fly-again" title="Back to where this take began, ready to record another. This one is kept.">↺ Fly this again</button>' : ''}
        <button data-act="reset-source">Back to the original ${SOURCE_WORD[sh.source.kind] === 'real flight' ? 'flight' : SOURCE_WORD[sh.source.kind] || 'recording'}</button>` : ''}</section>`;
    if (k) {
      const fixed = d.focalMin === d.focalMax;
      h += `<section><h2><span class="dia"></span> Keyframe ${S.selKey + 1} of ${sh.keys.length}</h2>
        ${S.selKey === 0 ? row('Time', '<em class="wide">start of the shot</em>') : num('key.t', 'Time', k.t, 0.1, 600, 0.1, 's')}
        ${slider('key.y', 'Height', k.y, 0.5, Math.max(60, set.ceiling), 0.5, outText['key.y'](k.y))}
        ${fixed ? row('Lens', `<em class="wide">${d.focalMin} mm, fixed on this drone</em>`) + (sh.keys.some((q) => Math.abs(q.focal - d.focalMin) > 0.5) ? `<p class="warn">This shot was made with a zoom (${Math.round(k.focal)} mm here), which this drone does not have.</p><button data-act="lens">Use ${d.focalMin} mm for the whole shot</button>` : '') : slider('key.focal', 'Lens', clamp(k.focal, d.focalMin, d.focalMax), d.focalMin, d.focalMax, 1, outText['key.focal'](k.focal))}
        ${S.selKey === 0 || S.selKey === sh.keys.length - 1 ? '' : slider('key.bend', 'Bend', k.bend ?? 1, 0, 2, 0.05, outText['key.bend'](k.bend ?? 1))}
        ${sh.lookAt ? '' : slider('key.yaw', 'Facing', k.yaw, 0, 359, 1, outText['key.yaw'](k.yaw)) + slider('key.pitch', 'Tilt', k.pitch, -90, 30, 1, outText['key.pitch'](k.pitch))}
        <p class="hint">${f1(Math.abs(k.x))} m ${k.x >= 0 ? 'east' : 'west'}, ${f1(Math.abs(k.z))} m ${k.z <= 0 ? 'north' : 'south'} of the middle of the set. Drag the arrows in the 3D view, or hold <b>Ctrl</b> and press the arrow keys to nudge it half a metre (with Shift too: up and down).</p>
        <div class="xyz">${[['key.x', 'East', k.x], ['key.north', 'North', -k.z], ['key.up', 'Up', k.y]].map(([f, name, v]) => `<label>${name}<input type="number" data-c="${f}" value="${r2(v)}" step="0.1" ${f === 'key.up' ? 'min="0.3" max="500"' : 'min="-1000" max="1000"'}></label>`).join('')}<em>m</em></div>
        <button data-act="del-key" class="danger" ${sh.keys.length < 2 ? 'disabled' : ''}>Delete keyframe</button></section>`;
    } else if (!th) {
      h += `<section><p class="hint">Click a <span class="dia"></span> on the timeline, or a dot on the path, to change where the drone is and what the camera does at that moment.</p></section>`;
    }
  }
  h += `<section><details ${S.droneOpen ? 'open' : ''} id="drone-box"><summary><h2>Drone</h2></summary>
      ${row('Type', `<select data-c="drone.profile">${Object.entries(DRONES).map(([id, v]) => `<option value="${id}" ${id === d.profile ? 'selected' : ''}>${v.name}</option>`).join('')}</select>`)}
      ${num('drone.maxSpeed', 'Top speed', d.maxSpeed, 1, 60, 1, 'm/s')}
      ${num('drone.maxClimb', 'Climb', d.maxClimb, 1, 30, 0.5, 'm/s')}
      ${num('drone.maxDescent', 'Descent', d.maxDescent, 1, 30, 0.5, 'm/s')}
      ${num('drone.maxYawRate', 'Turns up to', d.maxYawRate, 10, 720, 10, '°/s')}
      ${num('drone.focalMin', 'Widest lens', d.focalMin, 8, 400, 1, 'mm')}
      ${num('drone.focalMax', 'Longest lens', d.focalMax, 8, 400, 1, 'mm')}
      ${num('drone.maxAccel', 'Speeds up / brakes', d.maxAccel, 0.5, 40, 0.5, 'm/s²')}
      ${num('drone.tiltUp', 'Camera looks up to', d.tiltUp, 0, 90, 5, '°')}
      ${num('drone.minutes', 'Time in the air', d.minutes, 1, 240, 1, 'min')}
      ${num('set.ceiling', 'Ceiling', set.ceiling, 2, 500, set.ceiling < 10 ? 0.5 : 5, 'm')}
      ${num('set.safeDistance', 'Stay clear of people', set.safeDistance, 0.3, 50, 0.1, 'm')}
      ${forScene(p, S.sceneId).things.some(isPlace) ? num('set.wallDistance', 'Stay clear of walls', set.wallDistance ?? 0.4, 0.1, 5, 0.05, 'm') + '<p class="hint">In a mapped room. An ordinary doorway is 80 to 90 cm wide, so to fly through one this has to be about 20 cm. The map itself is only good to about 20 cm, so treat such a shot as a plan to try by hand, slowly.</p>' : ''}
      ${num('set.floor', 'Stay above the ground', set.floor, 0.1, 50, 0.1, 'm')}
      ${d.profile === 'indoor' ? '<p class="hint">Indoors, 1 m from people is close. Use a small drone with guards round its propellers, fly slowly, and only near people who know and agree.</p>' : ''}
      <h2 class="sub2">Take-off spot</h2>
      <p class="hint">The <b>H</b> on the set, ${f1(Math.hypot(padAt.x, padAt.z))} m from the middle. ${set.takeoff ? 'You placed it.' : 'Swoopera keeps it clear of everyone until you place it.'} Click it in the picture and drag its arrows.</p>
      <div class="pair"><button data-act="pick-pad">Show me</button>${set.takeoff ? '<button data-act="auto-pad">Choose for me</button>' : ''}</div>
      <p class="hint">Starting numbers for a typical drone; change them to match yours. 120 m is a common legal ceiling: check the rules where you fly.</p>
    </details></section>`;
  $('#insp').innerHTML = h;
}
function renderChecks() {
  const sh = shot(), more = deepOf(S.shotId), list = D().issues, trip = more.trip.issues, notes = more.notes;
  $('#checks').innerHTML = !sh || !sh.keys.length ? '' : `<section><h2>Flight check <span class="air" title="With getting there and back">${more.trip.seconds ? `about ${f1((more.trip.seconds + shotDuration(sh)) / 60)} min in the air` : ''}</span></h2>${list.length || trip.length
    ? (list.length > 1 && list.some((q) => canFix(q.kind)) ? '<button class="mini" data-fixall title="Works through the list below with the smallest changes it can find. Undo takes them back.">🔧 Fix what can be fixed</button>' : '') + list.map((q, i) => `<div class="fixrow"><button class="issue" data-seek="${q.from}"><b>${fmtT(q.from)}${q.to - q.from > 0.15 ? '–' + fmtT(q.to) : ''}</b>${esc(q.message)}</button>${canFix(q.kind) ? `<button class="mini fix" data-fix="${i}" title="Swoopera finds the smallest change that settles this. Undo takes it back.">🔧 ${fixLabel(q.kind, S.project.things.some(isPlace))}</button>` : ''}</div>`).join('') + trip.map((q, i) => `<div class="fixrow"><div class="issue"><b>THERE AND BACK</b>${esc(q.message)}</div>${canFixTrip(q) && trip.findIndex((o) => o.about === q.about) === i ? `<button class="mini fix" data-fixtrip="${q.about}" title="Undo takes it back.">🔧 ${tripLabel(q)}</button>` : ''}</div>`).join('')
    : '<p class="okay">✓ This shot looks flyable for this drone.</p>'}${notes.map((q, i) => `<div class="fixrow"><button class="issue pic" data-seek="${q.from}"><b>${q.to - q.from > 0.15 ? fmtT(q.from) + '–' + fmtT(q.to) : 'PICTURE'}</b>${esc(q.message)}</button><button class="mini fix" data-fixview="${i}" title="Undo takes it back.">🔧 ${viewLabel(q, sh)}</button></div>`).join('')}</section>`;
  const el = document.querySelector(`#shots [data-shot="${S.shotId}"] .dot`);
  if (el) el.outerHTML = dot(S.shotId);
  renderPanels();
}

// "Fix it" in the flight check (fixes.js finds the change; here it is put in place and explained)
const TIGHT = 'If a shot flies through a doorway or a tight gap, "Stay clear of walls" in the Drone panel says how close it may come. Lower it only for a small drone with guards round its propellers.';
function repair(i) {
  const said = [], once = (issue) => {
    const sh = shot(), r = fixIssue(S.project, sh, issue);
    if (!r) return false;
    if (r.hand) byHand(sh);
    sh.keys = r.shot.keys; if (sh.live && r.shot.live) sh.live = r.shot.live;
    said.push(r.say); recompute(true); return true;
  };
  if (i != null) { const q = D().issues[i]; if (!q) return; if (q.kind === 'hit' && shot().door) return toast(TIGHT); if (!once(q)) return toast(/fast|climb|descend|spin|accel/.test(q.kind) ? 'Swoopera could not settle this by making the shot longer. Try moving the keyframes further apart, or further from whoever the camera follows.' : q.kind === 'hit' && forScene(S.project, shot().scene).things.some(isPlace) ? 'No smaller version of this shot fits. ' + TIGHT : 'Swoopera found no small change that settles this. Try moving the keyframes, or whatever is in the way.'); }
  else {
    // where it flies first, how long it takes last, because a detour takes longer
    for (let n = 0; n < 12; n++) { const list = D().issues.filter((q) => canFix(q.kind) && !q.tried && !(q.kind === 'hit' && shot().door)).sort((a, b) => /fast|climb|descend|spin|accel/.test(a.kind) - /fast|climb|descend|spin|accel/.test(b.kind)); if (!list.length) break; if (!once(list[0])) list[0].tried = true; }
    if (!said.length) return toast('Swoopera found no small change that settles these. Try moving the keyframes, or whatever is in the way.');
  }
  S.selKey = null; S.t = Math.min(S.t, shotDuration(shot())); commit();
  const left = D().issues.length;
  toast(`${said.slice(-3).join(' ')}${left && i == null ? ` ${left} left that need${left === 1 ? 's' : ''} you.` : ''} Undo takes it back.`);
}
function repairTrip(about) {
  const sh = shot();
  if (about === 'pad') {
    const T = findPad(S.project, sh);
    if (!T) return toast('Swoopera found no nearby spot with a clear way for every shot. Try moving the H yourself, or moving the shot.');
    rig().settings.takeoff = T; commit();
    return toast(`The take-off spot is now ${f1(Math.hypot(T.x, T.z))} m from the middle of the set, with a clear way for this shot. Undo takes it back.`);
  }
  sh.roll = { ...sh.roll, [about]: false }; if (!sh.roll.in && !sh.roll.out) delete sh.roll;
  commit(); toast(about === 'in' ? 'The shot now starts from a standstill, so it needs no run-up. Undo takes it back.' : 'The drone now stops as the shot ends, so it needs no room afterwards. Undo takes it back.');
}
function repairView(i) {
  const sh = shot(), r = fixView(S.project, sh, deepOf(sh.id).notes[i]);
  if (!r) return toast('Swoopera found no small change that settles this. Try moving the drone, or whatever is in the way.');
  if (r.scene) { const th = thing(r.who); th.scenes.push(r.scene); }
  else { if (r.hand) byHand(sh); sh.keys = r.shot.keys; sh.lookAt = r.shot.lookAt; for (const k of ['place', 'watch']) if (r.shot[k] === undefined) delete sh[k]; }
  commit(); toast(`${r.say} Undo takes it back.`);
}
// ---- the whole shot at once
function wholeShot(change) {
  const sh = shot(); if (!sh || !sh.keys.length) return;
  const eye = change.turn && sh.lookAt && thing(sh.lookAt) ? thingAt(thing(sh.lookAt), clockOf(sh)) : null;
  byHand(sh); shiftShot(sh, change, eye ? { x: eye.x, z: eye.z } : undefined);
}
// Ctrl and an arrow key: half a metre, in the direction the Director is looking (to the nearest compass line).
let nudgeTimer = 0;
function nudge(code, lift) {
  const v = stage.viewpoint(), a = Math.round(Math.atan2(v.t[0] - v.p[0], -(v.t[2] - v.p[2])) / (Math.PI / 2)) * (Math.PI / 2), d = tools.on === 'shape' ? 0.1 : 0.5, up = code === 'ArrowUp' ? 1 : code === 'ArrowDown' ? -1 : 0, side = code === 'ArrowRight' ? 1 : code === 'ArrowLeft' ? -1 : 0;
  const dy = lift ? up * d : 0, f = lift ? 0 : up * d, dx = r2(Math.sin(a) * f + Math.cos(a) * side * d), dz = r2(-Math.cos(a) * f + Math.sin(a) * side * d), sh = shot(), th = thing(S.selThing);
  const go = (q) => { q.x = r2(q.x + dx); q.z = r2(q.z + dz); };
  if (tools.on && tools.key([dx, dz, dy])) return true;
  if (S.selShot) wholeShot({ dx, dy, dz });
  else if (S.selKey != null && sh) { byHand(sh); const k = sh.keys[S.selKey]; go(k); k.y = r2(Math.max(0.3, k.y + dy)); }
  else if (th && S.selWalk != null) { const q = th.walk[S.selWalk]; go(q); if (dy && KINDS[th.kind].air) q.y = r2(Math.max(0, (q.y || 0) + dy)); }
  else if (th && isPlace(th)) { carry(th); go(th); setDown(S.project, CARGO); }
  else if (th) { go(th); if (thingAt(th, storyNow()).dist > 0.01) for (const q of th.walk || []) go(q); if (dy && KINDS[th.kind].air) th.y = r2(Math.max(0, (th.y || 0) + dy)); }
  else return false;
  light(true); renderInspector();
  clearTimeout(nudgeTimer); nudgeTimer = setTimeout(() => { nudgeTimer = 0; commit(); }, 500); // a run of presses is one step for Undo
  return true;
}
function applyField(f, el) {
  const p = S.project, sh = shot(); let v = el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
  const [group, name] = f.split('.');
  if (el.type === 'number') { // an emptied box means "never mind", not zero; anything else is kept inside the box's own limits
    if (el.value.trim() === '' || !Number.isFinite(v)) return;
    v = clamp(v, el.min === '' ? -Infinity : Number(el.min), el.max === '' ? Infinity : Number(el.max));
  }
  if (el.type === 'range' && !Number.isFinite(v)) return;
  if (group === 'key') {
    const k = sh.keys[S.selKey];
    if (!k) return;
    byHand(sh);
    if (name === 't') {
      ownTime(sh);
      k.t = r2(clamp(v, 0.1, 600));
      sh.keys.sort((a, b) => a.t - b.t);
      sh.keys.forEach((q, i) => { if (i && q.t <= sh.keys[i - 1].t) q.t = r2(sh.keys[i - 1].t + 0.1); });
      S.selKey = sh.keys.indexOf(k); S.t = k.t;
    } else if (name === 'north') k.z = r2(-v); else if (name === 'up') k.y = v; else k[name] = v;
  } else if (group === 'shot') {
    if (name === 'name') sh.name = v.trim() || 'Shot';
    else if (name === 'watch') sh.watch = v || undefined;
    else if (name === 'rollIn' || name === 'rollOut') { sh.roll = { ...sh.roll, [name === 'rollIn' ? 'in' : 'out']: v === 'yes' }; if (!sh.roll.in && !sh.roll.out) delete sh.roll; }
    else if (name === 'flow') { if (v === 'yes') sh.flow = { in: 2, out: 2 }; else delete sh.flow; }
    else if (name === 'flowIn' || name === 'flowOut') sh.flow = { ...sh.flow, [name === 'flowIn' ? 'in' : 'out']: v };
    else if (name === 'duration') { v = clamp(v, 1, 600); if (sh.live) { sh.live.P.time = v; refreshLive(p); } else retime(sh, v); S.t = S.selKey != null ? sh.keys[S.selKey].t : Math.min(S.t, shotDuration(sh)); }
    else if (name === 'smooth') { sh.smooth = v; sh.keys = simplify(sourceSamples(sh), smoothTolerance(v), 60); S.selKey = null; S.t = Math.min(S.t, shotDuration(sh)); }
    else if (name === 'clock') { sh.clock = Math.max(0, v || 0); if (sh.lookAt && thing(sh.lookAt)) bake(sh, thing(sh.lookAt)); }
    else if (name === 'intoKind') sh.into = v === 'cut' ? undefined : { kind: v, time: intoOf(p, sh).time || 1.5 };
    else if (name === 'lookAt') { const old = thing(sh.lookAt); if (!v && old) bake(sh, old); sh.lookAt = v || null; }
  } else if (group === 'thing') {
    const th = thing(S.selThing);
    if (!th) return;
    if ((name === 'size' || name === 'turn') && isPlace(th)) { carry(th); around(th, S.project.things.filter((q) => q !== th && isPlace(q)), () => { if (name === 'turn') th.turn = v; else th.size = clamp(v || 1, 0.01, 1000); }); setDown(S.project, CARGO); return; }
    if (name === 'grows') { if (el.checked) th.grow = { to: Math.min(3, r2((th.size || 1) * 2)), start: 0, time: Math.max(4, Math.round(shotDuration(sh || { keys: [] })) || 8) }; else delete th.grow; return; }
    if (name === 'growTo' || name === 'growStart' || name === 'growTime') { th.grow = { ...th.grow, [{ growTo: 'to', growStart: 'start', growTime: 'time' }[name]]: v }; return; }
    if (name === 'face') { if (v === '') delete th.face; else th.face = Number(v); return; }
    if (name === 'figure') delete th.hair; // each figure starts with a hairstyle of its own
    if (name === 'glasses') { if (v === 'black') th.frames = 'black'; else delete th.frames; }
    th[name] = name === 'name' ? v.trim() || KINDS[th.kind].label : name === 'pace' ? Number(v) : name === 'glasses' ? v !== 'no' : name === 'solid' || name === 'open' ? v === 'yes' : name === 'size' ? clamp(v || 1, 0.01, 1000)
      : name === 'smooth' ? el.checked : name === 'delay' ? Math.max(0, v || 0) : v;
  } else if (group === 'pt') {
    const th = thing(S.selThing), q = th && (th.walk || [])[S.selWalk];
    if (!q) return;
    if (name === 'pace') { if (Number(v)) q.pace = Number(v); else delete q.pace; } else if (name === 'wait') { if (v > 0) q.wait = v; else delete q.wait; } else q[name] = v;
  } else if (group === 'drone') {
    if (name === 'profile') pickDrone(rig(), v);
    else { const d = rig().drone; d[name] = v; if (d.focalMax < d.focalMin) d[name === 'focalMin' ? 'focalMax' : 'focalMin'] = v; }
  } else if (group === 'set') rig().settings[name] = v;
}

// ---------------------------------------------------------------- timeline

const tlDur = () => (drag && drag.scale) || Math.max(shotDuration(shot() || { keys: [] }), 1);
function renderTimeline() {
  const tl = $('#timeline'), sh = shot();
  if (!sh || !sh.keys.length) { tl.innerHTML = '<div class="tl-empty">Fly or frame the drone, then press <b>＋ Keyframe</b> to start a shot.</div>'; return; }
  const dur = tlDur(), pc = (t) => (t / dur) * 100;
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => dur / s <= (PHONE.matches ? 6 : 12)) || 120;
  let ticks = '';
  for (let t = 0; t <= dur + 1e-6; t += step) ticks += `<i class="tick" style="left:${pc(t)}%"><b>${t % 1 ? t.toFixed(1) : t}s</b></i>`;
  tl.innerHTML = `<div class="tl-inner"><canvas class="tl-speed"></canvas>${ticks}
    ${marksIn(S.project, sh).filter((t) => t <= dur).map((t) => `<i class="mark" style="left:${pc(t)}%" title="Mark"></i>`).join('')}
    ${deepOf(sh.id).notes.map((q) => `<i class="span pic" style="left:${pc(q.from)}%;width:${Math.max(0.6, pc(q.to - q.from))}%"></i>`).join('')}
    ${D().issues.map((q) => `<i class="span" style="left:${pc(q.from)}%;width:${Math.max(0.6, pc(q.to - q.from))}%"></i>`).join('')}
    ${sh.keys.map((k, i) => `<button class="key ${i === S.selKey ? 'on' : ''}" data-i="${i}" style="left:${pc(k.t)}%" title="Keyframe ${i + 1} at ${f1(k.t)}s"></button>`).join('')}
    <div id="playhead"></div></div>`;
  drawSpeed(); lastT = -1;
}
function drawSpeed() {
  const cv = $('.tl-speed'), samples = D().samples;
  if (!cv || !samples.length) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight, dur = tlDur();
  cv.width = Math.max(1, w * dpr); cv.height = Math.max(1, h * dpr);
  const x = cv.getContext('2d');
  x.scale(dpr, dpr);
  const lim = rig().drone.maxSpeed, top = Math.max(lim * 1.25, ...samples.map((s) => s.hSpeed));
  const Y = (v) => h - 2 - (v / top) * (h - 14);
  x.beginPath(); x.moveTo(0, h);
  for (const s of samples) x.lineTo((s.t / dur) * w, Y(s.hSpeed));
  x.lineTo((samples[samples.length - 1].t / dur) * w, h); x.closePath();
  x.fillStyle = 'rgba(255,138,92,.16)'; x.fill();
  x.setLineDash([4, 5]); x.strokeStyle = 'rgba(255,255,255,.22)'; x.beginPath(); x.moveTo(0, Y(lim)); x.lineTo(w, Y(lim)); x.stroke();
}
function timeAt(e) {
  const b = $('.tl-inner').getBoundingClientRect();
  return clamp((e.clientX - b.left) / b.width, 0, 1) * tlDur();
}
function seek(t) { S.t = clamp(t, 0, shotDuration(shot() || { keys: [] })); if (!S.playAll) S.playing = false; renderChrome(); } // while a film plays, the timeline moves you within the shot and the film carries on
function selectKey(i) {
  const sh = shot();
  S.selKey = i; S.selThing = null; S.selWalk = null; S.selPad = false; S.playAll = false;
  if (i != null && sh.keys[i]) { S.t = sh.keys[i].t; S.playing = false; }
  renderInspector(); renderThings(); light(); renderChrome();
}

// ---------------------------------------------------------------- actions

function addKey() {
  let sh = shot();
  if (!sh) { sh = { id: uid(), scene: S.sceneId, name: `Shot ${S.project.shots.length + 1}`, lookAt: null, keys: [] }; S.project.shots.push(sh); S.shotId = sh.id; }
  const pose = S.mode === 'fly' ? S.flyPose : currentPose();
  const k = { t: r2(S.t), x: r2(pose.x), y: r2(pose.y), z: r2(pose.z), yaw: r2(pose.yaw), pitch: r2(pose.pitch), focal: r2(pose.focal) };
  byHand(sh);
  const near = sh.keys.findIndex((q) => Math.abs(q.t - k.t) < 0.05), last = sh.keys.length - 1;
  if (!sh.keys.length) k.t = 0;
  else if (near === last) {
    k.t = r2(shotDuration(sh) + 3);
    if (S.mode !== 'fly') { const d = dirFromYawPitch(pose.yaw, 0); k.x = r2(k.x + d.x * 5); k.z = r2(k.z + d.z * 5); }
  } else if (near >= 0) {
    if (S.mode !== 'fly') return toast('There is already a keyframe at this moment. Move the playhead first.');
    k.t = sh.keys[near].t; sh.keys.splice(near, 1);
  }
  sh.keys.push(k); sh.keys.sort((a, b) => a.t - b.t);
  S.selKey = sh.keys.indexOf(k); S.selThing = null; S.t = k.t;
  commit();
  toast(`Keyframe added at ${f1(k.t)}s`);
}
// "Put the drone here": the drone goes to where the Director is standing, looking the same way. It moves the chosen
// keyframe, or the one under the playhead; between keyframes it makes a new one.
function droneHere() {
  if (S.mode === 'fly' || S.playAll || S.board) return;
  if (S.view !== 'director') return toast("Go to the Director's view first: the drone is put where that view is.");
  const e = stage.eye(), set = rig().settings, g = groundAt(e.x, e.z), low = g + set.floor + 0.2, y = clamp(e.y, low, Math.max(low, set.ceiling));
  let sh = shot();
  if (!sh) { sh = { id: uid(), scene: S.sceneId, name: `Shot ${S.project.shots.length + 1}`, lookAt: null, keys: [] }; S.project.shots.push(sh); S.shotId = sh.id; }
  byHand(sh);
  let i = S.selKey ?? sh.keys.findIndex((q) => Math.abs(q.t - S.t) < 0.05);
  const spot = { x: r2(e.x), y: r2(y), z: r2(e.z), yaw: r2(e.yaw), pitch: r2(Math.max(-90, e.pitch)) };
  if (i >= 0 && sh.keys[i]) Object.assign(sh.keys[i], spot);
  else { const k = { t: sh.keys.length ? r2(S.t) : 0, focal: r2(sh.keys.length ? currentPose().focal : clamp(24, rig().drone.focalMin, rig().drone.focalMax)), ...spot }; sh.keys.push(k); sh.keys.sort((a, b) => a.t - b.t); i = sh.keys.indexOf(k); }
  S.selKey = i; S.selThing = null; S.selPad = false; S.t = sh.keys[i].t; commit();
  toast(`The drone is where you were looking from at ${f1(S.t)}s${y !== e.y ? ', brought inside your height limits' : ''}.${sh.keys.length < 2 ? ' Move the view and press ＋ Keyframe, then P, for the next place.' : ''}`);
}
function delKey() {
  const sh = shot();
  if (!sh || S.selKey == null || sh.keys.length < 2) return;
  byHand(sh);
  sh.keys.splice(S.selKey, 1);
  const off = sh.keys[0].t;
  if (off > 0) for (const k of sh.keys) k.t = r2(k.t - off);
  S.selKey = null; fixSelection(); commit();
}
// Drawing a route: every click on the ground is the next place to go. Esc, Done, or choosing something else ends it.
function drawRoute(on) {
  S.draw = on && S.selThing ? S.selThing : null;
  if (S.draw && S.view !== 'director') setView('director');
  if (S.draw) panel = ''; // on a phone, the whole picture to draw on
  document.body.dataset.draw = S.draw ? 'on' : 'off';
  $('#draw-bar').hidden = !S.draw; if (S.draw) $('#draw-say').textContent = `${TOUCH.matches ? 'Tap' : 'Click'} the ground where ${thing(S.draw).name} should go next`;
  renderInspector(); light();
}
function addWalk(spot) {
  const th = thing(S.selThing);
  if (!th) return;
  th.walk = th.walk || []; th.pace = th.pace || (th.kind === 'car' ? 8 : th.kind === 'bird' ? 8 : th.kind === 'bee' ? 0.8 : 1.4);
  const a = th.walk[th.walk.length - 1] || th, b = th.walk[th.walk.length - 2] || (th.walk.length ? th : { x: a.x - 1, z: a.z });
  const len = Math.hypot(a.x - b.x, a.z - b.z) || 1, step = th.kind === 'bee' ? 2 : th.kind === 'person' ? 8 : 16;
  const q = { x: r2(a.x + ((a.x - b.x) / len) * step), z: r2(a.z + ((a.z - b.z) / len) * step) };
  if (spot) { q.x = r2(spot.x); q.z = r2(spot.z); }
  if (KINDS[th.kind].air) q.y = a.y || 0;
  th.walk.push(q);
  S.selWalk = th.walk.length - 1; S.selKey = null;
  commit(); if (!spot) toast('Point added. Drag its arrows to place it.');
}
function delThing() {
  const id = S.selThing;
  if (!id) return;
  for (const s of S.project.shots) if (s.lookAt === id) { bake(s, thing(id)); s.lookAt = null; }
  for (const s of S.project.shots) { if (s.watch === id) delete s.watch; if (s.live && s.live.target === id) delete s.live; if (s.was && s.was.target === id) delete s.was; }
  S.project.things = S.project.things.filter((t) => t.id !== id);
  S.selThing = null; commit();
}
// A copy of the chosen person or prop, a step to the side. Looks that were picked by chance are written down, so the copy matches.
function dupThing() {
  const th = thing(S.selThing); if (!th) return;
  const c = JSON.parse(JSON.stringify(th)), base = th.name.replace(/ \d+$/, ''), names = new Set(S.project.things.map((t) => t.name));
  let n = 2; while (names.has(`${base} ${n}`)) n++;
  c.id = uid(); c.name = `${base} ${n}`;
  if (th.kind === 'person') { const L = lookOf(th); Object.assign(c, { figure: L.figure, hair: L.hair, hairColor: L.hairColor, skin: L.skin, outfit: L.outfit }); }
  const step = Math.max(1.5, dimsOf(th).r * 2 * (th.size || 1) + 1);
  c.x = r2(c.x + step); for (const q of c.walk || []) q.x = r2(q.x + step);
  S.project.things.push(c); S.selThing = c.id; S.selWalk = null; S.selKey = null; commit();
  toast(`${c.name} is on set, beside ${th.name}.`);
}
function setMode(m) {
  if (S.playAll && !S.video) leaveFilm(); // Plan (or Fly) while a film is on: back to work
  if (m === S.mode) return;
  if (S.rec) stopRecording();
  if (FLY.prac) endPractice(); if (S.draw) drawRoute(false);
  S.mode = m; S.playing = false; FLY.on = false; FLY.t = 0; FLY.count = 0; FLY.home = null; FLY.last = ''; $('#fly-warn').hidden = true;
  panel = '';
  if (m === 'fly') { viewBefore = S.view; S.flyPose = { ...currentPose(), speed: 0 }; FLY.home = { ...S.flyPose }; setView('drone'); }
  else setView(viewBefore); // back to the view it was, so the sticks and keys move the Director's view again
  fly.setActive(m === 'fly');
  renderChrome(); S.poseDirty = true;
}
function setView(v) { S.view = v; stage.setView(v); syncStage(); renderChrome(); }
function toggleRecord() {
  if (S.rec) return stopRecording();
  if (FLY.prac) endPractice();
  else if (FLY.count > 0) { FLY.count = 0; renderChrome(); return toast('Countdown stopped.'); }
  FLY.on = false; FLY.t = 0; S.poseDirty = true; // everyone goes back to their marks
  if (PAD.count) { FLY.count = 3; if (PAD.rumble) rumble('key', PAD.rumbleLevel); renderChrome(); return; }
  startTake();
}
function startTake() {
  FLY.count = 0; FLY.home = { ...S.flyPose };
  if (PAD.rumble) rumble('rec', PAD.rumbleLevel);
  S.rec = { t: 0, acc: 0, clock: S.t + clockOf(shot()), samples: /* the story carries on from the moment on screen */ [{ t: 0, ...S.flyPose }] };
  renderChrome(); toast('Recording your flight. Press Record again to stop.');
}
// Rehearse: the story runs while you fly, and nothing is recorded.
function rehearse() {
  if (S.rec || FLY.count > 0 || FLY.prac) return;
  FLY.on = !FLY.on;
  if (FLY.on && FLY.t === 0) FLY.home = { ...S.flyPose };
  S.poseDirty = true; renderChrome();
}
// Try again: the drone and the actors go back to where the take (or the rehearsal) began. An unfinished take is dropped.
function tryAgain() {
  if (FLY.prac) return practise(true);
  const take = !!S.rec; S.rec = null; FLY.count = 0; FLY.t = 0;
  if (FLY.home) S.flyPose = { ...FLY.home, speed: 0 };
  fly.halt(); S.poseDirty = true;
  if (take) return toggleRecord();
  renderChrome();
}
// Practise: fly the chosen shot by hand while a pale drone flies the plan, and see how close you came. The plan includes the
// run-up of a shot that starts on the move; only the shot itself is scored.
function practise(again = false) {
  if (FLY.prac && !again) return endPractice();
  const id = FLY.prac ? FLY.prac.id : S.shotId, sh = S.project.shots.find((q) => q.id === id);
  if (!sh || sh.keys.length < 2) return toast('Choose a shot with a path first: then you can practise flying it.');
  if (S.rec) return toast('Finish the recording first.');
  if (dlg.open) dlg.close();
  const F = wholeFlight(sh, S.project.things, rig().drone.maxAccel), a = F.samples[0];
  FLY.prac = { id, name: sh.name, plan: F.samples, pre: F.pre, dur: shotDuration(sh), at: 0, live: false, flown: [], acc: 0 };
  S.t = 0; FLY.on = false; FLY.t = -F.pre; FLY.count = 3;
  S.flyPose = { x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, focal: a.focal, speed: 0 }; FLY.home = { ...S.flyPose };
  fly.halt(); stage.setGuide(F.samples); if (S.view !== 'drone') setView('drone');
  if (PAD.rumble) rumble('key', PAD.rumbleLevel);
  guideNow(); S.poseDirty = true; renderChrome();
}
function endPractice() { FLY.prac = null; FLY.count = 0; FLY.t = 0; stage.setGuide(null); S.poseDirty = true; renderChrome(); }
let guideSaid = 0;
function guideNow() { // the pale drone is a second ahead, something to chase; the ring and the little map show where you should be right now
  const P = FLY.prac, me = S.flyPose, now = planAt(P.plan, P.at), w = wayTo(me, now), a = aspectOf(S.project);
  stage.moveGuide(planAt(P.plan, P.at + 1), me);
  const wide = (v) => (Math.abs(v) > 80 ? Math.sign(v) * 9 : Math.tan((v * Math.PI) / 180) * (me.focal / 18)), u = wide(w.turn), v = wide(w.tilt) * a, mark = $('#aim-mark');
  mark.style.left = clamp(50 + u * 50, 3, 97) + '%'; mark.style.top = clamp(50 - v * 50, 5, 95) + '%';
  mark.classList.toggle('good', Math.hypot(w.turn, w.tilt) < 4);
  const k = 42 / 8, d = Math.max(1, Math.hypot(w.right, w.ahead) / 8);
  $('#pr-dot').setAttribute('cx', 50 + (w.right * k) / d); $('#pr-dot').setAttribute('cy', 50 - (w.ahead * k) / d);
  $('#pr-up').setAttribute('cy', clamp(50 - w.up * 8, 8, 92));
  $('#practice').classList.toggle('good', w.far < 1.5); $('#practice').classList.toggle('live', P.live);
  const t = performance.now(); if (t - guideSaid > 250) { guideSaid = t; $('#pr-say').textContent = P.live ? sayWay(w) : 'Get ready: chase the pale drone'; }
}
function practiceTick(dt) {
  const P = FLY.prac; P.at += dt; P.acc += dt; FLY.t = P.at - P.pre; S.poseDirty = true;
  if (P.acc >= 0.1) { P.acc = 0; P.flown.push({ t: P.at, ...S.flyPose }); $('#clock').textContent = fmtT(Math.max(0, FLY.t)); }
  guideNow();
  if (P.at < P.pre + P.dur) return;
  const r = compareFlight(P.plan, P.flown, P.pre, P.pre + P.dur); P.live = false; FLY.done = P; endPractice();
  if (!r) return toast('That was too short to compare.');
  openDialog(`<h1>${r.word}</h1><p class="sub">${esc(P.name)}, flown by hand and compared with the plan.</p>
    <div class="score"><div><b>${f1(r.off)} m</b><span>from the plan, on average</span></div><div><b>${f1(r.worst.d)} m</b><span>at the furthest, ${f1(Math.max(0, r.worst.t))} s in</span></div><div><b>${Math.round(r.aim)}°</b><span>between your camera and the plan’s</span></div></div>
    ${r.tips.map((q) => `<p class="hint">${q}</p>`).join('')}
    <p class="hint">This is Swoopera’s simple drone in still air. A real one drifts, and its sticks feel different.</p>
    <div class="buttons"><button data-prac="keep" title="Adds what you flew as a shot of its own; the plan stays as it is">Keep my flight as a shot</button><span class="grow"></span><button data-close>Done</button><button class="primary" data-prac="again">↺ Fly it again</button></div>`);
}
$('dialog').addEventListener('click', (e) => {
  const b = e.target.closest('[data-prac]'), P = FLY.done; if (!b || !P) return;
  if (b.dataset.prac === 'again') { S.shotId = P.id; return practise(true); }
  dlg.close();
  const part = P.flown.filter((q) => q.t >= P.pre - 0.05); keepTake({ t: part.at(-1).t - part[0].t, clock: clockOf(S.project.shots.find((q) => q.id === P.id)), samples: part.map((q) => ({ ...q, t: q.t - part[0].t })) });
});
// Ten times a second: is the drone, right now, too near someone or about to be inside something?
const WARN_KINDS = new Set(['close', 'hit', 'trees', 'low', 'high']);
function lookOut(pad) {
  const q = S.flyPose, w = storyNow(), k = q.y - groundAt(q.x, q.z);
  const list = checkShot([{ t: 0, w, x: q.x, y: q.y, z: q.z, yaw: q.yaw, pitch: q.pitch, focal: q.focal, hSpeed: 0, vSpeed: 0, yawRate: 0, accel: 0, speed: 0 }], forScene(S.project, S.sceneId)).filter((i) => WARN_KINDS.has(i.kind) && !(i.kind === 'low' && k < 0.6 && !S.rec)); // sitting on the ground before a take is not a mistake
  const first = list.find((i) => i.kind === 'hit' || i.kind === 'trees') || list.find((i) => i.kind === 'close') || list[0], say = !first ? '' : first.kind === 'hit' ? first.message.replace(/^The path goes through (.*)\. Move a.*$/, 'Too near $1') : first.kind === 'trees' ? 'You are in the trees' : first.message.replace(/\. .*$|\.$/, '');
  const key = first ? first.kind + (first.kind === 'hit' ? say : '') : '';
  if (key && key !== FLY.last && pad && PAD.rumble && PAD.warn) rumble('warn', PAD.rumbleLevel);
  if (FLY.last !== key || (say && $('#fly-warn').textContent !== '⚠ ' + say)) { $('#fly-warn').textContent = say ? '⚠ ' + say : ''; $('#fly-warn').hidden = !say; }
  FLY.last = key;
}
function stopRecording() {
  const rec = S.rec;
  S.rec = null;
  if (PAD.rumble) rumble('rec', PAD.rumbleLevel);
  if (!rec || rec.t < 1.5) { renderChrome(); return toast('That take was too short to keep.'); }
  rec.samples.push({ t: rec.t, ...S.flyPose });
  keepTake(rec);
}
function keepTake(rec) {
  const n = S.project.shots.filter((s) => s.name.startsWith('Flown take')).length + 1;
  // The recording itself is kept beside the keyframes, so the shot can always be compared with what was really flown.
  // A real drone's flight log can come in the same way: as a `source` with samples [t, x, y, z, yaw, pitch, focal].
  const source = { kind: 'sim', rate: 10, samples: rec.samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal].map(r2)) };
  const sh = { id: uid(), scene: S.sceneId, name: `Flown take ${n}`, lookAt: null, keys: simplify(rec.samples), source };
  if (rec.clock > 0) sh.clock = r2(rec.clock);
  S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0;
  S.mode = 'plan'; fly.setActive(false); FLY.t = 0; FLY.on = false; $('#fly-warn').hidden = true;
  commit();
  toast(`Saved as "${sh.name}": ${f1(rec.t)}s, tidied into ${sh.keys.length} keyframes.`);
}
const sourceSamples = (sh) => sh.source.samples.map(([t, x, y, z, yaw, pitch, focal]) => ({ t, x, y, z, yaw, pitch, focal }));
// Cut the current shot in two at the playhead: how one long flight becomes several scenes.
function splitShot() {
  const sh = shot(), T = r2(S.t);
  if (!sh || sh.keys.length < 2) return;
  if (T < 0.5 || T > shotDuration(sh) - 0.5) return toast('Move the playhead to the moment you want to cut at, at least half a second from either end.');
  const [a, b] = splitAt(sh, T, poseAt(sh, T, S.project.things));
  for (const q of [a, b]) { delete q.live; delete q.was; }
  b.id = uid(); delete b.into; if (b.clock || S.project.things.some((t) => (t.walk || []).length)) b.clock = r2(clockOf(sh) + T);
  S.project.shots.splice(S.project.shots.indexOf(sh), 1, a, b);
  S.shotId = b.id; S.selKey = null; S.t = 0; S.playing = false; commit();
  toast(`Cut at ${fmtT(T)}. The drone flies straight through the cut; Undo joins them again.`);
}
// A real drone's flight log becomes a shot, with the log kept as its original.
async function importLog(file) {
  try {
    const log = parseFlightLog(await file.text()), H = rig().settings.home;
    if (log.home && scenery(placeOf(S.project, S.sceneId)).real && H.lat != null) { // on a real map the flight goes where it was really flown
      const K = metresPerDegree(H.lat), dx = (log.home.lon - H.lon) * K.lon, dz = (H.lat - log.home.lat) * K.lat;
      if (Math.hypot(dx, dz) < 1500) { const up = groundAt(log.samples[0].x + dx, log.samples[0].z + dz); for (const q of log.samples) { q.x = r2(q.x + dx); q.z = r2(q.z + dz); q.y = r2(q.y + up); } log.notes.unshift('it was put where it was flown on this map'); }
      else log.notes.unshift('it was flown somewhere else than this map, so it starts in the middle of the set');
    }
    const source = { kind: 'log', name: file.name, rate: 10, samples: log.samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal]) };
    const sh = { id: uid(), scene: S.sceneId, name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Imported flight', lookAt: null, keys: simplify(log.samples, smoothTolerance(5), 60), smooth: 5, source }; // real logs are jittery, so start smoother than a simulator take
    if (log.home && rig().settings.home.lat == null) rig().settings.home = { lat: r6(log.home.lat), lon: r6(log.home.lon) };
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0; commit();
    toast(`Imported ${f1(log.duration)}s of flight as ${sh.keys.length} knots.${log.notes.length ? ' Note: ' + log.notes.join('; ') + '.' : ''}`);
  } catch (err) { toast(err.message || "Swoopera couldn't read that flight log."); }
}
const r6 = (v) => Math.round(v * 1e6) / 1e6;
// A camera move worked out from a movie clip (clip.js, clipui.js) becomes a shot the same way, with the solved
// move kept as its original. People who were followed in the clip arrive with their walks.
function addClipShot(c) {
  const p = S.project, clock = clockOf(shot()), lift = groundAt(c.samples[0].x, c.samples[0].z); // the clip's ground is the set's ground where the shot starts
  const samples = c.samples.map((q) => ({ ...q, y: r2(q.y + lift) }));
  const source = { kind: 'clip', name: c.file, rate: 10, samples: samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal]) };
  const sh = { id: uid(), scene: S.sceneId, name: c.name, lookAt: null, keys: simplify(samples, smoothTolerance(3), 60), smooth: 3, source }; // a solved move is steadier than a GPS log, so it starts closer to faithful
  if (clock) sh.clock = clock;
  for (const who of c.people) {
    const th = newThing(who.kind, who.route.x, who.route.z, p.things.filter((t) => t.kind === who.kind).length + 1);
    if (who.name) th.name = who.name.slice(0, 40);
    if (who.route.walk.length) { th.walk = who.route.walk; th.pace = who.route.pace; }
    if (clock + who.route.delay > 0.05) th.delay = r2(clock + who.route.delay);
    p.things.push(th);
  }
  p.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.selThing = null; S.t = 0; S.board = false; S.playAll = false; commit();
  const dur = samples[samples.length - 1].t, who = c.people.length ? `, with ${c.people.map((q) => q.name).join(' and ')}` : '';
  keepClip(sh.id, c.clip, c.from, dur);
  toast(`Brought in ${f1(dur)}s of camera ${c.turn ? 'turn' : 'move'} as ${sh.keys.length} knots${who}. The faint line is the move as it was in the clip${c.clip ? '; the clip itself plays in the corner, in time with the shot' : ''}.`);
}
// The clip beside the shot made from it: a small player in the corner of the picture that keeps time with the
// shot, so the two can be compared by eye. The clip is not stored in the film, so this lasts until the page is closed.
const CLIPS = new Map(); // shot id → { url, from, len }
function keepClip(id, file, from, len) { if (file && len > 0) CLIPS.set(id, { url: URL.createObjectURL(file), from, len }); }
function syncClip() {
  const box = $('#clipside'), c = S.mode === 'plan' && !S.video && !S.playAll && !S.board ? CLIPS.get(S.shotId) : null, v = box.firstElementChild;
  if (!c) { if (!box.hidden) { box.hidden = true; v.pause(); } return; }
  if (box.hidden || box.dataset.url !== c.url) { box.hidden = false; box.dataset.url = c.url; v.src = c.url; }
  const dur = shotDuration(shot()) || c.len, want = c.from + clamp(S.t / dur, 0, 1) * c.len; // a shot made longer or shorter plays its clip slower or faster
  if (S.playing) {
    v.playbackRate = clamp(c.len / dur, 0.1, 8);
    if (v.paused) { v.currentTime = want; v.play().catch(() => {}); } else if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
  } else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.03 && !v.seeking) v.currentTime = want; }
}
$('#clipside').onclick = (e) => { if (!e.target.closest('button')) return; const c = CLIPS.get(S.shotId); if (c) { URL.revokeObjectURL(c.url); CLIPS.delete(S.shotId); } syncClip(); };
// Moving, turning or resizing a mapped room takes along whoever stands in it and the shots flown in it. What is carried is decided when the
// change begins and let go when it is finished (commit).
let CARGO = null;
function carry(room) { if (!CARGO || CARGO.id !== room.id) CARGO = pickUp(S.project, room); }
const roomsBut = (room) => S.project.things.filter((t) => t !== room && isPlace(t) && (t.scenes || []).join() === (room.scenes || []).join());
const edgesIn = (t) => edgesOf(stage.shapesOf(t), t.shape.vox);
function lookAtPlace(which = null) { // a place is far smaller than a landscape: start near enough to see into it
  const t = which || S.project.things.find(isPlace); if (!t) return;
  const across = Math.max(dimsOf(t).r * 2 * (t.size || 1), 3); stage.goTo({ p: [t.x + across * 0.5, across * 0.85, t.z + across * 0.75], t: [t.x, 0.6, t.z] });
}
// A place mapped from a video (spaceui.js). It is an ordinary 3D model with a finer map for the flight check in `shape.vox`.
const spaceImport = createSpaceImport({ dlg: $('#dlg'), openDialog: (html) => openDialog(html), toast: (m) => toast(m), esc, add: (o) => addSpace(o).catch(() => { toast('That place could not be added. The map is kept: choose "Place from a video" to try again.'); return null; }), save: (name, blob) => download(name, blob), busy: (on) => { S.mapping = on; },
  store: { get: () => modelStore('readonly', (s) => s.get('last-map')), set: (v) => modelStore('readwrite', (s) => (v ? s.put(v, 'last-map') : s.delete('last-map'))) } });
async function addSpace(o) {
  const id = uid(), d = await stage.addModel(id, o.glb.slice(0)), k = o.size, away = o.path.map((q) => [q[0], q[2]]), spot = clearSpot(o.vox, away) || clearSpot(o.vox, away, 0.25) || clearSpot(o.vox, away, 0) || { x: 0, z: 0 };
  asked.add(id); let kept = true; try { await modelStore('readwrite', (s) => s.put(o.glb, id)); } catch { kept = false; loose.set(id, o.glb); }
  if (o.fresh) {
    const p = emptyProject(); p.name = o.name; p.settings.location = 'plain'; p.settings.time = 13; pickDrone(p, 'indoor'); p.things.push({ ...newThing('person', r2(spot.x * k), r2(spot.z * k), 1), name: 'Hero' });
    loadProject(p, `A new film in ${o.name}. The one you had is under Open.`, true);
  }
  if (o.scene) { // a scene of its own, on plain ground, so the rest of the film can be somewhere else
    const p = S.project, sc = { ...newScene(p.scenes.length + 1, 13), name: o.name }; p.scenes.splice(p.scenes.indexOf(scene()) + 1, 0, sc);
    // whoever is on set all through the film stays where they are; the lead gets a double who stands in the room
    const lead = forScene(p, S.sceneId).things.find((t) => t.kind === 'person');
    for (const t of p.things) if (!t.scenes) t.scenes = p.scenes.filter((q) => q !== sc).map((q) => q.id);
    if (lead) { const { walk, grow, delay, repeat, smooth, face, y, ...who } = JSON.parse(JSON.stringify(lead)); p.things.push({ ...who, id: uid(), x: r2(spot.x * k), z: r2(spot.z * k), scenes: [sc.id] }); }
    if (placeOf(p, sc.id) !== 'plain') setPlace(p, sc.id, 'plain');
    S.sceneId = sc.id; S.shotId = null; S.t = 0; if (!forScene(p, sc.id).things.some(isPlace) && manyPlaces(p)) pickDrone(rig(), 'indoor');
  }
  const t = { id: uid(), kind: 'model', name: o.name, x: 0, z: 0, size: k, turn: 0, model: id, file: o.name + '.glb', dims: { h: d.h, r: d.r }, shape: { ...d.shape, vox: o.vox }, solid: true, look: o.look || 'dressed' };
  if (S.project.scenes.length > 1) t.scenes = [S.sceneId]; // a room belongs to the scene that is open, not to the whole story
  S.project.things.push(t); S.selKey = null; S.selThing = o.walk ? null : t.id;
  if (o.walk && o.walk.length > 3) {
    const t0 = o.walk[0][0], samples = o.walk.map((q) => ({ t: r2(q[0] - t0), x: r2(q[1] * k), y: r2(q[2] * k), z: r2(q[3] * k), yaw: r2(q[4]), pitch: r2(q[5]), focal: r2(q[6]) })), dur = samples[samples.length - 1].t;
    for (let i = 1; i < samples.length; i++) { while (samples[i].yaw - samples[i - 1].yaw > 180) samples[i].yaw -= 360; while (samples[i].yaw - samples[i - 1].yaw < -180) samples[i].yaw += 360; samples[i].focal = samples[0].focal; }
    const sh = { id: uid(), scene: S.sceneId, name: 'My walk', lookAt: null, keys: simplify(samples, smoothTolerance(4), 60), smooth: 4, source: { kind: 'walk', name: o.file ? o.file.name : o.name, rate: 10, samples: samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal]) } };
    S.project.shots.push(sh); S.shotId = sh.id; S.t = 0; if (o.file) keepClip(sh.id, o.file, o.from + t0, dur); // the video itself is not kept with a map from an earlier visit
  }
  if (S.project.scenes.length < 2 || t.scenes) { const o = roomsBut(t).filter((q) => stage.hasModel(q.model)); if (o.length) { carry(t); Object.assign(t, beside(o, edgesIn, t, edgesIn(t))); setDown(S.project, CARGO); } } // not on top of the rooms already there
  S.board = false; S.playAll = false; commit();
  lookAtPlace(t);
  toast(`${o.name} is on the set${o.walk ? `, with your own walk as a shot${o.file ? '. The video plays in the corner, in time with it' : ''}` : ''}. Select it under On set to change its look.${kept ? '' : ' It could not be stored, so save the film as a file.'}`);
  return t;
}
const clipImport = createClipImport({ dlg: $('#dlg'), openDialog: (html) => openDialog(html), toast: (m) => toast(m), esc, add: addClipShot });

// Imported 3D models are big, so the files are kept in this browser's own storage (IndexedDB), not inside the film.
const modelStore = async (mode, fn) => (await moveOld('skycrew', 'swoopera', 'models', (db) => db.createObjectStore('models')), new Promise((res, rej) => {
  const o = indexedDB.open('swoopera', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('models');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('models', mode), rq = fn(tx.objectStore('models')); tx.oncomplete = () => res(rq.result); tx.onerror = () => rej(tx.error); };
}));
const asked = new Set(), loose = new Map(); // `loose`: model files the browser refused to store, kept for this visit only
// Fetch any models the film uses that aren't on screen yet.
function ensureModels() {
  for (const th of S.project.things) {
    if (th.kind !== 'model' || asked.has(th.model) || stage.hasModel(th.model)) continue;
    asked.add(th.model);
    const id = th.model;
    modelStore('readonly', (s) => s.get(id)).then((buf) => buf && stage.addModel(id, buf)).then((d) => {
      if (!d) return;
      for (const q of S.project.things) if (q.model === id && !q.shape) q.shape = d.shape; // films from before outlines existed
      full();
    }).catch(() => {});
  }
}
async function importModel(file) {
  toast('Reading the model…');
  try {
    const buffer = await file.arrayBuffer(), again = S.relink && thing(S.relink), id = again ? again.model : uid();
    const d = await stage.addModel(id, buffer);
    asked.add(id);
    let kept = true;
    try { await modelStore('readwrite', (s) => s.put(buffer, id)); loose.delete(id); } catch { kept = false; loose.set(id, buffer); }
    if (again) { for (const q of S.project.things) if (q.model === id) { q.dims = { h: d.h, r: d.r }; q.shape = d.shape; q.file = file.name; } }
    else {
      const big = d.r > 25, n = S.project.things.filter((t) => t.kind === 'model').length + 1, a = S.project.things.length * 2.4, far = d.r + 6 + n * 2;
      const t = { id: uid(), kind: 'model', name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || `3D model ${n}`, x: big ? 0 : r2(Math.cos(a) * far), z: big ? 0 : r2(Math.sin(a) * far), size: 1, turn: 0, model: id, file: file.name, dims: { h: d.h, r: d.r }, shape: d.shape, solid: !big };
      S.project.things.push(t); S.selThing = t.id; S.selKey = null;
    }
    S.relink = null; commit();
    toast(`${file.name}: ${f1(d.r * 2)} m across, ${f1(d.h)} m tall, ${d.triangles.toLocaleString()} triangles.${d.r > 25 ? ' It is large, so I placed it as a backdrop the flight check ignores.' : ''}${kept ? '' : ' It could not be stored, so it will need choosing again next time.'}`);
  } catch { S.relink = null; toast("Swoopera couldn't read that model. It needs a .glb file (glTF binary) without Draco or Meshopt compression."); }
}

// A saved film carries its 3D models inside it (as text), so it opens complete on another computer.
// Every film on the shelf in one file, with each sound and 3D model once. `openFilm` puts them back.
async function backUp() {
  toast('Gathering your films…');
  const films = (await shelf.all().catch(() => [])).map((f) => ({ ...f, project: JSON.parse(f.json), json: undefined })), ids = new Map(), parts = [JSON.stringify({ format: 'swoopera-films', version: 1, films }).slice(0, -1), ', "models": {'], missing = [];
  if (!films.length) return toast('There are no films to back up yet.');
  for (const f of films) for (const id of [...modelIds(f.project), ...(f.project.settings.music ? [f.project.settings.music.id] : [])]) ids.set(id, f.name);
  let n = 0, bytes = 0;
  for (const [id, name] of ids) {
    let buf = loose.get(id); try { buf = buf || await modelStore('readonly', (s) => s.get(id)); } catch { /* treated as missing */ }
    if (!buf) { missing.push(name); continue; }
    parts.push(`${n++ ? ',' : ''}${JSON.stringify(id)}: {"data": "`, bytesToBase64(new Uint8Array(buf)), '"}'); bytes += buf.byteLength;
  }
  parts.push('}}');
  const d = new Date(), two = (v) => String(v).padStart(2, '0');
  download(`Swoopera films ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.swoopera.json`, parts);
  toast(`${films.length} film${films.length === 1 ? '' : 's'} saved to your Downloads folder in one file.${missing.length ? ` A sound or 3D model is missing from this computer, so it is not included for: ${[...new Set(missing)].join(', ')}.` : ''}`);
}
async function restore(all) {
  for (const [id, m] of Object.entries(all.models || {})) { const buf = base64ToBytes(m.data).buffer; try { await modelStore('readwrite', (s) => s.put(buf, id)); } catch { loose.set(id, buf); } }
  let added = 0, same = 0, bad = 0;
  for (const f of all.films) {
    if (!validProject(f.project)) { bad++; continue; }
    const json = JSON.stringify(f.project), had = await shelf.get(f.id).catch(() => null);
    if (had && had.json === json) { same++; continue; }
    const q = { ...f, json }; delete q.project;
    if (had || f.id === S.project.id) { q.id = uid() + uid(); q.name = `${f.name} (from backup)`; q.json = JSON.stringify({ ...f.project, id: q.id, name: q.name }); } // never over a film that is already here
    await shelf.put(q); added++;
  }
  await filmsDialog();
  toast(`${added} film${added === 1 ? '' : 's'} brought back.${same ? ` ${same} ${same === 1 ? 'was' : 'were'} already here, unchanged.` : ''}${bad ? ` ${bad} could not be read.` : ''}`);
}
// The 3D models and the music a film needs, from this browser's storage: [{ id, file, data }] and the names of what is no longer there.
async function packFiles(p) {
  const out = [], missing = [], song = p.settings.music;
  for (const id of [...modelIds(p), ...(song ? [song.id] : [])]) {
    const th = p.things.find((t) => t.model === id) || song;
    let buf = loose.get(id);
    try { buf = buf || await modelStore('readonly', (s) => s.get(id)); } catch { /* treated as missing */ }
    if (buf) out.push({ id, file: th.file || '', data: bytesToBase64(new Uint8Array(buf)), bytes: buf.byteLength }); else missing.push(th.file || th.name);
  }
  return { files: out, missing };
}
async function saveFilm() {
  const p = S.project, json = JSON.stringify(p, null, 1), parts = [json.slice(0, json.lastIndexOf('}')).trimEnd()], song = p.settings.music;
  const { files, missing } = await packFiles(p), n = files.length, bytes = files.reduce((q, f) => q + f.bytes, 0);
  files.forEach((f, i) => parts.push(`${i ? ',' : ',\n "models": {'}\n  ${JSON.stringify(f.id)}: {"file": ${JSON.stringify(f.file)}, "data": "`, f.data, '"}'));
  parts.push(n ? '\n }\n}' : '\n}');
  download((p.name.replace(/[^\w\- ]+/g, '').trim() || 'film') + '.swoopera.json', parts);
  KEPT.file = JSON.stringify(p); markFile(KEPT.file);
  toast(`Saved to your Downloads folder${n ? `, with ${[n - (song ? 1 : 0) > 0 ? `${n - (song ? 1 : 0)} 3D model${n - (song ? 1 : 0) > 1 ? 's' : ''}` : '', song ? 'the music' : ''].filter(Boolean).join(' and ')} inside (${f1(bytes / 1048576)} MB)` : ''}.${missing.length ? ` Not included, because the file isn't on this computer: ${missing.join(', ')}.` : ''}`);
}
async function openFilm(file) {
  try { await openData(JSON.parse(await file.text())); } catch { toast("That file isn't a Swoopera film (.swoopera.json)."); }
}
async function openData(p) {
  const packed = p.models || {};
  if ((p.format === 'swoopera-films' || p.format === 'skycrew-films') && Array.isArray(p.films)) return void await restore(p);
  delete p.models; // the files go to this browser's storage; the film itself stays small
  if (!validProject(p)) throw new Error('not a Swoopera film');
  let n = 0, bad = 0;
  for (const [id, m] of Object.entries(packed)) {
    try {
      const buffer = base64ToBytes(m.data).buffer;
      if (p.settings.music && p.settings.music.id === id) { try { await modelStore('readwrite', (s) => s.put(buffer, id)); } catch { loose.set(id, buffer); } continue; }
      if (!stage.hasModel(id)) await stage.addModel(id, buffer);
      asked.add(id); n++;
      try { await modelStore('readwrite', (s) => s.put(buffer, id)); } catch { loose.set(id, buffer); }
    } catch { bad++; }
  }
  const size = [p.shots.length, p.things.length]; upgrade(p); // mends what a damaged file would break; say so if anything had to go
  const gone = [[size[0] - p.shots.length, 'shot'], [size[1] - p.things.length, 'thing']].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}${n > 1 ? 's' : ''}${w === 'thing' ? ' on the set' : ''}`).join(' and ');
  // an older copy of a film that is on the shelf must not take its place
  const had = p.id && (p.id === S.project.id ? { json: history[hi] } : await shelf.get(p.id).catch(() => null));
  if (had && had.json !== JSON.stringify(tidyFilm(upgrade(JSON.parse(JSON.stringify(p)))))) { delete p.id; }
  loadProject(p, `Opened ${p.name}${n ? ` with ${n} 3D model${n > 1 ? 's' : ''}` : ''}.${bad ? ` ${bad} model${bad > 1 ? 's' : ''} inside it could not be read.` : ''}${gone ? ` The file was damaged: ${gone} could not be read and ${/^1 \w+( on the set)?$/.test(gone) ? 'was' : 'were'} left out.` : ''} The film you had open is under Open.`);
}

function download(name, data) { // text, a list of text pieces, or a Blob
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob(Array.isArray(data) ? data : [data], { type: 'application/octet-stream' }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), clamp(1600 + msg.length * 55, 3200, 14000)); // long enough to read
}

// ---------------------------------------------------------------- dialogs

const dlg = $('#dlg');
dlg.addEventListener('close', () => { PV = null; });
function openDialog(html, cls = '') { PV = null; dlg.className = cls; dlg.innerHTML = `<button class="close" data-close title="Close">✕</button>${html}`; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

// Every key in one place, because nothing else on screen says they exist.
function keysDialog() {
  const k = (keys, what) => `<span class="k">${keys.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</span><span>${what}</span>`;
  openDialog(`<h1>${TOUCH.matches ? 'Help' : 'Keys and controller'}</h1><p class="sub">${TOUCH.matches ? 'By touch, and with a keyboard or controller if you connect one.' : 'Everything here can also be done with the mouse.'} <button data-tour-start>Show me round the screen</button></p>
    ${TOUCH.matches ? `<h2>By touch</h2><div class="keys">
      ${k('Drag', 'Look round the set')}${k('Pinch', 'Come closer, or back off')}${k('Two\u00a0fingers', 'Move across the set')}${k('Tap', 'Choose a person, a prop or a keyframe. Tap the sky to let go')}
      ${k('Small\u00a0picture', 'Tap it to swap it with the big one')}${k('1–4', 'Saved viewpoints: tap to go there, hold to save again')}${k('In\u00a0a\u00a0film', 'Tap to pause, and the controls appear')}${k('Flying', 'Two sticks, and buttons for up, down and zoom')}</div>` : ''}
    <h2>Planning</h2><div class="keys">
      ${k('Space', 'Play or pause the shot')}${k('← →', 'Step through the shot (Shift: a second at a time)')}${k('Home', 'Back to the start of the shot')}
      ${k('K', 'Add a keyframe here')}${k('Delete', 'Remove the chosen keyframe or thing')}${k('Ctrl ← → ↑ ↓', 'Nudge whatever is chosen half a metre (with Shift: up and down)')}${k('Ctrl+D', 'Duplicate the chosen person or thing')}${k('In a room', 'With ✎ Change shapes open, these three act on the chosen wall or box')}${k('Esc', 'Let go of whatever is chosen')}${k('V', 'Swap the big picture: Director / drone camera')}
      ${k('W A S D', "Move the Director's view across the set")}${k('Q E', 'Turn it')}${k('R C', 'Up and down')}${k('Shift', 'Hold to move faster')}
      ${k('N', "Keep the Director's view near the hero")}${k('G', "Bring the Director's view to whatever is chosen (or double-click it)")}${k('1 2 3 4', 'Go to a saved viewpoint (with Shift: save this view there)')}${k('P', "Put the drone where the Director's view is")}${k('M', 'Mark this moment (keyframes snap to marks)')}${k('B', 'Open or close the Film board')}${k('F', 'Fly the drone yourself')}
      ${k('Ctrl+Z', 'Undo')}${k('Ctrl+Y', 'Redo')}</div>
    <h2>While a film plays</h2><div class="keys">
      ${k('Space', 'Play or pause')}${k('← →', 'Back or on 5 seconds (Shift: 1 second)')}${k('PageUp PageDown', 'Scene before, scene after')}
      ${k('F', 'Full screen')}${k('D', "The small Director's view (drag it to look round, scroll to move in)")}${k('V', "Swap: the Director's view big, the film small")}${k('W A S D', "Move the Director's view while it is the big one")}${k('N', 'Keep it near the hero')}${k('M', 'Mark this moment')}${k('Esc', 'Back to editing')}</div>
    <h2>Flying</h2><div class="keys">
      ${k('W A S D', 'Fly forward, back and sideways')}${k('Q E', 'Turn')}${k('Space Shift', 'Up and down')}${k('↑ ↓', 'Tilt the camera')}${k('Z X', 'Zoom')}
      ${k('K', 'Drop a keyframe')}${k('R', 'Start or stop recording the flight')}${k('G', 'Practise the planned shot: chase the pale drone and see how close you came')}${k('T', 'Rehearse: the actors move while you fly, and nothing is recorded')}${k('Backspace', 'Try again from where the take or rehearsal began')}${k('H', 'Show or hide the controller picture')}</div>
    <h2>Game controller</h2><div class="keys">
      ${k('Left stick', "Move (the drone when flying, the Director's view when planning)")}${k('Right stick', 'Look round')}${k('R1 L1', 'Up and down')}${k('R2 L2', 'Zoom in and out, or come closer and back off')}${k('△', 'Record, when flying')}${k('✕', 'Keyframe')}${k('□', 'Rehearse with the actors')}${k('○', 'Try again')}${k('D-pad ↑', 'Practise the planned shot')}</div>
    <p class="hint">Press any button on the controller once to wake it: browsers hide a controller until then. <button data-pad-settings>Controller settings</button></p>`);
}
$('#keys').onclick = keysDialog;
dlg.addEventListener('click', (e) => { if (e.target.closest('[data-tour-start]')) { dlg.close(); tour(0); } });
// What to do before pressing record on the phone. Read before there is a video, so it is not part of the import screens.
function filmGuide() {
  openDialog(`<h1>How to film a place</h1><p class="sub">Ten minutes of care here saves a lot of mending afterwards.</p>
    <h2 class="sub2">Before you film</h2>
    <ul class="poor"><li><b>One room, one video</b>, half a minute to a minute and a half each. Swoopera joins the rooms afterwards, so film the doorways well.</li>
    <li><b>Mark a real distance.</b> Put two crosses of bright tape on the floor, 2 m apart or more, out in the open. A video has no metres in it: this is what gives the room its true size. Write the distance down.</li>
    <li><b>Turn the lights on</b> and open the curtains. Ask people and pets to wait outside.</li>
    <li><b>iPhone:</b> choose Settings, Camera, Formats, <b>Most Compatible</b> first.</li></ul>
    <h2 class="sub2">While you film</h2>
    <ul class="poor"><li><b>Walk slowly round the room in one take</b>, at chest or eye height. Do not zoom.</li>
    <li><b>Step sideways, do not only turn.</b> Depth comes from seeing the same thing from two places. Turning on the spot shows none.</li>
    <li><b>Tilt down to the floor and into the corners</b>, and film both tape marks from two sides.</li>
    <li><b>End where you began</b>, so Swoopera can check itself.</li></ul>
    <p class="hint">Mirrors, windows and bare white walls confuse it. What the camera never sees stays open. Film at home or where you have permission, and tell the people who live there.</p>
    <div class="buttons"><span class="grow"></span><button data-close>Close</button><button class="primary" data-new-place>Choose a video…</button></div>`);
}
function presetDialog(pid = 'orbit', P = null) {
  const preset = PRESETS.find((p) => p.id === pid), things = S.project.things.filter((t) => inScene(t, S.sceneId));
  const firstPerson = things.find((t) => t.kind === 'person') || things[0];
  const target = things.some((t) => t.id === dlg.dataset.target) ? dlg.dataset.target : firstPerson ? firstPerson.id : '';
  const room = roomOf(things, thing(target), clockOf(shot())), fit = !P && room ? fitMove(S.project, S.sceneId, pid, target, clockOf(shot())) : null, vals = P || (fit ? fit.P : defaults(preset)), params = paramsFor(preset, room);
  const noZoom = preset.needsZoom && rig().drone.focalMin === rig().drone.focalMax;
  openDialog(`<h1>New shot</h1><p class="sub">Pick a camera move. You can reshape every part of it afterwards.</p>
    <div class="gallery">${PRESETS.map((p) => `<button class="tile ${p.id === pid ? 'on' : ''}" data-preset="${p.id}"><span class="glyph">${p.icon}</span><b>${p.name}</b></button>`).join('')}</div>
    <p class="blurb">${preset.blurb}</p>
    <div class="preview"><figure><canvas id="pv" width="480" height="${Math.round(480 / Math.max(1, aspectOf(S.project)))}" style="aspect-ratio:${aspectOf(S.project)}"></canvas><figcaption>What the drone will see</figcaption></figure><figure><div id="pv-map"></div><figcaption>From above</figcaption></figure></div><p id="pv-say"></p>
    <div class="form" id="preset-form">
      ${row('Around', `<select id="p-target">${things.map((t) => `<option value="${t.id}" ${t.id === target ? 'selected' : ''}>${esc(t.name)}</option>`).join('') || '<option value="">The middle of the set</option>'}</select>`)}
      ${params.map((p) => row(p.label, `<input type="range" data-p="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${vals[p.key]}"><output>${p.compass ? compassName(vals[p.key]) : vals[p.key] + ' ' + p.unit}</output>`)).join('')}
    </div>
    ${room ? `<p class="hint">${esc(thing(target).name)} is in ${esc(room.name)}, so the move is sized to fit the room.${fit && !fit.clean ? ' There is not enough space for all of it: try another spot for them, or a shorter move.' : ''}</p>` : ''}
    ${room && rig().drone.profile !== 'indoor' ? `<p class="warn">Your drone is set up for outdoors: it keeps ${f1(rig().settings.safeDistance)} m from people, which few rooms have space for. <button class="mini" data-indoors="${pid}">Set up for indoors</button></p>` : ''}
    ${noZoom ? '<p class="warn">Your drone has a fixed lens, so this move will not zoom. Pick a zoom drone in the Drone panel first.</p>' : ''}
    <div class="buttons"><button data-blank>Start from scratch instead</button><button data-log title="A flight log from a real drone, or a track: CSV, TXT, SRT, GPX, KML or JSON">Import a flight log…</button><button data-clip-file title="Work out how the camera moved in a video, and bring that move in as a shot">Import a movie clip…</button><span class="grow"></span><button class="primary" data-create="${pid}">Create shot</button></div>`, 'roomy');
  previewMove();
}
// The move in the New shot dialog, playing round and round at ten pictures a second while the dialog is open.
let PV = null;
function previewMove() {
  const tile = $('.tile.on', dlg), cv = $('#pv'); if (!tile || !cv) return;
  const P = {}; for (const el of dlg.querySelectorAll('[data-p]')) P[el.dataset.p] = Number(el.value);
  const clock = clockOf(shot()), made = buildMove(atPlace(S.project, S.sceneId), { id: tile.dataset.preset, P, target: $('#p-target').value || null }, clock);
  if (!made) return;
  const sh = { ...made, clock, scene: S.sceneId, name: '' }, samples = sampleShot(sh, S.project.things), bad = checkShot(samples, forScene(S.project, S.sceneId));
  $('#pv-map').innerHTML = planSVG(S.project, sh, samples, 200);
  $('#pv-say').textContent = bad.length ? `⚠ ${bad[0].message}` : '✓ This move looks flyable for this drone.'; $('#pv-say').className = bad.length ? 'no' : 'yes';
  PV = { sh, cv, dur: shotDuration(sh), t: PV ? Math.min(PV.t, shotDuration(sh)) : 0, wait: 0 };
}
function previewTick(dt) {
  PV.t += dt; PV.wait -= dt;
  if (PV.t > PV.dur + 0.8) PV.t = 0;
  if (PV.wait > 0) return;
  PV.wait = 0.1; const t = Math.min(PV.t, PV.dur);
  stage.snapshot(PV.cv, poseAt(PV.sh, t, S.project.things), aspectOf(S.project), t + PV.sh.clock);
}
dlg.addEventListener('input', (e) => {
  const key = e.target.dataset.p;
  if (!key) return;
  const tile = $('.tile.on', dlg), who = thing($('#p-target').value), p = paramsFor(PRESETS.find((q) => q.id === tile.dataset.preset), roomOf(S.project.things.filter((t) => inScene(t, S.sceneId)), who, clockOf(shot()))).find((q) => q.key === key);
  e.target.nextElementSibling.textContent = p.compass ? compassName(+e.target.value) : `${e.target.value} ${p.unit}`;
  previewMove();
});
dlg.addEventListener('change', (e) => {
  if (e.target.id === 'p-target') { dlg.dataset.target = e.target.value; if (S.project.things.some(isPlace)) presetDialog($('.tile.on', dlg).dataset.preset); else previewMove(); } // another person may be in another room
  if (e.target.dataset.home) {
    const v = e.target.value.trim() === '' ? null : Number(e.target.value);
    const top = e.target.dataset.home === 'lat' ? 90 : 180;
    rig().settings.home[e.target.dataset.home] = Number.isFinite(v) ? clamp(v, -top, top) : null;
    commit(); exportDialog();
  }
});
dlg.addEventListener('click', (e) => {
  const tile = e.target.closest('[data-preset]'), create = e.target.closest('[data-create]'), run = e.target.closest('[data-run]');
  if (tile) return presetDialog(tile.dataset.preset);
  const indoors = e.target.closest('[data-indoors]'); if (indoors) { pickDrone(rig(), 'indoor'); commit(); return presetDialog(indoors.dataset.indoors); }
  if (e.target.closest('[data-copy]')) { const box = $('#speed-line'); box.select(); (navigator.clipboard ? navigator.clipboard.writeText(box.value) : Promise.reject()).then(() => toast('Copied.'), () => toast('Select the line and press Ctrl+C.')); return; }
  if (e.target.closest('[data-tovideo]')) return videoDialog();
  if (e.target.closest('button[data-video]')) { const a = [$('#v-scope').value, Number($('#v-size').value), $('#v-type').value]; dlg.close(); startVideo(...a); return; }
  if (e.target.closest('[data-sheet]')) return void makeSheet();
  if (e.target.closest('[data-print]')) return void $('#sheet').contentWindow.print();
  if (e.target.closest('[data-sheet-file]')) return download((S.project.name.replace(/[^\w\- ]+/g, '').trim() || 'film') + ' - shot sheet.html', $('#sheet').srcdoc);
  if (e.target.closest('[data-log]')) { dlg.close(); $('#logfile').click(); return; }
  if (e.target.closest('[data-clip-file]')) { $('#clipfile').click(); return; }
  if (e.target.closest('[data-blank]')) {
    const sh = { id: uid(), scene: S.sceneId, name: `Shot ${S.project.shots.length + 1}`, lookAt: null, keys: [] };
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0; S.board = false;
    dlg.close(); if (S.view === 'director' && S.mode !== 'fly') droneHere(); else addKey(); return;
  }
  if (create) {
    const preset = PRESETS.find((p) => p.id === create.dataset.create), P = {};
    for (const el of dlg.querySelectorAll('[data-p]')) P[el.dataset.p] = Number(el.value);
    const sh = makeShot(preset, $('#p-target').value, P);
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.selThing = null; S.t = 0; S.board = false; S.playAll = false;
    dlg.close(); commit(); S.playing = true; panel = ''; renderChrome();
    return;
  }
  if (run) {
    const a = ADAPTERS.find((q) => q.id === run.dataset.run), sh = shot();
    if (a.scope === 'shot' && (!sh || sh.keys.length < 2)) return toast('Pick a shot with at least two keyframes first.');
    const out = a.run(S.project, sh), but = a.warn ? a.warn(S.project, sh) : '';
    download(out.filename, out.text); toast(`Saved ${out.filename} to your Downloads folder.${but ? ' ' + but : ''}`);
  }
});
function exportDialog() {
  const p = S.project, sh = shot(), home = rig().settings.home;
  const total = p.shots.reduce((n, s) => n + toFix(s.id), 0);
  openDialog(`<h1>Export</h1><p class="sub">A video to watch and share, or files for flying it.</p>
    <h2>To watch</h2><div class="adapter"><div><b>Video of the film</b><p>A video file (MP4 where your browser can make one), with the fades and titles. For sharing, or for your editing program.</p><small>The whole film, or this shot only</small></div><button class="primary" data-tovideo>Save as video…</button></div>
    <h2>To fly</h2>
    ${total ? `<p class="warn">The flight check still lists ${total} thing${total > 1 ? 's' : ''} to fix. Exported files will include those problems.</p>` : ''}
    ${p.shots.some((s) => deepOf(s.id).trip.indoors) ? '<p class="warn"><b>Some shots are indoors.</b> Satellite positioning does not work under a roof, so do not fly these files there. Fly by hand, slowly, with someone watching the drone: the shot sheet below is made for that.</p>' : ''}
    <div class="adapters">${ADAPTERS.map((a) => `<div class="adapter"><div><b>${a.name}</b>${a.experimental ? '<span class="tag">experimental</span>' : ''}
      <p>${a.blurb}</p><small>${a.scope === 'film' ? `All ${p.shots.length} shots in one file` : `This shot only: ${sh ? esc(sh.name) : 'none selected'}`}</small>${a.warn && sh ? `<p class="warn">${esc(a.warn(p, sh))}</p>` : ''}</div>
      <button class="primary" data-run="${a.id}" ${canRun(a, p, sh) ? '' : 'disabled title="Needs the take-off point below"'}>Download</button>${canRun(a, p, sh) ? '' : '<small class="need">Fill in the take-off point below first</small>'}</div>`).join('')}</div>
    <div class="adapter"><div><b>Shot sheet to print</b><p>For flying by hand: pictures, a plan from above, and where the drone is every few seconds, shot by shot.</p><small>All ${p.shots.length} shots</small></div><button class="primary" data-sheet>Make it</button></div>
    <div class="form"><h2>Where your set is</h2>${manyPlaces(p) ? `<p class="hint">Your film is in several places. This is for <b>${esc(scenery(placeOf(p, S.sceneId)).L.name)}</b>, where the open scene is.</p>` : ''}
      <p class="hint">The middle of your set on the map. The drone takes off from the H on the set, ${f1(Math.hypot(padAt.x, padAt.z))} m from there (drag it in the picture; more under Drone). Only needed for MAVLink files. Find it by right-clicking the spot in a maps app.</p>
      ${row('Latitude', `<input type="number" step="any" data-home="lat" value="${home.lat ?? ''}" placeholder="for example 40.4168">`)}
      ${row('Longitude', `<input type="number" step="any" data-home="lon" value="${home.lon ?? ''}" placeholder="for example -3.7038">`)}</div>
    <p class="warn">Swoopera has not been flown on a real drone yet. Try every file in a simulator first, keep the drone in sight, and follow your local flying rules. North in Swoopera is true north on the map.</p>`);
}

// How fast this computer draws the picture. The stage times real draws, so the answer does not depend on the
// screen's refresh rate or on whether the window is being throttled.
function speedDialog() {
  toast('Measuring…');
  setTimeout(() => {
    const m = stage.measure();
    if (!m) return toast('Nothing to measure yet.');
    const fine = m.both <= 16, okMove = m.moving <= 16;
    const line = `Swoopera speed: ${m.location}, ${m.both} ms both views (director ${m.director}, drone ${m.drone}, moving ${m.moving}), ${m.width}×${m.height} px at ×${m.pixelRatio}, ${Math.round(m.triangles / 1000)}k triangles, wind ${WIND.on ? 'on' : 'off'}, ${m.gpu}`;
    openDialog(`<h1>Drawing speed</h1><p class="sub">${esc(m.location)}, as it is on screen now (${m.width} × ${m.height} pixels).</p>
      <div class="speed ${fine ? 'good' : 'slow'}"><b>${m.both} ms</b><span>to draw both views once. ${fine ? `Comfortable: under the 16 ms a screen allows at 60 pictures a second.` : `Over the 16 ms a screen allows at 60 pictures a second, so movement will look less smooth (about ${Math.round(1000 / m.both)} pictures a second).`}</span></div>
      <div class="form">
        ${row("Director's view alone", `<em class="wide">${m.director} ms</em>`)}
        ${row('Drone camera alone', `<em class="wide">${m.drone} ms</em>`)}
        ${row('While things move', `<em class="wide">${m.moving} ms, shadows redrawn too${okMove ? '' : ' (over 16 ms)'}</em>`)}
        ${row('Scene', `<em class="wide">${Math.round(m.triangles / 1000).toLocaleString()} thousand triangles</em>`)}
        ${row('Graphics', `<em class="wide">${esc(m.gpu)}</em>`)}
      </div>
      <p class="hint">Each number is the middle one of 24 timed draws. A smaller window draws faster. Swoopera only draws when something changes, so this matters while you play, fly or drag.</p>
      <textarea id="speed-line" readonly rows="3">${esc(line)}</textarea>
      <div class="buttons"><span class="grow"></span><button data-copy>Copy this line</button><button class="primary" data-close>Done</button></div>`);
  }, 60);
}

// ---------------------------------------------------------------- preview video
// The film is played once through the drone camera while the browser records the picture into a video file.
// It records in real time, so a one-minute film takes one minute.
const VIDEO_TYPES = [['steady', 'mp4', 'MP4, drawn picture by picture (smoothest)'], ['video/mp4;codecs=avc1.640028', 'mp4', 'MP4, recorded as it plays'], ['video/mp4', 'mp4', 'MP4, recorded as it plays'], ['video/webm;codecs=vp9', 'webm', 'WebM, recorded as it plays'], ['video/webm', 'webm', 'WebM, recorded as it plays']];
const canRecord = (type) => window.MediaRecorder && MediaRecorder.isTypeSupported(type);
const videoTypes = (steady) => VIDEO_TYPES.filter((v, i, all) => (v[0] === 'steady' ? steady : canRecord(v[0]) && all.findIndex((q) => q[1] === v[1] && q[0] !== 'steady' && canRecord(q[0])) === i));
const FPS = 30, avc = (size) => ({ codec: 'avc1.640028', width: size.w, height: size.h, bitrate: size.w * size.h > 1e6 ? 16e6 : 9e6, framerate: FPS, avc: { format: 'avc' } });
const canSteady = async (size) => { try { return !!window.VideoEncoder && (await VideoEncoder.isConfigSupported(avc(size))).supported === true; } catch { return false; } };
const videoSize = (long, a) => { const even = (v) => Math.max(2, Math.round(v / 2) * 2); return a >= 1 ? { w: long, h: even(long / a) } : { w: even(long * a), h: long }; };
async function videoDialog() {
  const p = S.project, sh = shot(), a = aspectOf(p), total = filmDuration(p);
  if (!p.shots.some((s) => s.keys.length > 1)) return toast('Make a shot first: there is nothing to film yet.');
  const types = videoTypes(await canSteady(videoSize(1280, a)));
  const size = (long) => { const z = videoSize(long, a); return `<option value="${long}">${z.w} × ${z.h}${long === 1280 ? ' (HD, smaller file)' : ' (Full HD)'}</option>`; };
  openDialog(`<h1>Save as video</h1><p class="sub">The film as the drone camera sees it, as a file you can share or drop into an edit.</p>
    ${types.length ? `<div class="form">
      ${row('Film', `<select id="v-scope"><option value="film">The whole film: ${p.shots.length} shot${p.shots.length > 1 ? 's' : ''}, ${fmtT(total)}</option>${p.scenes.length > 1 && sceneShots(p, S.sceneId).some((s) => s.keys.length > 1) ? `<option value="scene">This scene only: ${esc(scene().name)}, ${fmtT(sceneDuration(p, S.sceneId))}</option>` : ''}${sh && sh.keys.length > 1 ? `<option value="shot">This shot only: ${esc(sh.name)}, ${fmtT(shotDuration(sh))}</option>` : ''}</select>`)}
      ${row('Picture', `<select id="v-size">${size(1280)}${size(1920)}</select>`)}
      ${row('File type', `<select id="v-type">${types.map((t) => `<option value="${t[0]}">${t[2]}</option>`).join('')}</select>`)}</div>
      <p class="hint" id="v-how">${videoHow(types[0][0])}</p>
      <p class="hint">The video shows the picture without the frame lines or numbers; the whole film, or a scene, keeps its fades, dissolves and title cards${WIND.on ? '' : ', and the trees stand still unless Wind is on'}.</p>
      <div class="buttons"><span class="grow"></span><button class="primary" data-video>● Save the video</button></div>`
    : '<p class="warn">This browser cannot record video. A current Chrome, Edge or Firefox can.</p>'}`);
}
const videoHow = (type) => (type === 'steady' ? `Swoopera draws the film one picture at a time (${FPS} for every second), so a slow moment on this computer never shows. It may take less or more time than the film lasts. Keep this window open until it finishes.`
  : 'Swoopera plays the film once and records it as it plays, so this takes as long as the film, and a stutter on this computer ends up in the video. Keep this window in front until it finishes; recording pauses if you switch away.');
dlg.addEventListener('change', (e) => { if (e.target.id === 'v-type') $('#v-how').textContent = videoHow(e.target.value); });
function startVideo(scope, long, type) {
  const p = S.project, size = videoSize(long, aspectOf(p)), kind = VIDEO_TYPES.find((v) => v[0] === type);
  if (S.mode === 'fly') setMode('plan');
  const list = scope === 'film' ? p.shots : scope === 'scene' ? sceneShots(p, S.sceneId) : [shot()], first = list[0];
  S.shotId = first.id; S.selKey = null; S.selThing = null; S.selWalk = null; S.t = 0; S.playing = false; S.playAll = scope === 'shot' ? false : scope; S.board = false; fixSelection();
  const total = list.reduce((n, q) => n + shotDuration(q), 0);
  const v = S.video = { chunks: [], total, done: 0, size, ext: kind[1], cancelled: false, view: S.view, film: scope !== 'shot', scope, ghostFor: null, shown: '' };
  // The video is recorded from a picture put together here, not straight from the stage: the drone's picture, and
  // over it what a film shows while it plays (the last shot melting away in a dissolve, dips to black or white, titles).
  const sheet = () => { const c = document.createElement('canvas'); c.width = size.w; c.height = size.h; return c; };
  v.out = sheet(); v.base = sheet(); v.ghost = sheet();
  v.out.getContext('2d').fillRect(0, 0, size.w, size.h);
  setView('drone'); stage.setCapture(size); full();
  document.body.dataset.video = 'on';
  $('#video-bar').hidden = false;
  if (type === 'steady') { v.steady = true; return void steadyVideo(v, list.filter((q) => q.keys.length > 1), first); }
  try {
    const film = v.out.captureStream(30), sound = scope !== 'shot' && tuneTrack(), full_ = sound && (type.includes('codecs=') ? [',mp4a.40.2', ',opus'].map((c) => type + c) : [type]).find((c) => MediaRecorder.isTypeSupported(c));
    if (full_) film.addTrack(sound); else if (sound) toast('This browser cannot put sound in that kind of file, so the video will be silent.');
    v.rec = new MediaRecorder(film, { mimeType: full_ || type, videoBitsPerSecond: long > 1280 ? 16e6 : 9e6 });
  } catch { endVideo(); return toast('This browser could not start recording that kind of video. Try the other file type.'); }
  v.rec.ondataavailable = (e) => { if (e.data.size) v.chunks.push(e.data); };
  v.rec.onstop = () => {
    const blob = new Blob(v.chunks, { type: type.split(';')[0] }), ok = !v.cancelled && blob.size > 0;
    endVideo();
    if (ok) handVideo(v, blob, first);
    else toast(v.cancelled ? 'Recording cancelled. Nothing was saved.' : 'The recording came out empty. Try the other file type.');
  };
  // let the first picture reach the screen before the recorder starts, so the video does not open on black
  requestAnimationFrame(() => requestAnimationFrame(() => { if (S.video !== v) return; v.rec.start(1000); S.playing = true; S.poseDirty = true; }));
}
function handVideo(v, blob, first, note = '') {
  const plain = (n) => n.replace(/[^\w\- ]+/g, '').trim();
  download(`${plain(S.project.name) || 'film'}${v.scope === 'film' ? '' : ' - ' + plain(v.scope === 'scene' ? sceneOf(S.project, first).name : first.name)}.${v.ext}`, blob);
  toast(`Video saved to your Downloads folder: ${fmtT(v.total)}, ${f1(blob.size / 1048576)} MB.${note}`);
}
// The steady way: nothing is played. Every picture of the film is drawn for its own moment, given to the browser's video
// compressor, and written into an MP4 file here (mp4.js). A slow computer takes longer; the video is the same.
async function steadyVideo(v, shots, first) {
  const p = S.project, chunks = [], config = avc(v.size), starts = []; let T = 0, about = null, broken = null, coder = null;
  for (const s of shots) { starts.push(T); T += shotDuration(s); }
  const count = Math.max(1, Math.round(T * FPS)), rest = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  try {
    coder = new VideoEncoder({ error: (e) => { broken = e; }, output: (c, m) => {
      const data = new Uint8Array(c.byteLength); c.copyTo(data);
      if (m && m.decoderConfig && m.decoderConfig.description) about = m.decoderConfig.description;
      chunks.push({ data, key: c.type === 'key', at: Math.round((c.timestamp * FPS) / 1e6) });
    } });
    coder.configure(config);
    S.playing = false; let on = -1, talked = 0;
    for (let i = 0; i < count && !v.cancelled && !broken; i++) {
      const now = i / FPS; let n = shots.length - 1; while (n && starts[n] > now + 1e-6) n--;
      if (n !== on) { on = n; S.shotId = shots[n].id; S.sceneId = shots[n].scene; S.selKey = null; syncStage(); if (!i) { drawAt(0); stage.render(); stage.invalidate(); stage.render(); stage.invalidate(); } } // the sky needs a draw or two to get ready
      drawAt(Math.min(shotDuration(shots[n]), now - starts[n]));
      stage.setTick(WIND.on ? now : null);
      videoFrame(v, stage.render());
      const f = new VideoFrame(v.out, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      coder.encode(f, { keyFrame: i % (FPS * 2) === 0 }); f.close();
      if (performance.now() - talked > 120) { talked = performance.now(); $('#video-text').textContent = `Drawing the video  ${fmtT(now)} of ${fmtT(v.total)}`; $('#video-fill').style.width = (i / count) * 100 + '%'; await new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); }); } else await rest();
      while (coder.state === 'configured' && coder.encodeQueueSize > 6 && !broken && !v.cancelled) await new Promise((r) => setTimeout(r, 4));
    }
    if (broken) throw broken;
    if (!v.cancelled) {
      $('#video-text').textContent = 'Putting the file together…';
      await coder.flush(); if (broken) throw broken;
      const sound = v.film && p.settings.music ? await steadySound(p.settings.music, count / FPS, shotStart(p, first)).catch(() => 'none') : null;
      if (v.cancelled) throw null;
      const blob = new Blob(writeMp4({ width: v.size.w, height: v.size.h, fps: FPS, description: about, chunks }, sound === 'none' ? null : sound), { type: 'video/mp4' });
      finish(); handVideo(v, blob, first, sound === 'none' ? ' This browser could not add the music, so it is silent.' : '');
    } else throw null;
  } catch (e) {
    finish();
    toast(v.cancelled ? 'Cancelled. Nothing was saved.' : 'This computer could not make the video that way. Try "MP4, recorded as it plays" under File type.');
    if (e && !v.cancelled) console.warn(e);
  }
  function finish() { stage.setTick(null); if (coder && coder.state !== 'closed') coder.close(); if (S.video === v) endVideo(); }
}
function drawAt(t) { // the moment `t` of the open shot, for a picture of the video
  S.t = t; lastT = t; S.poseDirty = false;
  const pose = currentPose();
  if (S.playAll) melt(pose);
  slideLight();
  stage.setPose(pose, S.project, shot(), aspectOf(S.project), storyNow());
}
// The film's music, cut to the film's length and compressed for the video.
async function steadySound(m, secs, from) { // `from`: where in the film this video starts
  let buf = loose.get(m.id); if (!buf) buf = await modelStore('readonly', (s) => s.get(m.id));
  if (!buf || !window.AudioEncoder) return 'none';
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(secs * rate), rate), src = ctx.createBufferSource(), vol = ctx.createGain();
  src.buffer = await ctx.decodeAudioData(buf.slice(0)); src.connect(vol).connect(ctx.destination);
  const end = filmDuration(S.project), curve = new Float32Array(Math.max(2, Math.ceil(secs * 50))); for (let i = 0; i < curve.length; i++) curve[i] = loudness(m, from + (i / (curve.length - 1)) * secs, end);
  vol.gain.setValueCurveAtTime(curve, 0, secs);
  const at = m.start - from, skip = m.skip + Math.max(0, -at); if (skip < m.dur && at < secs) src.start(Math.max(0, at), skip, m.dur - skip);
  const a = await ctx.startRendering(), base = { sampleRate: rate, numberOfChannels: 2, bitrate: 192000 };
  let config = null;
  for (const codec of ['mp4a.40.2', 'opus']) if ((await AudioEncoder.isConfigSupported({ ...base, codec })).supported) { config = { ...base, codec }; break; }
  if (!config) return 'none';
  const chunks = [], opus = config.codec === 'opus'; let description = new Uint8Array(0), bad = null;
  const coder = new AudioEncoder({ error: (e) => { bad = e; }, output: (c, meta) => {
    const data = new Uint8Array(c.byteLength); c.copyTo(data);
    if (meta && meta.decoderConfig && meta.decoderConfig.description) description = meta.decoderConfig.description;
    chunks.push({ data, frames: opus ? Math.round(((c.duration || 20000) * rate) / 1e6) : 1024 });
  } });
  coder.configure(config);
  const L = a.getChannelData(0), Q = a.getChannelData(1), step = 4800;
  for (let i = 0; i < L.length; i += step) {
    const n = Math.min(step, L.length - i), data = new Float32Array(n * 2); data.set(L.subarray(i, i + n)); data.set(Q.subarray(i, i + n), n);
    const d = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / rate), data });
    coder.encode(d); d.close();
  }
  await coder.flush(); coder.close();
  if (bad) throw bad;
  return { codec: opus ? 'opus' : 'aac', rate, channels: 2, description, bitrate: base.bitrate, chunks };
}
// One picture of the video. `drew` says the stage has just drawn, so its canvas holds a fresh picture to copy.
function videoFrame(v, drew) {
  const sh = shot(), { w, h } = v.size, o = v.film && sh ? overlayAt(S.project, sh, S.t, !nextInPlay(sh)) : CLEAR;
  const ghost = v.ghostFor === (sh && sh.id) ? o.ghost : 0, key = `${o.black.toFixed(3)}|${o.white.toFixed(3)}|${ghost.toFixed(3)}|${o.title.toFixed(3)}|${o.credits.toFixed(3)}`;
  if (drew) v.base.getContext('2d').drawImage(stage.canvas, 0, 0, w, h);
  else if (key === v.shown) return;
  v.shown = key;
  const x = v.out.getContext('2d');
  x.globalAlpha = 1; x.drawImage(v.base, 0, 0);
  if (ghost > 0.002) { x.globalAlpha = ghost; x.drawImage(v.ghost, 0, 0); }
  const dip = Math.max(o.black, o.white);
  if (dip > 0.002) { x.globalAlpha = dip; x.fillStyle = o.white > o.black ? '#fff' : '#000'; x.fillRect(0, 0, w, h); }
  if (o.title > 0.002) videoTitle(x, w, h, o.title, sh);
  if (o.credits > 0.002) videoCredits(x, w, h, o.credits);
  x.globalAlpha = 1;
}
// The title card, drawn to match the one on screen (`#title-card` in styles.css): the film's name over its first
// scene, a quiet chapter line in the corner for the others.
function videoTitle(x, w, h, level, sh) {
  const T = titleOf(S.project, sceneOf(S.project, sh)), first = T.opening;
  const serif = 'Georgia, "Iowan Old Style", "Palatino Linotype", serif', sans = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
  const big = (first ? 0.046 : 0.025) * w * T.fit, small = big * (first ? 0.32 : 0.42), spaced = (em) => { if ('letterSpacing' in x) x.letterSpacing = `${(em * small).toFixed(1)}px`; }, plain = () => { if ('letterSpacing' in x) x.letterSpacing = '0px'; };
  x.save();
  x.globalAlpha = level; x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = w * 0.018; x.shadowOffsetY = 2;
  if (first) {
    const y = h * 0.89 - small * 0.3; x.textAlign = 'center';
    x.font = `500 ${small}px ${sans}`; spaced(0.32); x.globalAlpha = level * 0.85; x.fillText(T.small, w / 2, y);
    x.font = `italic 400 ${big}px ${serif}`; plain(); x.globalAlpha = level; x.fillText(T.big, w / 2, T.small ? y - small - big * 0.62 : y);
  } else {
    const y = h * 0.94 - big * 0.25, left = w * 0.05; x.textAlign = 'left';
    x.font = `italic 400 ${big}px ${serif}`; plain(); x.fillText(T.big, left, y);
    x.font = `500 ${small}px ${sans}`; spaced(0.5); x.globalAlpha = level * 0.85; x.fillText(T.small, left, y - big * 1.25);
  }
  x.restore(); plain();
}
function stopVideo(cancelled) {
  const v = S.video;
  if (!v || v.stopping) return;
  if (v.steady) { v.cancelled = true; return; }
  v.stopping = true; v.cancelled = cancelled; S.playing = false; S.playAll = false;
  if (v.rec.state === 'inactive') return void (cancelled ? (endVideo(), toast('Recording cancelled. Nothing was saved.')) : v.rec.onstop());
  setTimeout(() => v.rec.stop(), cancelled ? 0 : 350); // hold the last picture for a moment
}
function endVideo() {
  const v = S.video;
  S.video = null; S.playing = false; S.playAll = false;
  delete document.body.dataset.video;
  $('#video-bar').hidden = true;
  stage.setCapture(null);
  if (v) setView(v.view);
  full();
}
document.addEventListener('visibilitychange', () => {
  const v = S.video;
  if (!v || v.steady || v.stopping || v.rec.state === 'inactive') return;
  if (document.hidden) { v.rec.pause(); v.resume = S.playing; S.playing = false; } else { v.rec.resume(); S.playing = v.resume !== false; }
});


// ---------------------------------------------------------------- a move that keeps itself up to date

function liveBox(sh) {
  const m = PRESETS.find((p) => p.id === sh.live.id), who = thing(sh.live.target), list = paramsFor(m, roomOf(forScene(S.project, sh.scene).things, who, sh.clock || 0)), P = { ...defaults(m, list), ...sh.live.P };
  for (const p of list) if (p.unit === 'm') { p.min = Math.min(p.min, P[p.key]); p.max = Math.max(p.max, P[p.key]); } // a move made at another size keeps its numbers
  return `<h2 class="sub2">${m.icon} ${m.name}${who ? ' · ' + esc(who.name) : ''}</h2>
    ${list.filter((p) => p.key !== 'time').map((p) => row(p.label, `<input type="range" data-m="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${P[p.key]}"><output>${p.compass ? compassName(P[p.key]) : `${P[p.key]} ${p.unit}`}</output>`)).join('')}
    <p class="hint">${who ? `This move keeps up with ${esc(who.name)}: change where they walk and the drone changes too.` : 'Change the numbers at any time.'} Moving a keyframe by hand ends that.</p>`;
}

// ---------------------------------------------------------------- the shot sheet

async function makeSheet() {
  const p = S.project, a = aspectOf(p), shots = p.shots.filter((s) => s.keys.length > 1);
  if (!shots.length) return toast('Make a shot first: there is nothing to put on the sheet yet.');
  if (S.mode === 'fly') setMode('plan');
  S.playing = false; S.playAll = false; recompute(true); deepCheck();
  openDialog(`<h1>Shot sheet</h1><p class="sub" id="sheet-say">Taking the pictures…</p>`, 'sheetbox');
  const items = [];
  let look = null;
  for (const sh of shots) {
    if (!dlg.open || !$('#sheet-say')) break; // closed while the pictures were being taken
    $('#sheet-say').textContent = `Taking the pictures… ${items.length + 1} of ${shots.length}`;
    const { samples, issues } = derived.get(sh.id), deep = deepOf(sh.id), pics = [], time = hourAt(p, sh, shotDuration(sh) / 2);
    stage.setScene(sh.scene); { const now = placeOf(p, sh.scene) + time; if (look !== now) { look = now; stage.setTime(time, false); } }
    for (const f of [0, 0.5, 1]) {
      const cv = document.createElement('canvas'), t = shotDuration(sh) * f; cv.width = a >= 1 ? 420 : Math.round(420 * a); cv.height = a >= 1 ? Math.round(420 / a) : 420;
      await new Promise((done) => { stage.snapshot(cv, poseAt(sh, t, p.things), a, t + clockOf(sh), done); setTimeout(done, 8000); });
      pics.push(cv.toDataURL('image/jpeg', 0.82));
    }
    items.push({ shot: sh, samples, height: deep.trip.height, pics, problems: [...issues, ...deep.trip.issues, ...deep.notes].map((q) => q.message) });
  }
  lastLook = ''; syncStage();
  if (items.length < shots.length || !dlg.open) return;
  const html = shotSheet(p, items, new Date().toLocaleDateString());
  openDialog(`<h1>Shot sheet</h1><p class="sub">Print it and take it with you, or save it to open on a phone. It works without Swoopera.</p><iframe id="sheet" title="Shot sheet"></iframe>
    <div class="buttons"><span class="grow"></span><button data-sheet-file>Save as a file</button><button class="primary" data-print>Print</button></div>`, 'sheetbox');
  $('#sheet').srcdoc = html;
}

// ---------------------------------------------------------------- music and marks

const TUNE = { id: null, el: null, url: null, ctx: null, node: null, out: null };
function ensureTune() { // have the film's music ready to play, or put away the last one
  const m = S.project.settings.music;
  if ((m ? m.id : null) === TUNE.id) { return; }
  if (TUNE.el) { TUNE.el.pause(); URL.revokeObjectURL(TUNE.url); }
  TUNE.id = m ? m.id : null; TUNE.el = TUNE.node = null;
  if (!m) return;
  const id = m.id, ready = (buf) => { if (!buf || TUNE.id !== id) return; TUNE.url = URL.createObjectURL(new Blob([buf])); const el = new Audio(TUNE.url); el.preload = 'auto'; el.volume = m.volume; TUNE.el = el; };
  if (loose.has(id)) ready(loose.get(id)); else modelStore('readonly', (s) => s.get(id)).then((buf) => { if (!buf && TUNE.id === id) toast(`The music for this film (${m.file}) isn't on this computer. Choose it again under Film → Music and marks.`); ready(buf); }).catch(() => {});
}
const filmMoment = () => { const sh = shot(); return sh ? shotStart(S.project, sh) + S.t : 0; };
function syncTune() { // called every frame while there is music: play, pause, and put right when it drifts
  const el = TUNE.el, m = S.project.settings.music;
  if (!m || !S.playAll || !S.playing || (S.video && !S.video.film)) { if (!el.paused) el.pause(); return; }
  const T = filmMoment(), want = T - m.start + m.skip, loud = loudness(m, T, filmDuration(S.project));
  if (Math.abs(el.volume - loud) > 0.004) el.volume = loud;
  if (want < m.skip || want >= m.dur) { if (!el.paused) el.pause(); return; }
  if (el.paused) { el.currentTime = want; el.play().catch(() => {}); } else if (Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
}
function tuneTrack() { // the music as a sound track for the video recorder
  if (!TUNE.el) return null;
  try {
    TUNE.ctx = TUNE.ctx || new AudioContext(); TUNE.ctx.resume();
    if (!TUNE.node) { TUNE.node = TUNE.ctx.createMediaElementSource(TUNE.el); TUNE.node.connect(TUNE.ctx.destination); }
    if (TUNE.out) TUNE.node.disconnect(TUNE.out);
    TUNE.out = TUNE.ctx.createMediaStreamDestination(); TUNE.node.connect(TUNE.out);
    return TUNE.out.stream.getAudioTracks()[0];
  } catch { return null; }
}
async function decode(buf) { // the sound as one row of numbers, at a rate that is plenty for finding beats
  const a = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(buf.slice(0)), n = a.numberOfChannels, out = new Float32Array(a.getChannelData(0));
  for (let c = 1; c < n; c++) { const d = a.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i]; }
  return { samples: out, rate: a.sampleRate, dur: a.duration };
}
async function importMusic(file) {
  toast('Listening to the music…');
  try {
    const buf = await file.arrayBuffer(), s = await decode(buf), id = uid(), old = S.project.settings.music;
    try { await modelStore('readwrite', (q) => q.put(buf, id)); } catch { loose.set(id, buf); }
    S.project.settings.music = { id, file: file.name, dur: r2(s.dur), start: old ? old.start : 0, skip: 0, volume: old ? old.volume : 0.8, fadeIn: old ? old.fadeIn || 0 : 0, fadeOut: old ? old.fadeOut || 0 : 3, peaks: peaksOf(s.samples) };
    commit(); musicDialog(); toast(`${file.name} is in the film: ${fmtClock(s.dur)} long. It plays with ▶ Film and ▶ Scene.`);
  } catch { toast('This browser could not read that sound file. MP3, WAV and M4A usually work.'); }
}
function musicDialog() {
  const m = S.project.settings.music, n = (S.project.settings.marks || []).length;
  openDialog(`<h1>Music and marks</h1><p class="sub">Marks are moments to cut or move on. Keyframes snap to them when you drag, and so does the end of a shot.</p>
    ${m ? `<div class="adapter"><div><b>♪ ${esc(m.file)}</b><p>${fmtClock(m.dur)} long</p></div><button data-mus="pick">Change</button><button data-mus="drop">Remove</button></div>
    <div class="form">${row('Starts in the film at', `<input type="number" data-music="start" min="0" max="3600" step="0.1" value="${m.start}"><em>s</em>`)}
      ${row('Leave out the first', `<input type="number" data-music="skip" min="0" max="${Math.floor(m.dur)}" step="0.1" value="${m.skip}"><em>s</em>`)}
      ${row('Loudness', `<input type="range" data-music="volume" min="0" max="1" step="0.05" value="${m.volume}"><output>${Math.round(m.volume * 100)}%</output>`)}
      ${row('Fades in over', `<input type="number" data-music="fadeIn" min="0" max="30" step="0.5" value="${m.fadeIn || 0}"><em>s</em>`)}
      ${row('Fades out over', `<input type="number" data-music="fadeOut" min="0" max="30" step="0.5" value="${m.fadeOut || 0}"><em>s</em>`)}</div>
    <p class="hint">It fades out towards the end of the film, or of the music if that ends first.</p>
    <h2>Mark the beat</h2><div class="buttons"><button data-mus="1">Every beat</button><button data-mus="2">Every 2nd</button><button data-mus="4">Every 4th</button></div>
    <p class="hint">Swoopera listens for a steady beat. It suits music with a clear pulse and one tempo; for anything else, tap <b>M</b> while the film plays.</p>`
    : '<div class="buttons"><button class="primary" data-mus="pick">Choose a sound file…</button></div><p class="hint">It stays on this computer and travels inside the film when you Save. Use music you are allowed to share.</p>'}
    <h2>Marks: ${n}</h2><p class="hint">Press <b>M</b> at any moment to add one, or click the sound strip on the Film board.</p>
    <div class="buttons">${n ? '<button data-mus="clear">Clear all marks</button>' : ''}<span class="grow"></span><button class="primary" data-close>Done</button></div>`);
}
dlg.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mus]'); if (!b) return;
  const k = b.dataset.mus, set = S.project.settings, m = set.music;
  if (k === 'pick') return $('#musicfile').click();
  if (k === 'drop') { delete set.music; commit(); return musicDialog(); }
  if (k === 'clear') { delete set.marks; commit(); return musicDialog(); }
  const buf = loose.get(m.id) || await modelStore('readonly', (s) => s.get(m.id)).catch(() => null);
  if (!buf) return toast("The sound file isn't on this computer. Choose it again.");
  toast('Listening for the beat…');
  const s = await decode(buf), beats = findBeats(s.samples, s.rate);
  if (!beats || beats.sure < 0.12) return toast("Swoopera couldn't hear a steady beat in this. Tap M while the film plays instead.");
  set.marks = beatMarks(beats, m, filmDuration(S.project) || m.dur, Number(k)); commit(); musicDialog();
  toast(`${set.marks.length} marks, at ${Math.round(60 / beats.period)} beats a minute${beats.sure < 0.3 ? '. The beat was hard to hear, so check it by ear' : ''}. Undo takes them away.`);
});
dlg.addEventListener('input', (e) => { if (e.target.dataset.music === 'volume') e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`; });
dlg.addEventListener('change', (e) => {
  const k = e.target.dataset.music, m = S.project.settings.music; if (!k || !m) return;
  if (e.target.value.trim() === '') { e.target.value = m[k]; return; }
  m[k] = clamp(Number(e.target.value), 0, Number(e.target.max)); e.target.value = m[k]; commit();
});
$('#musicfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importMusic(f); };
function setMarks(list) { if (list.length) S.project.settings.marks = list.sort((a, b) => a.t - b.t); else delete S.project.settings.marks; }
function addMark() { // where the film is now; a second press on the same spot takes the mark away
  if (!shot()) return;
  const T = r2(filmMoment()), had = S.project.settings.marks || [], near = had.find((m) => Math.abs(m.t - T) < 0.06);
  setMarks(near ? had.filter((m) => m !== near) : [...had, { t: T }]);
  if (S.playAll) { const j = JSON.stringify(S.project); history = history.slice(0, hi + 1); history.push(j); hi = history.length - 1; markFile(j); autosave(j); renderTimeline(); } else commit(); // a playing film is not interrupted
  toast(near ? 'Mark removed.' : `Marked ${fmtT(T)}.`);
}
function drawTrack() { // the sound, the marks and the cuts, along the length of the film
  const cv = $('#track canvas'); if (!cv) return;
  const p = S.project, total = filmDuration(p), w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio || 1, 2), m = p.settings.music;
  if (!w || !total) return;
  cv.width = w * d; cv.height = h * d; const x = cv.getContext('2d'); x.scale(d, d);
  if (m) { x.fillStyle = 'rgba(122,215,196,.45)'; for (let i = 0; i < w; i++) { const t = (i / w) * total - m.start + m.skip; if (t < m.skip || t >= m.dur) continue; const v = (m.peaks[Math.floor((t / m.dur) * m.peaks.length)] / 99) * (h - 8); x.fillRect(i, (h - v) / 2, 1, Math.max(1, v)); } }
  x.fillStyle = 'rgba(255,255,255,.35)'; let at = 0; for (const s of p.shots) { at += shotDuration(s); x.fillRect((at / total) * w, 0, 1, h); }
  x.fillStyle = '#8fe3d8'; for (const q of p.settings.marks || []) x.fillRect((q.t / total) * w - 1, 0, 2, h);
}
function trackClick(e) {
  const b = $('#track').getBoundingClientRect(), total = filmDuration(S.project), T = r2(clamp((e.clientX - b.left) / b.width, 0, 1) * total), had = S.project.settings.marks || [], reach = (total * 5) / b.width, near = had.find((m) => Math.abs(m.t - T) < reach);
  setMarks(near ? had.filter((m) => m !== near) : [...had, { t: T }]); commit();
}

// ---------------------------------------------------------------- controller settings

const feel = createFeel();
if (PAD.triggers) feel.resume();
document.addEventListener('visibilitychange', () => { if (document.hidden) feel.release(); });
window.addEventListener('pagehide', () => feel.release());
const EDGE = { lens: 0, low: false };
function feelEdges(inp) { // a small knock when the lens reaches its end or the drone comes down to the ground
  const q = S.flyPose, d = rig().drone, lens = inp.zoom > 0 && q.focal >= d.focalMax ? 1 : inp.zoom < 0 && q.focal <= d.focalMin ? -1 : 0, low = q.y <= groundAt(q.x, q.z) + 0.31;
  if (lens && lens !== EDGE.lens) rumble('stop', PAD.rumbleLevel);
  if (low && !EDGE.low) rumble('ground', PAD.rumbleLevel);
  EDGE.lens = lens; EDGE.low = low;
}
let padLive = false;
dlg.addEventListener('close', () => { padLive = false; });
function padLiveTick() {
  const el = $('#pad-live'); if (!el) { padLive = false; return; }
  const p = fly.raw(), say = p ? '' : 'Press any button on the controller to wake it.';
  if (el.dataset.say !== say) { el.dataset.say = say; $('#pad-say').textContent = say; }
  const v = p ? [Math.hypot(p.axes[0], p.axes[1]), Math.hypot(p.axes[2], p.axes[3]), p.l2, p.r2] : [0, 0, 0, 0];
  [...el.querySelectorAll('b')].forEach((b, i) => { b.style.width = Math.min(100, v[i] * 100) + '%'; });
}
const FEEL_WORDS = { on: 'Connected. The triggers push back now.', off: 'Not connected yet.', bluetooth: 'The controller is on Bluetooth. Everything else works, but the triggers can only push back over a USB cable: plug it in and connect again.', busy: 'Another program is using the controller (Steam, for example). Close it and try again.', none: 'This browser cannot do this. Chrome and Edge can.' };
function padDialog() {
  const s = (k, label, hint) => row(label, `<input type="range" data-pad="${k}" min="0.3" max="2" step="0.05" value="${PAD[k]}" title="${hint}"><output>${Math.round(PAD[k] * 100)}%</output>`);
  openDialog(`<h1>Controller settings</h1><p class="sub">Kept on this computer. Back to standard puts every slider where it began.</p>
    <div class="form">${s('move', 'Moving', 'The stick that moves the drone, and up and down')}${s('look', 'Looking round', 'Turning and tilting the camera')}${s('zoom', 'Zoom triggers', 'L2 and R2')}
      ${row('Sticks', `<select data-pad="layout">${Object.entries(LAYOUTS).map(([id, L]) => `<option value="${id}" ${id === PAD.layout ? 'selected' : ''}>${L.name}</option>`).join('')}</select>`)}</div>
    <label class="onoff"><input type="checkbox" data-pad="invertY" ${PAD.invertY ? 'checked' : ''}> Invert look (Game style)</label>
    <label class="onoff"><input type="checkbox" data-pad="rumble" ${PAD.rumble ? 'checked' : ''}> Small rumbles: a keyframe, recording, the end of the lens, touching the ground</label>
    <label class="onoff"><input type="checkbox" data-pad="warn" ${PAD.warn ? 'checked' : ''}> Rumble when you fly too close to someone or something</label>
    <label class="onoff"><input type="checkbox" data-pad="count" ${PAD.count ? 'checked' : ''}> Count down 3, 2, 1 before a recording starts</label>
    <div class="form">${row('Rumble strength', `<input type="range" data-pad="rumbleLevel" min="0.1" max="1" step="0.05" value="${PAD.rumbleLevel}" title="Let go of the slider to feel it"><output>${Math.round(PAD.rumbleLevel * 100)}%</output>`)}</div>
    <h2>DualSense triggers</h2><p class="hint">In Fly mode L2 and R2 zoom, faster the further you squeeze. With a USB cable they can push back too: a spring that stiffens as you squeeze, and a rattle when the lens can go no further. In Plan they stay loose, and glide the Director’s view forward and back.</p>
    <label class="onoff"><input type="checkbox" data-pad="triggers" ${PAD.triggers ? 'checked' : ''}> Triggers push back</label>
    <div class="buttons"><button data-feel ${feel.can ? '' : 'disabled'}>Connect the triggers…</button></div><p class="hint" id="feel-say">${FEEL_WORDS[feel.can ? feel.state : 'none']}</p>
    <h2>Try it</h2><div id="pad-live">${['Left stick', 'Right stick', 'L2', 'R2'].map((n) => `<span>${n}</span><i><b></b></i>`).join('')}</div><p class="hint" id="pad-say"></p>
    <div class="buttons"><button data-pad-reset>Back to standard</button><span class="grow"></span><button class="primary" data-close>Done</button></div>`);
  padLive = true;
}
dlg.addEventListener('input', (e) => { const k = e.target.dataset.pad; if (k && e.target.type === 'range') { PAD[k] = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(PAD[k] * 100)}%`; } });
dlg.addEventListener('change', (e) => { const k = e.target.dataset.pad; if (!k) return; PAD[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? Number(e.target.value) : e.target.value; savePad(); if (/^rumble/.test(k) && PAD.rumble) rumble('rec', PAD.rumbleLevel); });
dlg.addEventListener('click', async (e) => {
  if (e.target.closest('[data-pad-settings]')) return padDialog();
  if (e.target.closest('[data-pad-reset]')) { Object.assign(PAD, { move: 1, look: 1, zoom: 1, rumbleLevel: 0.5 }); savePad(); return padDialog(); }
  if (e.target.closest('[data-feel]')) { let s = 'off'; try { s = await feel.connect(); } catch { /* the person closed the browser's list */ } if ($('#feel-say')) $('#feel-say').textContent = FEEL_WORDS[s]; }
});

// ---------------------------------------------------------------- chrome (buttons, labels, overlays)

function renderChrome() {
  if (filmFrom && !S.playAll && !S.video) { const v = filmFrom; filmFrom = null; if (S.mode !== 'fly' && S.view !== v) return setView(v); } // however a film is left, the planning view comes back
  const fly_ = S.mode === 'fly', a = aspectOf(S.project), pip = $('#pip');
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === S.mode && !S.playAll);
  document.body.dataset.mode = S.mode; document.body.dataset.view = S.view;
  document.body.dataset.film = S.playAll ? 'on' : 'off'; document.body.dataset.filmboard = S.board ? 'on' : 'off'; document.body.dataset.playing = S.playing ? 'on' : 'off'; document.body.dataset.filmpip = FILMPIP.on ? 'on' : 'off'; document.body.dataset.near = NEAR.on ? 'on' : 'off'; document.body.dataset.recording = S.video ? 'on' : 'off';
  if (S.playAll) renderFilmBar();
  $('#filmboard').hidden = !S.board;
  $('#play').textContent = S.playing ? '⏸' : '▶';
  $('#play').disabled = $('#rewind').disabled = $('#play-all').disabled = $('#play-scene').disabled = fly_;
  $('#record').hidden = !fly_;
  $('#board-toggle').classList.toggle('on', BOARD.on);
  $('#record').textContent = S.rec ? '■ Stop recording' : FLY.count > 0 && !FLY.prac ? '■ Stop the countdown' : '● Record flight';
  $('#record').classList.toggle('live', !!S.rec);
  $('#rec').hidden = !S.rec;
  $('#rehearse').hidden = $('#again').hidden = $('#practise').hidden = !fly_;
  $('#practise').textContent = FLY.prac ? '■ Stop practising' : '◎ Practise shot'; $('#practise').classList.toggle('on', !!FLY.prac); $('#practise').disabled = !!S.rec || (!FLY.prac && (FLY.count > 0 || !shot() || shot().keys.length < 2));
  $('#practice').hidden = $('#aim-mark').hidden = !FLY.prac; $('#add-key').disabled = !!FLY.prac;
  if (fly_ && !S.rec) $('#clock').textContent = fmtT(Math.max(0, FLY.t));
  document.body.dataset.take = fly_ && (S.rec || FLY.count > 0 || FLY.prac) ? 'on' : 'off'; // nothing over the picture during a take
  $('#rehearse').textContent = FLY.on ? '⏸ Pause actors' : '▶ Rehearse'; $('#rehearse').classList.toggle('on', FLY.on); $('#rehearse').disabled = !!S.rec || FLY.count > 0 || !!FLY.prac;
  $('#again').disabled = !fly_ || (!S.rec && !FLY.t && !FLY.count && !FLY.prac);
  $('#count').hidden = !(FLY.count > 0); if (FLY.count > 0) $('#count').textContent = Math.ceil(FLY.count);
  $('#view-label').textContent = S.view === 'director' ? "Director's view" : 'Drone camera';
  $('#pip-label').textContent = S.view === 'director' ? 'Drone camera' : "Director's view";
  const pa = S.view === 'director' ? a : 16 / 9;
  pip.style.aspectRatio = String(pa);
  if (pa >= 1) { pip.style.width = PHONE.matches ? 'clamp(120px, 40%, 210px)' : 'clamp(200px, 32%, 440px)'; pip.style.height = 'auto'; } else { pip.style.height = PHONE.matches ? '46%' : 'min(62%, 420px)'; pip.style.width = 'auto'; }
  $('#frame').classList.toggle('small', S.view === 'director');
  $('#hud-name').textContent = fly_ ? 'Free flight' : shot() ? shot().name : '';
  $('#pad-tools').hidden = !fly_;
  $('#pad-layout').value = PAD.layout;
  $('#pad-overlay').classList.toggle('on', PAD.overlay);
  $('#fly-help').classList.toggle('wide', fly_ && !!padSeen && PAD.overlay);
  $('#fly-help').innerHTML = !fly_ ? '' : TOUCH.matches && !padSeen ? `<b>You're flying ✦</b> Push the sticks with your thumbs.` : padSeen ? (PAD.overlay ? padOverlay() : `<b>You're flying ✦</b> ${LAYOUTS[PAD.layout].name} layout · <kbd>H</kbd> shows the controls`) : `<b>You're flying ✦</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Q</kbd><kbd>E</kbd> turn · <kbd>Space</kbd>/<kbd>Shift</kbd> up/down · <kbd>↑</kbd><kbd>↓</kbd> tilt camera · <kbd>Z</kbd><kbd>X</kbd> zoom · <kbd>K</kbd> keyframe · <kbd>R</kbd> record · <kbd>T</kbd> rehearse with the actors · <kbd>G</kbd> practise the planned shot · <kbd>Backspace</kbd> try again <span class="dimmer">· or plug in a controller</span>`;
  if (TOUCH.matches && fly_) stickWords();
  renderPanels();
  stage.invalidate();
}
function updateHud(pose) {
  $('#hud').textContent = `${Math.round(pose.focal)} mm  ·  ${f1(pose.y)} m up  ·  ${f1(pose.speed || 0)} m/s  ·  tilt ${Math.round(pose.pitch)}°`;
}
function currentPose() {
  const sh = shot();
  if (S.mode === 'fly' && S.flyPose) return S.flyPose;
  if (!sh || !sh.keys.length) return S.flyPose || IDLE;
  const pose = poseAt(sh, S.t, S.project.things), s = D().samples[Math.round(S.t / 0.1)];
  pose.speed = s ? s.speed : 0;
  return pose;
}

// ---------------------------------------------------------------- people's looks, paces
const paceSelect = (field, cur, none) => `<select data-c="${field}">${none ? `<option value="0">${none}</option>` : ''}${PACES.map((q) => `<option value="${q.v}" ${q.v === cur ? 'selected' : ''}>${q.label} · ${q.v} m/s</option>`).join('')}${cur && !PACES.some((q) => q.v === cur) ? `<option value="${cur}" selected>${cur} m/s</option>` : ''}</select>`;

// ---------------------------------------------------------------- scene tabs
const SCENE_COLORS = ['#ff8a5c', '#ffc978', '#f29be0', '#9aa8ff', '#7ad7c4', '#ff7a9c'];
const sceneColor = (i) => SCENE_COLORS[i % SCENE_COLORS.length];
function renderTabs() {
  const p = S.project;
  $('#tabs').innerHTML = `<button class="tab film ${S.board ? 'on' : ''}" data-tab="board" title="The whole film: every scene and its shots, the order, the transitions (B)">▦ Film</button>
    ${p.scenes.map((sc, i) => `<button class="tab ${!S.board && sc.id === S.sceneId ? 'on' : ''}" data-tab="${sc.id}" style="--c:${sceneColor(i)}" title="${esc(sc.name)} · ${timeName(sc.time)}"><i>${roman(i + 1)}</i><span>${esc(sc.name)}</span><em>${fmtClock(sceneDuration(p, sc.id))}</em></button>`).join('')}
    <button class="tab add" data-tab="add" title="Add a scene">＋</button><span class="grow"></span><span class="runtime">${p.shots.length} shot${p.shots.length === 1 ? '' : 's'} · ${fmtClock(filmDuration(p))}</span>`;
}
const fmtClock = (t) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
function addScene() {
  const p = S.project, sc = newScene(p.scenes.length + 1, scene().time); if (scene().location) sc.location = scene().location;
  p.scenes.splice(p.scenes.indexOf(scene()) + 1, 0, sc);
  S.sceneId = sc.id; S.shotId = null; S.selKey = null; S.t = 0; S.playAll = false;
  commit(); toast(`${sc.name} added. It starts at the same place, in the same light, as the scene before; change them in the Scene panel.`);
}
// Moves the open scene, or the whole film, to another place.
const mapImport = createMapImport({ dlg: $('#dlg'), openDialog: (html) => openDialog(html), esc, use: (d, all) => {
  const p = S.project, id = 'map-' + uid(); p.maps = { ...(p.maps || {}), [id]: d }; knowMaps(p); goPlace(id, all);
  const y = groundAt(0, 0); stage.goTo({ p: [70, y + 60, 110], t: [0, y + 2, 0] });
} });
function goPlace(loc, all = false) {
  if (loc === '+map') { renderScene(); return mapImport.open(); }
  const p = S.project, sc = scene(), alone = p.scenes.length === 1, stayed = setPlace(p, all ? null : sc.id, loc);
  if (!all && Math.abs(sc.time - scenery(loc).L.time) > 0 && (alone || !sceneShots(p, sc.id).length)) sc.time = scenery(loc).L.time; // each place has a light that suits it
  S.selPad = false; lastLook = ''; commit();
  if (loc === 'plain') lookAtPlace();
  const name = scenery(loc).L.name;
  toast(`${all || alone ? 'The film' : sc.name} is now at ${name}.${stayed.length ? ` ${stayed.join(' and ')} stayed behind in the other scenes.` : ''}${manyPlaces(p) ? ' Each place has its own drone settings and take-off spot, in the Drone panel.' : ''}`);
}
$('#scene').addEventListener('click', (e) => { if (e.target.id === 'loc-all') goPlace(placeOf(S.project, S.sceneId), true); });
function setBoard(on) {
  S.board = on; S.playing = false; S.playAll = false;
  if (on && S.mode === 'fly') setMode('plan');
  renderAll(); renderChrome(); if (on) drawTrack(); // it has no width to draw to until the board is showing
}
$('#tabs').onclick = (e) => {
  const tab = e.target.closest('[data-tab]');
  if (!tab) return;
  if (tab.dataset.tab === 'board') return setBoard(!S.board);
  if (tab.dataset.tab === 'add') return addScene();
  gotoScene(tab.dataset.tab); renderChrome();
};

// ---------------------------------------------------------------- the film board: scenes as bundles of shots, with transitions
const thumbs = new Map(); // shot id -> { key, canvas }: a small picture from the drone camera, redrawn only when the shot changes
let thumbQueue = [], thumbLook = null;
const THUMB_W = 256;
function thumbKey(sh, setKey) { return JSON.stringify([sh.keys, sh.lookAt, sh.place, sh.roll, sh.flow, sh.clock, sceneOf(S.project, sh).time, placeOf(S.project, sh.scene)]) + setKey; }
function renderFilm() {
  const p = S.project, a = aspectOf(p), setKey = JSON.stringify([p.things, p.settings.aspect]);
  const th = Math.round(THUMB_W / Math.max(a, 0.8)), end = endingOf(p);
  const chip = (id, tr, where) => `<button class="tr ${tr.kind}" data-tr="${id}" title="Change this transition"><span>${TRANSITIONS[tr.kind].icon}</span>${transitionLabel(tr, where)}</button>`;
  let n = 0;
  $('#filmboard').innerHTML = `<header class="b-head"><div><h1>${esc(p.name)}</h1><p>${p.scenes.length} scene${p.scenes.length === 1 ? '' : 's'} · ${p.shots.length} shot${p.shots.length === 1 ? '' : 's'} · ${fmtClock(filmDuration(p))} long</p></div>
      <span class="grow"></span><button data-b="sheet" title="A page to print: pictures, plans and numbers for every shot">🖨 Shot sheet</button><button data-b="video" title="Save the film as a video file">🎞 Save as video</button><button data-b="titles" title="Your own words for the titles, and end credits">T Titles</button><button data-b="music" title="A music track for the film, and marks to cut on">♪ Music and marks</button><button class="primary" data-b="play-film">▶ Play film</button><button data-b="add-scene">＋ Scene</button></header>
    <div class="strip" title="The whole film to scale. Click a block to open that shot.">${p.shots.map((sh) => `<button style="flex:${Math.max(0.5, shotDuration(sh))};--c:${sceneColor(p.scenes.indexOf(sceneOf(p, sh)))}" data-goto="${sh.id}" title="${esc(sh.name)} · ${f1(shotDuration(sh))}s"></button>`).join('') || '<i>No shots yet</i>'}</div>
    ${p.settings.music || (p.settings.marks || []).length ? `<div id="track" title="Click to add a mark, or to take one away. Marks are moments to cut on: keyframes snap to them."><canvas></canvas><span>${p.settings.music ? `♪ ${esc(p.settings.music.file)}` : 'Marks'}</span></div>` : ''}
    ${p.scenes.map((sc, i) => {
    const list = sceneShots(p, sc.id);
    return `<article class="bundle" data-scene="${sc.id}" style="--c:${sceneColor(i)}">
      <header><span class="rn">${roman(i + 1)}</span><input class="ghost" data-scene-name="${sc.id}" value="${esc(sc.name)}" aria-label="Scene name" spellcheck="false">
        <span class="meta">${list.length} shot${list.length === 1 ? '' : 's'} · ${fmtClock(sceneDuration(p, sc.id))}</span>
        <label class="lightpick" title="The light in this scene">☀ <input type="range" data-scene-time="${sc.id}" min="5" max="19.5" step="0.05" value="${sc.time}"><output>${timeName(sc.time)}</output></label>
        <label class="onoff" title="When the film plays, the scene's name appears over its first shot"><input type="checkbox" data-scene-title="${sc.id}" ${sc.title ? 'checked' : ''}> Title</label>
        <span class="grow"></span>
        <button class="mini" data-b="play-scene" title="Play this scene">▶</button><button class="mini" data-b="scene-up" title="Move this scene earlier" ${i ? '' : 'disabled'}>↑</button><button class="mini" data-b="scene-down" title="Move this scene later" ${i < p.scenes.length - 1 ? '' : 'disabled'}>↓</button>
        <button class="mini" data-b="open-scene" title="Open this scene to work on its shots">Open</button><button class="mini" data-b="copy-scene" title="Make a copy of this scene and its shots">⧉</button><button class="mini" data-b="del-scene" title="Delete this scene and its shots" ${p.scenes.length > 1 ? '' : 'disabled'}>✕</button></header>
      <div class="reel">${list.map((sh) => {
      n++;
      return `${chip(sh.id, intoOf(p, sh), n === 1 ? 'start' : 'mid')}<div class="bshot ${sh.id === S.shotId ? 'on' : ''}" draggable="true" data-bshot="${sh.id}" title="Click to open. Drag to move it, here or into another scene.">
          <canvas width="${THUMB_W}" height="${th}" data-thumb="${sh.id}"></canvas>
          <div class="cap"><span class="num">${n}</span><span class="nm">${esc(sh.name)}</span><span class="dur">${f1(shotDuration(sh))}s</span>${dot(sh.id)}</div>
          <div class="nudge"><button data-nudge="-1" title="Earlier">‹</button><button data-nudge="1" title="Later">›</button></div></div>`;
    }).join('')}${n === p.shots.length && n && i === p.scenes.indexOf(sceneOf(p, p.shots[n - 1])) ? chip('end', end, 'end') : ''}
        <button class="addshot" data-b="add-shot" title="Add a shot to this scene">＋<small>Shot</small></button></div></article>`;
  }).join('')}
    <p class="hint b-foot">Drag shots to reorder them or to move them into another scene. The chips between shots are the transitions: click one to change it. The first chip in a scene is how the film gets into that scene.</p>`;
  drawTrack();
  thumbQueue = [];
  for (const sh of p.shots) {
    const key = thumbKey(sh, setKey), had = thumbs.get(sh.id), cv = $(`#filmboard canvas[data-thumb="${sh.id}"]`);
    if (had && had.key === key) cv.getContext('2d').drawImage(had.canvas, 0, 0, cv.width, cv.height);
    else { if (had) { const x = cv.getContext('2d'); x.globalAlpha = 0.45; x.drawImage(had.canvas, 0, 0, cv.width, cv.height); } thumbQueue.push({ id: sh.id, key }); }
  }
  for (const id of thumbs.keys()) if (!p.shots.some((q) => q.id === id)) thumbs.delete(id);
}
// Draws one waiting thumbnail: points the drone camera at a moment of the shot, takes its picture, puts things back.
function makeThumb() {
  const job = thumbQueue.shift(), p = S.project, sh = p.shots.find((q) => q.id === job.id), cv = $(`#filmboard canvas[data-thumb="${job.id}"]`);
  if (sh && cv && sh.keys.length) {
    const t = shotDuration(sh) * 0.45, time = hourAt(p, sh, t);
    stage.setScene(sh.scene);
    { const now = placeOf(p, sh.scene) + time; if (thumbLook !== now) { thumbLook = now; stage.setTime(time, false); } }
    stage.setPose(poseAt(sh, t, p.things), p, null, aspectOf(p), t + clockOf(sh));
    const keep = document.createElement('canvas');
    keep.width = cv.width; keep.height = cv.height;
    if (stage.grab(keep)) { thumbs.set(job.id, { key: job.key, canvas: keep }); const x = cv.getContext('2d'); x.globalAlpha = 1; x.drawImage(keep, 0, 0); }
  }
  if (!thumbQueue.length) { thumbLook = null; lastLook = ''; syncStage(); } // put the stage back on the scene you were in
}
function transitionDialog(id) {
  const p = S.project, sh = id === 'end' ? null : p.shots.find((q) => q.id === id), first = sh && p.shots[0] === sh;
  if (id !== 'end' && !sh) return;
  const tr = sh ? intoOf(p, sh) : endingOf(p), kinds = sh && !first ? ['cut', 'dissolve', 'fade', 'white'] : ['cut', 'fade', 'white'];
  const before = sh && p.shots[p.shots.indexOf(sh) - 1], newScene_ = before && before.scene !== sh.scene;
  const name = (k) => (!sh ? { cut: 'Cut', fade: 'Fade to black', white: 'Fade to white' } : first ? { cut: 'Cut', fade: 'Fade in from black', white: 'Fade in from white' } : {})[k] || TRANSITIONS[k].label;
  openDialog(`<h1>${!sh ? 'How the film ends' : first ? 'How the film begins' : newScene_ ? `Into scene “${esc(sceneOf(p, sh).name)}”` : 'Transition'}</h1>
    <p class="sub">${!sh ? `After the last shot, “${esc(p.shots.at(-1).name)}”.` : first ? `Before the first shot, “${esc(sh.name)}”.` : `From “${esc(before.name)}” to “${esc(sh.name)}”.`}</p>
    <div class="gallery">${kinds.map((k) => `<button class="tile ${k === tr.kind ? 'on' : ''}" data-trkind="${k}"><span class="glyph">${TRANSITIONS[k].icon}</span><b>${name(k)}</b></button>`).join('')}</div>
    <p class="blurb">${TRANSITIONS[tr.kind].blurb}</p>
    ${tr.kind === 'cut' ? '' : `<div class="form">${row('How long', `<input type="range" data-trtime min="0.2" max="6" step="0.1" value="${tr.time}"><output>${f1(tr.time)} s</output>`)}</div>`}
    <div class="buttons"><span class="grow"></span><button class="primary" data-close>Done</button></div>`);
  dlg.dataset.tr = id;
}
function setTransition(id, change) {
  const p = S.project, sh = p.shots.find((q) => q.id === id);
  const cur = sh ? intoOf(p, sh) : endingOf(p), next = { ...cur, ...change };
  if (next.kind !== 'cut' && !next.time) next.time = sh ? 1.5 : 2;
  const val = next.kind === 'cut' ? undefined : { kind: next.kind, time: next.time };
  if (sh) { if (val) sh.into = val; else delete sh.into; } else if (id === 'end') p.settings.ending = val || { kind: 'cut' };
  commit();
}
dlg.addEventListener('click', (e) => {
  if (e.target.closest('[data-how-film]')) return filmGuide();
  if (e.target.closest('[data-new-place]')) { spaceImport.begin(() => $('#spacefile').click()); return; }
  const k = e.target.closest('[data-trkind]'), nw = e.target.closest('[data-new]');
  if (k) { setTransition(dlg.dataset.tr, { kind: k.dataset.trkind }); transitionDialog(dlg.dataset.tr); }
  if (nw) {
    dlg.close();
    const ex = EXAMPLES.find((q) => q.id === nw.dataset.new);
    if (ex) {
      loadProject(ex.make(), `“${ex.name}” is open. Press ▶ Film at the bottom to watch it.`, true);
      if (ex.view) stage.goTo(ex.view);
      if (nw.dataset.watch) $('#toast').classList.remove('show'), playFrom(S.project.shots[0], 'film');
      return;
    }
    const p = emptyProject(); p.things.push({ ...newThing('person', 0, 0, 1), name: 'Hero' }); loadProject(p, 'New film started. The one you had is under Open.', true); stage.stayNear(0, 1, 0, 26);
  }
});
dlg.addEventListener('input', (e) => { if (e.target.dataset.trtime != null) e.target.nextElementSibling.textContent = `${f1(Number(e.target.value))} s`; });
dlg.addEventListener('change', (e) => { if (e.target.dataset.trtime != null) setTransition(dlg.dataset.tr, { time: Number(e.target.value) }); });

const board = $('#filmboard');
board.addEventListener('click', (e) => {
  if (e.target.closest('#track')) return trackClick(e);
  const p = S.project, b = e.target.closest('[data-b]'), tr = e.target.closest('[data-tr]'), nudge = e.target.closest('[data-nudge]'), card = e.target.closest('[data-bshot]'), go = e.target.closest('[data-goto]');
  const sc = e.target.closest('[data-scene]'), sid = sc && sc.dataset.scene;
  if (tr) return transitionDialog(tr.dataset.tr);
  if (nudge) { if (nudgeShot(p, card.dataset.bshot, Number(nudge.dataset.nudge))) commit(); return; }
  if (go) return gotoShot(go.dataset.goto), renderChrome();
  if (b) {
    const act = b.dataset.b;
    if (act === 'music') return musicDialog();
    if (act === 'titles') return titlesDialog();
    if (act === 'copy-scene') { const c = copyScene(p, sid); if (!c) return; S.sceneId = c.id; S.shotId = (sceneShots(p, c.id)[0] || {}).id || null; fixSelection(); commit(); return toast(`${c.name} is next to the scene it came from.`); }
    if (act === 'sheet') return void makeSheet();
    if (act === 'video') return videoDialog();
    if (act === 'play-film') return $('#play-all').click();
    if (act === 'add-scene') { const s2 = newScene(p.scenes.length + 1, p.scenes.at(-1).time); p.scenes.push(s2); commit(); return toast(`${s2.name} added at the end.`); }
    if (act === 'play-scene') return playFrom(sceneShots(p, sid).find((q) => q.keys.length > 1), 'scene');
    if (act === 'scene-up' || act === 'scene-down') { if (moveScene(p, sid, act === 'scene-up' ? -1 : 1)) commit(); return; }
    if (act === 'open-scene') return gotoScene(sid), renderChrome();
    if (act === 'del-scene') { const n = sceneShots(p, sid).length; if (removeScene(p, sid)) { p.things = p.things.filter((t) => !t.scenes || (t.scenes = t.scenes.filter((q) => q !== sid)).length); fixSelection(); commit(); toast(`Scene deleted${n ? ` with its ${n} shot${n > 1 ? 's' : ''}` : ''}. Undo brings it back.`); } return; }
    if (act === 'add-shot') { S.sceneId = sid; S.shotId = (sceneShots(p, sid).at(-1) || {}).id || null; return presetDialog(); }
  }
  if (card) return gotoShot(card.dataset.bshot), renderChrome();
});
board.addEventListener('input', (e) => {
  const id = e.target.dataset.sceneTime;
  if (id) e.target.nextElementSibling.textContent = timeName(Number(e.target.value));
});
board.addEventListener('change', (e) => {
  const d = e.target.dataset, find = (id) => S.project.scenes.find((q) => q.id === id);
  if (d.sceneName) find(d.sceneName).name = e.target.value.trim() || 'Scene';
  else if (d.sceneTime) find(d.sceneTime).time = Number(e.target.value);
  else if (d.sceneTitle) find(d.sceneTitle).title = e.target.checked;
  else return;
  commit();
});
// dragging a shot card: onto another card puts it before or after that card, onto a scene's row puts it at the end
let dragShot = null;
const dropPlace = (e) => {
  const card = e.target.closest('[data-bshot]'), sc = e.target.closest('[data-scene]');
  if (!sc) return null;
  if (!card) return { scene: sc.dataset.scene, before: null, el: sc.querySelector('.reel') };
  const r = card.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2, list = sceneShots(S.project, sc.dataset.scene), i = list.findIndex((q) => q.id === card.dataset.bshot);
  return { scene: sc.dataset.scene, before: after ? (list[i + 1] ? list[i + 1].id : null) : card.dataset.bshot, el: card, after };
};
const clearDrop = () => { for (const el of board.querySelectorAll('.drop-before, .drop-after, .drop-end')) el.classList.remove('drop-before', 'drop-after', 'drop-end'); };
board.addEventListener('dragstart', (e) => { const c = e.target.closest && e.target.closest('[data-bshot]'); if (!c) return; dragShot = c.dataset.bshot; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragShot); c.classList.add('dragging'); });
board.addEventListener('dragover', (e) => {
  if (!dragShot) return;
  const d = dropPlace(e);
  if (!d) return;
  e.preventDefault(); clearDrop();
  d.el.classList.add(d.el.classList.contains('reel') ? 'drop-end' : d.after ? 'drop-after' : 'drop-before');
});
board.addEventListener('drop', (e) => {
  const d = dragShot && dropPlace(e), id = dragShot;
  dragShot = null; clearDrop();
  if (!d) return;
  e.preventDefault();
  if (moveShot(S.project, id, d.scene, d.before)) commit(); else renderFilm();
});
board.addEventListener('dragend', () => { dragShot = null; clearDrop(); for (const el of board.querySelectorAll('.dragging')) el.classList.remove('dragging'); });

// what lies over the picture while a film plays: dips to black or white, the ghost of a dissolve, a title card
const CLEAR = { black: 0, white: 0, ghost: 0, title: 0, credits: 0 };
const creditFit = (lines) => Math.min(1, 9 / lines.length, 46 / Math.max(1, ...lines.map((l) => l.length))); // many lines, or long ones, are drawn smaller
let shown = '';
function videoCredits(x, w, h, level) { // to match `#credits` in styles.css
  const lines = creditsOf(S.project), size = Math.min(w * 0.024, h * 0.05) * creditFit(lines), step = size * 1.55, top = h / 2 - ((lines.length - 1) * step) / 2;
  x.save(); x.globalAlpha = level * 0.62; x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  x.globalAlpha = level; x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `italic 400 ${size}px Georgia, "Iowan Old Style", "Palatino Linotype", serif`;
  lines.forEach((l, i) => x.fillText(l, w / 2, top + i * step)); x.restore();
}
function titleWords(sc) { // the two boxes for a scene's own title words, in the Scene panel and in the Titles window
  const w = sc.words || {}, first = S.project.shots.length && S.project.shots[0].scene === sc.id, i = S.project.scenes.indexOf(sc) + 1;
  const big = first ? S.project.name : sc.name, small = w.big ? 'A second line, if you like' : first ? `${roman(i)} · ${sc.name}` : roman(i);
  return `<input type="text" maxlength="90" data-words="${sc.id}" data-k="big" value="${esc(w.big || '')}" placeholder="${esc(big)}" aria-label="Title"><input type="text" maxlength="90" data-words="${sc.id}" data-k="small" value="${esc(w.small || '')}" placeholder="${esc(small)}" aria-label="Smaller line">`;
}
function titlesDialog() {
  const p = S.project, c = p.settings.credits || {}, last = p.shots.at(-1), dur = last ? shotDuration(last) : 0;
  openDialog(`<h1>Titles and credits</h1><p class="sub">Grey words are what Swoopera shows if you write nothing. Titles last about four seconds.</p>
    ${p.scenes.map((sc, i) => `<div class="wordrow"><label class="onoff"><input type="checkbox" data-scene-title="${sc.id}" ${sc.title ? 'checked' : ''}> ${roman(i + 1)} · ${esc(sc.name)}</label><div>${titleWords(sc)}</div></div>`).join('')}
    <h2>End credits</h2><textarea data-credits="text" rows="5" maxlength="1200" placeholder="One line each, for example&#10;Directed by …&#10;Thank you to …">${esc(c.text || '')}</textarea>
    <div class="form">${row('Shown for the last', `<input type="number" data-credits="time" min="1" max="20" step="0.5" value="${c.time || 5}"><em>s</em>`)}</div>
    <p class="hint">They appear over the end of the film’s last shot, which darkens behind them.${dur ? ` That shot is ${f1(dur)} seconds long${(c.time || 5) > dur ? ', so the credits last only that long; make it longer for more' : ''}.` : ''}</p>
    <div class="buttons"><span class="grow"></span><button class="primary" data-close>Done</button></div>`);
}
document.addEventListener('change', (e) => { // these boxes live both in the Scene panel and in the Titles window
  const d = e.target.dataset, p = S.project; if (!d) return;
  if (d.words) {
    const sc = p.scenes.find((q) => q.id === d.words), v = e.target.value.trim(); if (!sc) return;
    sc.words = { ...sc.words, [d.k]: v }; if (!v) delete sc.words[d.k]; if (!Object.keys(sc.words).length) delete sc.words;
    if (v) sc.title = true; // words are there to be seen
  } else if (d.credits) {
    const c = { time: 5, ...p.settings.credits }; if (d.credits === 'text') c.text = e.target.value; else if (Number(e.target.value)) c.time = clamp(Number(e.target.value), 1, 20);
    if ((c.text || '').trim()) p.settings.credits = c; else delete p.settings.credits;
  } else if (d.sceneTitle && dlg.contains(e.target)) p.scenes.find((q) => q.id === d.sceneTitle).title = e.target.checked;
  else return;
  commit();
  if (dlg.open && dlg.contains(e.target)) { const box = d.words ? `[data-words="${d.words}"]` : ''; if (box) for (const el of dlg.querySelectorAll(`[data-scene-title="${d.words}"]`)) el.checked = !!p.scenes.find((q) => q.id === d.words).title; }
});
function showOverlay(o) {
  const dip = Math.max(o.black, o.white), key = `${dip.toFixed(3)}|${o.white > o.black ? 1 : 0}|${o.ghost.toFixed(3)}|${o.title.toFixed(3)}|${o.title ? S.sceneId : ''}|${o.credits.toFixed(3)}`;
  if (key === shown) return;
  shown = key;
  const fade = $('#fade'), gh = $('#ghost'), card = $('#title-card');
  fade.style.opacity = dip; fade.style.background = o.white > o.black ? '#fff' : '#000';
  gh.style.opacity = melting && melting === S.shotId ? 0 : o.ghost;
  card.style.opacity = o.title;
  const cr = $('#credits'); cr.style.opacity = o.credits;
  if (o.credits) { const l = creditsOf(S.project), html = l.map((q) => `<span>${esc(q) || '&nbsp;'}</span>`).join(''); cr.style.setProperty('--fit', creditFit(l)); cr.style.setProperty('--size', Math.min(2.4, 5 / aspectOf(S.project))); if (cr.dataset.was !== html) { cr.dataset.was = html; cr.innerHTML = html; } }
  if (o.title) { // the film's first scene opens with the film's own name; every other scene gets a quiet chapter line in the corner
    const T = titleOf(S.project, scene());
    card.className = T.opening ? 'opening' : 'chapter'; card.style.setProperty('--fit', T.fit);
    card.innerHTML = T.opening ? `${esc(T.big)}${T.small ? `<small>${esc(T.small)}</small>` : ''}` : `${T.small ? `<small>${esc(T.small)}</small>` : ''}${esc(T.big)}`;
  }
}

// ---------------------------------------------------------------- the loop: runs every screen refresh, draws only on change

let prev = performance.now();
// While one shot dissolves into the next, the outgoing one is still running: draw it too, a moment past its end, and
// lay it over the picture. When the two are one unbroken move, both are seen from the very same place.
let melting = ''; // the shot whose people are being faded in by the stage itself, so no picture is laid over it
function melt(pose) {
  const p = S.project, sh = shot(), tr = sh && intoOf(p, sh), i = p.shots.indexOf(sh), was = p.shots[i - 1];
  if (!was || !was.keys.length || tr.kind !== 'dissolve' || S.t >= tr.time || (S.video && S.video.scope === 'scene' && was.scene !== sh.scene)) /* a scene on its own does not melt out of another */ { stage.fuse(null); melting = ''; return; }
  const dur = shotDuration(was), h = 0.05, one = joined(was, sh) && placeOf(p, was.scene) === placeOf(p, sh.scene);
  // one unbroken move at one moment of the story, in one light: only the people change, which is far less to draw
  if (one && was.scene !== sh.scene && placeOf(p, was.scene) === placeOf(p, sh.scene) && Math.abs(dur + clockOf(was) - clockOf(sh)) < 0.02 && Math.abs(hourAt(p, was, dur) - hourAt(p, sh, 0)) < 0.02) { melting = sh.id; stage.setScene(sh.scene); return stage.fuse(was.scene, S.t / tr.time); }
  stage.fuse(null); melting = ''; stage.setScene(was.scene); // first of all: where the camera looks depends on the ground under whoever it is kept on
  let q = pose;
  if (!one) {
    q = poseAt(was, dur, p.things);
    if (was.roll && was.roll.out && dur > h) { const b = poseAt(was, dur - h, p.things), k = S.t / h; q = { ...q, x: q.x + (q.x - b.x) * k, y: q.y + (q.y - b.y) * k, z: q.z + (q.z - b.z) * k, yaw: q.yaw + (((q.yaw - b.yaw + 540) % 360) - 180) * k }; }
  }
  const hour = hourAt(p, was, dur), now = hourAt(p, sh, S.t), other = Math.abs(hour - now) > 0.3 || placeOf(p, was.scene) !== placeOf(p, sh.scene);
  if (other) stage.setTime(hour, false);
  stage.setPose(q, p, null, aspectOf(p), dur + S.t + clockOf(was));
  stage.echo(S.video ? S.video.ghost : $('#ghost'));
  if (S.video) S.video.ghostFor = sh.id;
  stage.setScene(sh.scene);
  if (other) { stage.setTime(now, false); lastHour = now; }
}
// In a scene whose light moves, the sun follows the playhead.
let lastHour = null;
function slideLight() {
  const sc = scene();
  if (!Number.isFinite(sc.until)) { lastHour = null; return; }
  const h = hourAt(S.project, shot(), S.t);
  if (lastHour === null || Math.abs(h - lastHour) > 0.003) { lastHour = h; stage.setTime(h, false); }
}
function frame(now) {
  const real = Math.min(0.5, (now - prev) / 1000), dt = Math.min(0.1, real); // playback keeps real time; flying takes small steps
  prev = now;
  if (S.video && S.video.steady) return requestAnimationFrame(frame); // the video is being drawn picture by picture: see steadyVideo
  if (S.mode === 'fly') {
    const inp = fly.read();
    if (fly.step(S.flyPose, inp, dt, droneOf(S.project, S.sceneId), groundAt(S.flyPose.x, S.flyPose.z)) || S.rec) S.poseDirty = true;
    if (inp.pad !== padSeen) { padSeen = inp.pad; $('#pad-status').textContent = inp.pad ? '🎮 Controller connected' : 'No controller found: keyboard works too'; renderChrome(); }
    if (inp.pressed.key && !FLY.prac) { addKey(); if (PAD.rumble) rumble('key', PAD.rumbleLevel); }
    if (inp.pad && PAD.rumble) feelEdges(inp);
    if (inp.pressed.rec) toggleRecord();
    if (inp.pressed.play) rehearse();
    if (inp.pressed.again) tryAgain();
    if (inp.pressed.practise) practise();
    if (FLY.count > 0) { const was = Math.ceil(FLY.count); FLY.count -= real; if (FLY.count <= 0) { if (FLY.prac) { FLY.count = 0; FLY.prac.live = true; if (PAD.rumble && inp.pad) rumble('rec', PAD.rumbleLevel); renderChrome(); } else startTake(); } else if (Math.ceil(FLY.count) !== was) { $('#count').textContent = Math.ceil(FLY.count); if (PAD.rumble && inp.pad) rumble('key', PAD.rumbleLevel); } }
    if (FLY.prac && FLY.prac.live) practiceTick(dt); else if (FLY.prac) guideNow();
    if (FLY.on) { FLY.t += dt; S.poseDirty = true; $('#clock').textContent = fmtT(FLY.t); }
    FLY.look += dt; if (FLY.look > 0.1) { FLY.look = 0; if (S.mode === 'fly') lookOut(inp.pad); }
    if (S.rec) {
      S.rec.t += dt; S.rec.acc += dt;
      if (S.rec.acc >= 0.1) { S.rec.acc = 0; S.rec.samples.push({ t: S.rec.t, ...S.flyPose }); $('#clock').textContent = fmtT(S.rec.t); }
    }
  } else if (!S.board && !S.video && !dlg.open && (!S.playAll || S.view === 'director' || FILMPIP.on)) { // the keys and the controller move the Director's view, in a film too when it can be seen
    const small = S.playAll && S.view !== 'director', r = fly.roam(dt, small);
    if (r && S.view !== 'director' && !small) { // it is the small picture just now: a real push, not a nudge, brings it up
      if (Math.abs(r.f) + Math.abs(r.r) + Math.abs(r.u) + Math.abs(r.yaw) + Math.abs(r.tilt) + Math.abs(r.zoom) > 0.35) setView('director');
    } else if (r) {
      if (NEAR.on && (r.f || r.r || r.u)) { NEAR.on = false; try { localStorage.setItem('swoopera-near', 'off'); } catch { /* still works */ } renderChrome(); } // walking away lets go of the hero
      stage.roam(r, dt, groundAt);
    }
  } else fly.still();
  if (PV) previewTick(dt);
  if (feel.state === 'on') feel.set(feelFor(!PAD.triggers || S.playAll || S.video || dlg.open || S.board ? 'off' : S.mode === 'fly' ? 'fly' : 'off', S.flyPose ? S.flyPose.focal : 24, droneOf(S.project, S.sceneId)));
  if (padLive) padLiveTick();
  if (S.mode !== 'fly' && S.playing) {
    const sh = shot(), dur = shotDuration(sh || { keys: [] });
    S.t += real;
    if (S.t >= dur) {
      const next = S.playAll && nextInPlay(sh);
      if (S.video) S.video.done += dur;
      if (next) {
        const late = S.t - dur;
        S.shotId = next.id; S.selKey = null; S.t = Math.min(late, 0.1); fixSelection(); quickCut();
      } else { // a finished film stays on its last picture (or its fade) until you touch something
        S.t = dur; S.playing = false; renderChrome();
        if (S.video) { S.video.done -= dur; stopVideo(false); }
      }
    }
  }
  if (S.playAll && !S.video && shot()) showOverlay(overlayAt(S.project, shot(), S.t, !nextInPlay(shot()))); else if (shown !== '') { showOverlay(CLEAR); shown = ''; } // nothing to do unless a film is playing
  if (later.length && !S.video && !document.fullscreenElement) later.shift()();
  if (S.board && thumbQueue.length && !S.playing && S.mode !== 'fly') makeThumb();
  if (S.t !== lastT) {
    lastT = S.t; S.poseDirty = true;
    const ph = $('#playhead');
    if (ph) ph.style.left = (S.t / tlDur()) * 100 + '%';
    if (!S.rec) $('#clock').textContent = fmtT(S.mode === 'fly' ? Math.max(0, FLY.t) : S.t);
    if (S.playAll && !S.video) filmTick();
    if (S.video) { const v = S.video, at = Math.min(v.total, v.done + S.t); $('#video-text').textContent = `Recording the video  ${fmtT(at)} of ${fmtT(v.total)}`; $('#video-fill').style.width = (v.total ? (at / v.total) * 100 : 0) + '%'; }
  }
  if (S.poseDirty) {
    S.poseDirty = false;
    const pose = currentPose();
    if (S.playAll && S.mode !== 'fly') melt(pose); else if (melting) { melting = ''; stage.fuse(null); }
    slideLight();
    stage.setPose(pose, S.project, S.mode === 'fly' ? null : shot(), aspectOf(S.project), storyNow());
    updateHud(pose);
    if (NEAR.on) nearHero(false);
  }
  if (CLIPS.size) syncClip();
  if (TUNE.el) syncTune();
  const drew = stage.render();
  if (S.video) videoFrame(S.video, drew);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- wiring

const fly = createFly(() => PAD);
const stage = createStage($('#stage'), {
  onFrame(id) { if (S.mode !== 'fly' && !S.playAll && !S.draw) frameThing(id); },
  onPick(p) {
    if (S.mode === 'fly' || S.playAll) return; // in a film a click pauses
    if (p && p.key != null) return selectKey(p.key);
    S.selPad = !!(p && p.pad); if (S.selPad) { S.droneOpen = true; p = null; }
    S.selKey = null; S.selThing = p ? p.thing : null; S.selWalk = p && p.walk != null ? p.walk : null; S.playAll = false;
    renderInspector(); renderThings(); light(); renderChrome();
  },
  onWalkMoved(id, i, pos, up) { const t = thing(id), w = t.walk[i]; w.x = r2(pos.x); w.z = r2(pos.z); if (KINDS[t.kind].air) w.y = r2(Math.max(0, up)); light(true); },
  onPadMoved(pos) { rig().settings.takeoff = { x: r2(pos.x), z: r2(pos.z) }; pads.clear(); padAt = padHere(); },
  onKeyMoved(i, pos) {
    byHand(shot());
    const k = shot().keys[i];
    k.x = r2(pos.x); k.y = r2(pos.y); k.z = r2(pos.z);
    light(); renderInspector();
  },
  onThingMoved(id, pos, up) {
    const room = thing(id); if (isPlace(room)) { carry(room); room.x = r2(pos.x); room.z = r2(pos.z); if (!(room.walk || []).length) { const o = roomsBut(room), near = o.length && snapRoom(room, edgesIn(room), o, edgesIn); if (near) { room.x = near.x; room.z = near.z; } } setDown(S.project, CARGO); return light(true); }
    // // before someone sets off, dragging moves their starting mark; once they are on their way, the whole route
    const t = thing(id), at = thingAt(t, storyNow()), air = KINDS[t.kind].air, dx = pos.x - at.x, dz = pos.z - at.z, dy = air ? up - at.y : 0;
    const move = (q) => { q.x = r2(q.x + dx); q.z = r2(q.z + dz); if (air) q.y = r2(Math.max(0, (q.y || 0) + dy)); };
    move(t); if (at.dist > 0.01) for (const q of t.walk) move(q);
    light(true);
  },
  onShotMoved(dx, dy, dz) { wholeShot({ dx, dy, dz }); light(true); },
  onGround(pos) { // while a route is being drawn, a click on the ground is the next place to go
    const th = thing(S.selThing); if (!S.draw || !th) return false;
    if (!pos) { toast('That is not the ground. Click somewhere on the set.'); return true; }
    const q = (th.walk || []).at(-1) || th; if (Math.hypot(q.x - pos.x, q.z - pos.z) > 0.4) addWalk(pos); // the second click of a double click adds nothing
    return true;
  },
  onRay: (q) => tools.ray(q),
  onShapeMoved: (dx, dz) => tools.drag(dx, dz),
  onMoveEnd: () => { if (!tools.drop()) commit(); },
});
stage.setOverlays($('#pip'), $('#frame'));
// A new shot, straight through a doorway someone clicked (roomtools.js), starting on the side they looked from.
function doorShot(room, wall, door, eye) {
  const d = rig().drone, m = throughDoor(forScene(S.project, S.sceneId).things, room, wall, door, eye[0], eye[2], clamp(24, d.focalMin, d.focalMax), Math.min(0.6, d.maxSpeed), rig().settings.safeDistance), sh = { id: uid(), scene: S.sceneId, name: 'Through the doorway', door: true, lookAt: null, flow: { in: 1, out: 1 }, keys: m.keys };
  S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.selThing = null; S.t = 0; commit(); S.playing = true; renderChrome();
  const cm = Math.round(m.wide * 100), keep = Math.round((rig().settings.wallDistance ?? 0.4) * 100);
  toast(!m.seen ? 'Made. The video never showed the far side of this doorway, so the shot stops just beyond it.' : derived.get(sh.id).issues.some((q) => q.kind === 'hit') ? `Made. The doorway is about ${cm} cm wide and your drone keeps ${keep} cm from walls, so the flight check objects. "Stay clear of walls" is in the Drone panel.` : 'Made: straight through the middle of the doorway.');
}
const tools = createTools({ pass: doorShot, S, stage, thing, commit, redraw: () => syncStage(), inspect: () => renderInspector(), toast, esc, director: () => { if (S.view !== 'director') setView('director'); }, carry, settle: () => setDown(S.project, CARGO) });
// the brush has the mouse before the view does, so wiping does not turn the set
for (const [type, name] of [['pointerdown', 'down'], ['pointermove', 'move'], ['pointerup', 'up']]) stage.canvas.parentElement.addEventListener(type, (e) => { if (tools.on !== 'wipe' || S.view !== 'director' || (e.target !== stage.canvas && name !== 'up') || (name === 'down' && e.button)) return; if (tools.brush(name, name === 'up' ? null : stage.rayAt(e))) { e.stopPropagation(); if (name === 'down') stage.canvas.setPointerCapture(e.pointerId); } }, true);
$('#right').addEventListener('change', (e) => { if (e.target.dataset.shape) tools.set(e.target); });
let pressed = null;
stage.canvas.addEventListener('pointerdown', (e) => { pressed = [e.clientX, e.clientY, e.pointerType === 'touch' ? 10 : 4]; });
stage.canvas.addEventListener('click', (e) => { if (S.playAll && !S.video && !(pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > pressed[2])) togglePlay(); }); // (letting go after looking round is not a click)
// a film is on: a click on the picture pauses and plays, like any video

$('#right').innerHTML = '<div id="insp"></div><div id="checks"></div>';
$('#aspect').innerHTML = ASPECTS.map((a) => `<option value="${a.id}">${a.label}</option>`).join('');
$('#aspect').onchange = (e) => { S.project.settings.aspect = e.target.value; commit(); };
$('#proj-name').onchange = (e) => { S.project.name = e.target.value.trim() || 'Untitled film'; commit(); };
$('#mode').onclick = (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); };
$('#undo').onclick = () => travel(-1);
$('#redo').onclick = () => travel(1);
$('#examples').onclick = () => { $('#new').onclick(); $('#dialog h1, dialog h1').textContent = 'Example films'; $('dialog [data-watch]')?.scrollIntoView({ block: 'center' }); };
$('#new').onclick = () => openDialog(`<h1>New film</h1><p class="sub">${SHELF.ok ? 'The film you have open is kept: you will find it under <b>Open</b>.' : 'This browser is not letting Swoopera keep films, so save yours as a file first.'}</p>
  <div class="adapters"><div class="adapter"><div><b>An empty film</b><p>One scene, one person on the set, no shots.</p></div><button class="primary" data-new="empty">Start empty</button></div>
  <div class="adapter"><div><b>A real place, from a video</b><p>Film a walk through a room or a garden. Swoopera builds it in 3D, and you plan shots inside it.</p></div><button data-how-film>How to film it</button><button data-new-place>Choose a video…</button></div>
  </div><h2>Example films</h2><p class="hint">${TOUCH.matches ? 'While one plays, tap the picture to pause; <b>◰</b> shows the drone at work in a small second picture, and <b>✎</b> stops.' : 'While one plays, <b>D</b> shows the drone at work in a small second picture, and <b>Esc</b> stops.'}</p><div class="adapters">${EXAMPLES.map((q) => `<div class="adapter"><div><b>${q.name}</b><p>${q.blurb}</p><small>${q.length}</small></div><button data-new="${q.id}" title="Open it to look at how it is made">Open</button><button class="primary" data-new="${q.id}" data-watch="1" title="Open it and play it">▶ Watch</button></div>`).join('')}</div>`);
$('#save').onclick = saveFilm;
async function filmsDialog() {
  await shelve(history[hi], true);
  let list = []; try { list = await shelf.all(); } catch { SHELF.ok = false; }
  const here = S.project.id, n = (v, w) => `${v} ${w}${v === 1 ? '' : 's'}`;
  openDialog(`<h1>Your films</h1><p class="sub">Every film you change is kept here, in this browser on this computer. Use <b>Save</b> for a copy that is safe if the browser's data is cleared, or to take a film elsewhere.</p>
    ${SHELF.ok ? '' : '<p class="warn">This browser is not letting Swoopera keep films (a private window does that). Save yours as a file.</p>'}
    <div class="adapters films">${list.map((f) => `<div class="adapter film" data-film="${f.id}">${f.picture ? `<img src="${f.picture}" alt="">` : '<span class="nopic">🎬</span>'}<div><b>${esc(f.name)}</b>${f.id === here ? '<span class="tag here">open now</span>' : ''}
      <p>${n(f.scenes, 'scene')}, ${n(f.shots, 'shot')}, ${fmtT(f.secs)}</p><small>Changed ${ago(f.when)}</small></div>
      <button data-film-copy title="Make a copy, to try things without touching this one">⧉ Copy</button>${f.id === here ? '' : '<button data-film-drop title="Remove it from this browser">✕</button><button class="primary" data-film-open>Open</button>'}</div>`).join('') || '<p class="hint">Nothing here yet. A film appears as soon as you change something in it.</p>'}</div>
    <div class="buttons"><button data-film-file>Open a file from this computer…</button><span class="grow"></span>${list.length ? `<button data-film-all title="One file with every film, its music and its 3D models. Open it here or on another computer to get them all back.">⬇ Back up all ${list.length > 1 ? list.length + ' films' : ''}</button>` : ''}</div>`);
}
dlg.addEventListener('click', async (e) => {
  if (e.target.closest('[data-film-all]')) return backUp();
  if (e.target.closest('[data-film-file]')) { dlg.close(); return $('#file').click(); }
  const row_ = e.target.closest('.film[data-film]'), b = e.target.closest('button');
  if (!row_ || !b) return;
  const id = row_.dataset.film, f = await shelf.get(id).catch(() => null);
  if (!f) return toast('That film could not be read.');
  if (b.dataset.filmOpen != null) { dlg.close(); return loadProject(JSON.parse(f.json), `${f.name} is open.`); }
  if (b.dataset.filmCopy != null) { const p = JSON.parse(f.json); p.id = uid() + uid(); p.name = `${f.name} copy`; await shelf.put({ ...f, id: p.id, name: p.name, when: Date.now(), json: JSON.stringify(p) }); return filmsDialog(); }
  if (b.dataset.filmDrop != null) {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Delete for good?'; b.classList.add('danger'); return; } // the second press does it: there is no undo for this one
    await shelf.drop(id); filmsDialog(); toast(`${f.name} was deleted.`);
  }
});
$('#open').onclick = () => filmsDialog();
$('#file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) openFilm(f);
};
$('#logfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importLog(f); };
$('#spacefile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) spaceImport.open(f); };
$('#clipfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) clipImport.open(f); };
$('#modelfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importModel(f); };
$('#export').onclick = exportDialog;
$('#add-shot').onclick = () => presetDialog();
$('#near').onclick = (e) => { e.currentTarget.blur(); toggleNear(); };
{ // the small picture: a click swaps it with the big one. When it is the Director's view, dragging looks round and the wheel moves in and out.
  const pip = $('#pip'); let from = null, dragged = false;
  pip.addEventListener('pointerdown', (e) => { dragged = false; if (S.view === 'drone' && S.mode !== 'fly') { from = [e.clientX, e.clientY]; pip.setPointerCapture(e.pointerId); } });
  pip.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true; from = [e.clientX, e.clientY]; stage.turnBy(dx * 0.012, dy * 0.012);
  });
  const end = () => { from = null; }; pip.addEventListener('pointerup', end); pip.addEventListener('pointercancel', end);
  pip.addEventListener('wheel', (e) => { if (S.view !== 'drone') return; e.preventDefault(); stage.scroll(e); }, { passive: false });
  pip.onclick = (e) => { pip.blur(); if (dragged) { dragged = false; return; } setView(S.view === 'director' ? 'drone' : 'director'); };
}
$('#play').onclick = () => togglePlay();
// Play the whole film, or only the scene you are in, through the drone camera with its transitions.
function playFrom(first, scope, t = 0) {
  if (!first || S.mode === 'fly') return;
  if (!S.playAll) filmFrom = S.view;
  S.board = false; S.shotId = first.id; S.selKey = null; S.selThing = null; S.t = clamp(t, 0, Math.max(0, shotDuration(first) - 0.05)); S.playAll = scope; S.playing = true;
  fixSelection(); clearGhost();
  if (S.view !== 'drone') setView('drone');
  full(); warmFilm();
}
// ---- moving about in a film that is playing. Film time runs over every shot of the film (or of the scene, for ▶ Scene).
const clearGhost = () => { const g = $('#ghost'), c = g.getContext && g.getContext('2d'); if (c) c.clearRect(0, 0, g.width, g.height); };
const FILMPIP = { on: false }; // the small Director's view while a film plays: off unless asked for, remembered on this computer
try { FILMPIP.on = localStorage.getItem('swoopera-film-pip') === 'on'; } catch { /* stays off */ }
// "Near the hero": the Director's view comes in close and travels with the person the shot is about, instead of
// watching the whole valley from far off. Remembered on this computer.
const NEAR = { on: false, id: null, dist: 13 };
try { NEAR.on = localStorage.getItem('swoopera-near') === 'on'; } catch { /* stays off */ }
function heroOf(sh) { // who a shot is about: whoever its camera is kept on, else the first person in the film
  return (sh && thing(sh.lookAt)) || S.project.things.find((t) => t.kind === 'person') || null;
}
function nearHero(snap) {
  const sh = shot(), h = heroOf(sh);
  if (!h) return false;
  const at = thingAt(h, storyNow()), fresh = snap || NEAR.id !== h.id;
  NEAR.id = h.id;
  stage.stayNear(at.x, groundAt(at.x, at.z) + (at.y || 0) + (KINDS[h.kind].air ? 0.2 : 1.2), at.z, fresh ? NEAR.dist : 0);
  return true;
}
function toggleNear() {
  if (!NEAR.on && !heroOf(shot())) return toast('There is nobody in this film to stay near. Add a person to the set first.');
  NEAR.on = !NEAR.on; NEAR.id = null;
  try { localStorage.setItem('swoopera-near', NEAR.on ? 'on' : 'off'); } catch { /* still works */ }
  if (NEAR.on) { nearHero(true); const h = heroOf(shot()); toast(`The Director's view stays near ${h.name || 'the hero'}. Drag to look round, scroll to come closer.`); }
  renderChrome(); stage.invalidate();
}
// "Frame this": the Director's view goes to a thing (where it is at this moment of the shot) or to the chosen keyframe.
function frameThing(id) {
  const t = thing(id || S.selThing);
  if (!t) return false;
  const at = thingAt(t, S.t + clockOf(shot())), d = dimsOf(t), air = KINDS[t.kind].air;
  if (NEAR.on) toggleNear();
  stage.stayNear(at.x, groundAt(at.x, at.z) + (at.y || 0) + (air ? 0.2 : Math.min(d.h * 0.6, 4)), at.z, clamp(Math.max(d.h, d.r * 2) * 3.2, 5, 70));
  return true;
}
function frameSelection() {
  if (S.view !== 'director') setView('director');
  if (S.selThing) return frameThing();
  const sh = shot(), k = sh && sh.keys[S.selKey != null ? S.selKey : -1];
  if (k) { if (NEAR.on) toggleNear(); return stage.stayNear(k.x, k.y, k.z, 14); }
  if (heroOf(sh)) return frameThing(heroOf(sh).id);
  toast('Choose something first: click it in the picture or in the "On set" list.');
}
// Saved viewpoints: four spots for the Director's view, kept with the film (`settings.views`).
function viewSpot(i, save) {
  const p = S.project, views = p.settings.views || [];
  if (save || !views[i]) {
    p.settings.views = [0, 1, 2, 3].map((n) => (n === i ? stage.viewpoint() : views[n] || null));
    commit(); renderSpots();
    return toast(TOUCH.matches ? `Viewpoint ${i + 1} saved. Tap ${i + 1} to come back here; hold it to save it again somewhere else.` : `Viewpoint ${i + 1} saved. Press ${i + 1} to come back here; Shift+${i + 1} saves it again somewhere else.`);
  }
  if (S.view !== 'director') setView('director');
  if (NEAR.on) toggleNear();
  stage.goTo(views[i]);
}
function renderSpots() {
  const views = S.project.settings.views || [];
  $('#spots').innerHTML = [0, 1, 2, 3].map((i) => `<button data-spot="${i}" class="${views[i] ? 'on' : ''}" title="${views[i] ? `Go to viewpoint ${i + 1} (key ${i + 1}). Shift-click to save it again from where you are now.` : `Save this view as viewpoint ${i + 1}, to come back to with key ${i + 1}`}">${i + 1}</button>`).join('');
}
{ // a click goes there; Shift-click, or holding a finger on it, saves it again from where you are now
  let hold = 0, saved = false; const stop = () => clearTimeout(hold);
  $('#spots').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-spot]'); saved = false; stop(); if (b && e.pointerType === 'touch') hold = setTimeout(() => { saved = true; viewSpot(+b.dataset.spot, true); }, 600); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) $('#spots').addEventListener(n, stop);
  $('#spots').oncontextmenu = (e) => { if (TOUCH.matches) e.preventDefault(); };
  $('#spots').onclick = (e) => { const b = e.target.closest('[data-spot]'); if (b && !saved) viewSpot(+b.dataset.spot, e.shiftKey); saved = false; };
}
$('#frame-it').onclick = frameSelection;

// A short walk round the screen for a first visit. It blocks nothing: the app works underneath it.
const DESK_TOUR = [
  ['#stage', 'This is your set', "The big picture is the Director's view. Drag to look round, scroll to come closer, and W A S D walk you across the set. The small picture is what the drone's camera sees."],
  ['#add-shot', 'A shot is one camera move', 'Start one from a ready-made move such as Orbit or Reveal, then reshape it. You can also fly it by hand, or bring one in from a flight log or a movie clip.'],
  ['#timeline', 'Keyframes', 'Each ◆ is a moment where you decide where the drone is and where its camera looks. Click one to change it, or drag its dot in the picture.'],
  ['#play-all', 'Watch it', '▶ plays the shot, Scene the scene, and Film the whole film with its fades and titles.'],
  ['#things', 'People and props', 'Everything on set is listed here. Click a thing here or in the picture to change it; double-click to bring the view to it.'],
  ['#checks', 'Will it fly?', 'The flight check always sits here. ! means the drone can’t or shouldn’t fly that part; i is a note about the picture, such as someone hidden behind a tree.'],
  ['#keys', 'Stuck?', 'This button lists every key and the controller, and can show this walk round again.'],
];
const PHONE_TOUR = [
  ['#stage', 'This is your set', 'Drag to look round, pinch to come closer, and drag with two fingers to move across the set. The small picture is what the drone’s camera sees: tap it to swap the two.'],
  ['#play-all', 'Watch it', '▶ plays this shot. Film plays the whole film with its fades and titles; tap the picture to pause.'],
  ['#panels [data-panel=shots]', 'A shot is one camera move', 'Every panel opens from this bar and sits under the picture. In Shots, start one from a ready-made move such as Orbit or Reveal.'],
  ['#panels [data-panel=edit]', 'Change it', 'Tap a person, a prop or a ◆ keyframe, then open this to change it.'],
  ['#panels [data-panel=check]', 'Will it fly?', 'The flight check. A red number here means the drone can’t or shouldn’t fly part of this shot.'],
  ['#more', 'Your films', 'Example films, New, Open, Save and Export are in this menu, and Help can show this walk round again.'],
];
let tourAt = -1;
function tour(i) {
  const el = $('#tour'), TOUR = PHONE.matches ? PHONE_TOUR : DESK_TOUR;
  document.querySelector('.tour-on')?.classList.remove('tour-on');
  tourAt = i;
  if (i < 0 || i >= TOUR.length) { el.hidden = true; tourAt = -1; try { localStorage.setItem('swoopera-tour', 'seen'); } catch { /* it will offer itself again */ } return; }
  let [sel, head, text] = TOUR[i], target = $(sel);
  if (!target || !target.offsetParent) return tour(i + 1); // not on screen in a narrow window: skip it
  target.scrollIntoView({ block: 'nearest' });
  target.classList.add('tour-on');
  el.innerHTML = `<b>${head}</b><p>${text}</p><div><span>${i + 1} of ${TOUR.length}</span><button data-tour="skip">Skip</button><button data-tour="next" class="primary">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button></div>`;
  el.hidden = false;
  const r = target.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, big = r.width > innerWidth * 0.4 && r.height > 200;
  let x = big ? r.left + r.width / 2 - w / 2 : r.right + 12, y = big ? r.top + 70 : r.top;
  if (!big && x + w > innerWidth - 8) { x = r.left - w - 12; if (x < 8) { x = clamp(r.left, 8, innerWidth - w - 8); y = r.top - h - 12 < 8 ? r.bottom + 12 : r.top - h - 12; } }
  el.style.left = clamp(x, 8, innerWidth - w - 8) + 'px'; el.style.top = clamp(y, 8, innerHeight - h - 8) + 'px';
}
$('#tour').onclick = (e) => { const b = e.target.closest('[data-tour]'); if (b) tour(b.dataset.tour === 'skip' ? -1 : tourAt + 1); };
window.addEventListener('resize', () => { if (tourAt >= 0) tour(tourAt); });

// Leaving the page: the browser asks first only when something would really be lost.
window.addEventListener('beforeunload', (e) => { if (KEPT.failed || loose.size || CLIPS.size) { e.preventDefault(); e.returnValue = ''; } });

function swapFilm() { if (!FILMPIP.on) toggleFilmPip(); setView(S.view === 'director' ? 'drone' : 'director'); }
function toggleFilmPip() { if (S.view === 'director') return setView('drone'); FILMPIP.on = !FILMPIP.on; try { localStorage.setItem('swoopera-film-pip', FILMPIP.on ? 'on' : 'off'); } catch { /* still works */ } renderChrome(); stage.invalidate(); }
const FB = { sig: '', list: [], off: [], total: 0, marks: [], scene: '' };
function filmPlan() { // which shots are playing and when each starts; rebuilt only when the film changes
  const p = S.project, sh = shot(), list = S.playAll === 'scene' && sh ? sceneShots(p, sh.scene) : p.shots;
  const sig = S.playAll + '|' + list.map((q) => q.id + ':' + q.scene + ':' + shotDuration(q)).join(',') + '|' + p.scenes.map((q) => q.name).join(',');
  if (sig === FB.sig) return FB;
  FB.sig = sig; FB.list = list; FB.off = []; FB.marks = []; FB.scene = '';
  let at = 0;
  for (const q of list) { FB.off.push(at); if (!FB.marks.length || FB.marks[FB.marks.length - 1].id !== q.scene) FB.marks.push({ id: q.scene, t: at, d: 0 }); FB.marks[FB.marks.length - 1].d += shotDuration(q); at += shotDuration(q); }
  FB.total = at;
  $('#fb-scenes').innerHTML = FB.marks.map((m) => { const i = p.scenes.findIndex((q) => q.id === m.id); return `<span data-scene="${m.id}" style="flex:${Math.max(0.001, m.d)} 0 0">${roman(i + 1)} · ${esc(p.scenes[i]?.name ?? '')}</span>`; }).join('');
  return FB;
}
const filmNow = () => { const F = filmPlan(), i = F.list.indexOf(shot()); return i < 0 ? 0 : F.off[i] + S.t; };
function filmTick() { // called only when the time has changed
  const F = filmPlan(), T = filmNow(), sh = shot();
  $('#fb-fill').style.width = (F.total ? clamp(T / F.total, 0, 1) * 100 : 0) + '%';
  $('#fb-time').textContent = `${fmtClock(Math.floor(T))} / ${fmtClock(F.total)}`;
  if (sh && sh.scene !== F.scene) { F.scene = sh.scene; for (const el of $('#fb-scenes').children) el.classList.toggle('now', el.dataset.scene === sh.scene); }
}
function renderFilmBar() { filmPlan(); FB.scene = ''; filmTick(); $('#filmbar [data-fb=play]').textContent = S.playing ? '⏸' : '▶'; }
function filmSeek(T) { // go to a moment of the film; playing or paused stays as it was
  const F = filmPlan(); if (!F.list.length) return;
  T = clamp(T, 0, Math.max(0, F.total - 0.05));
  let i = F.list.length - 1; while (i > 0 && F.off[i] > T) i--;
  const sh = F.list[i], t = clamp(T - F.off[i], 0, shotDuration(sh));
  if (sh.id !== S.shotId) { S.shotId = sh.id; S.selKey = null; S.t = t; fixSelection(); clearGhost(); full(); } else { S.t = t; renderChrome(); }
}
function filmScene(step) { // -1: the start of this scene, or of the one before if we are already there; +1: the next scene
  const F = filmPlan(), T = filmNow(), k = F.marks.reduce((a, m, i) => (m.t <= T + 0.01 ? i : a), 0);
  if (step > 0) { if (k + 1 < F.marks.length) filmSeek(F.marks[k + 1].t); } else filmSeek(F.marks[T - F.marks[k].t > 2 || k === 0 ? k : k - 1].t);
}
function leaveFilm() { S.playAll = false; S.playing = false; if (document.fullscreenElement) document.exitFullscreen(); full(); }
async function toggleFull() {
  const el = $('#stage');
  if (document.fullscreenElement) return document.exitFullscreen();
  if (!el.requestFullscreen) return toast(TOUCH.matches ? 'This browser cannot go full screen.' : 'This browser cannot go full screen from here. Press F11 instead.');
  try { await el.requestFullscreen(); } catch { toast('The browser would not go full screen. Press F11 instead.'); }
}
$('#filmbar').onclick = (e) => {
  const b = e.target.closest('[data-fb]'); if (!b) return;
  const k = b.dataset.fb; b.blur();
  if (k === 'play') togglePlay(); else if (k === 'prev') filmScene(-1); else if (k === 'next') filmScene(1); else if (k === 'full') toggleFull(); else if (k === 'pip') toggleFilmPip(); else if (k === 'swap') swapFilm(); else if (k === 'near') toggleNear(); else leaveFilm();
};
{
  const track = $('#fb-track'), at = (e) => { const b = track.getBoundingClientRect(); return clamp((e.clientX - b.left) / Math.max(1, b.width), 0, 1) * filmPlan().total; };
  let down = false;
  track.addEventListener('pointerdown', (e) => { down = true; track.setPointerCapture(e.pointerId); filmSeek(at(e)); });
  track.addEventListener('pointermove', (e) => { if (down) filmSeek(at(e)); });
  track.addEventListener('pointerup', () => { down = false; }); track.addEventListener('pointercancel', () => { down = false; });
  let nap = 0; // the bar shows while the mouse moves over the picture and hides again when it rests
  $('#stage').addEventListener('pointermove', () => { if (!S.playAll) return; $('#stage').classList.add('awake'); clearTimeout(nap); nap = setTimeout(() => $('#stage').classList.remove('awake'), 2500); });
}
const nextInPlay = (sh) => { const n = S.project.shots[S.project.shots.indexOf(sh) + 1]; return n && (S.playAll !== 'scene' || n.scene === sh.scene) ? n : null; };
// ▶ Film starts where you are: the shot you have open, at the moment the playhead is on. At the very end it starts over.
function playFilmHere() {
  const p = S.project, sh = shot(), first = p.shots.find((q) => q.keys.length > 1);
  if (!first) return toast('Make a shot first: there is nothing to play yet.');
  if (S.playAll === 'film') return togglePlay();
  const last = p.shots[p.shots.length - 1], ended = sh === last && S.t >= shotDuration(last) - 0.05;
  if (!sh || ended || S.board) playFrom(first, 'film'); else playFrom(sh, 'film', S.t);
}
$('#play-all').onclick = playFilmHere;
$('#play-scene').onclick = () => playFrom(sceneShots(S.project, S.sceneId).find((q) => q.keys.length > 1), 'scene');
$('#fullscreen').onclick = async () => { // full screen only changes the size of the picture: the film keeps its place, going in and coming out
  if (!S.project.shots.some((q) => q.keys.length > 1)) return toast('Make a shot first: there is nothing to play yet.');
  if (S.mode === 'fly') setMode('plan');
  await toggleFull();
  if (!S.playAll) playFilmHere(); else if (!S.playing) togglePlay();
};
document.addEventListener('fullscreenchange', () => { stage.invalidate(); renderChrome(); });
$('#scene').addEventListener('input', (e) => {
  if (e.target.id !== 'tod' && e.target.id !== 'tod2') return;
  const v = Number(e.target.value);
  if (e.target.id === 'tod') scene().time = v; else scene().until = v;
  e.target.nextElementSibling.textContent = timeName(v);
  lastLook = ''; lastHour = v; stage.setTime(v, false); // show the light being chosen
});
$('#scene').addEventListener('change', (e) => {
  if (e.target.id === 'tod-moves') { if (e.target.checked) scene().until = Math.min(19.5, scene().time + 1.5); else delete scene().until; lastHour = null; lastLook = ''; commit(); return; }
  if (e.target.id === 'wind') { WIND.on = e.target.checked; try { localStorage.setItem('swoopera-wind', WIND.on ? 'on' : 'off'); } catch { /* still works */ } stage.setWind(WIND.on); return; }
  if (e.target.id === 'scene-name') scene().name = e.target.value.trim() || 'Scene';
  if (e.target.id === 'scene-title') scene().title = e.target.checked;
  if (e.target.id === 'loc') return goPlace(e.target.value);
  commit();
});
$('#scene').addEventListener('click', (e) => { if (e.target.id === 'speed') speedDialog(); });
$('#board').onclick = (e) => {
  const cell = e.target.closest('[data-shot]');
  if (cell && cell.dataset.shot !== S.shotId) { S.shotId = cell.dataset.shot; S.selKey = null; S.t = 0; S.playing = false; full(); }
};
$('#board-toggle').onclick = () => { BOARD.on = !BOARD.on; try { localStorage.setItem('swoopera-board', BOARD.on ? 'on' : 'off'); } catch { /* still works */ } renderBoard(); renderChrome(); drawSpeed(); };
$('#video').onclick = videoDialog;
$('#video-cancel').onclick = () => stopVideo(true);
$('#rewind').onclick = () => (S.playAll ? filmSeek(0) : seek(0));
$('#add-key').onclick = addKey;
$('#record').onclick = toggleRecord;
$('#rehearse').onclick = (e) => { rehearse(); e.currentTarget.blur(); }; // so Space climbs instead of pressing the button again
$('#practise').onclick = (e) => { practise(); e.currentTarget.blur(); };
$('#draw-done').onclick = () => drawRoute(false);
$('#again').onclick = (e) => { tryAgain(); e.currentTarget.blur(); };
$('#pad-layout').innerHTML = Object.entries(LAYOUTS).map(([id, L]) => `<option value="${id}">${L.name}</option>`).join('');
$('#pad-layout').onchange = (e) => { PAD.layout = e.target.value; PAD.overlay = true; savePad(); e.target.blur(); };
$('#pad-settings').onclick = () => padDialog();
$('#pad-overlay').onclick = () => { PAD.overlay = !PAD.overlay; savePad(); };
// ---------------------------------------------------------------- phones: one panel at a time under the picture, a menu, and sticks to fly with

function openPanel(id) {
  if (S.board) setBoard(false);
  panel = id; panelsShown = ''; renderPanels();
}
function renderPanels() { // the bar at the bottom: which panel is open, what "Edit" would change, and how much the flight check found
  const sh = shot(), th = thing(S.selThing), n = sh && sh.keys.length ? toFix(sh.id) : 0;
  const what = th ? th.name : S.selKey != null ? `◆ ${S.selKey + 1}` : S.selPad ? 'Take-off' : 'Edit', key = `${panel}|${what}|${n}`;
  if (key === panelsShown) return; // called while dragging: nothing to do most of the time
  panelsShown = key;
  document.body.dataset.panel = panel;
  for (const b of $('#panels').children) { b.classList.toggle('on', b.dataset.panel === panel); b.setAttribute('aria-pressed', b.dataset.panel === panel); }
  const edit = $('#panels [data-panel=edit]'); edit.classList.toggle('picked', what !== 'Edit'); $('span', edit).textContent = what;
  const badge = $('#panels b'); badge.hidden = !n; badge.textContent = n;
}
$('#panels').onclick = (e) => { const b = e.target.closest('button[data-panel]'); if (b) openPanel(b.dataset.panel === panel ? '' : b.dataset.panel); };
const menu = (on) => { document.body.dataset.menu = on ? 'on' : 'off'; $('#more').setAttribute('aria-expanded', !!on); };
$('#more').onclick = () => menu(document.body.dataset.menu !== 'on');
$('#menu').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.press) $(b.dataset.press).click(); if (b) menu(false); });
window.addEventListener('pointerdown', (e) => { if (document.body.dataset.menu === 'on' && !e.target.closest('#menu, #more')) menu(false); }, true);
window.addEventListener('keydown', (e) => { if (e.code === 'Escape') menu(false); });
function phoneOrDesk() { // turning the phone, or making the window narrow
  if (PHONE.matches) $('#menu').prepend($('.pick')); else $('#bar > .grow').before($('.pick'));
  menu(false); renderTimeline(); renderChrome();
}
PHONE.addEventListener('change', phoneOrDesk); TOUCH.addEventListener('change', () => renderChrome());
if (!$('#stage').requestFullscreen) for (const b of [$('#fullscreen'), $('#filmbar [data-fb=full]')]) b.hidden = true; // iPhones only do this for plain videos

function stickWords() { // what each stick does depends on the layout chosen in the controller settings
  const L = LAYOUTS[PAD.layout], [up, down] = document.querySelectorAll('[data-hold=up]'), key = PAD.layout;
  if ($('#sticks').dataset.for === key) return;
  $('#sticks').dataset.for = key;
  $('[data-stick=l] span').textContent = L.left; $('[data-stick=r] span').textContent = L.right;
  up.innerHTML = `▲<small>${L.r1.replace('camera ', '')}</small>`; down.innerHTML = `▼<small>${L.l1.replace('camera ', '')}</small>`;
}
for (const el of document.querySelectorAll('.stick')) { // each stick keeps the finger that took hold of it, so both can be pushed at once
  const s = el.dataset.stick, knob = $('i', el); let id = null;
  const push = (e) => {
    const b = el.getBoundingClientRect(), R = b.width * 0.36; let x = (e.clientX - b.left - b.width / 2) / R, y = (e.clientY - b.top - b.height / 2) / R;
    const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
    fly.touch[s + 'x'] = x; fly.touch[s + 'y'] = y; knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
  };
  const drop = (e) => { if (e.pointerId !== id) return; id = null; fly.touch[s + 'x'] = fly.touch[s + 'y'] = 0; knob.style.transform = ''; };
  el.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; el.setPointerCapture(id); push(e); e.preventDefault(); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) push(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, drop);
}
for (const b of document.querySelectorAll('[data-hold]')) {
  const k = b.dataset.hold;
  b.addEventListener('pointerdown', (e) => { fly.touch[k] = Number(b.dataset.by); b.setPointerCapture(e.pointerId); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { fly.touch[k] = 0; });
}
$('#sticks').oncontextmenu = (e) => e.preventDefault(); // a long press is flying, not a menu

function togglePlay() {
  const sh = shot();
  if (!sh || sh.keys.length < 2 || S.mode === 'fly') return;
  if (S.playAll && !S.playing && S.t >= shotDuration(sh) - 0.06 && !nextInPlay(sh)) return playFrom(filmPlan().list.find((q) => q.keys.length > 1), S.playAll); // the film had finished: play it again
  if (!S.playing && S.t >= shotDuration(sh) - 0.01) S.t = 0;
  S.playing = !S.playing; renderChrome();
}

$('#shots').onclick = (e) => {
  const dup = e.target.closest('[data-dup]'), del = e.target.closest('[data-del]'), card = e.target.closest('[data-shot]');
  if (dup) {
    const src = S.project.shots.find((s) => s.id === dup.dataset.dup), copy = { ...JSON.parse(JSON.stringify(src)), id: uid(), name: src.name + ' copy' }; delete copy.into;
    S.project.shots.splice(S.project.shots.indexOf(src) + 1, 0, copy); S.shotId = copy.id; S.selKey = null; S.t = 0; commit();
  } else if (del) {
    S.project.shots = S.project.shots.filter((s) => s.id !== del.dataset.del); fixSelection(); commit(); toast('Shot deleted. Undo brings it back.');
  } else if (card && (card.dataset.shot !== S.shotId || S.playAll)) gotoShot(card.dataset.shot);
};
$('#things').ondblclick = (e) => { const card = e.target.closest('[data-thing]'); if (card) frameThing(card.dataset.thing); };
$('#things').onclick = (e) => {
  const card = e.target.closest('[data-thing]');
  if (!card) return;
  S.selThing = card.dataset.thing; S.selKey = null; S.selWalk = null;
  S.selPad = false;
  const t = thing(S.selThing), at = thingAt(t, storyNow()); // where they are at this moment: the playhead stays put
  stage.focusOn({ x: at.x, y: groundAt(at.x, at.z) + at.y + (KINDS[t.kind].air ? 0.2 : 2), z: at.z });
  renderInspector(); renderThings(); light();
  if (PHONE.matches) openPanel('edit'); // there is no panel beside the list to show it in
};
document.querySelector('.adders').onclick = (e) => {
  const kind = e.target.dataset.add;
  if (!kind) return;
  if (kind === 'model') { S.relink = null; $('#modelfile').click(); return; }
  if (kind === 'place') { spaceImport.begin(() => $('#spacefile').click()); return; }
  const n = S.project.things.filter((t) => t.kind === kind).length + 1, eye = stage.viewpoint().t, room = dimsOf({ kind }).r + 1.5;
  let x = clamp(eye[0], -300, 300), z = clamp(eye[2], -300, 300); // it arrives where the Director is looking, stepping aside for whoever is already there
  for (let i = 1; i < 40 && S.project.things.some((t) => { const q = thingAt(t, storyNow()); return Math.hypot(q.x - x, q.z - z) < room + dimsOf(t).r * (t.size || 1); }); i++) { x = eye[0] + Math.cos(i * 2.4) * i * 0.8; z = eye[2] + Math.sin(i * 2.4) * i * 0.8; }
  const t = newThing(kind, r2(x), r2(z), n);
  S.project.things.push(t); S.selThing = t.id; S.selKey = null; commit();
  toast(`${t.name} added. Drag the arrows to place it.`);
};

$('#here').onclick = (e) => { e.currentTarget.blur(); droneHere(); };

const right = $('#right');
right.addEventListener('input', (e) => {
  const m = e.target.dataset.m, live = m && shot() && shot().live;
  if (live) { // a number of the move itself
    live.P[m] = Number(e.target.value); const p = paramsFor(PRESETS.find((q) => q.id === live.id), roomOf(forScene(S.project, shot().scene).things, thing(live.target), shot().clock || 0)).find((q) => q.key === m);
    e.target.parentElement.querySelector('output').textContent = p.compass ? compassName(live.P[m]) : `${live.P[m]} ${p.unit}`;
    S.selKey = null; light(); return;
  }
  const f = e.target.dataset.f;
  if (!f) return;
  applyField(f, e.target);
  const out = e.target.parentElement.querySelector('output');
  if (out) out.textContent = (f === 'thing.turn' && thing(S.selThing).kind !== 'model' ? outText['key.yaw'] : outText[f] || String)(Number(e.target.value));
  light(f.startsWith('thing') || f.startsWith('pt'));
});
right.addEventListener('change', (e) => {
  const c = e.target.dataset.c;
  if (c) applyField(c, e.target);
  if (c || e.target.dataset.f || e.target.dataset.m) commit();
});
right.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]'), color = e.target.closest('[data-color]'), issue = e.target.closest('[data-seek]'), pt = e.target.closest('[data-pt]');
  if (pt) { S.selWalk = S.selWalk === Number(pt.dataset.pt) ? null : Number(pt.dataset.pt); S.selKey = null; renderInspector(); light(); }
  if (act && act.dataset.act === 'carry-on') {
    const sh = shot(), before = S.project.shots[S.project.shots.indexOf(sh) - 1];
    sh.clock = r2(clockOf(before) + shotDuration(before)); if (sh.lookAt && thing(sh.lookAt)) bake(sh, thing(sh.lookAt)); commit();
    toast(`This shot now starts ${f1(sh.clock)}s into everyone's movement, where "${before.name}" ends.`);
  }
  const place = e.target.closest('[data-place]'), here = e.target.closest('[data-inscene]'), a_ = act && act.dataset.act;
  if (place) { const [x, y] = place.dataset.place.split(',').map(Number); if (x || y) shot().place = { x, y }; else delete shot().place; commit(); }
  if (here) {
    const th = thing(S.selThing), all = S.project.scenes.map((q) => q.id), id = here.dataset.inscene, now = all.filter((q) => inScene(th, q));
    const next = id === 'only' ? [S.sceneId] : now.includes(id) ? now.filter((q) => q !== id) : [...now, id];
    if (!next.length) return toast('It has to be in at least one scene. Use "Remove from set" to take it away altogether.');
    if (next.length === all.length) delete th.scenes; else th.scenes = next;
    commit();
  }
  if (a_ === 'relive') { const sh = shot(); sh.live = sh.was; delete sh.was; S.selKey = null; commit(); toast('The move is worked out again, and keeps itself up to date.'); }
  if (a_ === 'shape') { byHand(shot()); commit(); }
  if (a_ === 'pick-pad') { S.selPad = true; S.selThing = null; S.selKey = null; if (S.view !== 'director') setView('director'); if (NEAR.on) toggleNear(); stage.stayNear(padAt.x, padAt.y, padAt.z, 22); renderInspector(); renderThings(); syncStage(); }
  if (a_ === 'auto-pad') { delete rig().settings.takeoff; commit(); }
  if (act && act.dataset.act === 'del-key') delKey();
  if (act && act.dataset.act === 'split') splitShot();
  if (act && act.dataset.act === 'lens') { for (const q of shot().keys) q.focal = clamp(q.focal, rig().drone.focalMin, rig().drone.focalMax); commit(); return; }
  if (act && act.dataset.act === 'fly-again') { const q = sourceSamples(shot())[0]; seek(0); setMode('fly'); Object.assign(S.flyPose, q, { speed: 0 }); delete S.flyPose.t; FLY.home = { ...S.flyPose }; S.poseDirty = true; return toggleRecord(); }
  const turn = e.target.closest('[data-turn]'), lift = e.target.closest('[data-lift]');
  if (turn) { wholeShot({ turn: Number(turn.dataset.turn) }); return commit(); }
  if (lift) { wholeShot({ dy: Number(lift.dataset.lift) }); return commit(); }
  if (act && act.dataset.act === 'whole-shot') { S.selKey = null; S.selThing = null; S.selWalk = null; S.selPad = false; S.selShot = S.shotId; S.playing = false; if (S.view !== 'director') setView('director'); renderInspector(); renderThings(); right.querySelector('.ptbox')?.scrollIntoView({ block: 'nearest' }); return light(); }
  if (act && act.dataset.act === 'shot-done') { S.selShot = null; renderInspector(); return light(); }
  const tb = e.target.closest('button[data-tool], button[data-tool-do]'); if (tb) { if (S.draw) drawRoute(false); if (tools.act(tb) === 'indoors') { pickDrone(rig(), 'indoor'); commit(); toast('The drone is now a small, slow one that keeps 1 m from people. Change any of it in the Drone panel.'); } return; }
  if (act && act.dataset.act === 'draw-walk') return drawRoute(!S.draw);
  if (act && act.dataset.act === 'dup-thing') return dupThing();
  if (act && act.dataset.act === 'relink') { S.relink = S.selThing; $('#modelfile').click(); }
  if (act && act.dataset.act === 'del-thing') delThing();
  if (act && act.dataset.act === 'add-walk') addWalk();
  if (act && act.dataset.act === 'del-walk') { thing(S.selThing).walk.splice(S.selWalk, 1); S.selWalk = null; commit(); }
  if (act && act.dataset.act === 'clear-walk') { thing(S.selThing).walk = []; S.selWalk = null; commit(); }
  if (act && act.dataset.act === 'reset-source') {
    const sh = shot();
    sh.keys = simplify(sourceSamples(sh)); delete sh.smooth;
    sh.lookAt = null; S.selKey = null; S.t = 0; commit(); toast('Back to the flight as it was recorded.');
  }
  if (color) { thing(S.selThing)[color.dataset.field || 'color'] = color.dataset.color; commit(); }
  const fix = e.target.closest('[data-fix]');
  if (fix) return repair(Number(fix.dataset.fix));
  const ft = e.target.closest('[data-fixtrip]'), fv = e.target.closest('[data-fixview]');
  if (ft) return repairTrip(ft.dataset.fixtrip);
  if (fv) return repairView(Number(fv.dataset.fixview));
  if (e.target.closest('[data-fixall]')) return repair(null);
  if (issue) seek(Number(issue.dataset.seek));
});
right.addEventListener('toggle', (e) => { if (e.target.id === 'drone-box') S.droneOpen = e.target.open; }, true);

const tl = $('#timeline');
tl.addEventListener('pointerdown', (e) => {
  if (!$('.tl-inner') || S.mode === 'fly') return;
  const key = e.target.closest('.key');
  tl.setPointerCapture(e.pointerId);
  if (key) {
    const i = Number(key.dataset.i), sh = shot();
    drag = { type: 'key', i, moved: false, scale: i === sh.keys.length - 1 && i > 0 ? shotDuration(sh) * 1.35 : null };
    selectKey(i);
  } else { drag = { type: 'scrub' }; seek(timeAt(e)); }
});
tl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.type === 'scrub') return seek(timeAt(e));
  const sh = shot(), i = drag.i;
  if (i === 0) return; // a shot always starts at 0:00
  const lo = sh.keys[i - 1].t + 0.1, hi_ = i < sh.keys.length - 1 ? sh.keys[i + 1].t - 0.1 : 600;
  const reach = (tlDur() * 7) / $('.tl-inner').clientWidth, t = clamp(snapTo(marksIn(S.project, sh), Math.round(timeAt(e) * 20) / 20, reach), lo, hi_); // marks pull a keyframe onto them
  if (t === sh.keys[i].t) return;
  if (sh.live && i === sh.keys.length - 1) sh.live.P.time = r2(t); else { byHand(sh); ownTime(sh); if (sh.flow) retime(sh, r2(t)); else sh.keys[i].t = r2(t); }
  S.t = r2(t); drag.moved = true;
  light(); renderInspector();
});
const endDrag = () => { const d = drag; drag = null; if (d && d.type === 'key' && (d.moved || d.scale)) commit(); };
tl.addEventListener('pointerup', endDrag);
tl.addEventListener('pointercancel', endDrag);

window.addEventListener('keydown', (e) => {
  if (S.video) { if (e.code === 'Escape') stopVideo(true); e.preventDefault(); return; }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || dlg.open) return;
  if ((e.code === 'Enter' || e.code === 'Space') && e.target.matches?.('.card')) { e.preventDefault(); return e.target.click(); }
  if (e.code === 'Escape' && S.playAll) return document.fullscreenElement ? document.exitFullscreen() : leaveFilm(); // the first Esc only leaves full screen: the film plays on
  if (S.playAll && !e.ctrlKey && !e.metaKey && !e.altKey) { // a film is on: the keys move through the film, not the shot
    const k = e.code;
    if (k === 'Space') togglePlay(); else if (k === 'ArrowLeft') filmSeek(filmNow() - (e.shiftKey ? 1 : 5)); else if (k === 'ArrowRight') filmSeek(filmNow() + (e.shiftKey ? 1 : 5));
    else if (k === 'PageUp') filmScene(-1); else if (k === 'PageDown') filmScene(1); else if (k === 'Home') filmSeek(0); else if (k === 'KeyF') toggleFull(); else if (k === 'KeyV') swapFilm(); else if (S.view === 'director' && /^Key[WASDQERC]$/.test(k)) { /* these walk the Director's view: fly.js is listening */ } else if (k === 'KeyD') toggleFilmPip(); else if (k === 'KeyN') toggleNear(); else if (k === 'KeyM') addMark(); else return;
    return e.preventDefault();
  }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.code === 'KeyZ') { e.preventDefault(); return travel(e.shiftKey ? 1 : -1); }
  if (ctrl && e.code === 'KeyY') { e.preventDefault(); return travel(1); }
  if (ctrl && !e.altKey && /^Arrow/.test(e.code) && S.mode !== 'fly' && !S.board && nudge(e.code, e.shiftKey)) return e.preventDefault();
  if (ctrl && e.code === 'KeyD' && S.selThing && S.mode !== 'fly' && !S.board) { e.preventDefault(); return tools.on && tools.key('copy') ? undefined : dupThing(); }
  if (ctrl || e.altKey) return;
  if (e.code === 'KeyB' && S.mode !== 'fly') return setBoard(!S.board);
  if (S.board) { if (e.code === 'Space') { e.preventDefault(); $('#play-all').click(); } return; }
  if (e.code === 'KeyF') return setMode(S.mode === 'fly' ? 'plan' : 'fly');
  if (e.code === 'KeyV') return setView(S.view === 'director' ? 'drone' : 'director');
  if (e.code === 'KeyK') return FLY.prac ? undefined : addKey();
  if (e.code === 'KeyN') return toggleNear();
  if (e.key === '?') return keysDialog();
  if (tourAt >= 0 && e.code === 'Escape') return tour(-1);
  if (S.mode !== 'fly' && /^Digit[1-4]$/.test(e.code)) return viewSpot(+e.code.slice(5) - 1, e.shiftKey);
  if (e.code === 'KeyG' && S.mode !== 'fly') return frameSelection();
  if (e.code === 'KeyP' && S.mode !== 'fly') return droneHere();
  if (e.code === 'KeyM' && S.mode !== 'fly') return addMark();
  if (e.code === 'KeyH' && S.mode === 'fly') { PAD.overlay = !PAD.overlay; return savePad(); }
  if (S.mode === 'fly') { if (e.code === 'KeyR') toggleRecord(); else if (e.code === 'KeyT') rehearse(); else if (e.code === 'KeyG') practise(); else if (e.code === 'Escape' && FLY.prac) endPractice(); else if (e.code === 'Backspace') { e.preventDefault(); tryAgain(); } return; }
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'Escape') { if (tools.on) return tools.stop(); if (S.draw) return drawRoute(false); if (S.selShot) S.selShot = null; else if (S.selKey != null) S.selKey = null; else if (S.selWalk != null) S.selWalk = null; else if (S.selThing || S.selPad) { S.selThing = null; S.selPad = false; } else return; full(); } // one step back at a time
  else if (e.code === 'Delete' || e.code === 'Backspace') { if (tools.on && tools.key('remove')) return; if (S.selKey != null) delKey(); else if (S.selThing) delThing(); }
  else if (e.code === 'ArrowLeft') seek(S.t - (e.shiftKey ? 1 : 0.1));
  else if (e.code === 'ArrowRight') seek(S.t + (e.shiftKey ? 1 : 0.1));
  else if (e.code === 'Home') seek(0);
});
window.addEventListener('resize', () => { drawSpeed(); stage.invalidate(); });

// ---------------------------------------------------------------- an AI agent working along (agentlink.js, tools/mcp.mjs)

const AGENT = { link: null };
const jpeg = (cv) => cv.toDataURL('image/jpeg', 0.85).split(',')[1];
async function agentDoes(tool, a) {
  if (S.video) throw new Error('A video is being made. Wait until it is ready.');
  if (S.mode === 'fly' || S.rec) throw new Error('The person is flying right now. Wait until they are back in Plan.');
  if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = 0; commit(); } // what the person was doing by hand is finished first
  if (tool === 'pack') { const { files, missing } = await packFiles(S.project); return { film: S.project, models: Object.fromEntries(files.map((f) => [f.id, { file: f.file, data: f.data }])), missing }; }
  if (tool === 'load') { if (!validProject(a.film)) throw new Error('That is not a Swoopera film.'); await openData({ ...a.film, models: a.models }); return { say: `“${S.project.name}” is open.` }; }
  if (tool === 'undo') { if (hi <= 0) return { say: 'There is nothing to undo.' }; travel(-1); return { say: 'The last change is taken back.' }; }
  if (tool === 'play') {
    if (a.what === 'stop') { S.playing = false; S.playAll = false; full(); return { say: 'It has stopped.' }; }
    const sh = a.shot ? whichShot(a.shot) : a.what === 'film' ? S.project.shots[0] : shot(); if (!sh) throw new Error('There is no shot to play.');
    if (a.what === 'shot') { gotoShot(sh.id); S.playing = true; renderChrome(); } else playFrom(sh, a.what);
    return { say: `Playing ${a.what === 'film' ? 'the film' : a.what === 'scene' ? 'the scene' : sh.name}${document.hidden ? '. The Swoopera window is hidden, so it will play when it is looked at' : ''}.` };
  }
  if (tool === 'look') return agentLooks(a);
  const r = tool === 'map' ? useMap(S.project, a.scene, a.data) : runTool(S.project, tool, a), f = r.focus || {};
  if (r.fresh) loadProject(r.project, r.say, true);
  else if (r.changed) {
    S.project = knowMaps(r.project); S.playing = false; S.playAll = false; S.selKey = null; if (f.shot) { S.shotId = f.shot; S.t = 0; } else if (f.scene) { S.shotId = null; S.sceneId = f.scene; }
    if (f.thing) { S.selThing = f.thing; S.selWalk = null; } if (tool === 'map') lastLook = '';
    fixSelection(); commit();
  }
  return { say: r.say, data: r.data };
}
function whichShot(q) { const all = S.project.shots, low = String(q).trim().toLowerCase(), sh = all.find((s) => s.id === q) || all.find((s) => s.name.trim().toLowerCase() === low); if (!sh) throw new Error(`There is no shot “${q}”.`); return sh; }
// A picture for the agent. It is drawn at once, so it also works while the window is behind another one.
function agentLooks({ shot: q, time, view = 'drone', from }) {
  const sh = q ? whichShot(q) : shot(); if (!sh || !sh.keys.length) throw new Error('There is no shot to look at yet.');
  if (S.shotId !== sh.id || S.playAll || S.board) gotoShot(sh.id);
  S.playing = false; S.t = clamp(time ?? shotDuration(sh) / 2, 0, shotDuration(sh)); S.poseDirty = true;
  const now = S.view, spot = stage.viewpoint(), set = view === 'set', cv = document.createElement('canvas');
  if (set) {
    const P = D().samples, mid = (k) => (Math.min(...P.map((s) => s[k])) + Math.max(...P.map((s) => s[k]))) / 2, x = mid('x'), y = mid('y'), z = mid('z'), far = Math.max(14, ...P.map((s) => Math.hypot(s.x - x, s.y - y, s.z - z))) * 1.7;
    stage.goTo({ p: from || [x + far * 0.75, Math.max(y + far * 0.6, groundAt(x + far * 0.75, z + far) + 2), z + far * 0.85], t: [x, Math.max(groundAt(x, z), y * 0.5), z] });
  }
  if (now !== (set ? 'director' : 'drone')) { S.view = set ? 'director' : 'drone'; stage.setView(S.view); }
  try {
    syncStage(); const hour = hourAt(S.project, sh, S.t); stage.setTime(hour, true); lastHour = null; lastLook = '';
    stage.setPose(currentPose(), S.project, sh, aspectOf(S.project), storyNow());
    cv.width = 1024; cv.height = Math.round(1024 / aspectOf(S.project)); if (cv.height > 1024) { cv.width = Math.round(1024 * aspectOf(S.project)); cv.height = 1024; }
    if (!stage.grab(cv)) throw new Error('The picture could not be drawn.');
    if (!set) { const all = document.createElement('canvas'); stage.echo(all); cv.getContext('2d').drawImage(all, 0, 0, cv.width, cv.height); } // the drone's picture alone, without the small view in its corner
    else { const k = Math.min(1, 1280 / stage.canvas.width); cv.width = Math.round(stage.canvas.width * k); cv.height = Math.round(stage.canvas.height * k); cv.getContext('2d').drawImage(stage.canvas, 0, 0, cv.width, cv.height); }
  } finally { if (S.view !== now) { S.view = now; stage.setView(now); } if (set) stage.goTo(spot); syncStage(); renderChrome(); }
  return { say: `${sh.name} at ${f1(S.t)} s, ${set ? 'the set from outside, with the flight path. North is away from the camera unless you chose where to look from' : 'through the drone\'s camera'}.`, picture: jpeg(cv) };
}

// ---------------------------------------------------------------- start

let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* nothing saved, or not readable */ }
let welcome = '';
// Lola asked for the story film to be what opens. The first time this version runs in a browser it opens the
// example film, whatever was saved; a film of the user's own is kept as a copy and offered under New.
if (localStorage.getItem(SEEN) !== SEEN_NOW) {
  if (validProject(saved)) {
    const own = !looksLikeOldDemo(saved) && saved.name !== demoFilm().name;
    if (own || !localStorage.getItem(EARLIER)) { try { localStorage.setItem(EARLIER, JSON.stringify(saved)); } catch { /* no room for the copy */ } }
    welcome = own ? `The example film is open. Your film “${saved.name || 'Untitled'}” is kept: press Open to get it back.` : 'The example film is a new one. Press ▶ Film at the bottom.';
  }
  saved = null;
  try { localStorage.setItem(SEEN, SEEN_NOW); } catch { /* private window: it will simply open the example again */ }
}
const mine = validProject(saved);
S.project = knowMaps(tidyFilm(mine ? upgrade(saved) : EXAMPLES[0].make())); // the first example of the gallery is the one a new browser opens with
if (!S.project.id) S.project.id = uid() + uid();
try { if (!mine) localStorage.setItem(FRESH, S.project.id); if (localStorage.getItem(FRESH) === S.project.id) SHELF.born = JSON.stringify(S.project); } catch { /* it simply goes on the shelf */ }
fixSelection();
phoneOrDesk();
commit();
if (SHELF.born) { SHELF.born = history[hi]; clearTimeout(SHELF.timer); }
// a film put aside by an earlier version moves to "Your films"; its old copy goes only once the new one is safely there
try {
  const old = JSON.parse(localStorage.getItem(EARLIER));
  if (validProject(old)) { if (!old.id) old.id = uid() + uid(); tidyFilm(upgrade(old)); shelf.put(filmCard(old, JSON.stringify(old), Date.now() - 60000)).then(() => localStorage.removeItem(EARLIER), () => {}); }
} catch { /* none */ }
if (welcome) toast(welcome);
renderSpots();
try { if (localStorage.getItem('swoopera-tour') !== 'seen' && !navigator.webdriver) setTimeout(() => tour(0), 900); } catch { /* no tour */ }
stage.setWind(WIND.on);
if (placeOf(S.project, S.sceneId) === 'plain') lookAtPlace();
else if (PHONE.matches && heroOf(shot())) { const h = heroOf(shot()), at = thingAt(h, storyNow()); stage.stayNear(at.x, groundAt(at.x, at.z) + (at.y || 0) + 1.2, at.z, 22); } // a small, narrow picture would open on empty ground
window.swoopera = { agentDoes, tools, feel, droneHere, makeSheet, importMusic, musicDialog, addMark, padDialog, deepOf, TUNE, S, stage, derived, fly, PAD, importLog, clipImport, spaceImport, addSpace, addClipShot, importModel, saveFilm, openFilm, startVideo, demoFilm, setBoard, playFrom, gotoShot, seek, setView, thumbs }; // for testing from the browser console
AGENT.link = startAgentLink({ bar: $('#agent'), does: agentDoes, toast });
requestAnimationFrame(frame);
