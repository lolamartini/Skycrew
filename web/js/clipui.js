// Swoopera clip import: the three screens that turn a movie clip into a shot.
//   1. choose the part of the clip, and mark anyone who should walk in the film too
//   2. watch it work (reading frames, following details, solving the camera)
//   3. give it a size and a place on the set, then add it to the film
// The maths is in clip.js; this file only shows pictures and asks questions. The clip never leaves the computer.

import { createTracker, solveClip, placeClip, boxRoute, pictureGap, findCuts } from './clip.js';
import { compassName } from './presets.js';

const WORK = 640; // the long side of the small grey picture the solver looks at
const RATE = 12, MOST = 480; // pictures a second taken from the clip, and the most it will take
const STRIP_W = 1144, STRIP_H = 112; // the strip of small pictures under the clip
const KINDS = [['person', 'Person'], ['car', 'Car'], ['cat', 'Cat']];
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const breathe = () => new Promise((r) => setTimeout(r, 0));

export function createClipImport({ dlg, openDialog, toast, esc, add }) {
  let job = null;
  const $ = (s) => dlg.querySelector(s);

  function seek(t) { // show the clip's picture at time t
    const v = job.video;
    return new Promise((res) => {
      let done = false;
      const end = () => { if (done) return; done = true; v.removeEventListener('seeked', end); clearTimeout(timer); res(); };
      const timer = setTimeout(end, 4000);
      v.addEventListener('seeked', end);
      v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.02));
    });
  }
  function close() {
    if (!job) return;
    job.stop = true; job.playing = false; job.eye = false; job.video.playbackRate = 1; job.video.pause();
    job.video.removeAttribute('src'); job.video.load();
    URL.revokeObjectURL(job.url);
    job = null;
  }
  dlg.addEventListener('close', close);

  // ---- screen 1: which part, and who
  async function open(file) {
    close();
    const video = document.createElement('video'), url = URL.createObjectURL(file);
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    const me = job = { file, url, video, boxes: [], stage: 'load', stop: false };
    openDialog('<h1>Camera move from a movie clip</h1><p class="sub">Opening the clip…</p>');
    const ok = await new Promise((res) => { video.onloadeddata = () => res(true); video.onerror = () => res(false); video.src = url; setTimeout(() => res(video.readyState >= 2), 15000); });
    if (job !== me) return;
    if (!ok || !(video.duration > 0.3) || !video.videoWidth) {
      close(); dlg.close();
      return toast('This browser could not play that clip. MP4 (H.264) and WebM files work; try converting it, or a shorter piece.');
    }
    const long = Math.max(video.videoWidth, video.videoHeight), k = WORK / long, even = (v) => Math.max(2, Math.round(v));
    Object.assign(job, { dur: video.duration, w: even(video.videoWidth * k), h: even(video.videoHeight * k), t0: 0, t1: Math.min(video.duration, 20), now: 0, lens: '', zoom: false, cuts: [], scanned: 0, touched: false });
    job.work = document.createElement('canvas'); job.work.width = job.w; job.work.height = job.h;
    job.wx = job.work.getContext('2d', { willReadFrequently: true });
    job.strip = document.createElement('canvas'); job.strip.width = STRIP_W; job.strip.height = STRIP_H;
    setup();
    scan(me);
  }
  function setup() {
    job.stage = 'setup';
    openDialog(`<h1>Camera move from a movie clip</h1>
      <p class="sub">Swoopera watches how the picture shifts and works out how the camera flew: its path, where it pointed, and the lens.</p>
      <div class="clipview"><canvas id="clip-cv" width="${job.w}" height="${job.h}"></canvas></div>
      <div class="clipplay"><button data-clip="play" id="clip-play" title="Play or pause (Space)">▶ Play</button><output id="clip-now"></output><span class="grow"></span>
        <button data-clip="in" title="The chosen part starts where the white line is (I)">Start here</button><button data-clip="out" title="The chosen part ends where the white line is (O)">End here</button><button data-clip="shot" id="clip-shot" title="Choose everything between the cuts either side of the white line" hidden>This whole shot</button></div>
      <div class="cliptime" id="clip-time" title="Drag to look through the clip. Drag the orange ends to trim. Double-click a shot to choose all of it."><canvas id="clip-strip" width="${STRIP_W}" height="${STRIP_H}"></canvas><div class="clipdim" id="clip-dim-a"></div><div class="clipdim" id="clip-dim-b"></div><div class="clipsel" id="clip-sel"><i data-h="a"></i><i data-h="b"></i></div><div class="cliphead" id="clip-head"></div></div>
      <p class="hint" id="clip-len"></p>
      <div class="form clipform">
        <label class="row"><span>Lens, if you know it</span><input type="number" id="clip-lens" min="8" max="400" step="1" placeholder="work it out" value="${job.lens}"><em>mm</em></label>
      </div>
      <label class="cliptick"><input type="checkbox" id="clip-zoom" ${job.zoom ? 'checked' : ''}> The lens zooms during this part</label>
      <p class="hint"><b>People too?</b> Drag a box on the picture round anyone who should walk in your film as they do in the clip: head to feet, snug. They are marked on the first frame of the part you chose. Leave the picture alone if you only want the camera.</p>
      <div id="clip-boxes"></div>
      <p class="hint">One shot at a time: if the film cuts, I stop at the cut. The clip stays on this computer and is not copied into your film. A clip may be someone's copyright; the way a camera moved is not.</p>
      <div class="buttons"><span class="grow"></span><button data-close>Cancel</button><button class="primary" data-clip="go">Work out the camera</button></div>`);
    boxList(); lengthNote(); drawStrip(); show(job.t0);
  }
  function lengthNote() {
    const len = job.t1 - job.t0, el = $('#clip-len');
    if (!el) return;
    const edges = [0, ...job.cuts, job.dur], shots = edges.filter((t, k) => k && t - edges[k - 1] >= 0.5).length, found = job.scanned < 1 ? ' Looking for the cuts between shots…' : shots > 1 ? ` This clip has ${shots} shots; the white marks are the cuts. Double-click a shot to choose all of it.` : '';
    el.textContent = len < 1 ? 'Choose at least a second of the clip.' : `${f1(len)} seconds chosen, from ${fmt(job.t0)} to ${fmt(job.t1)}.${len * RATE > MOST ? ` That is long, so I will look at ${f1(MOST / len)} pictures a second instead of ${RATE}; fast moves solve better in shorter pieces.` : ''}${found}`;
    $('[data-clip=go]').disabled = len < 1;
    const sb = $('#clip-shot'); if (sb) sb.hidden = !job.cuts.length;
  }
  function layout() { // where the chosen part, the greyed-out rest and the white line sit on the strip
    const sel = $('#clip-sel'); if (!sel || !job) return;
    const pc = (t) => `${(100 * t) / job.dur}%`;
    sel.style.left = pc(job.t0); sel.style.width = pc(job.t1 - job.t0);
    $('#clip-dim-a').style.width = pc(job.t0); $('#clip-dim-b').style.left = pc(job.t1); $('#clip-dim-b').style.width = pc(job.dur - job.t1);
    $('#clip-head').style.left = pc(job.now);
    $('#clip-now').textContent = `${fmt(job.now)} of ${fmt(job.dur)}`;
  }
  async function show(t) { // move the white line to time t and show that picture
    const me = job;
    job.now = Math.min(Math.max(0, t), job.dur); layout();
    if (job.seeking) { job.again = true; return; }
    job.seeking = true;
    do { job.again = false; await seek(job.now); if (job !== me) return; } while (job.again);
    job.seeking = false;
    if (job.stage === 'setup' && !job.playing) paint();
  }
  function play(on) {
    if (!job || on === !!job.playing) return;
    const v = job.video, btn = $('#clip-play');
    if (on) {
      if (job.now >= job.dur - 0.05) job.now = job.t0;
      job.loop = job.now >= job.t0 - 0.02 && job.now < job.t1 - 0.05; // started inside the chosen part: go round it. Outside: play on through the clip
      job.playing = true; v.currentTime = job.now;
      v.play().then(() => requestAnimationFrame(playing), () => play(false));
    } else { job.playing = false; v.pause(); job.now = Math.min(v.currentTime, job.dur); layout(); paint(); }
    if (btn) btn.textContent = job.playing ? '❚❚ Pause' : '▶ Play';
  }
  function playing() {
    if (!job || !job.playing) return;
    const v = job.video;
    job.now = v.currentTime;
    if (job.loop && job.now >= job.t1) { job.now = job.t0; v.currentTime = job.t0; }
    else if (v.ended || job.now >= job.dur - 0.01) return play(false);
    paint(); layout();
    requestAnimationFrame(playing);
  }
  function choose(a, b, moved) { // set the chosen part; `moved` says which end was being moved, so the other gives way
    a = Math.max(0, Math.min(job.dur, a)); b = Math.max(0, Math.min(job.dur, b));
    if (b - a < 1) { if (moved === 'b') a = Math.max(0, b - 1); else b = Math.min(job.dur, a + 1); if (b - a < 1) a = Math.max(0, b - 1); }
    if (Math.abs(a - job.t0) > 0.01 && job.boxes.length) { job.boxes = []; boxList(); toast('The start moved, so the boxes were cleared: draw them again on the new first frame.'); }
    job.t0 = a; job.t1 = b; lengthNote(); layout();
  }
  function shotAt(t) { // the part between the cuts either side of time t, a touch inside them
    const edge = 0.06, before = job.cuts.filter((c) => c <= t).pop(), after = job.cuts.find((c) => c > t);
    return [before == null ? 0 : before + edge, after == null ? job.dur : after - edge];
  }
  function drawStrip() {
    const cv = $('#clip-strip'); if (!cv || !job) return;
    const x = cv.getContext('2d'), W = cv.width, H = cv.height;
    x.fillStyle = '#0d0b10'; x.fillRect(0, 0, W, H); x.drawImage(job.strip, 0, 0);
    x.fillStyle = 'rgba(255,255,255,.92)'; for (const c of job.cuts) x.fillRect(Math.round((c / job.dur) * W) - 2, 0, 4, H);
  }
  // Looks through the whole clip once, quietly, with a second player: small pictures for the strip, and the cuts.
  async function scan(me) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const ready = await new Promise((res) => { v.onloadeddata = () => res(true); v.onerror = () => res(false); v.src = me.url; setTimeout(() => res(v.readyState >= 2), 15000); });
    const go = (t) => new Promise((res) => { let done = false; const end = () => { if (done) return; done = true; v.removeEventListener('seeked', end); clearTimeout(timer); res(); }, timer = setTimeout(end, 4000); v.addEventListener('seeked', end); v.currentTime = Math.min(Math.max(0, t), Math.max(0, me.dur - 0.02)); });
    const tiny = document.createElement('canvas'); tiny.width = 32; tiny.height = 18;
    const tx = tiny.getContext('2d', { willReadFrequently: true }), look = () => { tx.drawImage(v, 0, 0, 32, 18); const d = tx.getImageData(0, 0, 32, 18).data, g = new Float32Array(576); for (let k = 0, j = 0; k < 576; k++, j += 4) g[k] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]; return g; };
    const step = Math.max(0.2, me.dur / 400), times = [], pics = [], gaps = [0], cutAt = new Map();
    const sx = me.strip.getContext('2d'), slots = Math.max(1, Math.round(STRIP_W / ((STRIP_H * me.w) / me.h))), slotW = STRIP_W / slots; let slot = 0;
    const marks = () => { if (job === me && me.stage === 'setup') { drawStrip(); lengthNote(); } };
    const sample = (t) => { // one small picture of the clip at time t
      times.push(t); pics.push(look()); if (pics.length > 1) gaps.push(pictureGap(pics[pics.length - 2], pics[pics.length - 1]));
      while (slot < slots && t >= ((slot + 0.5) * me.dur) / slots - step) { sx.drawImage(v, slot * slotW, 0, slotW, STRIP_H); slot++; }
      me.scanned = Math.min(0.9, (0.9 * t) / me.dur);
      if (pics.length % 8 === 0) { me.cuts = findCuts(gaps).map((i) => cutAt.get(i) ?? times[i]); marks(); }
    };
    // Playing the clip fast is much quicker than jumping through it, where the browser can tell us about each picture it shows.
    let played = false;
    if (ready && v.requestVideoFrameCallback) {
      played = await new Promise((res) => {
        let last = -1, stall = null, over = false;
        const end = (ok) => { if (over) return; over = true; clearTimeout(stall); v.pause(); res(ok); };
        const alive = () => { clearTimeout(stall); stall = setTimeout(() => { if (job !== me) end(true); else if (me.stage === 'work' || document.hidden) alive(); else end(last > me.dur - 2 * step - 0.5); }, 3000); };
        const frame = (_, meta) => {
          if (over) return;
          if (job !== me) return end(true);
          if (me.stage === 'work') { v.pause(); const wait = setInterval(() => { if (job !== me || me.stage !== 'work') { clearInterval(wait); if (job === me) v.play().catch(() => end(false)); else end(true); } }, 300); }
          else if (meta.mediaTime - last >= step * 0.75) { last = meta.mediaTime; sample(last); }
          alive(); v.requestVideoFrameCallback(frame);
        };
        v.onended = () => end(true);
        v.playbackRate = 8; v.requestVideoFrameCallback(frame); alive();
        v.play().catch(() => end(false));
      });
    }
    if (!played && job === me) { // the slow way: jump to each moment in turn
      times.length = 0; pics.length = 0; gaps.length = 1; slot = 0;
      for (let i = 0; ready && i * step <= me.dur; i++) {
        while (job === me && me.stage === 'work') await new Promise((r) => setTimeout(r, 300)); // the solver has the computer for now
        if (job !== me) break;
        await go(i * step);
        if (job !== me) break;
        sample(i * step);
      }
    }
    // settle each cut to the frame, by looking halfway again and again
    const found = job === me ? findCuts(gaps) : [];
    for (const i of found) {
      const slack = played ? times[i] - times[i - 1] : 0; // at speed, a picture can be a little ahead of or behind the time it was stamped with
      let lo = Math.max(0, times[i - 1] - slack), hi = Math.min(me.dur, times[i] + slack);
      for (let r = 0; r < 8 && hi - lo > 0.012; r++) {
        while (job === me && me.stage === 'work') await new Promise((r2) => setTimeout(r2, 300));
        if (job !== me) break;
        const mid = (lo + hi) / 2; await go(mid); if (job !== me) break;
        const g = look(); if (pictureGap(g, pics[i - 1]) <= pictureGap(g, pics[i])) lo = mid; else hi = mid;
      }
      if (job !== me) break;
      cutAt.set(i, hi); me.cuts = found.map((k) => cutAt.get(k) ?? times[k]); me.scanned = 0.9 + (0.1 * cutAt.size) / found.length; marks();
    }
    if (job === me) {
      me.scanned = 1;
      if (!me.touched && me.stage === 'setup' && me.cuts.length) { // until a part is chosen by hand, offer the first whole shot
        const starts = [0, ...me.cuts], first = starts.find((t, k) => (starts[k + 1] ?? me.dur) - t >= 1.2);
        if (first != null) { const [c, d] = shotAt(first + 0.5), atStart = Math.abs(me.now - me.t0) < 0.05; choose(c, d); if (atStart && !me.playing) show(c); }
      }
      marks();
    }
    v.removeAttribute('src'); v.load();
  }
  function paint(extra) { // the clip's picture with the boxes drawn on it
    const cv = $('#clip-cv'); if (!cv || !job) return;
    const x = cv.getContext('2d');
    x.drawImage(job.video, 0, 0, job.w, job.h);
    x.lineWidth = 2; x.font = '12px system-ui, sans-serif';
    if (Math.abs(job.now - job.t0) > 0.03 || job.playing) return; // the boxes belong to the first frame of the chosen part
    [...job.boxes, ...(extra ? [extra] : [])].forEach((b, i) => {
      x.strokeStyle = '#ff8a5c'; x.strokeRect(b.x, b.y, b.w, b.h);
      x.fillStyle = '#ff8a5c'; x.fillRect(b.x - 1, b.y - 16, 22, 16); x.fillStyle = '#1b1418'; x.fillText(String(i + 1), b.x + 6, b.y - 4);
    });
  }
  function boxList() {
    const el = $('#clip-boxes'); if (!el) return;
    el.innerHTML = job.boxes.map((b, i) => `<div class="clipbox"><b>${i + 1}</b><input type="text" data-box-name="${i}" value="${esc(b.name)}" maxlength="30" aria-label="Name">
      <select data-box-kind="${i}">${KINDS.map(([id, label]) => `<option value="${id}" ${id === b.kind ? 'selected' : ''}>${label}</option>`).join('')}</select><button data-box-del="${i}" title="Remove this box">✕</button></div>`).join('');
  }
  const at = (e) => { const cv = $('#clip-cv'), r = cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * job.w, y: ((e.clientY - r.top) / r.height) * job.h }; };
  let drawing = null;
  let trim = null; // a drag on the strip: { end: 'a' | 'b' | null }
  const stripTime = (e) => { const r = $('#clip-time').getBoundingClientRect(); return Math.max(0, Math.min(job.dur, ((e.clientX - r.left) / r.width) * job.dur)); };
  function stripDrag(e) {
    const t = stripTime(e);
    if (trim.end === 'a') { choose(Math.min(t, job.dur - 1), Math.max(job.t1, t + 1), 'a'); show(job.t0); }
    else if (trim.end === 'b') { choose(Math.min(job.t0, t - 1), Math.max(t, 1), 'b'); show(job.t1); }
    else show(t);
  }
  dlg.addEventListener('pointerdown', (e) => {
    if (!job || job.stage !== 'setup') return;
    const strip = e.target.closest('#clip-time');
    if (strip) {
      play(false);
      trim = { end: e.target.dataset.h || null }; if (trim.end) job.touched = true;
      strip.setPointerCapture(e.pointerId); e.preventDefault(); stripDrag(e);
      return;
    }
    if (e.target.id !== 'clip-cv') return;
    e.preventDefault();
    if (job.playing || Math.abs(job.now - job.t0) > 0.03) { play(false); show(job.t0); return toast('People are marked on the first frame of the chosen part, so I went there. Now drag the box.'); }
    drawing = { a: at(e) }; e.target.setPointerCapture(e.pointerId);
  });
  dlg.addEventListener('dblclick', (e) => {
    if (!job || job.stage !== 'setup' || !e.target.closest('#clip-time') || e.target.dataset.h) return;
    job.touched = true; choose(...shotAt(stripTime(e))); show(job.t0);
  });
  dlg.addEventListener('keydown', (e) => {
    if (!job || job.stage !== 'setup' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target.tagName, key = e.key.toLowerCase();
    if (tag === 'INPUT' && e.target.type !== 'checkbox' || tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'BUTTON' && key === ' ')) return;
    if (key === ' ') play(!job.playing);
    else if (key === 'i') act('in');
    else if (key === 'o') act('out');
    else if (key === 'arrowleft' || key === 'arrowright') { play(false); show(job.now + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1)); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });
  function act(what) { // the buttons under the picture
    if (what === 'play') return play(!job.playing);
    play(false); job.touched = true;
    if (what === 'in') { choose(Math.min(job.now, job.dur - 1), Math.max(job.t1, job.now + 1), 'a'); show(job.t0); }
    if (what === 'out') { const t = Math.max(job.now, 1); choose(Math.min(job.t0, t - 1), t, 'b'); }
    if (what === 'shot') { choose(...shotAt(job.now)); show(job.t0); }
  }
  dlg.addEventListener('pointermove', (e) => {
    if (trim && job) return stripDrag(e);
    if (!drawing || !job) return;
    const b = at(e), a = drawing.a; drawing.rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; paint(drawing.rect);
  });
  dlg.addEventListener('pointerup', () => {
    if (trim) { trim = null; return; }
    if (!drawing || !job) return;
    const r = drawing.rect; drawing = null;
    if (r && r.w >= 6 && r.h >= 12) { job.boxes.push({ ...r, kind: 'person', name: `Person from the clip${job.boxes.length ? ' ' + (job.boxes.length + 1) : ''}` }); boxList(); }
    else if (r) toast('That box is too small to follow. Drag from above the head to below the feet.');
    paint();
  });
  dlg.addEventListener('input', (e) => {
    if (!job) return;
    const id = e.target.id;
    if (job.stage === 'setup') {
      if (id === 'clip-lens') job.lens = e.target.value;
      if (id === 'clip-zoom') job.zoom = e.target.checked;
      if (e.target.dataset.boxName != null) job.boxes[+e.target.dataset.boxName].name = e.target.value;
      if (e.target.dataset.boxKind != null) job.boxes[+e.target.dataset.boxKind].kind = e.target.value;
    } else if (job.stage === 'result' && id && id.startsWith('place-')) {
      const key = id.slice(6), v = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
      job.ask[key] = v; if (key === 'height') job.ask.heightSet = true; if (key === 'tilt') job.ask.tiltSet = true;
      replace(key);
    }
  });
  dlg.addEventListener('click', (e) => {
    if (!job) return;
    const del = e.target.closest('[data-box-del]'), btn = e.target.closest('[data-clip]');
    if (del) { job.boxes.splice(+del.dataset.boxDel, 1); boxList(); paint(); }
    if (!btn) return;
    const what = btn.dataset.clip;
    if (what === 'go') run();
    else if (what === 'stop') { job.stop = true; btn.disabled = true; }
    else if (what === 'back') { eye(false); job.stop = false; setup(); }
    else if (what === 'eye') eye(!job.eye);
    else if (what === 'add') finish();
    else if (job.stage === 'setup') act(what);
  });

  // ---- screen 2: the work
  async function run() {
    play(false); job.video.playbackRate = 1;
    const me = job, len = job.t1 - job.t0, fps = Math.min(RATE, MOST / len), n = Math.floor(len * fps) + 1, { w, h } = job;
    job.stage = 'work'; job.stop = false;
    openDialog(`<h1>Working out the camera</h1><p class="sub" id="clip-say">Reading the clip</p>
      <div class="clipview"><canvas id="clip-cv" width="${w}" height="${h}"></canvas></div>
      <div class="clipbar"><b id="clip-fill"></b></div>
      <p class="hint">The green dots are details Swoopera is following from frame to frame. Where they hold still in the world, they tell it how the camera moved.</p>
      <div class="buttons"><span class="grow"></span><button data-clip="stop">Stop</button></div>`);
    const say = (part, text) => { const a = $('#clip-say'), b = $('#clip-fill'); if (a) a.textContent = text; if (b) b.style.width = `${Math.round(part * 100)}%`; };
    const tracker = createTracker(w, h), gray = new Float32Array(w * h);
    let cutAt = null;
    for (let i = 0; i < n; i++) {
      await seek(job.t0 + i / fps);
      if (job !== me) return;
      if (job.stop) return setup();
      job.wx.drawImage(job.video, 0, 0, w, h);
      const d = job.wx.getImageData(0, 0, w, h).data;
      for (let k = 0, j = 0; k < w * h; k++, j += 4) gray[k] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
      const r = tracker.push(gray);
      if (r.cut) { cutAt = i / fps; break; }
      if (i === 0) job.boxes.forEach((b, k) => tracker.addBox(k, { x: b.x, y: b.y, w: b.w, h: b.h }, b.kind));
      if (i % 3 === 0 || i === n - 1) {
        const cv = $('#clip-cv'), x = cv && cv.getContext('2d');
        if (x) {
          x.drawImage(job.work, 0, 0);
          x.fillStyle = '#5dff9c'; for (const T of tracker.tracks) if (T.f0 + T.x.length - 1 === i && T.x.length > 2) x.fillRect(T.x[T.x.length - 1] - 1, T.y[T.y.length - 1] - 1, 3, 3);
          x.strokeStyle = '#ff8a5c'; x.lineWidth = 2; for (const b of tracker.boxes) { const q = b.frames[b.frames.length - 1]; if (!b.lost) x.strokeRect(q.x, q.y, q.w, q.h); }
        }
        say((0.5 * (i + 1)) / n, `Following details through the clip: frame ${i + 1} of ${n}`);
      }
    }
    const clip = tracker.result(fps);
    say(0.5, 'Solving the camera'); await breathe();
    let sol;
    try {
      sol = await solveClip(clip, { focal35: Number(job.lens) >= 8 ? Number(job.lens) : null, zoom: job.zoom }, async (part, text) => { say(0.5 + 0.5 * part, text); await breathe(); if (job !== me || job.stop) throw new Error('stopped'); });
    } catch (err) { if (job === me) { if (err.message !== 'stopped') { console.error(err); toast('Something went wrong while solving that clip.'); } setup(); } return; }
    if (job !== me) return;
    Object.assign(job, { clip, sol, cutAt, fps });
    result();
  }

  // ---- screen 3: size, place, add
  function result() {
    job.stage = 'result';
    const { sol, clip } = job, rep = sol.report;
    if (!sol.ok) {
      return openDialog(`<h1>I could not work this one out</h1><p class="sub">${esc(sol.why || 'The camera could not be found in this clip.')}</p>
        <p class="hint">What helps: a part of the clip where the camera really travels (not only turns or zooms), a background with detail in it (trees, buildings, rocks; not sky, water or mist), a steady picture without heavy blur, and one shot with no cuts.</p>
        <div class="buttons"><span class="grow"></span><button data-clip="back">Back</button><button class="primary" data-close>Close</button></div>`);
    }
    const first = placeClip(sol, {}), turn = first.info.turn, followed = clip.boxes.filter((b) => b.frames.length >= 3);
    job.person = followed.find((b) => b.kind === 'person') || null;
    job.ask = { by: 'travel', travel: Math.max(1, Math.round(first.info.duration * 2)), height: 0, tilt: first.info.tilt, heading: 0, heightSet: false, tiltSet: false };
    const tiltWhy = { turn: 'worked out from how the camera turned', ground: 'worked out from the ground in view', level: 'a guess: this clip does not show which way is down, so set it if you can' }[first.info.tiltHow];
    const lensLine = turn && !rep.lensSure ? `${Math.round(rep.lens35)} mm, assumed` : rep.lensKnown ? `${Math.round(rep.lens35)} mm, as you said` : sol.cams && first.info.lensTo && Math.abs(first.info.lensTo / first.info.lensFrom - 1) > 0.08 ? `zooms from ${Math.round(first.info.lensFrom)} to ${Math.round(first.info.lensTo)} mm` : `${Math.round(rep.lens35)} mm, ${rep.lensSure ? 'measured from the clip' : 'assumed'}`;
    const notes = [...rep.notes];
    if (job.cutAt != null) notes.unshift(`the film cuts to another shot ${f1(job.cutAt)} s in, so I stopped there`);
    for (const b of clip.boxes) if (b.frames.length < Math.min(clip.frames - b.f0, 3)) notes.push(`I lost "${job.boxes[b.id].name}" straight away, so they are left out`);
    openDialog(`<h1>${turn ? 'The camera turns on the spot' : 'Found the camera'}</h1>
      <p class="sub">${rep.solved} of ${rep.frames} frames solved from ${rep.points || 'the'} details${rep.points ? `, which miss by ${f1(rep.rms)} pixel${rep.rms === 1 ? '' : 's'} on average` : ''}. Lens: ${lensLine}.</p>
      <div class="clipview plot"><canvas id="clip-plot" width="1144" height="400"></canvas></div>
      ${sol.points && sol.points.length ? `<div class="clipview" id="clip-eye" hidden><canvas id="clip-eye-cv" width="${job.w}" height="${job.h}"></canvas></div>
      <div class="clipplay"><button data-clip="eye" id="clip-eye-btn">▶ Check it by eye</button><span class="hint" id="clip-eye-say"></span></div>` : ''}
      ${notes.length ? `<p class="warn">Worth knowing: ${esc(notes.join('; '))}.</p>` : ''}
      <p class="hint">A clip has no metres in it and no compass, so tell Swoopera what you know. Everything can be reshaped afterwards.</p>
      <div class="form clipform">
        ${turn ? '' : `<label class="row"><span>Size it by</span><select id="place-by"><option value="travel">how far the camera travels</option>${first.info.groundSeen ? '<option value="height">how high the camera starts</option>' : ''}${job.person && first.info.groundSeen ? '<option value="person">the height of the person I marked</option>' : ''}</select></label>
        <label class="row"><span>The camera travels</span><input type="number" id="place-travel" min="0.5" max="5000" step="0.5" value="${job.ask.travel}"><em>m</em></label>`}
        <label class="row"><span>It starts</span><input type="number" id="place-height" min="0.3" max="500" step="0.1"><em>m above the ground</em></label>
        <label class="row"><span>Tilt at the start</span><input type="number" id="place-tilt" min="-90" max="45" step="0.5" value="${f1(first.info.tilt)}"><em>° (0 is level)</em></label>
        <label class="row"><span>Facing at the start</span><select id="place-heading">${[0, 45, 90, 135, 180, 225, 270, 315].map((d) => `<option value="${d}">${compassName(d)}</option>`).join('')}</select></label>
      </div>
      <p class="hint">Tilt: ${tiltWhy}. <span id="place-say"></span></p>
      <div class="buttons"><button data-clip="back">Back</button><span class="grow"></span><button class="primary" data-clip="add">Add to my film</button></div>`);
    replace();
  }
  function options() {
    const a = job.ask, o = { heading: Number(a.heading) || 0, by: a.by };
    if (a.tiltSet && Number.isFinite(a.tilt)) o.tilt = a.tilt;
    if (job.person) o.person = { box: job.person, tall: 1.7 };
    if (a.by === 'travel' && a.travel > 0) o.travel = a.travel;
    if ((a.by === 'height' || a.heightSet) && a.height > 0) o.height = a.height;
    return o;
  }
  function replace(edited) { // work the flight out again from the answers, and show it
    const placed = job.placed = placeClip(job.sol, options()), info = placed.info, set = (id, v) => { const el = $('#place-' + id); if (el && id !== edited && document.activeElement !== el) el.value = v; };
    set('height', f1(info.height)); job.ask.height = job.ask.heightSet || job.ask.by === 'height' ? job.ask.height || info.height : info.height;
    if (!info.turn) {
      const tr = $('#place-travel'); if (tr) { tr.disabled = job.ask.by !== 'travel'; if (job.ask.by !== 'travel') tr.value = f1(info.travel); }
    }
    const say = $('#place-say'), speed = info.travel / Math.max(0.1, info.duration);
    if (say) say.textContent = info.turn ? `The shot is ${f1(info.duration)} s long.` : `At this size the camera travels ${f1(info.travel)} m in ${f1(info.duration)} s: ${f1(speed)} m a second, ${speed < 0.4 ? 'a slow creep' : speed < 2 ? 'walking pace' : speed < 6 ? 'a run or a gentle drone' : speed < 16 ? 'a fast drone' : 'faster than most drones fly'}.${info.heightBy === 'person' ? ' The start height comes from the person you marked, taken as 1.7 m tall.' : info.heightBy === 'ground' ? ' The start height comes from the ground seen in the clip.' : info.heightBy === 'guess' ? ' The start height is a guess: the clip does not show the ground.' : ''}`;
    job.routes = job.clip.boxes.filter((b) => b.frames.length >= 3 && b.kind !== 'ignore').map((b) => ({ box: b, route: boxRoute(job.clip, placed, b, 0) })).filter((r) => r.route);
    plot();
  }
  function plot() { // the flight from above (left) and from the side (right)
    const cv = $('#clip-plot'); if (!cv) return;
    const x = cv.getContext('2d'), S = job.placed.samples, W = cv.width, H = cv.height, split = Math.round(W * 0.62);
    x.clearRect(0, 0, W, H); x.font = '22px system-ui, sans-serif'; x.lineJoin = 'round';
    const pts = [...S.map((s) => [s.x, s.z])];
    for (const r of job.routes) { pts.push([r.route.x, r.route.z]); for (const p of r.route.walk) pts.push([p.x, p.z]); }
    const minx = Math.min(...pts.map((p) => p[0])), maxx = Math.max(...pts.map((p) => p[0])), minz = Math.min(...pts.map((p) => p[1])), maxz = Math.max(...pts.map((p) => p[1]));
    const pad = 46, sc = Math.min((split - 2 * pad) / Math.max(1, maxx - minx), (H - 2 * pad - 20) / Math.max(1, maxz - minz)), ox = (split - (maxx - minx) * sc) / 2, oz = (H + 20 - (maxz - minz) * sc) / 2;
    const P = (px, pz) => [ox + (px - minx) * sc, oz + (pz - minz) * sc];
    x.fillStyle = 'rgba(255,255,255,.55)'; x.fillText('From above (north is up)', 14, 30); x.fillText('From the side', split + 14, 30);
    x.strokeStyle = 'rgba(255,255,255,.14)'; x.lineWidth = 2; x.beginPath(); x.moveTo(split, 12); x.lineTo(split, H - 12); x.stroke();
    // a scale bar
    const bar = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((m) => m * sc > 60) || 1000;
    x.strokeStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.moveTo(14, H - 18); x.lineTo(14 + bar * sc, H - 18); x.stroke(); x.fillText(`${bar} m`, 20 + bar * sc, H - 11);
    for (const r of job.routes) { // people
      x.strokeStyle = '#ffc46b'; x.lineWidth = 3; x.setLineDash([8, 6]); x.beginPath(); x.moveTo(...P(r.route.x, r.route.z)); for (const p of r.route.walk) x.lineTo(...P(p.x, p.z)); x.stroke(); x.setLineDash([]);
      x.fillStyle = '#ffc46b'; x.beginPath(); x.arc(...P(r.route.x, r.route.z), 7, 0, 7); x.fill();
    }
    x.strokeStyle = '#ff8a5c'; x.lineWidth = 4; x.beginPath(); S.forEach((s, i) => { const p = P(s.x, s.z); if (i) x.lineTo(...p); else x.moveTo(...p); }); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 2; // which way it looks, a few times along the way
    for (let i = 0; i < S.length; i += Math.max(1, Math.round(S.length / 9))) { const s = S[i], p = P(s.x, s.z), a = (s.yaw * Math.PI) / 180; x.beginPath(); x.moveTo(...p); x.lineTo(p[0] + Math.sin(a) * 26, p[1] - Math.cos(a) * 26); x.stroke(); }
    x.fillStyle = '#fff'; x.beginPath(); x.arc(...P(S[0].x, S[0].z), 7, 0, 7); x.fill(); x.fillText('start', P(S[0].x, S[0].z)[0] + 12, P(S[0].x, S[0].z)[1] - 10);
    // side view: height against time
    const maxy = Math.max(2, ...S.map((s) => s.y)), T = S[S.length - 1].t || 1, sx = (t) => split + pad + ((W - split - 2 * pad) * t) / T, sy = (y) => H - pad - ((H - 2 * pad - 30) * y) / maxy;
    x.strokeStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.moveTo(sx(0), sy(0)); x.lineTo(sx(T), sy(0)); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.55)'; x.fillText('ground', sx(0), sy(0) + 26); x.fillText(`${f1(maxy)} m`, sx(0), sy(maxy) - 8);
    x.strokeStyle = '#ff8a5c'; x.lineWidth = 4; x.beginPath(); S.forEach((s, i) => { if (i) x.lineTo(sx(s.t), sy(s.y)); else x.moveTo(sx(s.t), sy(s.y)); }); x.stroke();
  }
  // Plays the clip with the solved points drawn through the solved camera. Dots that stay stuck to the walls and
  // the ground mean the camera fits the picture; dots that slide or swim mean it does not.
  function eye(on) {
    if (!job || !!job.eye === on) return;
    job.eye = on;
    const box = $('#clip-eye'), btn = $('#clip-eye-btn'), say = $('#clip-eye-say'), v = job.video;
    if (box) box.hidden = !on;
    if (btn) btn.textContent = on ? '❚❚ Stop' : '▶ Check it by eye';
    if (say) say.textContent = on ? 'The green dots are where Swoopera thinks things are. Stuck to the walls and ground: the camera fits. Sliding about: it does not.' : '';
    if (!on) return v.pause();
    const me = job, { sol, clip } = job, first = sol.report.first ?? 0, last = sol.report.last ?? clip.frames - 1, a = job.t0 + first / job.fps, b = job.t0 + last / job.fps;
    const draw = () => {
      if (job !== me || !job.eye) return;
      const cv = $('#clip-eye-cv'); if (!cv) return eye(false);
      if (v.currentTime >= b || v.currentTime < a - 0.05 || v.ended) v.currentTime = a;
      const x = cv.getContext('2d'), c = sol.cams[Math.max(first, Math.min(last, Math.round((v.currentTime - job.t0) * job.fps)))];
      x.drawImage(v, 0, 0, job.w, job.h);
      if (c) {
        x.fillStyle = '#5dff9c';
        for (const X of sol.points) {
          const R = c.R, z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + c.t[2];
          if (z > 1e-6) x.fillRect((c.f * (R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + c.t[0])) / z + job.w / 2 - 1.5, (c.f * (R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + c.t[1])) / z + job.h / 2 - 1.5, 3, 3);
        }
      }
      requestAnimationFrame(draw);
    };
    v.playbackRate = 0.5; v.currentTime = a; // half speed: sliding is easier to see
    v.play().then(() => requestAnimationFrame(draw), () => eye(false));
  }
  function finish() {
    eye(false);
    const { placed, sol, file } = job, people = job.routes.map((r) => ({ kind: r.box.kind, name: job.boxes[r.box.id].name, route: r.route }));
    const out = { clip: file, from: job.t0 + (sol.report.first ?? 0) / job.fps, name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Movie clip', file: file.name, samples: placed.samples, people, report: sol.report, turn: placed.info.turn };
    dlg.close();
    add(out);
  }

  // `choose(start, end)` is for tests and the console: the same as trimming by hand
  return { open, choose: (a, b) => { job.touched = true; choose(a, b); return show(job.t0); }, get job() { return job; } };
}
