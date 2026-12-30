// For developers: checks the clip solver (web/js/clip.js) against the truth.
// It films a shot inside Swoopera, where the camera's real path is known, follows details through the pictures
// exactly as the app does, solves the camera, and prints how far the answer is from the real path.
//
//   1. serve web/ on a port (any static server; e.g. `python3 -m http.server 8791` inside web/)
//   2. node tools/clip-truth.mjs orbit            (or: fly, follow, "Before dark", or any shot name of the example film)
//      PORT=8791 by default. Needs Node and Playwright, which Swoopera itself does not.
//
// "follow" also marks Mira with a box and checks her walk. Pictures of the first, middle, and last frame, with the
// followed details drawn on, are written next to this file as clip-truth-*.jpg (ignored by git).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { solveClip, placeClip, boxRoute } from '../web/js/clip.js';
import { thingAt } from '../web/js/path.js';
let chromium; try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); } // the second way finds a Playwright installed for the whole computer (NODE_PATH)
const PORT = process.env.PORT || 8791, HERE = new URL('.', import.meta.url).pathname;
const which = process.argv[2] || 'orbit', W = Number(process.argv[3] || 640), FPS = 12;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(`http://localhost:${PORT}/index.html`);
await page.waitForFunction(() => window.swoopera && window.swoopera.S.project);
await page.waitForTimeout(1500);
const out = await page.evaluate(async ({ which, W, FPS }) => {
  const { S, stage } = window.swoopera, clipjs = await import('/js/clip.js'), path = await import('/js/path.js'), model = await import('/js/model.js');
  const p = S.project, DEG = Math.PI / 180, g = path.groundAt;
  let shot, clock = 0, box = null;
  const K = (t, x, z, up, focal, yaw, pitch) => ({ t, x, y: g(x, z) + up, z, yaw, pitch, focal });
  if (which === 'orbit') { // round the cabin
    const c = { x: -56, z: -14 }; shot = { keys: [], lookAt: null };
    for (let i = 0; i <= 8; i++) { const a = (100 + 15 * i) * DEG, x = c.x + 26 * Math.sin(a), z = c.z - 26 * Math.cos(a); const yp = path.yawPitchTo({ x, y: g(x, z) + 9, z }, { x: c.x, y: g(c.x, c.z) + 2.5, z: c.z }); shot.keys.push(K(1.25 * i, x, z, 9, 24, yp.yaw, yp.pitch)); }
  } else if (which === 'fly') { // over the meadow toward the cabin, turning
    shot = { lookAt: null, keys: [K(0, 60, 40, 14, 24, 285, -14), K(5, 20, 22, 12, 24, 292, -12), K(10, -15, 4, 9, 24, 275, -10), K(14, -34, -6, 6, 24, 262, -7)] };
  } else if (which === 'follow') { const sh = p.shots.find((s) => s.name === 'Into the sun'); shot = sh; clock = sh.clock; }
  else { const sh = p.shots.find((s) => s.name === which); shot = sh; clock = sh.clock || 0; }
  const a = model.aspectOf(p), H = Math.round(W / a / 2) * 2, dur = shot.keys[shot.keys.length - 1].t, n = Math.floor(dur * FPS) + 1;
  const sc = p.scenes.find((s) => s.id === (shot.scene || S.sceneId)); if (sc) stage.setTime(sc.time, true);
  stage.setCapture({ w: W, h: H });
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { willReadFrequently: true });
  const tracker = clipjs.createTracker(W, H), truth = [], stills = [], prep = path.prepare(shot);
  const t0 = performance.now(); let trackMs = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FPS, pose = path.poseAt(shot, t, p.things, prep);
    stage.setPose(pose, p, null, a, t + clock); stage.render(); if (i === 0) { stage.setPose(pose, p, null, a, t + clock); stage.render(); }
    cx.drawImage(stage.canvas, 0, 0, W, H);
    const d = cx.getImageData(0, 0, W, H).data, gray = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) gray[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
    const q = performance.now(); const r = tracker.push(gray); trackMs += performance.now() - q;
    if (i === 0 && which === 'follow') { // mark Mira: project her feet and head
      const th = p.things.find((x) => x.name === 'Mira'), at = path.thingAt(th, clock), f = (pose.focal * W) / 36, y0 = g(at.x, at.z) + at.y;
      const proj = (X) => { const yw = pose.yaw * DEG, pt = pose.pitch * DEG, fw = [Math.sin(yw) * Math.cos(pt), Math.sin(pt), -Math.cos(yw) * Math.cos(pt)], rt = [Math.cos(yw), 0, Math.sin(yw)], dn = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]], v = [X[0] - pose.x, X[1] - pose.y, X[2] - pose.z], dd = (u) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; return [W / 2 + (f * dd(rt)) / dd(fw), H / 2 + (f * dd(dn)) / dd(fw)]; };
      const foot = proj([at.x, y0, at.z]), head = proj([at.x, y0 + 1.75, at.z]), hh = foot[1] - head[1];
      box = { x: foot[0] - hh * 0.2, y: head[1], w: hh * 0.4, h: hh }; tracker.addBox('mira', box);
    }
    truth.push({ ...pose, mira: (() => { const th = p.things.find((x) => x.name === 'Mira'); const at = th && path.thingAt(th, t + clock); return at ? [at.x, at.z] : null; })() });
    if (i === 0 || i === n - 1 || i === (n >> 1)) { // a picture to look at, with the followed details drawn on
      cx.fillStyle = '#3f6'; for (const T of tracker.tracks) if (T.f0 + T.x.length - 1 === i) cx.fillRect(T.x[T.x.length - 1] - 1, T.y[T.y.length - 1] - 1, 3, 3);
      cx.strokeStyle = '#f36'; for (const b of tracker.boxes) { const r = b.frames[b.frames.length - 1]; if (!b.lost) cx.strokeRect(r.x, r.y, r.w, r.h); }
      stills.push(cv.toDataURL('image/jpeg', 0.85));
    }
    if (r.cut) break;
  }
  stage.setCapture(null);
  return { g0: g(shot.keys[0].x, shot.keys[0].z), clip: tracker.result(FPS), truth, stills, ms: performance.now() - t0, trackMs, clock, start: { x: shot.keys[0].x, z: shot.keys[0].z } };
}, { which, W, FPS });
console.log(`${which}: ${out.clip.frames} frames, ${out.clip.tracks.length} tracks, ${Math.round(out.ms)} ms in all, tracking ${Math.round(out.trackMs / out.clip.frames)} ms a frame`);
out.stills.forEach((s, i) => fs.writeFileSync(`${HERE}clip-truth-${which.replace(/\W+/g, '-')}-${i}.jpg`, Buffer.from(s.split(',')[1], 'base64')));
await browser.close();

