// Swoopera space maps: the worker. It runs the network and all the sums away from the screen, so the page stays alive.
//
// The network is Depth Anything 3, small (ByteDance Seed, Apache 2.0), in the form Hugging Face made for browsers. It is run by
// ONNX Runtime Web (Microsoft, MIT; web/vendor/onnx). The network's file is 105 MB, too big to keep in Swoopera's own folder, so it
// is fetched once, when the person presses the button that says so, checked against the fingerprints below, and kept by the
// browser. Only the file comes in. Nothing of the video goes out.

import * as ort from '../vendor/onnx/ort.webgpu.min.mjs';
import { joinGroups, findLoops, upright, fuse, surface, paint, dress, fromAbove, toGLB, solidMap, walkedThrough } from './space.js';

const BASE = 'https://huggingface.co/onnx-community/depth-anything-v3-small/resolve/0b6a7f3bf5595f9950b91389e0da3a0de130324c/onnx/';
const FILES = [
  { name: 'model.onnx', size: 640691, sha: '396008798244a074297fd88e450433b1357fc687f534939375c804ded86e7b2a' },
  { name: 'model.onnx_data', size: 104702464, sha: '802bb24741e67f5bb2b369fc64d40afe11439cc895d676d658d65cfb75c9860f' },
];
const KEEP = 'swoopera-space-1', OLD = 'skycrew-space-1', GROUP = 8, STEP = 5; // pictures shown together, and how far each group moves on: three are shared
const say = (type, more = {}) => self.postMessage({ type, ...more });
const breathe = () => new Promise((r) => setTimeout(r, 0));
let session = null, how = '', stop = false;

async function cache() {
  if (!self.caches) return null;
  const c = await caches.open(KEEP);
  if (await caches.has(OLD)) { // kept by an earlier version, under the app's old name: move it rather than fetch 105 MB again
    try { const o = await caches.open(OLD); for (const q of await o.keys()) if (!(await c.match(q))) await c.put(q, await o.match(q)); await caches.delete(OLD); } catch { /* no room for both: it is fetched again */ await caches.delete(OLD); }
  }
  return c;
}
async function have() { const c = await cache(); if (!c) return false; for (const f of FILES) if (!(await c.match(BASE + f.name))) return false; return true; }
async function fetchAll() {
  const c = await cache(), total = FILES.reduce((s, f) => s + f.size, 0), out = []; let got = 0;
  for (const f of FILES) {
    const kept = c && await c.match(BASE + f.name);
    if (kept) { out.push(new Uint8Array(await kept.arrayBuffer())); got += f.size; continue; }
    const r = await fetch(BASE + f.name, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('fetch ' + r.status);
    const buf = new Uint8Array(f.size), rd = r.body.getReader(); let o = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; if (o + value.length > f.size) throw new Error('check'); buf.set(value, o); o += value.length; got += value.length; say('fetch', { share: got / total }); }
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (o !== f.size || sha !== f.sha) throw new Error('check'); // not the file it should be: never run it
    if (c) await c.put(BASE + f.name, new Response(buf)).catch(() => {}); // no room to keep it: it still works this time
    out.push(buf);
  }
  return out;
}
async function ready(plain) { // open the network: on the graphics card if that works, else on the processor
  if (session) return;
  const [model, data] = await fetchAll();
  say('open');
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1; ort.env.wasm.wasmPaths = new URL('../vendor/onnx/', import.meta.url).href; ort.env.logLevel = 'error';
  let card = null; try { card = !plain && navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { /* no card */ }
  const make = (ep) => ort.InferenceSession.create(model, { executionProviders: [ep], externalData: [{ path: 'model.onnx_data', data }], graphOptimizationLevel: 'all' });
  if (card && !(card.info && card.info.isFallbackAdapter)) try { session = await make('webgpu'); how = 'graphics card'; return; } catch { session = null; }
  session = await make('wasm'); how = `processor, ${ort.env.wasm.numThreads} at a time`;
}
async function look(job, frames) { // show the network a group of pictures
  const { w, h } = job, n = frames.length, a = 3 * w * h, x = new Float32Array(n * a), M = [0.485, 0.456, 0.406], S = [0.229, 0.224, 0.225];
  frames.forEach((f, i) => { const p = job.small[f]; for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) x[i * a + c * w * h + k] = (p[k * 4 + c] / 255 - M[c]) / S[c]; });
  const input = new ort.Tensor('float32', x, [1, n, 3, h, w]), r = await session.run({ pixel_values: input }), get = async (t) => { const d = Float32Array.from(await t.getData()); t.dispose(); return d; };
  const depth = await get(r.predicted_depth), conf = await get(r.confidence), e = await get(r.extrinsics), q = await get(r.intrinsics), E = [], K = [];
  for (let i = 0; i < n; i++) { E.push([...e.subarray(i * 12, i * 12 + 12)]); K.push([...q.subarray(i * 9, i * 9 + 9)]); }
  if (!depth.every(Number.isFinite) || !e.every(Number.isFinite)) throw new Error('nan');
  return { frames, depth, conf, E, K };
}
async function lookSafe(job, frames) { // some graphics cards give up or give nonsense: then the processor does it
  try { return await look(job, frames); } catch (err) { if (!how.startsWith('graphics')) throw err; try { await session.release(); } catch { /* gone already */ } session = null; await ready(true); say('how', { how }); return look(job, frames); }
}

