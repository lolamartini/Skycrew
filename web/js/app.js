// Skycrew app: the screen (lists, inspector, timeline, dialogs) and the glue between the pieces.
// model.js = what a project is · path.js = flight maths · presets.js = ready-made moves
// stage.js = 3D drawing · fly.js = flying by hand · exporters.js = files for drones · outline.js = model shapes

import { uid, KINDS, dimsOf, COLORS, DRONES, ASPECTS, PACES, aspectOf, lensName, newThing, emptyProject, validProject, upgrade, shotDuration, bytesToBase64, base64ToBytes, modelIds, lookOf, FIGURES, HAIR_STYLES, HAIR_COLORS, SKIN_TONES } from './model.js';
import { outlineFill } from './outline.js';
import { clamp, poseAt, sampleShot, checkShot, simplify, retime, yawPitchTo, dirFromYawPitch, aimAt, groundAt, setWorld } from './path.js';
import { scenery, LOCATIONS, timeName } from './terrain.js';
import { PRESETS, defaults, compassName } from './presets.js';
import { ADAPTERS, canRun } from './exporters.js';
import { createStage } from './stage.js';
import { createFly, LAYOUTS } from './fly.js';
import { parseFlightLog, splitAt, smoothTolerance } from './flightlog.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (v) => Math.round(v * 100) / 100;
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const STORE = 'skycrew-project';
const IDLE = { x: 0, y: 3, z: 14, yaw: 0, pitch: -5, focal: 24, speed: 0 };

const S = { project: null, shotId: null, t: 0, selKey: null, selThing: null, selWalk: null, playAll: false, mode: 'plan', view: 'director', playing: false, rec: null, flyPose: null, poseDirty: true };
const derived = new Map();
let history = [], hi = -1, drag = null, lastT = -1, lastLook = '', padSeen = null;
// Controller choices belong to this computer, not to the film, so they live in the browser's own storage.
const PAD = { layout: 'game', invertY: false, overlay: true };
try { Object.assign(PAD, JSON.parse(localStorage.getItem('skycrew-pad')) || {}); } catch { /* keep the defaults */ }
if (!LAYOUTS[PAD.layout]) PAD.layout = 'game';
// Wind is also a per-computer choice: it makes Skycrew redraw continuously, which slower computers may not like.
const WIND = { on: localStorage.getItem('skycrew-wind') === 'on' }; // off unless switched on
const BOARD = { on: localStorage.getItem('skycrew-board') !== 'off' }; // the storyboard strip, shown unless hidden
const savePad = () => { try { localStorage.setItem('skycrew-pad', JSON.stringify(PAD)); } catch { /* not saved, still works */ } renderChrome(); };
const PAD_ART = `<svg viewBox="0 0 200 120" aria-hidden="true"><path d="M52 22h96c22 0 34 16 40 44 5 24 4 44-10 44-12 0-18-12-28-26H50c-10 14-16 26-28 26-14 0-15-20-10-44 6-28 18-44 40-44z" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.55)" stroke-width="2"/>
  <rect x="36" y="10" width="34" height="9" rx="4" class="hl"/><rect x="130" y="10" width="34" height="9" rx="4" class="hl"/>
  <circle cx="72" cy="72" r="13" class="hl"/><circle cx="128" cy="72" r="13" class="hl"/>
  <path d="M44 40h8v-8h8v8h8v8h-8v8h-8v-8h-8z" fill="rgba(255,255,255,.3)"/>
  <circle cx="150" cy="30" r="5" class="hl"/><circle cx="150" cy="58" r="5" class="hl"/><circle cx="136" cy="44" r="5" fill="rgba(255,255,255,.3)"/><circle cx="164" cy="44" r="5" fill="rgba(255,255,255,.3)"/></svg>`;
function padOverlay() {
  const L = LAYOUTS[PAD.layout], chip = (k, what) => `<div><kbd>${k}</kbd><span>${what}</span></div>`;
  return `<div class="pad"><div class="pad-col">${chip('L2', 'Zoom out')}${chip('L1', L.l1)}${chip('Left stick', L.left)}</div>${PAD_ART}
    <div class="pad-col right">${chip('R2', 'Zoom in')}${chip('R1', L.r1)}${chip('△', 'Record')}${chip('✕', 'Keyframe')}${chip('Right stick', L.right)}</div></div>
    <div class="pad-foot">${L.name} layout · change it below the picture · <kbd>H</kbd> hides this</div>`;
}

const shot = () => S.project.shots.find((s) => s.id === S.shotId) || null;
const thing = (id) => S.project.things.find((t) => t.id === id) || null;

// ---------------------------------------------------------------- project

function bake(sh, target) { // store the heading and tilt that look at the target, so unlocking the camera doesn't jump
  for (const k of sh.keys) { const yp = yawPitchTo(k, aimAt(target, k.t)); if (yp.yaw !== null) k.yaw = r2(yp.yaw); k.pitch = r2(yp.pitch); }
}
function makeShot(preset, targetId, P) {
  const target = thing(targetId);
  const c = target ? { x: target.x, z: target.z } : { x: 0, z: 0 }, lift = r2(groundAt(c.x, c.z));
  const built = preset.build(c, { ...defaults(preset), ...P }, S.project.drone, target);
  if (lift) for (const k of built.keys) k.y = r2(k.y + lift); // the subject is standing on a hill
  const sh = { id: uid(), name: preset.name + (target ? ' · ' + target.name : ''), lookAt: built.lookAt && target ? target.id : null, keys: built.keys };
  if (built.lookAt) bake(sh, target || { kind: 'person', x: 0, z: 0 });
  return sh;
}
function demoProject() {
  const p = emptyProject();
  p.name = 'My first film';
  S.project = p;
  const add = (kind, x, z, name, extra = {}) => { const t = { ...newThing(kind, x, z, p.things.length + 1), name, ...extra }; p.things.push(t); return t; };
  const hero = add('person', 0, 0, 'Hero', { color: COLORS[0], hair: 'bun', hairColor: HAIR_COLORS[2], glasses: true });
  add('person', -1.4, 0.8, 'Friend', { color: COLORS[2] });
  add('block', -17, -15, 'Cabin');
  add('tree', 14, -15, 'Pine', { size: 1.1 }); add('tree', 23, -4, 'Tall pine', { size: 1.5 }); add('tree', -13, 13, 'Young pine', { size: 0.8 });
  add('tree', 26, 9, 'Far pine', { size: 1.2 }); add('tree', -25, 3, 'West pine', { size: 1.3 });
  const runner = add('person', -20, 18, 'Runner', { color: COLORS[1], pace: 3, walk: [{ x: 10, z: 26 }, { x: 30, z: 14 }] });
  const P = (id) => PRESETS.find((q) => q.id === id);
  p.shots.push(makeShot(P('orbit'), hero.id, {}), makeShot(P('reveal'), hero.id, { from: 135 }), makeShot(P('follow'), runner.id, {}));
  return p;
}

function recompute(all = true) {
  setWorld(scenery(S.project.settings.location));
  const live = new Set();
  for (const s of S.project.shots) {
    live.add(s.id);
    if (!all && s.id !== S.shotId && derived.has(s.id)) continue;
    const samples = sampleShot(s, S.project.things);
    derived.set(s.id, { samples, issues: checkShot(samples, S.project) });
  }
  for (const id of derived.keys()) if (!live.has(id)) derived.delete(id);
}
const D = () => derived.get(S.shotId) || { samples: [], issues: [] };

