// Skycrew app: the screen (lists, inspector, timeline, dialogs) and the glue between the pieces.
// model.js = what a project is · path.js = flight maths · presets.js = ready-made moves
// stage.js = 3D drawing · fly.js = flying by hand · exporters.js = files for drones

import { uid, KINDS, COLORS, DRONES, ASPECTS, aspectOf, aimPoint, lensName, newThing, emptyProject, validProject, shotDuration } from './model.js';
import { clamp, poseAt, sampleShot, checkShot, simplify, retime, yawPitchTo, dirFromYawPitch } from './path.js';
import { PRESETS, defaults, compassName } from './presets.js';
import { ADAPTERS, canRun } from './exporters.js';
import { createStage } from './stage.js';
import { createFly } from './fly.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (v) => Math.round(v * 100) / 100;
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const STORE = 'skycrew-project';
const IDLE = { x: 0, y: 3, z: 14, yaw: 0, pitch: -5, focal: 24, speed: 0 };

const S = { project: null, shotId: null, t: 0, selKey: null, selThing: null, mode: 'plan', view: 'director', playing: false, rec: null, flyPose: null, poseDirty: true };
const derived = new Map();
let history = [], hi = -1, drag = null, lastT = -1;

const shot = () => S.project.shots.find((s) => s.id === S.shotId) || null;
const thing = (id) => S.project.things.find((t) => t.id === id) || null;

// ---------------------------------------------------------------- project

function bake(sh, target) { // store the heading and tilt that look at the target, so unlocking the camera doesn't jump
  const aim = aimPoint(target);
  for (const k of sh.keys) { const yp = yawPitchTo(k, aim); if (yp.yaw !== null) k.yaw = r2(yp.yaw); k.pitch = r2(yp.pitch); }
}
function makeShot(preset, targetId, P) {
  const target = thing(targetId);
  const built = preset.build(target ? { x: target.x, z: target.z } : { x: 0, z: 0 }, { ...defaults(preset), ...P }, S.project.drone);
  const sh = { id: uid(), name: preset.name + (target ? ' · ' + target.name : ''), lookAt: built.lookAt && target ? target.id : null, keys: built.keys };
  if (built.lookAt) bake(sh, target || { kind: 'person', x: 0, z: 0 });
  return sh;
}
function demoProject() {
  const p = emptyProject();
  p.name = 'My first film';
  S.project = p;
  const add = (kind, x, z, name, extra = {}) => { const t = { ...newThing(kind, x, z, p.things.length + 1), name, ...extra }; p.things.push(t); return t; };
  const hero = add('person', 0, 0, 'Hero', { color: COLORS[0] });
  add('person', -1.4, 0.8, 'Friend', { color: COLORS[2] });
  add('block', -17, -15, 'Cabin');
  add('tree', 14, -15, 'Pine', { size: 1.1 }); add('tree', 23, -4, 'Tall pine', { size: 1.5 }); add('tree', -13, 13, 'Young pine', { size: 0.8 });
  add('tree', 26, 9, 'Far pine', { size: 1.2 }); add('tree', -25, 3, 'West pine', { size: 1.3 });
  p.shots.push(makeShot(PRESETS[0], hero.id, {}), makeShot(PRESETS[1], hero.id, { from: 135 }));
  return p;
}

function recompute(all = true) {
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
  stage.sync(S.project, shot(), d.samples, d.issues, { key: S.selKey, thing: S.selThing });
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
  full();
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
  S.t = clamp(S.t, 0, sh ? shotDuration(sh) : 0);
}
function loadProject(p, note) {
  S.project = p; S.shotId = null; S.selKey = null; S.selThing = null; S.t = 0; S.playing = false;
  fixSelection(); commit();
  if (note) toast(note);
}

// ---------------------------------------------------------------- lists