// job: { w, h, small: [RGBA pixels], big: [ImageBitmap], sharp: [0..1], eye }
async function build(job) {
  stop = false; const t0 = performance.now(), N = job.small.length, groups = [], n = Math.min(GROUP, N), starts = []; for (let s = 0; ; s += STEP) { s = Math.min(s, N - n); starts.push(s); if (s === N - n) break; }
  await ready(); say('how', { how });
  const quit = () => { if (stop) throw new Error('stopped'); };
  for (const s of starts) { quit(); groups.push(await lookSafe(job, Array.from({ length: n }, (_, i) => s + i))); say('look', { share: groups.length / starts.length, what: 'space' }); await breathe(); }
  let map = joinGroups(groups, job.w, job.h); const tried = new Set();
  for (let round = 0; round < 2; round++) {
    const L = findLoops(map, { most: Math.max(3, Math.round(N / 10)) }).filter((f) => !tried.has(f.join())); let k = 0;
    for (const f of L) { quit(); tried.add(f.join()); const g = await lookSafe(job, f); g.loop = true; groups.push(g); say('look', { share: ++k / L.length, what: 'loops' }); await breathe(); }
    if (L.length) map = joinGroups(groups, job.w, job.h); else break;
  }
  map.views.forEach((v) => { v.sharp = job.sharp[v.frame]; }); const kept = map.views.length;
  say('step', { step: 'fuse', share: 0 });
  const up = upright(map, { eye: job.eye }), vol = await fuse(up, { cubes: job.fine ? 9e6 : 5e6, tick: async (q) => { quit(); say('step', { step: 'fuse', share: q }); await breathe(); } });
  const mesh = surface(vol); if (mesh.tri.length < 600) throw new Error('empty');
  say('step', { step: 'paint', share: 0 }); await breathe();
  const p = paint(mesh, up), d = dress(mesh, p, up, (k, x, y) => { const s = job.small[p.V[k].frame], o = (Math.round(y) * job.w + Math.round(x)) * 4; return [s[o], s[o + 1], s[o + 2]]; });
  const B = job.big[0], fit = Math.min(1, 4096 / (d.cols * B.width), 4096 / (d.rows * B.height)), tw = Math.floor(B.width * fit), th = Math.floor(B.height * fit), sheet = new OffscreenCanvas(tw * d.cols, th * d.rows), cx = sheet.getContext('2d');
  p.V.forEach((v, k) => cx.drawImage(job.big[v.frame], (k % d.cols) * tw, Math.floor(k / d.cols) * th, tw, th));
  const jpeg = new Uint8Array(await (await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer());
  const glb = toGLB(d.parts, jpeg), solidity = solidMap(d.plain, vol, d.mid, d.size);
  job.big.forEach((b) => b.close());
  let above = null; try { const A = fromAbove(d.parts, { px: cx.getImageData(0, 0, sheet.width, sheet.height).data, w: sheet.width, h: sheet.height }, d.size, { fine: Math.min(120, 1400 / Math.max(d.size[0], d.size[2])) }), c = new OffscreenCanvas(A.w, A.h); c.getContext('2d').putImageData(new ImageData(A.px, A.w, A.h), 0, 0); above = await c.convertToBlob(); } catch { /* the plain map will do */ }
  const walk = up.views.map((v) => [v.c[0] - d.mid[0], v.c[1], v.c[2] - d.mid[2], (Math.atan2(v.R[2], -v.R[8]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, v.R[5]))) * 180) / Math.PI, v.frame, (v.fx / job.w) * 36].map((x) => Math.round(x * 1000) / 1000));
  const report = { how, seconds: (performance.now() - t0) / 1000, pictures: N, used: kept, groups: starts.length, loops: groups.length - starts.length, floor: up.sureFloor, rough: map.rough, worst: map.worst, cell: vol.cell, triangles: d.triangles, bytes: glb.length };
  self.postMessage({ type: 'done', glb: glb.buffer, vox: walkedThrough(solidity, walk), size: d.size, walk, above, report }, [glb.buffer]);
}
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'have') say('have', { yes: await have() });
    else if (m.type === 'stop') stop = true;
    else if (m.type === 'forget') { if (self.caches) await caches.delete(KEEP); say('have', { yes: false }); }
    else if (m.type === 'build') await build(m.job);
  } catch (err) { say('fail', { why: String((err && err.message) || err) }); }
};