function syncStage() {
  const d = D();
  stage.sync(S.project, shot(), d.samples, d.issues, { key: S.selKey, thing: S.selThing, walk: S.selWalk }, S.t);
  const look = S.project.settings.location + '@' + S.project.settings.time;
  if (look !== lastLook) { lastLook = look; stage.setTime(S.project.settings.time, true); }
  S.poseDirty = true;
}
// Quick update while something is being dragged: no list rebuilds.
function light(all = false) { recompute(all); syncStage(); renderTimeline(); renderChecks(); }
function full() { recompute(true); renderAll(); syncStage(); }
// A finished change: remember it for undo, save it, redraw everything.
function commit() {
  const j = JSON.stringify(S.project);
  if (j !== history[hi]) { history = history.slice(0, hi + 1); history.push(j); if (history.length > 120) history.shift(); hi = history.length - 1; }
  try { localStorage.setItem(STORE, j); } catch { /* storage full or blocked: the film still works, it just isn't auto-saved */ }
  full(); ensureModels();
}
function travel(step) {
  if (hi + step < 0 || hi + step >= history.length) return;
  hi += step;
  S.project = JSON.parse(history[hi]);
  try { localStorage.setItem(STORE, history[hi]); } catch { /* see commit */ }
  fixSelection(); full();
}
function fixSelection() {
  if (!shot()) S.shotId = S.project.shots[0] ? S.project.shots[0].id : null;
  const sh = shot();
  if (!sh || S.selKey == null || S.selKey >= sh.keys.length) S.selKey = null;
  if (!thing(S.selThing)) S.selThing = null;
  if (!S.selThing || !(thing(S.selThing).walk || [])[S.selWalk]) S.selWalk = null;
  S.t = clamp(S.t, 0, sh ? shotDuration(sh) : 0);
}
function loadProject(p, note) {
  S.project = upgrade(p); S.shotId = null; S.selKey = null; S.selThing = null; S.t = 0; S.playing = false;
  fixSelection(); commit();
  if (note) toast(note);
}

// ---------------------------------------------------------------- lists

function renderAll() {
  $('#proj-name').value = S.project.name;
  $('#aspect').value = S.project.settings.aspect;
  $('#undo').disabled = hi <= 0; $('#redo').disabled = hi >= history.length - 1;
  renderShots(); renderBoard(); renderThings(); renderScene(); renderInspector(); renderChecks(); renderTimeline(); renderChrome();
}
function renderShots() {
  $('#shots').innerHTML = S.project.shots.map((s, i) => {
    const n = (derived.get(s.id) || { issues: [] }).issues.length;
    return `<div class="card ${s.id === S.shotId ? 'on' : ''}" data-shot="${s.id}">
      <span class="num">${i + 1}</span><span class="nm">${esc(s.name)}</span>
      <span class="dur">${f1(shotDuration(s))}s</span>
      <span class="dot ${n ? 'bad' : 'ok'}" title="${n ? n + ' thing' + (n > 1 ? 's' : '') + ' to fix' : 'Looks flyable'}"></span>
      <button class="x" data-dup="${s.id}" title="Duplicate">⧉</button><button class="x" data-del="${s.id}" title="Delete shot">✕</button></div>`;
  }).join('') || '<p class="hint">No shots yet. Press <b>＋ New shot</b> to pick a camera move.</p>';
}
// The storyboard: one picture per shot, taken through the drone camera halfway through the shot.
// A picture is only retaken when something it shows has changed, and the stage takes them one per frame.
const boardPics = new Map();
function renderBoard() {
  const el = $('#board'), p = S.project, a = aspectOf(p), h = 54, w = Math.round(clamp(h * a, 30, 150));
  document.body.dataset.board = BOARD.on ? 'on' : 'off';
  if (!BOARD.on) return;
  const world = JSON.stringify([p.things, p.settings.location, p.settings.time, p.settings.aspect, modelIds(p).map((id) => stage.hasModel(id))]);
  const live = new Set();
  el.replaceChildren(...p.shots.map((sh, i) => {
    live.add(sh.id);
    let pic = boardPics.get(sh.id);
    if (!pic) { pic = { canvas: document.createElement('canvas'), sig: '' }; boardPics.set(sh.id, pic); }
    const sig = JSON.stringify([sh.keys, sh.lookAt]) + world;
    if (sig !== pic.sig) {
      pic.sig = sig;
      pic.canvas.width = w * 2; pic.canvas.height = h * 2;
      pic.canvas.style.width = w + 'px'; pic.canvas.style.height = h + 'px';
      const t = shotDuration(sh) / 2;
      if (sh.keys.length) stage.snapshot(pic.canvas, poseAt(sh, t, p.things), a, t);
    }
    const n = (derived.get(sh.id) || { issues: [] }).issues.length, b = document.createElement('button');
    b.className = 'cell' + (sh.id === S.shotId ? ' on' : ''); b.dataset.shot = sh.id;
    b.title = `${sh.name}: the drone camera halfway through the shot${n ? `. ${n} thing${n > 1 ? 's' : ''} to fix` : ''}`;
    b.innerHTML = `<span class="cap"><b>${i + 1}</b><span class="nm">${esc(sh.name)}</span><span class="dot ${n ? 'bad' : 'ok'}"></span></span><em>${f1(shotDuration(sh))}s</em>`;
    b.prepend(pic.canvas);
    return b;
  }));
  if (!p.shots.length) el.innerHTML = '<p class="hint">Your storyboard is empty. Each shot you make appears here as a picture.</p>';
  for (const id of boardPics.keys()) if (!live.has(id)) boardPics.delete(id);
}
function renderThings() {
  $('#things').innerHTML = S.project.things.map((t) => `<div class="card slim ${t.id === S.selThing ? 'on' : ''}" data-thing="${t.id}">
    <span class="ico">${KINDS[t.kind].icon}</span><span class="nm">${esc(t.name)}</span>
    ${t.kind === 'person' ? `<span class="sw" style="background:${esc(t.color)}"></span>` : ''}</div>`).join('') || '<p class="hint">Your set is empty.</p>';
}

function renderScene() {
  const st = S.project.settings;
  $('#scene').innerHTML = `${row('Location', `<select id="loc">${Object.entries(LOCATIONS).map(([id, L]) => `<option value="${id}" ${id === st.location ? 'selected' : ''}>${L.name}</option>`).join('')}</select>`)}
    ${row('Light', `<input type="range" id="tod" min="5" max="19.5" step="0.1" value="${st.time}"><output>${timeName(st.time)}</output>`)}
    <label class="onoff" title="Trees sway. Turn it off if Skycrew feels slow or your laptop gets warm."><input type="checkbox" id="wind" ${WIND.on ? 'checked' : ''}> Wind in the trees</label>
    <button id="speed" class="mini quiet" title="Times how long this computer takes to draw the picture">⏱ Measure drawing speed</button>`;
}

// ---------------------------------------------------------------- inspector

const row = (label, inner) => `<label class="row"><span>${label}</span>${inner}</label>`;
const slider = (f, label, v, min, max, step, out) => row(label, `<input type="range" data-f="${f}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${out}</output>`);
const num = (c, label, v, min, max, step, unit) => row(label, `<input type="number" data-c="${c}" min="${min}" max="${max}" step="${step}" value="${v}"><em>${unit}</em>`);
const outText = {
  'key.y': (v) => `${f1(v)} m`, 'key.focal': (v) => `${Math.round(v)} mm · ${lensName(v)}`,
  'key.yaw': (v) => `${Math.round(v)}° · ${compassName(v)}`, 'key.pitch': (v) => `${Math.round(v)}°`, 'thing.size': (v) => `× ${f1(v)}`, 'thing.turn': (v) => `${Math.round(v)}°`,
  'key.bend': (v) => (v < 0.15 ? 'stop and turn' : v < 0.75 ? 'tight' : v <= 1.25 ? 'natural' : 'wide sweep'),
  'shot.smooth': (v) => (v < 3 ? 'faithful' : v < 7 ? 'smooth' : 'flowing'),
};

