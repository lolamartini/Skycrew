// Swoopera space maps: the three screens that turn a video of a real place into a set.
//   1. choose the video, the part of it, and how carefully to work
//   2. watch it work (reading pictures here; everything else happens in spacework.js, away from the screen)
//   3. see the map from above, tell Swoopera how big the place is, and put it in a film
// The video never leaves the computer. The network that reads it is fetched once, and only after the button that says so.

import { floorPlan, bestSize, slide, footage, crispness } from './space.js';

const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1), fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const EYE = 1.5; // the camera is taken to be held this high until the person says otherwise
const FINE = { quick: { long: 392, most: 90, name: 'Quick' }, fine: { long: 504, most: 150, name: 'Careful' } }; // picture size for the network, and the most pictures
const SLIDE = 0.2; // the view may slide this share of its width from one picture to the next: at 0.4 the map comes out bent

export function createSpaceImport({ dlg, openDialog, toast, esc, add, save, busy, store }) {
  let job = null, worker = null, waiting = null, title = '', lock = null;
  // The last finished map that has not been put in a film yet. Kept in this browser, so neither Esc nor a reload throws it away.
  let shelf = null; const ready = Promise.resolve().then(() => store && store.get()).then((v) => { if (v && !shelf) shelf = v; }, () => {});
  const put = (v) => { shelf = v; if (store) Promise.resolve(store.set(v)).catch(() => {}); };
  const $ = (s) => dlg.querySelector(s);

  function boss() { // the worker, started the first time it is needed
    if (worker) return worker;
    worker = new Worker(new URL('./spacework.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => heard(e.data);
    worker.onerror = (e) => { e.preventDefault(); heard({ type: 'fail', why: e.message || 'worker' }); };
    return worker;
  }
  const have = () => new Promise((res) => { waiting = res; boss().postMessage({ type: 'have' }); setTimeout(() => { if (waiting === res) { waiting = null; res(false); } }, 4000); });
  function kill() { if (worker) worker.terminate(); worker = null; waiting = null; }

  function close() {
    if (!job) return;
    const j = job; job = null; j.stop = true; if (j.stage === 'work' || j.stage === 'judge') kill(); awake(false); name(null);
    if (j.stage === 'result' && !j.used) toast(`Your map of ${j.title} is kept. Choose "Place from a video" again to get back to it.`);
    if (j.video) { j.video.pause(); j.video.removeAttribute('src'); j.video.load(); URL.revokeObjectURL(j.url); } busy(false);
  }
  dlg.addEventListener('close', close);
  // While it works: the screen stays on, and the tab's name shows how far it is, for whoever is in another tab.
  async function awake(on) { try { if (on) { if (!lock && navigator.wakeLock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); if (!job || job.stage !== 'work') awake(false); } } else if (lock) { const l = lock; lock = null; await l.release(); } } catch { lock = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (job && job.stage === 'work') awake(true); if (job && job.stage === 'result') name(null); } });
  function name(text) { if (text) { if (!title) title = document.title; document.title = text; } else if (title) { document.title = title; title = ''; } }
  function chime() { try { const a = new AudioContext(), t = a.currentTime; [523, 784].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + i * 0.18); g.gain.linearRampToValueAtTime(0.12, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + i * 0.18 + 0.7); o.connect(g).connect(a.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.75); }); setTimeout(() => a.close(), 1500); } catch { /* no sound */ } }

  // The way in. If a finished map is still waiting, that comes first.
  async function begin(choose) {
    await ready; if (!shelf) return choose();
    openDialog(`<h1>Map a place from a video</h1><p class="sub">Your map of <b>${esc(shelf.title)}</b> is finished and has not been used yet.</p><div class="buttons"><button data-shelf="drop">Throw it away</button><span class="grow"></span><button data-shelf="new">Map another video</button><button class="primary" data-shelf="open">Open the map</button></div>`);
    dlg.querySelectorAll('[data-shelf]').forEach((b) => { b.onclick = () => { const what = b.dataset.shelf; if (what === 'open') { close(); job = { ...shelf, video: null, url: '', stage: 'result', used: false }; result(); } else { if (what === 'drop') put(null); dlg.close(); if (what === 'new') choose(); } }; });
  }
  dlg.addEventListener('cancel', (e) => { if (job && job.stage === 'work') e.preventDefault(); }); // Esc must not throw minutes of work away

  async function open(file) {
    close();
    const video = document.createElement('video'), url = URL.createObjectURL(file); video.muted = true; video.playsInline = true; video.preload = 'auto'; video.controls = true;
    const me = job = { file, url, video, stage: 'load', stop: false, how: 'quick' };
    openDialog('<h1>Map a place from a video</h1><p class="sub">Opening the video…</p>');
    const ok = await new Promise((res) => { video.onloadeddata = () => res(true); video.onerror = () => res(false); video.src = url; setTimeout(() => res(video.readyState >= 2), 15000); });
    if (job !== me) return;
    if (!ok || !(video.duration > 0.3) || !video.videoWidth) {
      job = null; video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); // it stays on the screen: this is worth reading slowly
      return openDialog(`<h1>This video would not open</h1><p class="sub"><b>${esc(file.name)}</b> is in a form this browser cannot play.</p><ul class="poor"><li><b>Filmed with an iPhone?</b> On the phone, choose Settings, Camera, Formats, <b>Most Compatible</b>, and film it again. That setting is only for new videos.</li><li><b>Another phone or camera:</b> look in its video settings for H.264 instead of H.265 or HEVC.</li><li><b>Already filmed it?</b> Try Swoopera in another browser (Chrome, Edge), or save the video again as an MP4 (H.264) with a video program.</li></ul><div class="buttons"><span class="grow"></span><button class="primary" data-close>Close</button></div>`);
    }
    Object.assign(me, { title: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My place', dur: video.duration, t0: 0, t1: Math.min(video.duration, 180) });
    me.have = await have(); if (job === me) setup();
  }

  // ---- screen 1
  function setup() {
    job.stage = 'setup'; job.judged = false; job.video.controls = true; busy(false); awake(false); name(null);
    openDialog(`<h1>Map a place from a video</h1>
      <p class="sub">Swoopera works out how far away everything in the video is, and builds the place as a 3D set you can plan shots in.</p>
      <div class="clipview" id="space-video"></div>
      <div class="clipplay"><button data-space="in" title="Use the video from where it is now">Start here</button><button data-space="out" title="Use the video up to where it is now">End here</button><output id="space-part"></output></div>
      <div class="form clipform"><label class="row"><span>How carefully</span><select id="space-how">${Object.entries(FINE).map(([id, q]) => `<option value="${id}" ${id === job.how ? 'selected' : ''}>${q.name}${id === 'fine' ? ': more pictures, more detail, takes longer' : ''}</option>`).join('')}</select></label></div>
      <p class="hint"><b>What films well:</b> walk slowly through the place in one unbroken take, moving sideways as well as turning, and end where you began. Point at the floor and the corners too. What the camera never sees stays open. Mirrors, windows, bare white walls and people walking about confuse it. Before the next one, see New, <b>How to film it</b>.</p>
      ${job.have ? '' : `<p class="warn">The first time, Swoopera has to fetch the mapping tool: <b>105 MB, once</b>, from huggingface.co. It is Depth Anything 3 (small), free and open source (Apache 2.0). After that it works without the internet.</p>`}
      <p class="hint">Your video stays on this computer. Nothing of it is sent anywhere.</p>
      <div class="buttons"><span class="grow"></span><button data-close>Cancel</button><button class="primary" data-space="go">${job.have ? 'Build the place' : 'Fetch the tool and build the place'}</button></div>`);
    $('#space-video').append(job.video); part();
  }
  function part() {
    const len = job.t1 - job.t0, el = $('#space-part'); if (!el) return;
    el.textContent = len < 3 ? 'Choose at least 3 seconds.' : `${fmt(job.t0)} to ${fmt(job.t1)} of ${fmt(job.dur)}${len > 100 ? '. That is long for one map: rooms filmed separately come out better' : ''}`;
    $('[data-space=go]').disabled = len < 3;
  }

  // ---- screen 2
  function progress(share, text) { const a = $('#space-say'), b = $('#space-fill'); if (job && job.stage === 'work') name(`${Math.round(clamp01(share) * 100)}% · Mapping`); const wait = left(share); if (a) a.textContent = text + wait; if (b) b.style.width = `${Math.round(clamp01(share) * 100)}%`; }
  // How long is left. Nearly all the time goes into the look at every picture (0.32 to 0.70 of the bar), so its own pace tells.
  function left(share) {
    if (!job || job.stage !== 'work') return ''; const now = performance.now() / 1000;
    if (share < 0.32) return ''; if (!job.pace) job.pace = { t: now, share };
    const done = (share - job.pace.share) / (0.7 - job.pace.share), spent = now - job.pace.t; let s;
    if (share <= 0.7) { if (done < 0.06 || spent < 4) return ''; s = (spent / done) * (1 - done) + (spent / done) * 0.3; job.pace.whole = spent / done; job.pace.end = now; } else s = Math.max(5, (job.pace.whole || 20) * 0.3 * (1 - (share - 0.7) / 0.3));
    return s < 50 ? '. Less than a minute left' : `. About ${Math.round(s / 60) || 1} minute${Math.round(s / 60) > 1 ? 's' : ''} left`;
  }
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  function seek(v, t) { return new Promise((res) => { let done = false; const end = () => { if (done) return; done = true; v.removeEventListener('seeked', end); clearTimeout(timer); res(); }, timer = setTimeout(end, 4000); v.addEventListener('seeked', end); v.currentTime = Math.min(Math.max(0, t), v.duration - 0.02); }); }
  async function run() {
    const me = job, v = job.video, Q = FINE[job.how], len = job.t1 - job.t0;
    job.stage = 'work'; job.stop = false; job.pace = null; busy(true); awake(true); v.pause(); v.controls = false; job.began = performance.now();
    openDialog(`<h1>Building the place</h1><p class="sub" id="space-say">Looking through the video</p>
      <div class="clipview"><canvas id="space-cv" width="560" height="${Math.round((560 * v.videoHeight) / v.videoWidth)}"></canvas></div><div class="clipbar"><b id="space-fill"></b></div>
      <p class="hint" id="space-how-say">This takes a few minutes. You can leave it working, but keep this tab open. The tab's name shows how far it is, and it chimes when it is done.</p><div class="buttons"><span class="grow"></span><button data-space="stop">Stop</button></div>`);
    const halt = () => job !== me || me.stop, cv = $('#space-cv'), sx = cv.getContext('2d');
    // First a quick look: how sharp is each moment, and how much has the picture changed since the one before?
    const N = 128, M = 192, close_ = new OffscreenCanvas(M, M), zx = close_.getContext('2d', { willReadFrequently: true }), grey = (d, n) => { const g = new Float32Array(n * n); for (let k = 0; k < g.length; k++) g[k] = 0.3 * d[k * 4] + 0.59 * d[k * 4 + 1] + 0.11 * d[k * 4 + 2]; return g; }, tiny = new OffscreenCanvas(N, N), tx = tiny.getContext('2d', { willReadFrequently: true }), tries = Math.round(Math.min(600, Math.max(48, len * 8))), look = me.judged ? me.look : []; let old = null;
    if (!me.judged) for (let i = 0; i < tries; i++) {
      const t = job.t0 + (len * (i + 0.5)) / tries; await seek(v, t); if (halt()) return over(me);
      tx.drawImage(v, 0, 0, N, N); const d = tx.getImageData(0, 0, N, N).data, g = new Float32Array(N * N); for (let k = 0; k < g.length; k++) g[k] = 0.3 * d[k * 4] + 0.59 * d[k * 4 + 1] + 0.11 * d[k * 4 + 2];
      let s = 0; for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const k = y * N + x; s += Math.abs(4 * g[k] - g[k - 1] - g[k + 1] - g[k - N] - g[k + N]); }
      const c = Math.min(v.videoWidth, v.videoHeight, (M * Math.max(v.videoWidth, v.videoHeight)) / 640); zx.drawImage(v, (v.videoWidth - c) / 2, (v.videoHeight - c) / 2, c, c, 0, 0, M, M); // the middle, as fine as a picture 640 wide
      look.push({ t, sharp: s, moved: old ? slide(old, g, N) : 0, light: g.reduce((a, b) => a + b, 0) / g.length, crisp: crispness(grey(zx.getImageData(0, 0, M, M).data, M), M) }); old = g;
      if (i % 4 === 0) { sx.drawImage(v, 0, 0, cv.width, cv.height); progress((0.1 * i) / tries, 'Looking through the video'); }
    }
    me.look = look; const poor = footage(look); if (poor.length && !me.judged) { if (!(await judge(me, poor))) return; if (halt()) return over(me); return run(); } // asked once; then it starts again with the answer
    // Then choose: evenly by how far the view slides, not by the clock, and the sharpest of each few. Walking straight ahead hardly
    // slides the view, so time counts a little too.
    let sum = 0; for (const q of look) { sum += q.moved + (0.22 * len) / tries; q.at = sum; }
    const want = Math.max(16, Math.round(sum / SLIDE)), n = Math.min(Q.most, want, tries); me.hurried = want > Q.most * 1.7;
    const pick = []; for (let i = 0; i < n; i++) { const a = (sum * i) / n, b = (sum * (i + 1)) / n, c = look.filter((q) => q.at > a && q.at <= b && !pick.includes(q)); if (c.length) pick.push(c.reduce((x, y) => (y.sharp > x.sharp ? y : x))); }
    if (pick.length < 8) for (const q of look) if (pick.length < 8 && !pick.includes(q)) pick.push(q); pick.sort((a, b) => a.t - b.t);
    // The network wants sides that divide by 14; the colours come from pictures twice as fine.
    const k = Q.long / Math.max(v.videoWidth, v.videoHeight), w = Math.round((v.videoWidth * k) / 14) * 14, h = Math.round((v.videoHeight * k) / 14) * 14, grow = Math.min(2, Math.max(1, v.videoWidth / w)), W = Math.round(w * grow), H = Math.round(h * grow);
    const one = new OffscreenCanvas(w, h), ox = one.getContext('2d', { willReadFrequently: true }); ox.imageSmoothingQuality = 'high'; const small = [], big = [], times = [], top = Math.max(...pick.map((q) => q.sharp));
    for (let i = 0; i < pick.length; i++) {
      await seek(v, pick[i].t); if (halt()) { big.forEach((b) => b.close()); return over(me); }
      ox.drawImage(v, 0, 0, w, h); small.push(ox.getImageData(0, 0, w, h).data); big.push(await createImageBitmap(v, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' })); times.push(pick[i].t - job.t0);
      if (i % 3 === 0) sx.drawImage(v, 0, 0, cv.width, cv.height); progress(0.1 + (0.05 * i) / pick.length, `Taking picture ${i + 1} of ${pick.length}`);
    }
    if (halt()) return over(me);
    me.times = times; me.still = big[0] && cv;
    boss().postMessage({ type: 'build', job: { w, h, small, big, sharp: pick.map((q) => 0.4 + (0.6 * q.sharp) / top), eye: EYE, fine: job.how === 'fine' } }, [...small.map((s) => s.buffer), ...big]);
  }
  // Something about the video will make a poor map: say so now, not after the long wait. True to go on.
  function judge(me, poor) {
    me.stage = 'judge'; busy(false); awake(false); name(null);
    openDialog(`<h1>Before the long wait</h1><p class="sub">This video may not make a good map.</p><ul class="poor">${poor.map((q) => `<li>${esc(q.text)}.</li>`).join('')}</ul>
      <p class="hint">What helps: walk slowly, turn slowly, switch the lights on, and wipe the lens. You can also choose only the good part of the video.</p>
      <div class="buttons"><button data-judge="back">Choose another part</button><span class="grow"></span><button class="primary" data-judge="on">Carry on anyway</button></div>`);
    return new Promise((res) => dlg.querySelectorAll('[data-judge]').forEach((b) => { b.onclick = () => { if (job !== me) return res(false); if (b.dataset.judge === 'on') { me.judged = true; res(true); } else { setup(); res(false); } }; }));
  }
  function over(me) { if (job === me) setup(); }

  function heard(m) {
    if (m.type === 'have') { if (waiting) { waiting(m.yes); waiting = null; } return; }
    if (!job || job.stage !== 'work') return;
    if (m.type === 'fetch') progress(0.15 + 0.15 * m.share, `Fetching the mapping tool: ${Math.round(m.share * 105)} of 105 MB`);
    else if (m.type === 'open') { job.have = true; progress(0.3, 'Starting the mapping tool'); }
    else if (m.type === 'how') { const el = $('#space-how-say'); if (el) el.textContent = `Working on this computer's ${m.how.startsWith('graphics') ? 'graphics card' : 'processor'}. You can leave it working, but keep this tab open.`; }
    else if (m.type === 'look') progress(m.what === 'space' ? 0.32 + 0.38 * m.share : 0.7 + 0.12 * m.share, m.what === 'space' ? `Working out how far away everything is: ${Math.round(m.share * 100)}%` : 'Checking the places you came back to');
    else if (m.type === 'step') progress(m.step === 'fuse' ? 0.82 + 0.12 * m.share : 0.95, m.step === 'fuse' ? 'Building walls and surfaces' : 'Putting the pictures on the surfaces');
    else if (m.type === 'done') { Object.assign(job, { out: m, size: 1 }); if (document.hidden) name('✓ Map ready'); chime(); awake(false); put({ title: job.title, out: m, times: job.times, t0: job.t0, how: job.how, hurried: job.hurried, size: 1 }); result(); if (document.hidden) name('✓ Map ready'); }
    else if (m.type === 'fail') failed(m.why);
  }
  function failed(why) {
    if (why === 'stopped') return setup();
    kill(); job.stage = 'failed'; busy(false); awake(false); name('✕ Mapping stopped'); if (!document.hidden) name(null);
    const net = /fetch|network|load failed/i.test(why), text = net ? 'The mapping tool could not be fetched. Check the internet connection, then try again. It comes from huggingface.co.'
      : why === 'check' ? 'The mapping tool that arrived was not the file it should be, so Swoopera threw it away. Try again later.'
      : why === 'empty' ? 'There was not enough to go on. The camera has to move through the place, past things with some detail on them.'
      : /alloc|memory|range/i.test(why) ? 'The computer ran out of memory. Close other tabs, use Quick, or choose a shorter part of the video.' : 'Something went wrong while building the place. Try a shorter part of the video, or Quick.';
    openDialog(`<h1>That did not work</h1><p class="sub">${text}</p><p class="hint">For a bug report: ${esc(String(why).slice(0, 200))}</p><div class="buttons"><span class="grow"></span><button data-close>Close</button><button class="primary" data-space="back">Back</button></div>`);
  }

  // ---- screen 3
  function result() {
    job.stage = 'result'; busy(false); job.size = job.size || 1; job.marks = []; job.known = []; if (!document.hidden) name(null);
    const { report: r } = job.out, mins = r.seconds < 90 ? `${Math.round(r.seconds)} seconds` : `${f1(r.seconds / 60)} minutes`, notes = [];
    if (r.used < r.pictures) notes.push(`${r.pictures - r.used} of the ${r.pictures} pictures would not join the rest, so part of the video is missing. A cut or a very quick turn does that`);
    if (!r.floor) notes.push('no clear floor was seen, so the level and the size are guesses');
    const bent = r.rough > 0.06 || r.worst > 0.15; if (bent) notes.push('neighbouring pictures do not agree well, so the place has probably come out bent: treat this as a rough sketch, and do not trust it for a flight');
    if (bent && job.hurried) notes.push(`the camera moved quickly for so few pictures${job.how === 'quick' ? '; try Careful, or a shorter part' : '; try a shorter part, or film it again more slowly'}`);
    openDialog(`<h1>Here is the place</h1><p class="sub">Seen from above. Built from ${r.used} pictures in ${mins}${r.loops ? `, with ${r.loops} place${r.loops === 1 ? '' : 's'} checked again where you came back` : ''}.</p>
      <div class="clipview plot"><canvas id="space-plan" width="1144" height="${Math.round(Math.min(860, Math.max(500, 1144 * (job.out.size[2] / job.out.size[0]))))}"></canvas></div>
      <p class="hint" id="space-key"></p>
      ${notes.length ? `<p class="warn">Worth knowing: ${esc(notes.join('; '))}.</p>` : ''}
      <h2>How big is it?</h2><p class="hint">A video has no metres in it. Swoopera assumed the camera was held ${EYE} m above the floor, and that guess can be a fifth out. If you know a real distance, <b>click its two ends on the map</b> and type it in: that is much better. The longer the distance, the better.</p>
      <div class="form clipform spaceform"><label class="row"><span>Camera height</span><input type="number" id="space-eye" min="0.2" max="100" step="0.05" value="${(EYE * job.size).toFixed(2)}"><em>m above the floor</em></label>
        <label class="row"><span>Between the clicks</span><input type="number" id="space-known" min="0.1" max="1000" step="0.05" disabled><em id="space-known-say">m (click two points on the map first)</em></label>
        <p class="hint" id="space-more"></p>
        <label class="row"><span>Name</span><input type="text" id="space-name" maxlength="40" value="${esc(job.title)}"></label></div>
      <p class="hint" id="space-size"></p>
      <div class="form clipform"><label class="row"><span>Look</span><select id="space-look"><option value="dressed">Simple shapes, with the pictures</option><option value="simple">Simple shapes, plain colours</option><option value="film">As filmed (every bump and hole)</option></select></label></div>
      <label class="cliptick"><input type="checkbox" id="space-walk" checked> Add my own walk as a first shot, to compare with the video</label>
      <div class="buttons stay"><button data-space="save" title="An ordinary 3D file: Blender, Unreal and most other 3D programs open it">⬇ Save the 3D file</button><span class="grow"></span><button data-space="here" title="Puts the room into the scene that is open, next to any room already there">Add to this scene</button><button data-space="scene" title="A scene of its own for the room; your other scenes can be anywhere else">Add as a new scene</button><button class="primary" data-space="fresh">New film in this place</button></div>`);
    plan(); const me = job; if (job.out.above && !job.photo) createImageBitmap(job.out.above).then((b) => { me.photo = b; me.plain = false; if (job === me && me.stage === 'result') plan(); }, () => {});
  }
  function plan() {
    const cv = $('#space-plan'); if (!cv) return; const x = cv.getContext('2d'), { vox: m, size, walk } = job.out, W = cv.width, H = cv.height, s = Math.min((W - 60) / size[0], (H - 60) / size[2]), P = (a, b) => [W / 2 + a * s, H / 2 + b * s], g = floorPlan(m), C = [null, '#3d3947', '#a5794f', '#efe6da'];
    job.toMap = (px, py) => [(px - W / 2) / s, (py - H / 2) / s];
    x.fillStyle = '#0d0b10'; x.fillRect(0, 0, W, H);
    const photo = job.photo && !job.plain; if (photo) { x.imageSmoothingQuality = 'high'; x.drawImage(job.photo, ...P(-size[0] / 2, -size[2] / 2), size[0] * s, size[2] * s); }
    $('#space-key').innerHTML = `${photo ? '<span class="mapkey wall"></span>walls and tall things <span class="mapkey path"></span>your walk. Dark: never seen.' : '<span class="mapkey wall"></span>walls and tall things <span class="mapkey low"></span>furniture and low things <span class="mapkey free"></span>open floor <span class="mapkey path"></span>your walk. Dark: never seen.'}${job.photo ? ` <button class="mini" data-space="swap">${photo ? 'Show it as a plain map' : 'Show the pictures'}</button>` : ''}`;
    for (let k = 0; k < m.nz; k++) for (let i = 0; i < m.nx; i++) { const c = C[g[k * m.nx + i]]; if (!c || (photo && g[k * m.nx + i] !== 3)) continue; const [a, b] = P(m.ox + i * m.cell, m.oz + k * m.cell); x.fillStyle = c; x.fillRect(a, b, m.cell * s + 0.6, m.cell * s + 0.6); }
    x.strokeStyle = '#ff8a5c'; x.lineWidth = 3; x.lineJoin = 'round'; x.beginPath(); walk.forEach((q, i) => { const p = P(q[0], q[2]); if (i) x.lineTo(...p); else x.moveTo(...p); }); x.stroke();
    x.fillStyle = '#ff8a5c'; const st = P(walk[0][0], walk[0][2]); x.beginPath(); x.arc(...st, 8, 0, 7); x.fill();
    const bar = [0.5, 1, 2, 5, 10, 20, 50, 100].find((q) => (q / job.size) * s > 70) || 100; x.fillStyle = '#efe6da'; x.fillRect(24, H - 26, (bar / job.size) * s, 4); x.font = '20px system-ui, sans-serif'; x.fillText(`${bar} m`, 24, H - 36);
    x.strokeStyle = '#7fe0ff'; x.fillStyle = '#7fe0ff'; x.lineWidth = 2; for (const q of job.known) { const [a, b] = [P(...q.a), P(...q.b)]; x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); x.fillText(`${q.real} m`, (a[0] + b[0]) / 2 + 8, (a[1] + b[1]) / 2 - 8); }
    measured();
    x.lineWidth = 2; for (const q of job.marks) { x.beginPath(); x.arc(...P(...q), 6, 0, 7); x.fill(); } if (job.marks.length === 2) { x.beginPath(); x.moveTo(...P(...job.marks[0])); x.lineTo(...P(...job.marks[1])); x.stroke(); }
    const tall = size[1] * job.size; $('#space-size').textContent = `The place is ${f1(size[0] * job.size)} by ${f1(size[2] * job.size)} m, and ${f1(size[1] * job.size)} m to the highest thing seen.${tall > 3.6 || tall < 1.9 ? ` That is ${tall > 3.6 ? 'high' : 'low'} for a room: if this is an ordinary one, the size is wrong, so please measure something.` : ''}`;
  }
  // What the measurements say together, and the way to add another
  function measured() {
    const el = $('#space-more'), now = job.marks.length === 2 && job.real > 0 ? [{ gap: gap(), real: job.real }] : [], B = bestSize([...job.known, ...now]); if (!el) return;
    el.innerHTML = !B ? 'Marks on the floor, such as bright tape, show up well on this map. Measure between two marks as far apart as you can.' : `${B.n > 1 ? `${B.n} distances, and they agree to within <b>${Math.max(1, Math.round(B.off * 100))}%</b>.${B.off > 0.1 ? ' That is a lot: check the numbers. If they are right, the map is bent there.' : ''}` : 'One distance. A second one, across the first, makes the size surer and shows whether the map is bent.'} ${now.length ? '<button class="mini" data-space="another">＋ Measure another</button>' : ''}${job.known.length ? ' <button class="mini" data-space="nomarks">Clear them</button>' : ''}`;
  }
  const gap = () => Math.hypot(job.marks[0][0] - job.marks[1][0], job.marks[0][1] - job.marks[1][1]);
  function scale(k, from) { if (!(k > 0.02 && k < 200)) return; job.size = k; if (shelf) shelf.size = k; if (from !== 'eye') $('#space-eye').value = (EYE * k).toFixed(2); if (from !== 'known' && job.marks.length === 2) $('#space-known').value = (gap() * k).toFixed(2); plan(); }

  dlg.addEventListener('pointerdown', (e) => {
    if (!job || job.stage !== 'result' || e.target.id !== 'space-plan') return;
    const r = e.target.getBoundingClientRect(), p = job.toMap(((e.clientX - r.left) / r.width) * e.target.width, ((e.clientY - r.top) / r.height) * e.target.height);
    if (job.marks.length === 2) { job.marks = []; job.real = 0; } job.marks.push(p);
    const two = job.marks.length === 2 && gap() > 0.05, el = $('#space-known'); el.disabled = !two; el.value = two ? (gap() * job.size).toFixed(2) : ''; $('#space-known-say').textContent = two ? 'm: type the real distance' : 'm (now click the other end)'; plan(); if (two) { e.preventDefault(); el.focus(); el.select(); }
  });
  dlg.addEventListener('input', (e) => {
    if (!job) return;
    if (e.target.id === 'space-how') { job.how = e.target.value; part(); }
    if (e.target.id === 'space-eye') { job.known = []; job.real = 0; } // the two ways of saying it: the last one counts
    if (e.target.id === 'space-eye') scale(Number(e.target.value) / EYE, 'eye');
    if (e.target.id === 'space-known' && job.marks.length === 2) { job.real = Number(e.target.value) || 0; const B = bestSize([...job.known, { gap: gap(), real: job.real }]); if (B) scale(B.size, 'known'); }
  });
  dlg.addEventListener('click', (e) => {
    const b = job && e.target.closest('[data-space]'); if (!b) return; const what = b.dataset.space, now = job.video ? job.video.currentTime : 0;
    if (what === 'in') { job.t0 = Math.min(now, job.dur - 3); if (job.t1 < job.t0 + 3) job.t1 = job.dur; part(); }
    else if (what === 'out') { job.t1 = Math.max(now, Math.min(3, job.dur)); if (job.t0 > job.t1 - 3) job.t0 = 0; part(); }
    else if (what === 'go') run();
    else if (what === 'stop') { job.stop = true; b.disabled = true; kill(); setup(); }
    else if (what === 'another') { job.known.push({ a: job.marks[0], b: job.marks[1], gap: gap(), real: job.real }); job.marks = []; job.real = 0; $('#space-known').value = ''; $('#space-known').disabled = true; $('#space-known-say').textContent = 'm (click the two ends of the next one)'; plan(); }
    else if (what === 'nomarks') { job.known = []; job.marks = []; job.real = 0; $('#space-known').value = ''; $('#space-known').disabled = true; $('#space-known-say').textContent = 'm (click two points on the map first)'; plan(); }
    else if (what === 'swap') { job.plain = !job.plain; plan(); }
    else if (what === 'back') setup();
    else if (what === 'save') save(`${job.title}.glb`, new Blob([job.out.glb], { type: 'model/gltf-binary' }));
    else if (what === 'here' || what === 'fresh' || what === 'scene') {
      const o = job.out, give = { glb: o.glb, vox: o.vox, size: job.size, fresh: what === 'fresh', scene: what === 'scene', look: $('#space-look').value, name: $('#space-name').value.trim() || 'My place', file: job.file, from: job.t0, walk: $('#space-walk').checked ? o.walk.map((q) => [job.times[q[5]], ...q.slice(0, 5), q[6]]) : null, path: o.walk };
      job.used = true; close(); dlg.close(); Promise.resolve(add(give)).then((ok) => { if (ok) put(null); }); // it leaves the shelf only once it is safely in the film
    }
  });
  return { open, begin, get shelf() { return shelf; }, get job() { return job; }, heard };
}