// ---- solve, and compare with the truth
const name = which, D = out, { clip, truth } = out, opts = JSON.parse(process.argv[4] || '{}');
const t0 = Date.now(), sol = await solveClip(clip, opts);
if (!sol.ok) { console.log(name, 'FAILED:', sol.why); process.exit(1); }
let travel = 0; for (let i = 1; i < truth.length; i++) travel += Math.hypot(truth[i].x - truth[i - 1].x, truth[i].y - truth[i - 1].y, truth[i].z - truth[i - 1].z);
const auto = placeClip(sol, {}), first = auto.first, T0 = truth[first];
const pl = placeClip(sol, { travel, heading: T0.yaw, x: T0.x, z: T0.z });
const dy = T0.y - pl.samples[0].y; let ep = 0, ey = 0, et = 0, ef = 0;
for (const s of pl.samples) { const p = truth[Math.min(truth.length - 1, first + Math.round(s.t * clip.fps))]; ep = Math.max(ep, Math.hypot(s.x - p.x, s.y + dy - p.y, s.z - p.z)); ey = Math.max(ey, Math.abs(((s.yaw - p.yaw + 540) % 360) - 180)); et = Math.max(et, Math.abs(s.pitch - p.pitch)); ef = Math.max(ef, Math.abs(s.focal / p.focal - 1)); }
const r = sol.report;
console.log(`${name}: ${sol.mode}, ${Date.now() - t0} ms; ${r.solved}/${r.frames} frames, ${r.keyFrames} key frames, ${r.points} details, miss ${r.rms}px, parallax ${r.parallax}°, lens ${r.lens35} (true ${truth[0].focal}→${truth[truth.length - 1].focal}) sure=${r.lensSure}`);
console.log(`   true travel ${travel.toFixed(1)} m. Worst error: position ${ep.toFixed(2)} m (${(100 * ep / travel).toFixed(1)}%), heading ${ey.toFixed(2)}°, tilt ${et.toFixed(2)}°, lens ${(ef * 100).toFixed(1)}%`);
console.log(`   placed alone: tilt at start ${auto.info.tilt}° (true ${T0.pitch.toFixed(1)}, by ${auto.info.tiltHow}); with true size: start height ${pl.info.height} m; roll ${auto.info.roll}°; notes: ${r.notes.join('; ')}`);
for (const b of clip.boxes || []) {
    for (const [label, o] of [['size from the true travel, ground from her height', { travel, person: { box: b, tall: 1.75 } }], ['size from her height and the ground seen', { by: 'person', person: { box: b, tall: 1.75 } }]]) {
    const pp = placeClip(sol, { ...o, heading: T0.yaw, x: T0.x, z: T0.z }), route = boxRoute(clip, pp, b, 0);
    console.log(`   ${label}: start height ${pp.info.height} m (true ${(T0.y - D.g0).toFixed(2)}), travel ${pp.info.travel} m, height by ${pp.info.heightBy}`);
    if (route) { const th = { x: route.x, z: route.z, walk: route.walk, pace: route.pace, delay: route.delay }; let worst = 0; for (let i = b.f0; i < b.f0 + b.frames.length; i++) { const t = (i - first) / clip.fps, at = thingAt(th, t), m = truth[i].mira; worst = Math.max(worst, Math.hypot(at.x - m[0], at.z - m[1])); } console.log(`      route: ${route.walk.length} points, pace ${route.pace}, followed ${b.frames.length} frames, worst distance from where she truly was: ${worst.toFixed(2)} m`); }
  }
}