function renderInspector() {
  const p = S.project, sh = shot(), d = p.drone, th = thing(S.selThing);
  let h = '';
  if (th) {
    h += `<section><h2>${KINDS[th.kind].icon} ${KINDS[th.kind].label}</h2>
      ${row('Name', `<input type="text" data-c="thing.name" value="${esc(th.name)}">`)}
      ${th.kind === 'model' ? `${num('thing.size', 'Scale', th.size || 1, 0.01, 1000, 0.1, '×')}
        ${slider('thing.turn', 'Turn', th.turn || 0, 0, 359, 1, outText['thing.turn'](th.turn || 0))}
        ${row('Flight check', `<select data-c="thing.solid"><option value="yes" ${th.solid !== false ? 'selected' : ''}>Keep the drone out of it</option><option value="no" ${th.solid === false ? 'selected' : ''}>Ignore it (a backdrop)</option></select>`)}
        <p class="hint">${f1(dimsOf(th).r * 2 * (th.size || 1))} m across and ${f1(dimsOf(th).h * (th.size || 1))} m tall. ${th.shape
          ? `The flight check follows its outline (the coral cage), which fills about ${Math.max(1, Math.round(outlineFill(th.shape) * 100))}% of the box around it, so the drone may pass through gaps and under arches.`
          : 'The flight check treats it as a box that size. Choose the file again to give it a closer outline.'}</p>
        ${stage.hasModel(th.model) ? '' : `<p class="warn">The file for this model (${esc(th.file || 'unknown')}) isn't on this computer, so it shows as a coral outline.</p>`}<button data-act="relink">Choose the file again</button>`
    : slider('thing.size', 'Size', th.size || 1, 0.5, 3, 0.1, outText['thing.size'](th.size || 1))}
      ${th.kind === 'person' ? (() => {
        const L = lookOf(th), sw = (field, list, cur) => `<span class="swatches">${list.map((c) => `<button class="sw ${c === cur ? 'on' : ''}" data-color="${c}" data-field="${field}" style="background:${c}"></button>`).join('')}</span>`;
        const pick = (field, list, cur) => `<select data-c="thing.${field}">${list.map((o) => `<option value="${o.id}" ${o.id === cur ? 'selected' : ''}>${o.label}</option>`).join('')}</select>`;
        return row('Clothes', sw('color', COLORS, th.color)) + row('Figure', pick('figure', FIGURES, L.figure))
          + row('Hair', pick('hair', L.figure === 'man' ? HAIR_STYLES.slice().reverse() : HAIR_STYLES, L.hair)) + row('Hair colour', sw('hairColor', HAIR_COLORS, L.hairColor))
          + row('Skin', sw('skin', SKIN_TONES, L.skin)) + row('Glasses', pick('glasses', [{ id: 'no', label: 'None' }, { id: 'yes', label: 'Round glasses' }], L.glasses ? 'yes' : 'no'));
      })() : ''}
      <p class="hint">Drag the arrows in the 3D view to move it.</p>
      ${th.kind === 'person' ? `<h2 class="sub2">Movement</h2>
        ${(th.walk || []).length ? row('Pace', `<select data-c="thing.pace">${PACES.map((q) => `<option value="${q.v}" ${q.v === (th.pace || 1.4) ? 'selected' : ''}>${q.label} · ${q.v} m/s</option>`).join('')}</select>`) : ''}
        <p class="hint">${(th.walk || []).length ? `Moves through ${th.walk.length} point${th.walk.length > 1 ? 's' : ''} from the start of every shot. Click a white disc to move it.` : 'Stands still. Add a walk point and they will move there during each shot.'}</p>
        <div class="pair"><button data-act="add-walk">＋ Add walk point</button>${S.selWalk != null ? '<button data-act="del-walk">Remove this point</button>' : (th.walk || []).length ? '<button data-act="clear-walk">Stand still</button>' : ''}</div>` : ''}
      <button data-act="del-thing" class="danger">Remove from set</button></section>`;
  }
  if (sh) {
    const k = S.selKey != null ? sh.keys[S.selKey] : null;
    h += `<section><h2>Shot</h2>
      ${row('Name', `<input type="text" data-c="shot.name" value="${esc(sh.name)}">`)}
      ${row('Keep camera on', `<select data-c="shot.lookAt"><option value="">Nobody (aim by hand)</option>${p.things.map((t) => `<option value="${t.id}" ${t.id === sh.lookAt ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
      ${num('shot.duration', 'Length', f1(shotDuration(sh)), 1, 600, 0.5, 's')}
      <p class="hint">Changing the length stretches the whole move: longer means slower and smoother.</p>
      <button data-act="split" title="Move the playhead to the moment first">✂ Cut into two shots here</button>
      ${sh.source ? `<h2 class="sub2">Shape the flight</h2>
        ${slider('shot.smooth', 'Smoothness', sh.smooth ?? 2.5, 0, 10, 0.5, outText['shot.smooth'](sh.smooth ?? 2.5))}
        <p class="hint">${sh.keys.length} knots. Slide right for a smoother, simpler path, left to follow the ${sh.source.kind === 'log' ? 'real flight' : 'recording'} more closely. The faint white line is the flight as it was flown. Sliding redraws the path from it, so do this before moving knots by hand.</p>
        <p class="hint">Then shape it: <b>＋ Keyframe</b> adds a knot at the playhead, drag knots in the 3D view, and each knot has a <b>Bend</b>. Duplicate the shot (⧉) to keep a variation.</p>
        <button data-act="reset-source">Back to the original ${sh.source.kind === 'log' ? 'flight' : 'recording'}</button>` : ''}</section>`;
    if (k) {
      const fixed = d.focalMin === d.focalMax;
      h += `<section><h2><span class="dia"></span> Keyframe ${S.selKey + 1} of ${sh.keys.length}</h2>
        ${S.selKey === 0 ? row('Time', '<em class="wide">start of the shot</em>') : num('key.t', 'Time', k.t, 0.1, 600, 0.1, 's')}
        ${slider('key.y', 'Height', k.y, 0.5, Math.max(60, p.settings.ceiling), 0.5, outText['key.y'](k.y))}
        ${fixed ? row('Lens', `<em class="wide">${d.focalMin} mm, fixed on this drone</em>`) : slider('key.focal', 'Lens', clamp(k.focal, d.focalMin, d.focalMax), d.focalMin, d.focalMax, 1, outText['key.focal'](k.focal))}
        ${S.selKey === 0 || S.selKey === sh.keys.length - 1 ? '' : slider('key.bend', 'Bend', k.bend ?? 1, 0, 2, 0.05, outText['key.bend'](k.bend ?? 1))}
        ${sh.lookAt ? '' : slider('key.yaw', 'Facing', k.yaw, 0, 359, 1, outText['key.yaw'](k.yaw)) + slider('key.pitch', 'Tilt', k.pitch, -90, 30, 1, outText['key.pitch'](k.pitch))}
        <p class="hint">${f1(Math.abs(k.x))} m ${k.x >= 0 ? 'east' : 'west'}, ${f1(Math.abs(k.z))} m ${k.z <= 0 ? 'north' : 'south'} of take-off. Drag the arrows in the 3D view to move it.</p>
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
      ${num('drone.focalMin', 'Widest lens', d.focalMin, 8, 400, 1, 'mm')}
      ${num('drone.focalMax', 'Longest lens', d.focalMax, 8, 400, 1, 'mm')}
      ${num('set.ceiling', 'Ceiling', p.settings.ceiling, 5, 500, 5, 'm')}
      ${num('set.safeDistance', 'Stay clear of people', p.settings.safeDistance, 0, 50, 0.5, 'm')}
      <p class="hint">Starting numbers for a typical drone; change them to match yours. 120 m is a common legal ceiling: check the rules where you fly.</p>
    </details></section>`;
  $('#insp').innerHTML = h;
}
function renderChecks() {
  const sh = shot(), list = D().issues;
  $('#checks').innerHTML = !sh || !sh.keys.length ? '' : `<section><h2>Flight check</h2>${list.length
    ? list.map((q) => `<button class="issue" data-seek="${q.from}"><b>${fmtT(q.from)}${q.to - q.from > 0.15 ? '–' + fmtT(q.to) : ''}</b>${esc(q.message)}</button>`).join('')
    : '<p class="okay">✓ This shot looks flyable for this drone.</p>'}</section>`;
  const el = document.querySelector(`#shots [data-shot="${S.shotId}"] .dot`);
  if (el) el.className = 'dot ' + (list.length ? 'bad' : 'ok');
}

function applyField(f, el) {
  const p = S.project, sh = shot(), v = el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
  const [group, name] = f.split('.');
  if ((el.type === 'number' || el.type === 'range') && !Number.isFinite(v)) return;
  if (group === 'key') {
    const k = sh.keys[S.selKey];
    if (!k) return;
    if (name === 't') {
      k.t = r2(clamp(v, 0.1, 600));
      sh.keys.sort((a, b) => a.t - b.t);
      sh.keys.forEach((q, i) => { if (i && q.t <= sh.keys[i - 1].t) q.t = r2(sh.keys[i - 1].t + 0.1); });
      S.selKey = sh.keys.indexOf(k); S.t = k.t;
    } else k[name] = v;
  } else if (group === 'shot') {
    if (name === 'name') sh.name = v.trim() || 'Shot';
    else if (name === 'duration') { retime(sh, clamp(v, 1, 600)); S.t = S.selKey != null ? sh.keys[S.selKey].t : Math.min(S.t, shotDuration(sh)); }
    else if (name === 'smooth') { sh.smooth = v; sh.keys = simplify(sourceSamples(sh), smoothTolerance(v), 60); S.selKey = null; S.t = Math.min(S.t, shotDuration(sh)); }
    else if (name === 'lookAt') { const old = thing(sh.lookAt); if (!v && old) bake(sh, old); sh.lookAt = v || null; }
  } else if (group === 'thing') {
    const th = thing(S.selThing);
    if (!th) return;
    if (name === 'figure') delete th.hair; // each figure starts with a hairstyle of its own
    th[name] = name === 'name' ? v.trim() || KINDS[th.kind].label : name === 'pace' ? Number(v) : name === 'solid' || name === 'glasses' ? v === 'yes' : name === 'size' ? clamp(v || 1, 0.01, 1000) : v;
  } else if (group === 'drone') {
    if (name === 'profile') Object.assign(p.drone, { profile: v }, DRONES[v]);
    else { p.drone[name] = v; if (p.drone.focalMax < p.drone.focalMin) p.drone[name === 'focalMin' ? 'focalMax' : 'focalMin'] = v; }
  } else if (group === 'set') p.settings[name] = v;
}

// ---------------------------------------------------------------- timeline

const tlDur = () => (drag && drag.scale) || Math.max(shotDuration(shot() || { keys: [] }), 1);
function renderTimeline() {
  const tl = $('#timeline'), sh = shot();
  if (!sh || !sh.keys.length) { tl.innerHTML = '<div class="tl-empty">Fly or frame the drone, then press <b>＋ Keyframe</b> to start a shot.</div>'; return; }
  const dur = tlDur(), pc = (t) => (t / dur) * 100;
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => dur / s <= 12) || 120;
  let ticks = '';
  for (let t = 0; t <= dur + 1e-6; t += step) ticks += `<i class="tick" style="left:${pc(t)}%"><b>${t % 1 ? t.toFixed(1) : t}s</b></i>`;
  tl.innerHTML = `<div class="tl-inner"><canvas class="tl-speed"></canvas>${ticks}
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
  const lim = S.project.drone.maxSpeed, top = Math.max(lim * 1.25, ...samples.map((s) => s.hSpeed));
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
function seek(t) { S.t = clamp(t, 0, shotDuration(shot() || { keys: [] })); S.playing = false; renderChrome(); }
function selectKey(i) {
  const sh = shot();
  S.selKey = i; S.selThing = null; S.selWalk = null;
  if (i != null && sh.keys[i]) { S.t = sh.keys[i].t; S.playing = false; }
  renderInspector(); renderThings(); light(); renderChrome();
}

// ---------------------------------------------------------------- actions

function addKey() {
  let sh = shot();
  if (!sh) { sh = { id: uid(), name: `Shot ${S.project.shots.length + 1}`, lookAt: null, keys: [] }; S.project.shots.push(sh); S.shotId = sh.id; }
  const pose = S.mode === 'fly' ? S.flyPose : currentPose();
  const k = { t: r2(S.t), x: r2(pose.x), y: r2(pose.y), z: r2(pose.z), yaw: r2(pose.yaw), pitch: r2(pose.pitch), focal: r2(pose.focal) };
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
function delKey() {
  const sh = shot();
  if (!sh || S.selKey == null || sh.keys.length < 2) return;
  sh.keys.splice(S.selKey, 1);
  const off = sh.keys[0].t;
  if (off > 0) for (const k of sh.keys) k.t = r2(k.t - off);
  S.selKey = null; fixSelection(); commit();
}
function addWalk() {
  const th = thing(S.selThing);
  if (!th) return;
  th.walk = th.walk || []; th.pace = th.pace || 1.4;
  const a = th.walk[th.walk.length - 1] || th, b = th.walk[th.walk.length - 2] || (th.walk.length ? th : { x: a.x - 1, z: a.z });
  const len = Math.hypot(a.x - b.x, a.z - b.z) || 1;
  th.walk.push({ x: r2(a.x + ((a.x - b.x) / len) * 8), z: r2(a.z + ((a.z - b.z) / len) * 8) });
  S.selWalk = th.walk.length - 1; S.selKey = null; S.t = 0;
  commit(); toast('Walk point added. Drag its arrows to place it.');
}
function delThing() {
  const id = S.selThing;
  if (!id) return;
  for (const s of S.project.shots) if (s.lookAt === id) { bake(s, thing(id)); s.lookAt = null; }
  S.project.things = S.project.things.filter((t) => t.id !== id);
  S.selThing = null; commit();
}
function setMode(m) {
  if (m === S.mode) return;
  if (S.rec) stopRecording();
  S.mode = m; S.playing = false;
  if (m === 'fly') { S.flyPose = { ...currentPose(), speed: 0 }; setView('drone'); }
  fly.setActive(m === 'fly');
  renderChrome(); S.poseDirty = true;
}
function setView(v) { S.view = v; stage.setView(v); syncStage(); renderChrome(); }
function toggleRecord() {
  if (S.rec) return stopRecording();
  S.rec = { t: 0, acc: 0, samples: [{ t: 0, ...S.flyPose }] };
  renderChrome(); toast('Recording your flight. Press Record again to stop.');
}
function stopRecording() {
  const rec = S.rec;
  S.rec = null;
  if (!rec || rec.t < 1.5) { renderChrome(); return toast('That take was too short to keep.'); }
  rec.samples.push({ t: rec.t, ...S.flyPose });
  const n = S.project.shots.filter((s) => s.name.startsWith('Flown take')).length + 1;
  // The recording itself is kept beside the keyframes, so the shot can always be compared with what was really flown.
  // A real drone's flight log can come in the same way: as a `source` with samples [t, x, y, z, yaw, pitch, focal].
  const source = { kind: 'sim', rate: 10, samples: rec.samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal].map(r2)) };
  const sh = { id: uid(), name: `Flown take ${n}`, lookAt: null, keys: simplify(rec.samples), source };
  S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0;
  S.mode = 'plan'; fly.setActive(false);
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
  b.id = uid();
  S.project.shots.splice(S.project.shots.indexOf(sh), 1, a, b);
  S.shotId = b.id; S.selKey = null; S.t = 0; S.playing = false; commit();
  toast(`Cut at ${fmtT(T)}. The drone now eases to a stop at the cut; Undo joins them again.`);
}
// A real drone's flight log becomes a shot, with the log kept as its original.
async function importLog(file) {
  try {
    const log = parseFlightLog(await file.text());
    const source = { kind: 'log', name: file.name, rate: 10, samples: log.samples.map((q) => [q.t, q.x, q.y, q.z, q.yaw, q.pitch, q.focal]) };
    const sh = { id: uid(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Imported flight', lookAt: null, keys: simplify(log.samples, smoothTolerance(5), 60), smooth: 5, source }; // real logs are jittery, so start smoother than a simulator take
    if (log.home && S.project.settings.home.lat == null) S.project.settings.home = { lat: r6(log.home.lat), lon: r6(log.home.lon) };
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0; commit();
    toast(`Imported ${f1(log.duration)}s of flight as ${sh.keys.length} knots.${log.notes.length ? ' Note: ' + log.notes.join('; ') + '.' : ''}`);
  } catch (err) { toast(err.message || "Skycrew couldn't read that flight log."); }
}
const r6 = (v) => Math.round(v * 1e6) / 1e6;

// Imported 3D models are big, so the files are kept in this browser's own storage (IndexedDB), not inside the film.
const modelStore = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open('skycrew', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('models');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('models', mode), rq = fn(tx.objectStore('models')); tx.oncomplete = () => res(rq.result); tx.onerror = () => rej(tx.error); };
});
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
  } catch { S.relink = null; toast("Skycrew couldn't read that model. It needs a .glb file (glTF binary) without Draco or Meshopt compression."); }
}

// A saved film carries its 3D models inside it (as text), so it opens complete on another computer.
async function saveFilm() {
  const p = S.project, json = JSON.stringify(p, null, 1), parts = [json.slice(0, json.lastIndexOf('}')).trimEnd()], missing = [];
  let n = 0, bytes = 0;
  for (const id of modelIds(p)) {
    const th = p.things.find((t) => t.model === id);
    let buf = loose.get(id);
    try { buf = buf || await modelStore('readonly', (s) => s.get(id)); } catch { /* treated as missing */ }
    if (!buf) { missing.push(th.file || th.name); continue; }
    parts.push(`${n++ ? ',' : ',\n "models": {'}\n  ${JSON.stringify(id)}: {"file": ${JSON.stringify(th.file || '')}, "data": "`, bytesToBase64(new Uint8Array(buf)), '"}');
    bytes += buf.byteLength;
  }
  parts.push(n ? '\n }\n}' : '\n}');
  download((p.name.replace(/[^\w\- ]+/g, '').trim() || 'film') + '.skycrew.json', parts);
  toast(`Saved to your Downloads folder${n ? `, with ${n} 3D model${n > 1 ? 's' : ''} inside (${f1(bytes / 1048576)} MB)` : ''}.${missing.length ? ` Not included, because the file isn't on this computer: ${missing.join(', ')}.` : ''}`);
}
async function openFilm(file) {
  try {
    const p = JSON.parse(await file.text()), packed = p.models || {};
    delete p.models; // the files go to this browser's storage; the film itself stays small
    if (!validProject(p)) throw new Error('not a Skycrew film');
    let n = 0, bad = 0;
    for (const [id, m] of Object.entries(packed)) {
      try {
        const buffer = base64ToBytes(m.data).buffer;
        if (!stage.hasModel(id)) await stage.addModel(id, buffer);
        asked.add(id); n++;
        try { await modelStore('readwrite', (s) => s.put(buffer, id)); } catch { loose.set(id, buffer); }
      } catch { bad++; }
    }
    loadProject(p, `Opened ${p.name}${n ? ` with ${n} 3D model${n > 1 ? 's' : ''}` : ''}.${bad ? ` ${bad} model${bad > 1 ? 's' : ''} inside it could not be read.` : ''} Undo brings the old film back.`);
  } catch { toast("That file isn't a Skycrew film (.skycrew.json)."); }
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
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------------------------------------------------------------- dialogs

const dlg = $('#dlg');
function openDialog(html) { dlg.innerHTML = `<button class="close" data-close title="Close">✕</button>${html}`; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

function presetDialog(pid = 'orbit', P = null) {
  const preset = PRESETS.find((p) => p.id === pid), vals = P || defaults(preset), things = S.project.things;
  const firstPerson = things.find((t) => t.kind === 'person') || things[0];
  const target = dlg.dataset.target && thing(dlg.dataset.target) ? dlg.dataset.target : firstPerson ? firstPerson.id : '';
  const noZoom = preset.needsZoom && S.project.drone.focalMin === S.project.drone.focalMax;
  openDialog(`<h1>New shot</h1><p class="sub">Pick a camera move. You can reshape every part of it afterwards.</p>
    <div class="gallery">${PRESETS.map((p) => `<button class="tile ${p.id === pid ? 'on' : ''}" data-preset="${p.id}"><span class="glyph">${p.icon}</span><b>${p.name}</b></button>`).join('')}</div>
    <p class="blurb">${preset.blurb}</p>
    <div class="form" id="preset-form">
      ${row('Around', `<select id="p-target">${things.map((t) => `<option value="${t.id}" ${t.id === target ? 'selected' : ''}>${esc(t.name)}</option>`).join('') || '<option value="">The middle of the set</option>'}</select>`)}
      ${preset.params.map((p) => row(p.label, `<input type="range" data-p="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${vals[p.key]}"><output>${p.compass ? compassName(vals[p.key]) : vals[p.key] + ' ' + p.unit}</output>`)).join('')}
    </div>
    ${noZoom ? '<p class="warn">Your drone has a fixed lens, so this move will not zoom. Pick a zoom drone in the Drone panel first.</p>' : ''}
    <div class="buttons"><button data-blank>Start from scratch instead</button><button data-log title="A CSV flight log from a real drone">Import a flight log…</button><span class="grow"></span><button class="primary" data-create="${pid}">Create shot</button></div>`);
}
dlg.addEventListener('input', (e) => {
  const key = e.target.dataset.p;
  if (!key) return;
  const tile = $('.tile.on', dlg), p = PRESETS.find((q) => q.id === tile.dataset.preset).params.find((q) => q.key === key);
  e.target.nextElementSibling.textContent = p.compass ? compassName(+e.target.value) : `${e.target.value} ${p.unit}`;
});
dlg.addEventListener('change', (e) => {
  if (e.target.id === 'p-target') dlg.dataset.target = e.target.value;
  if (e.target.dataset.home) {
    const v = e.target.value.trim() === '' ? null : Number(e.target.value);
    S.project.settings.home[e.target.dataset.home] = Number.isFinite(v) ? v : null;
    commit(); exportDialog();
  }
});
dlg.addEventListener('click', (e) => {
  const tile = e.target.closest('[data-preset]'), create = e.target.closest('[data-create]'), run = e.target.closest('[data-run]');
  if (tile) return presetDialog(tile.dataset.preset);
  if (e.target.closest('[data-copy]')) { const box = $('#speed-line'); box.select(); (navigator.clipboard ? navigator.clipboard.writeText(box.value) : Promise.reject()).then(() => toast('Copied.'), () => toast('Select the line and press Ctrl+C.')); return; }
  if (e.target.closest('[data-video]')) { const a = [$('#v-scope').value, Number($('#v-size').value), $('#v-type').value]; dlg.close(); startVideo(...a); return; }
  if (e.target.closest('[data-log]')) { dlg.close(); $('#logfile').click(); return; }
  if (e.target.closest('[data-blank]')) {
    const sh = { id: uid(), name: `Shot ${S.project.shots.length + 1}`, lookAt: null, keys: [] };
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0;
    dlg.close(); addKey(); return;
  }
  if (create) {
    const preset = PRESETS.find((p) => p.id === create.dataset.create), P = {};
    for (const el of dlg.querySelectorAll('[data-p]')) P[el.dataset.p] = Number(el.value);
    const sh = makeShot(preset, $('#p-target').value, P);
    S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.selThing = null; S.t = 0;
    dlg.close(); commit(); S.playing = true; renderChrome();
    return;
  }
  if (run) {
    const a = ADAPTERS.find((q) => q.id === run.dataset.run), sh = shot();
    if (a.scope === 'shot' && (!sh || sh.keys.length < 2)) return toast('Pick a shot with at least two keyframes first.');
    const out = a.run(S.project, sh);
    download(out.filename, out.text); toast(`Saved ${out.filename} to your Downloads folder.`);
  }
});
function exportDialog() {
  const p = S.project, sh = shot(), home = p.settings.home;
  const total = p.shots.reduce((n, s) => n + (derived.get(s.id) || { issues: [] }).issues.length, 0);
  openDialog(`<h1>Export for drone</h1><p class="sub">Turn your shots into files that drone software can read.</p>
    ${total ? `<p class="warn">The flight check still lists ${total} thing${total > 1 ? 's' : ''} to fix. Exported files will include those problems.</p>` : ''}
    <div class="adapters">${ADAPTERS.map((a) => `<div class="adapter"><div><b>${a.name}</b>${a.experimental ? '<span class="tag">experimental</span>' : ''}
      <p>${a.blurb}</p><small>${a.scope === 'film' ? `All ${p.shots.length} shots in one file` : `This shot only: ${sh ? esc(sh.name) : 'none selected'}`}</small></div>
      <button class="primary" data-run="${a.id}" ${canRun(a, p) ? '' : 'disabled title="Needs the take-off point below"'}>Download</button></div>`).join('')}</div>
    <div class="form"><h2>Take-off point</h2>
      <p class="hint">Where on Earth the middle of your set is. Only needed for MAVLink files. Find it by right-clicking the spot in a maps app.</p>
      ${row('Latitude', `<input type="number" step="any" data-home="lat" value="${home.lat ?? ''}" placeholder="for example 40.4168">`)}
      ${row('Longitude', `<input type="number" step="any" data-home="lon" value="${home.lon ?? ''}" placeholder="for example -3.7038">`)}</div>
    <p class="warn">Skycrew has not been flown on a real drone yet. Try every file in a simulator first, keep the drone in sight, and follow your local flying rules. North in Skycrew is true north on the map.</p>`);
}

// How fast this computer draws the picture. The stage times real draws, so the answer does not depend on the
// screen's refresh rate or on whether the window is being throttled.
function speedDialog() {
  toast('Measuring…');
  setTimeout(() => {
    const m = stage.measure();
    if (!m) return toast('Nothing to measure yet.');
    const fine = m.both <= 16, okMove = m.moving <= 16;
    const line = `Skycrew speed: ${m.location}, ${m.both} ms both views (director ${m.director}, drone ${m.drone}, moving ${m.moving}), ${m.width}×${m.height} px at ×${m.pixelRatio}, ${Math.round(m.triangles / 1000)}k triangles, wind ${WIND.on ? 'on' : 'off'}, ${m.gpu}`;
    openDialog(`<h1>Drawing speed</h1><p class="sub">${esc(m.location)}, as it is on screen now (${m.width} × ${m.height} pixels).</p>
      <div class="speed ${fine ? 'good' : 'slow'}"><b>${m.both} ms</b><span>to draw both views once. ${fine ? `Comfortable: under the 16 ms a screen allows at 60 pictures a second.` : `Over the 16 ms a screen allows at 60 pictures a second, so movement will look less smooth (about ${Math.round(1000 / m.both)} pictures a second).`}</span></div>
      <div class="form">
        ${row("Director's view alone", `<em class="wide">${m.director} ms</em>`)}
        ${row('Drone camera alone', `<em class="wide">${m.drone} ms</em>`)}
        ${row('While things move', `<em class="wide">${m.moving} ms, shadows redrawn too${okMove ? '' : ' (over 16 ms)'}</em>`)}
        ${row('Scene', `<em class="wide">${Math.round(m.triangles / 1000).toLocaleString()} thousand triangles</em>`)}
        ${row('Graphics', `<em class="wide">${esc(m.gpu)}</em>`)}
      </div>
      <p class="hint">Each number is the middle one of 24 timed draws. A smaller window draws faster. Skycrew only draws when something changes, so this matters while you play, fly or drag.</p>
      <textarea id="speed-line" readonly rows="3">${esc(line)}</textarea>
      <div class="buttons"><span class="grow"></span><button data-copy>Copy this line</button><button class="primary" data-close>Done</button></div>`);
  }, 60);
}

// ---------------------------------------------------------------- preview video
// The film is played once through the drone camera while the browser records the picture into a video file.
// It records in real time, so a one-minute film takes one minute.
const VIDEO_TYPES = [['video/mp4;codecs=avc1.640028', 'mp4', 'MP4 (plays almost everywhere)'], ['video/mp4', 'mp4', 'MP4 (plays almost everywhere)'], ['video/webm;codecs=vp9', 'webm', 'WebM'], ['video/webm', 'webm', 'WebM']];
const videoTypes = () => (window.MediaRecorder ? VIDEO_TYPES.filter((v, i, all) => MediaRecorder.isTypeSupported(v[0]) && all.findIndex((q) => q[1] === v[1] && MediaRecorder.isTypeSupported(q[0])) === i) : []);
const videoSize = (long, a) => { const even = (v) => Math.max(2, Math.round(v / 2) * 2); return a >= 1 ? { w: long, h: even(long / a) } : { w: even(long * a), h: long }; };
function videoDialog() {
  const p = S.project, sh = shot(), a = aspectOf(p), types = videoTypes(), total = p.shots.reduce((n, s) => n + shotDuration(s), 0);
  if (!p.shots.some((s) => s.keys.length > 1)) return toast('Make a shot first: there is nothing to film yet.');
  const size = (long) => { const z = videoSize(long, a); return `<option value="${long}">${z.w} × ${z.h}${long === 1280 ? ' (HD, smaller file)' : ' (Full HD)'}</option>`; };
  openDialog(`<h1>Save a preview video</h1><p class="sub">The film as the drone camera sees it, as a video file you can share or drop into an edit.</p>
    ${types.length ? `<div class="form">
      ${row('Film', `<select id="v-scope"><option value="film">The whole film: ${p.shots.length} shot${p.shots.length > 1 ? 's' : ''}, ${fmtT(total)}</option>${sh && sh.keys.length > 1 ? `<option value="shot">This shot only: ${esc(sh.name)}, ${fmtT(shotDuration(sh))}</option>` : ''}</select>`)}
      ${row('Picture', `<select id="v-size">${size(1280)}${size(1920)}</select>`)}
      ${row('File type', `<select id="v-type">${types.map((t) => `<option value="${t[0]}">${t[2]}</option>`).join('')}</select>`)}</div>
      <p class="hint">Skycrew plays the film once and records it as it plays, so this takes as long as the film. Keep this window in front until it finishes; recording pauses if you switch away. The video shows the picture only, without the frame lines or numbers${WIND.on ? '' : ', and the trees stand still unless Wind is on'}.</p>
      <div class="buttons"><span class="grow"></span><button class="primary" data-video>● Record the video</button></div>`
    : '<p class="warn">This browser cannot record video. A current Chrome, Edge or Firefox can.</p>'}`);
}
function startVideo(scope, long, type) {
  const p = S.project, size = videoSize(long, aspectOf(p)), kind = VIDEO_TYPES.find((v) => v[0] === type);
  if (S.mode === 'fly') setMode('plan');
  const first = scope === 'film' ? p.shots[0] : shot();
  S.shotId = first.id; S.selKey = null; S.selThing = null; S.selWalk = null; S.t = 0; S.playing = false; S.playAll = scope === 'film';
  const total = scope === 'film' ? p.shots.reduce((n, s) => n + shotDuration(s), 0) : shotDuration(first);
  const v = S.video = { chunks: [], total, done: 0, size, ext: kind[1], cancelled: false, view: S.view };
  setView('drone'); stage.setCapture(size); full();
  document.body.dataset.video = 'on';
  $('#video-bar').hidden = false;
  try {
    v.rec = new MediaRecorder(stage.canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: long > 1280 ? 16e6 : 9e6 });
  } catch { endVideo(); return toast('This browser could not start recording that kind of video. Try the other file type.'); }
  v.rec.ondataavailable = (e) => { if (e.data.size) v.chunks.push(e.data); };
  v.rec.onstop = () => {
    const blob = new Blob(v.chunks, { type: type.split(';')[0] }), ok = !v.cancelled && blob.size > 0;
    endVideo();
    if (ok) { download(`${p.name.replace(/[^\w\- ]+/g, '').trim() || 'film'}${scope === 'film' ? '' : ' - ' + first.name.replace(/[^\w\- ]+/g, '').trim()}.${v.ext}`, blob); toast(`Video saved to your Downloads folder: ${fmtT(total)}, ${f1(blob.size / 1048576)} MB.`); }
    else toast(v.cancelled ? 'Recording cancelled. Nothing was saved.' : 'The recording came out empty. Try the other file type.');
  };
  // let the first picture reach the screen before the recorder starts, so the video does not open on black
  requestAnimationFrame(() => requestAnimationFrame(() => { if (S.video !== v) return; v.rec.start(1000); S.playing = true; S.poseDirty = true; }));
}
function stopVideo(cancelled) {
  const v = S.video;
  if (!v || v.stopping) return;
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
  if (!v || v.stopping || v.rec.state === 'inactive') return;
  if (document.hidden) { v.rec.pause(); v.resume = S.playing; S.playing = false; } else { v.rec.resume(); S.playing = v.resume !== false; }
});

// ---------------------------------------------------------------- chrome (buttons, labels, overlays)

function renderChrome() {
  const fly_ = S.mode === 'fly', a = aspectOf(S.project), pip = $('#pip');
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === S.mode);
  document.body.dataset.mode = S.mode; document.body.dataset.view = S.view;
  $('#play').textContent = S.playing ? '⏸' : '▶';
  $('#play').disabled = $('#rewind').disabled = $('#play-all').disabled = fly_;
  $('#record').hidden = !fly_;
  $('#board-toggle').classList.toggle('on', BOARD.on);
  $('#record').textContent = S.rec ? '■ Stop recording' : '● Record flight';
  $('#record').classList.toggle('live', !!S.rec);
  $('#rec').hidden = !S.rec;
  $('#view-label').textContent = S.view === 'director' ? "Director's view" : 'Drone camera';
  $('#pip-label').textContent = S.view === 'director' ? 'Drone camera' : "Director's view";
  const pa = S.view === 'director' ? a : 16 / 9;
  pip.style.aspectRatio = String(pa);
  if (pa >= 1) { pip.style.width = 'clamp(200px, 32%, 440px)'; pip.style.height = 'auto'; } else { pip.style.height = 'min(62%, 420px)'; pip.style.width = 'auto'; }
  $('#frame').classList.toggle('small', S.view === 'director');
  $('#hud-name').textContent = fly_ ? 'Free flight' : shot() ? shot().name : '';
  $('#pad-tools').hidden = !fly_;
  $('#pad-layout').value = PAD.layout; $('#pad-invert').checked = PAD.invertY;
  $('#pad-invert').parentElement.hidden = PAD.layout !== 'game';
  $('#pad-overlay').classList.toggle('on', PAD.overlay);
  $('#fly-help').classList.toggle('wide', fly_ && !!padSeen && PAD.overlay);
  $('#fly-help').innerHTML = !fly_ ? '' : padSeen ? (PAD.overlay ? padOverlay() : `<b>You're flying ✦</b> ${LAYOUTS[PAD.layout].name} layout · <kbd>H</kbd> shows the controls`) : `<b>You're flying ✦</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Q</kbd><kbd>E</kbd> turn · <kbd>Space</kbd>/<kbd>Shift</kbd> up/down · <kbd>↑</kbd><kbd>↓</kbd> tilt camera · <kbd>Z</kbd><kbd>X</kbd> zoom · <kbd>K</kbd> keyframe · <kbd>R</kbd> record <span class="dimmer">· or plug in a controller</span>`;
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

// ---------------------------------------------------------------- the loop: runs every screen refresh, draws only on change

let prev = performance.now();
function frame(now) {
  const real = Math.min(0.5, (now - prev) / 1000), dt = Math.min(0.1, real); // playback keeps real time; flying takes small steps
  prev = now;
  if (S.mode === 'fly') {
    const inp = fly.read();
    if (fly.step(S.flyPose, inp, dt, S.project.drone, groundAt(S.flyPose.x, S.flyPose.z)) || S.rec) S.poseDirty = true;
    if (inp.pad !== padSeen) { padSeen = inp.pad; $('#pad-status').textContent = inp.pad ? '🎮 Controller connected' : 'No controller found: keyboard works too'; renderChrome(); }
    if (inp.pressed.key) addKey();
    if (inp.pressed.rec) toggleRecord();
    if (S.rec) {
      S.rec.t += dt; S.rec.acc += dt;
      if (S.rec.acc >= 0.1) { S.rec.acc = 0; S.rec.samples.push({ t: S.rec.t, ...S.flyPose }); $('#clock').textContent = fmtT(S.rec.t); }
    }
  } else if (S.playing) {
    const dur = shotDuration(shot() || { keys: [] });
    S.t += real;
    if (S.t >= dur) {
      const next = S.playAll && S.project.shots[S.project.shots.indexOf(shot()) + 1];
      if (S.video) S.video.done += dur;
      if (next) { S.shotId = next.id; S.selKey = null; S.t = 0; full(); }
      else { S.t = dur; S.playing = false; S.playAll = false; renderChrome(); if (S.video) { S.video.done -= dur; stopVideo(false); } }
    }
  }
  if (S.t !== lastT) {
    lastT = S.t; S.poseDirty = true;
    const ph = $('#playhead');
    if (ph) ph.style.left = (S.t / tlDur()) * 100 + '%';
    if (!S.rec) $('#clock').textContent = fmtT(S.t);
    if (S.video) { const v = S.video, at = Math.min(v.total, v.done + S.t); $('#video-text').textContent = `Recording the video  ${fmtT(at)} of ${fmtT(v.total)}`; $('#video-fill').style.width = (v.total ? (at / v.total) * 100 : 0) + '%'; }
  }
  if (S.poseDirty) {
    S.poseDirty = false;
    const pose = currentPose();
    stage.setPose(pose, S.project, S.mode === 'fly' ? null : shot(), aspectOf(S.project), S.rec ? S.rec.t : S.t);
    updateHud(pose);
  }
  stage.render();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- wiring

const fly = createFly(() => PAD);
const stage = createStage($('#stage'), {
  onPick(p) {
    if (S.mode === 'fly') return;
    if (p && p.key != null) return selectKey(p.key);
    S.selKey = null; S.selThing = p ? p.thing : null; S.selWalk = p && p.walk != null ? p.walk : null;
    if (S.selThing && (thing(S.selThing).walk || []).length) { S.t = 0; S.playing = false; }
    renderInspector(); renderThings(); light(); renderChrome();
  },
  onWalkMoved(id, i, pos) { const w = thing(id).walk[i]; w.x = r2(pos.x); w.z = r2(pos.z); light(true); },
  onKeyMoved(i, pos) {
    const k = shot().keys[i];
    k.x = r2(pos.x); k.y = r2(pos.y); k.z = r2(pos.z);
    light(); renderInspector();
  },
  onThingMoved(id, pos) { const t = thing(id); t.x = r2(pos.x); t.z = r2(pos.z); light(true); },
  onMoveEnd: () => commit(),
});
stage.setOverlays($('#pip'), $('#frame'));

$('#right').innerHTML = '<div id="insp"></div><div id="checks"></div>';
$('#aspect').innerHTML = ASPECTS.map((a) => `<option value="${a.id}">${a.label}</option>`).join('');
$('#aspect').onchange = (e) => { S.project.settings.aspect = e.target.value; commit(); };
$('#proj-name').onchange = (e) => { S.project.name = e.target.value.trim() || 'Untitled film'; commit(); };
$('#mode').onclick = (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); };
$('#undo').onclick = () => travel(-1);
$('#redo').onclick = () => travel(1);
$('#new').onclick = () => { const p = emptyProject(); p.things.push({ ...newThing('person', 0, 0, 1), name: 'Hero' }); loadProject(p, 'New film started. Undo brings the old one back.'); };
$('#save').onclick = saveFilm;
$('#open').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) openFilm(f);
};
$('#logfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importLog(f); };
$('#modelfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importModel(f); };
$('#export').onclick = exportDialog;
$('#add-shot').onclick = () => presetDialog();
$('#pip').onclick = () => setView(S.view === 'director' ? 'drone' : 'director');
$('#play').onclick = () => { S.playAll = false; togglePlay(); };
$('#play-all').onclick = () => {
  if (!S.project.shots.length || S.mode === 'fly') return;
  S.shotId = S.project.shots[0].id; S.selKey = null; S.selThing = null; S.t = 0; S.playAll = true; S.playing = true;
  if (S.view !== 'drone') setView('drone');
  full();
};
$('#scene').addEventListener('input', (e) => {
  if (e.target.id !== 'tod') return;
  S.project.settings.time = Number(e.target.value);
  e.target.nextElementSibling.textContent = timeName(S.project.settings.time);
  lastLook = ''; stage.setTime(S.project.settings.time, false);
});
$('#scene').addEventListener('change', (e) => {
  if (e.target.id === 'wind') { WIND.on = e.target.checked; try { localStorage.setItem('skycrew-wind', WIND.on ? 'on' : 'off'); } catch { /* still works */ } stage.setWind(WIND.on); return; }
  if (e.target.id === 'loc') { S.project.settings.location = e.target.value; S.project.settings.time = LOCATIONS[e.target.value].time; }
  commit();
});
$('#scene').addEventListener('click', (e) => { if (e.target.id === 'speed') speedDialog(); });
$('#board').onclick = (e) => {
  const cell = e.target.closest('[data-shot]');
  if (cell && cell.dataset.shot !== S.shotId) { S.shotId = cell.dataset.shot; S.selKey = null; S.t = 0; S.playing = false; full(); }
};
$('#board-toggle').onclick = () => { BOARD.on = !BOARD.on; try { localStorage.setItem('skycrew-board', BOARD.on ? 'on' : 'off'); } catch { /* still works */ } renderBoard(); renderChrome(); drawSpeed(); };
$('#video').onclick = videoDialog;
$('#video-cancel').onclick = () => stopVideo(true);
$('#rewind').onclick = () => seek(0);
$('#add-key').onclick = addKey;
$('#record').onclick = toggleRecord;
$('#pad-layout').innerHTML = Object.entries(LAYOUTS).map(([id, L]) => `<option value="${id}">${L.name}</option>`).join('');
$('#pad-layout').onchange = (e) => { PAD.layout = e.target.value; PAD.overlay = true; savePad(); e.target.blur(); };
$('#pad-invert').onchange = (e) => { PAD.invertY = e.target.checked; savePad(); e.target.blur(); };
$('#pad-overlay').onclick = () => { PAD.overlay = !PAD.overlay; savePad(); };
function togglePlay() {
  const sh = shot();
  if (!sh || sh.keys.length < 2 || S.mode === 'fly') return;
  if (!S.playing && S.t >= shotDuration(sh) - 0.01) S.t = 0;
  S.playing = !S.playing; renderChrome();
}

$('#shots').onclick = (e) => {
  const dup = e.target.closest('[data-dup]'), del = e.target.closest('[data-del]'), card = e.target.closest('[data-shot]');
  if (dup) {
    const src = S.project.shots.find((s) => s.id === dup.dataset.dup), copy = { ...JSON.parse(JSON.stringify(src)), id: uid(), name: src.name + ' copy' };
    S.project.shots.splice(S.project.shots.indexOf(src) + 1, 0, copy); S.shotId = copy.id; S.selKey = null; S.t = 0; commit();
  } else if (del) {
    S.project.shots = S.project.shots.filter((s) => s.id !== del.dataset.del); fixSelection(); commit(); toast('Shot deleted. Undo brings it back.');
  } else if (card && card.dataset.shot !== S.shotId) { S.shotId = card.dataset.shot; S.selKey = null; S.t = 0; S.playing = false; full(); }
};
$('#things').onclick = (e) => {
  const card = e.target.closest('[data-thing]');
  if (!card) return;
  S.selThing = card.dataset.thing; S.selKey = null; S.selWalk = null;
  const t = thing(S.selThing);
  if ((t.walk || []).length) { S.t = 0; S.playing = false; }
  stage.focusOn({ x: t.x, y: groundAt(t.x, t.z) + 2, z: t.z });
  renderInspector(); renderThings(); light();
};
document.querySelector('.adders').onclick = (e) => {
  const kind = e.target.dataset.add;
  if (!kind) return;
  if (kind === 'model') { S.relink = null; $('#modelfile').click(); return; }
  const n = S.project.things.filter((t) => t.kind === kind).length + 1, a = S.project.things.length * 2.4;
  const t = newThing(kind, r2(Math.cos(a) * (4 + n * 2)), r2(Math.sin(a) * (4 + n * 2)), n);
  S.project.things.push(t); S.selThing = t.id; S.selKey = null; commit();
  toast(`${t.name} added. Drag the arrows to place it.`);
};

const right = $('#right');
right.addEventListener('input', (e) => {
  const f = e.target.dataset.f;
  if (!f) return;
  applyField(f, e.target);
  const out = e.target.parentElement.querySelector('output');
  if (out && outText[f]) out.textContent = outText[f](Number(e.target.value));
  light(f.startsWith('thing'));
});
right.addEventListener('change', (e) => {
  const c = e.target.dataset.c;
  if (c) applyField(c, e.target);
  if (c || e.target.dataset.f) commit();
});
right.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]'), color = e.target.closest('[data-color]'), issue = e.target.closest('[data-seek]');
  if (act && act.dataset.act === 'del-key') delKey();
  if (act && act.dataset.act === 'split') splitShot();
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
  const t = clamp(Math.round(timeAt(e) * 20) / 20, lo, hi_);
  if (t === sh.keys[i].t) return;
  sh.keys[i].t = r2(t); S.t = sh.keys[i].t; drag.moved = true;
  light(); renderInspector();
});
const endDrag = () => { const d = drag; drag = null; if (d && d.type === 'key' && (d.moved || d.scale)) commit(); };
tl.addEventListener('pointerup', endDrag);
tl.addEventListener('pointercancel', endDrag);