function renderAll() {
  $('#proj-name').value = S.project.name;
  $('#aspect').value = S.project.settings.aspect;
  $('#undo').disabled = hi <= 0; $('#redo').disabled = hi >= history.length - 1;
  renderShots(); renderThings(); renderInspector(); renderChecks(); renderTimeline(); renderChrome();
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
function renderThings() {
  $('#things').innerHTML = S.project.things.map((t) => `<div class="card slim ${t.id === S.selThing ? 'on' : ''}" data-thing="${t.id}">
    <span class="ico">${KINDS[t.kind].icon}</span><span class="nm">${esc(t.name)}</span>
    ${t.kind === 'person' ? `<span class="sw" style="background:${esc(t.color)}"></span>` : ''}</div>`).join('') || '<p class="hint">Your set is empty.</p>';
}

// ---------------------------------------------------------------- inspector

const row = (label, inner) => `<label class="row"><span>${label}</span>${inner}</label>`;
const slider = (f, label, v, min, max, step, out) => row(label, `<input type="range" data-f="${f}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${out}</output>`);
const num = (c, label, v, min, max, step, unit) => row(label, `<input type="number" data-c="${c}" min="${min}" max="${max}" step="${step}" value="${v}"><em>${unit}</em>`);
const outText = {
  'key.y': (v) => `${f1(v)} m`, 'key.focal': (v) => `${Math.round(v)} mm · ${lensName(v)}`,
  'key.yaw': (v) => `${Math.round(v)}° · ${compassName(v)}`, 'key.pitch': (v) => `${Math.round(v)}°`, 'thing.size': (v) => `× ${f1(v)}`,
};

function renderInspector() {
  const p = S.project, sh = shot(), d = p.drone, th = thing(S.selThing);
  let h = '';
  if (th) {
    h += `<section><h2>${KINDS[th.kind].icon} ${KINDS[th.kind].label}</h2>
      ${row('Name', `<input type="text" data-c="thing.name" value="${esc(th.name)}">`)}
      ${slider('thing.size', 'Size', th.size || 1, 0.5, 3, 0.1, outText['thing.size'](th.size || 1))}
      ${th.kind === 'person' ? row('Colour', `<span class="swatches">${COLORS.map((c) => `<button class="sw ${c === th.color ? 'on' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}</span>`) : ''}
      <p class="hint">Drag the arrows in the 3D view to move it.</p>
      <button data-act="del-thing" class="danger">Remove from set</button></section>`;
  }
  if (sh) {
    const k = S.selKey != null ? sh.keys[S.selKey] : null;
    h += `<section><h2>Shot</h2>
      ${row('Name', `<input type="text" data-c="shot.name" value="${esc(sh.name)}">`)}
      ${row('Keep camera on', `<select data-c="shot.lookAt"><option value="">Nobody (aim by hand)</option>${p.things.map((t) => `<option value="${t.id}" ${t.id === sh.lookAt ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`)}
      ${num('shot.duration', 'Length', f1(shotDuration(sh)), 1, 600, 0.5, 's')}
      <p class="hint">Changing the length stretches the whole move: longer means slower and smoother.</p></section>`;
    if (k) {
      const fixed = d.focalMin === d.focalMax;
      h += `<section><h2><span class="dia"></span> Keyframe ${S.selKey + 1} of ${sh.keys.length}</h2>
        ${S.selKey === 0 ? row('Time', '<em class="wide">start of the shot</em>') : num('key.t', 'Time', k.t, 0.1, 600, 0.1, 's')}
        ${slider('key.y', 'Height', k.y, 0.5, Math.max(60, p.settings.ceiling), 0.5, outText['key.y'](k.y))}
        ${fixed ? row('Lens', `<em class="wide">${d.focalMin} mm, fixed on this drone</em>`) : slider('key.focal', 'Lens', clamp(k.focal, d.focalMin, d.focalMax), d.focalMin, d.focalMax, 1, outText['key.focal'](k.focal))}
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
    else if (name === 'lookAt') { const old = thing(sh.lookAt); if (!v && old) bake(sh, old); sh.lookAt = v || null; }
  } else if (group === 'thing') {
    const th = thing(S.selThing);
    if (!th) return;
    th[name] = name === 'name' ? v.trim() || KINDS[th.kind].label : v;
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
  x.fillStyle = 'rgba(255,122,156,.16)'; x.fill();
  x.setLineDash([4, 5]); x.strokeStyle = 'rgba(255,255,255,.22)'; x.beginPath(); x.moveTo(0, Y(lim)); x.lineTo(w, Y(lim)); x.stroke();
}
function timeAt(e) {
  const b = $('.tl-inner').getBoundingClientRect();
  return clamp((e.clientX - b.left) / b.width, 0, 1) * tlDur();
}
function seek(t) { S.t = clamp(t, 0, shotDuration(shot() || { keys: [] })); S.playing = false; renderChrome(); }
function selectKey(i) {
  const sh = shot();
  S.selKey = i; S.selThing = null;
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
  const sh = { id: uid(), name: `Flown take ${n}`, lookAt: null, keys: simplify(rec.samples) };
  S.project.shots.push(sh); S.shotId = sh.id; S.selKey = null; S.t = 0;
  S.mode = 'plan'; fly.setActive(false);
  commit();
  toast(`Saved as "${sh.name}": ${f1(rec.t)}s, tidied into ${sh.keys.length} keyframes.`);
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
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
    <div class="buttons"><button data-blank>Start from scratch instead</button><span class="grow"></span><button class="primary" data-create="${pid}">Create shot</button></div>`);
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

// ---------------------------------------------------------------- chrome (buttons, labels, overlays)

function renderChrome() {
  const fly_ = S.mode === 'fly', a = aspectOf(S.project), pip = $('#pip');
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === S.mode);
  document.body.dataset.mode = S.mode; document.body.dataset.view = S.view;
  $('#play').textContent = S.playing ? '⏸' : '▶';
  $('#play').disabled = $('#rewind').disabled = fly_;
  $('#record').hidden = !fly_;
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
  $('#fly-help').innerHTML = fly_ ? `<b>You're flying ✦</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Q</kbd><kbd>E</kbd> turn · <kbd>Space</kbd>/<kbd>Shift</kbd> up/down · <kbd>↑</kbd><kbd>↓</kbd> tilt camera · <kbd>Z</kbd><kbd>X</kbd> zoom · <kbd>K</kbd> keyframe · <kbd>R</kbd> record` : '';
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

let prev = performance.now(), padSeen = null;
function frame(now) {
  const real = Math.min(0.5, (now - prev) / 1000), dt = Math.min(0.1, real); // playback keeps real time; flying takes small steps
  prev = now;
  if (S.mode === 'fly') {
    const inp = fly.read();
    if (fly.step(S.flyPose, inp, dt, S.project.drone)) S.poseDirty = true;
    if (inp.pad !== padSeen) { padSeen = inp.pad; $('#pad-status').textContent = inp.pad ? '🎮 Controller connected' : 'No controller found: keyboard works too'; }
    if (inp.pressed.key) addKey();
    if (inp.pressed.rec) toggleRecord();
    if (S.rec) {
      S.rec.t += dt; S.rec.acc += dt;
      if (S.rec.acc >= 0.1) { S.rec.acc = 0; S.rec.samples.push({ t: S.rec.t, ...S.flyPose }); $('#clock').textContent = fmtT(S.rec.t); }
    }
  } else if (S.playing) {
    const dur = shotDuration(shot() || { keys: [] });
    S.t += real;
    if (S.t >= dur) { S.t = dur; S.playing = false; renderChrome(); }
  }
  if (S.t !== lastT) {
    lastT = S.t; S.poseDirty = true;
    const ph = $('#playhead');
    if (ph) ph.style.left = (S.t / tlDur()) * 100 + '%';
    if (!S.rec) $('#clock').textContent = fmtT(S.t);
  }
  if (S.poseDirty) {
    S.poseDirty = false;
    const pose = currentPose();
    stage.setPose(pose, S.project, S.mode === 'fly' ? null : shot(), aspectOf(S.project));
    updateHud(pose);
  }
  stage.render();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- wiring

const fly = createFly();
const stage = createStage($('#stage'), {
  onPick(p) {
    if (S.mode === 'fly') return;
    if (p && p.key != null) return selectKey(p.key);
    S.selKey = null; S.selThing = p ? p.thing : null;
    renderInspector(); renderThings(); light();
  },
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
$('#save').onclick = () => { download((S.project.name.replace(/[^\w\- ]+/g, '').trim() || 'film') + '.skycrew.json', JSON.stringify(S.project, null, 1)); toast('Saved to your Downloads folder.'); };
$('#open').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { const p = JSON.parse(await f.text()); if (!validProject(p)) throw new Error('not a Skycrew film'); loadProject(p, `Opened ${p.name}. Undo brings the old film back.`); }
  catch { toast("That file isn't a Skycrew film (.skycrew.json)."); }
};
$('#export').onclick = exportDialog;
$('#add-shot').onclick = () => presetDialog();
$('#pip').onclick = () => setView(S.view === 'director' ? 'drone' : 'director');
$('#play').onclick = () => togglePlay();
$('#rewind').onclick = () => seek(0);
$('#add-key').onclick = addKey;
$('#record').onclick = toggleRecord;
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
  S.selThing = card.dataset.thing; S.selKey = null;
  const t = thing(S.selThing);
  stage.focusOn({ x: t.x, y: 2, z: t.z });
  renderInspector(); renderThings(); light();
};
document.querySelector('.adders').onclick = (e) => {
  const kind = e.target.dataset.add;
  if (!kind) return;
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
  if (act && act.dataset.act === 'del-thing') delThing();
  if (color) { thing(S.selThing).color = color.dataset.color; commit(); }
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
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || dlg.open) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.code === 'KeyZ') { e.preventDefault(); return travel(e.shiftKey ? 1 : -1); }
  if (ctrl && e.code === 'KeyY') { e.preventDefault(); return travel(1); }
  if (ctrl || e.altKey) return;
  if (e.code === 'KeyF') return setMode(S.mode === 'fly' ? 'plan' : 'fly');
  if (e.code === 'KeyV') return setView(S.view === 'director' ? 'drone' : 'director');
  if (e.code === 'KeyK') return addKey();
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
S.project = validProject(saved) ? saved : demoProject();
fixSelection();
commit();
window.skycrew = { S, stage, derived }; // for testing from the browser console
requestAnimationFrame(frame);