window.addEventListener('keydown', (e) => {
  if (S.video) { if (e.code === 'Escape') stopVideo(true); e.preventDefault(); return; }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || dlg.open) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.code === 'KeyZ') { e.preventDefault(); return travel(e.shiftKey ? 1 : -1); }
  if (ctrl && e.code === 'KeyY') { e.preventDefault(); return travel(1); }
  if (ctrl || e.altKey) return;
  if (e.code === 'KeyF') return setMode(S.mode === 'fly' ? 'plan' : 'fly');
  if (e.code === 'KeyV') return setView(S.view === 'director' ? 'drone' : 'director');
  if (e.code === 'KeyK') return addKey();
  if (e.code === 'KeyH' && S.mode === 'fly') { PAD.overlay = !PAD.overlay; return savePad(); }
  if (S.mode === 'fly') { if (e.code === 'KeyR') toggleRecord(); return; }
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'Delete' || e.code === 'Backspace') { if (S.selKey != null) delKey(); else if (S.selThing) delThing(); }
  else if (e.code === 'ArrowLeft') seek(S.t - (e.shiftKey ? 1 : 0.1));
  else if (e.code === 'ArrowRight') seek(S.t + (e.shiftKey ? 1 : 0.1));
  else if (e.code === 'Home') seek(0);
});
window.addEventListener('resize', () => { drawSpeed(); stage.invalidate(); });

// ---------------------------------------------------------------- start

let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* nothing saved, or not readable */ }
S.project = validProject(saved) ? upgrade(saved) : demoProject();
fixSelection();
commit();
stage.setWind(WIND.on);
window.skycrew = { S, stage, derived, fly, PAD, importLog, importModel, saveFilm, openFilm, startVideo }; // for testing from the browser console
requestAnimationFrame(frame);
