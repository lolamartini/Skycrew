// The shapes and pictures of a real place (realmap.js) for the stage: ground, buildings, wires. Uses three.js.
// Everything of one kind is a single shape, so a whole town costs four or five draws.

import * as THREE from 'three';
import { NEAR, STEP, FAR } from './realmap.js';

const COLOR = ['#7f9c57', '#55713f', '#869159', '#b3a768', '#a89c8a', '#dccba0', '#3f7690', '#a9a5a0', '#6ea653', '#f0f3f8', '#7d9468'];
const WALLS = ['#d9cdb8', '#cfc4b4', '#c9b39a', '#b98f76', '#d8d4cc', '#c4bfb8', '#e3d8c3', '#b5aa9c'], ROOFS = ['#8c6f60', '#77706b', '#9a8f86', '#6d6460', '#a2674f', '#85807b'];
const any = (n) => { let h = Math.imul((n * 1000) | 0, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// The detailed middle, painted once from the map: half a metre a dot.
function paint(real, grain) {
  const n = 2048, cv = document.createElement('canvas'), x = cv.getContext('2d'), k = n / (NEAR * 2);
  cv.width = cv.height = n;
  x.fillStyle = COLOR[real.kindAt(0, 0)] || COLOR[0]; x.fillRect(0, 0, n, n);
  // under the drawn areas: the coarse land cover, a little blurred
  const small = document.createElement('canvas'), s = small.getContext('2d'); small.width = small.height = 24;
  for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) { s.fillStyle = COLOR[real.kindAt(-NEAR + (i + 0.5) * 42, -NEAR + (j + 0.5) * 42)] || COLOR[0]; s.fillRect(i, j, 1, 1); }
  x.imageSmoothingEnabled = true; x.drawImage(small, 0, 0, n, n);
  x.setTransform(k, 0, 0, k, n / 2, n / 2);
  const trace = (r, close) => { x.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) x.lineTo(r[i], r[i + 1]); if (close) x.closePath(); };
  for (const p of real.patches) { x.fillStyle = COLOR[p.kind] || COLOR[0]; x.beginPath(); for (const r of p.rings) trace(r, true); x.fill('evenodd'); }
  x.lineJoin = x.lineCap = 'round';
  const road = (list, colour, more) => { x.strokeStyle = colour; for (const q of list) { x.lineWidth = Math.max(0.8, q.w + more); x.beginPath(); trace(q.r, false); x.stroke(); } };
  const paths = real.roads.filter((q) => q.kind === 1), streets = real.roads.filter((q) => q.kind === 0), rails = real.roads.filter((q) => q.kind === 2);
  road(paths, '#c3b391', 0); road(streets, '#b9b4ab', 1.2); road(streets, '#75726f', 0); road(rails, '#5d5650', 0);
  x.fillStyle = 'rgba(40,34,30,0.28)'; for (const b of real.blocks) { x.beginPath(); trace(b.r, true); x.fill(); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = x.createPattern(grain, 'repeat'); x.fillRect(0, 0, n, n);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
// The ground: a grid that is fine in the middle and gets coarser outwards. Returns a shape with two parts: the middle, the rest.
function land(sc) {
  const lines = [], g = sc.ground, real = sc.real;
  for (let v = -NEAR; v <= NEAR; v += STEP) lines.push(v);
  for (let v = NEAR, d = STEP; v < FAR;) { d = Math.min(d * 1.12, 60); v = Math.min(FAR, v + d); lines.push(v); lines.unshift(-v); }
  const n = lines.length, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), col = new Float32Array(n * n * 3).fill(1), inner = [], outer = [], c = new THREE.Color(), C = COLOR.map((q) => new THREE.Color(q));
  for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) {
    const x = lines[k], z = lines[j];
    pos[i * 3] = x; pos[i * 3 + 1] = g(x, z); pos[i * 3 + 2] = z; uv[i * 2] = (x + NEAR) / (NEAR * 2); uv[i * 2 + 1] = 1 - (z + NEAR) / (NEAR * 2);
    c.copy(C[real.kindAt(x, z)] || C[0]).multiplyScalar(0.94 + any(x * 3.1 + z * 7.7) * 0.1).toArray(col, i * 3);
    if (k < n - 1 && j < n - 1) { const mid = Math.max(Math.abs((x + lines[k + 1]) / 2), Math.abs((z + lines[j + 1]) / 2)) < NEAR; (mid ? inner : outer).push(i, i + n, i + 1, i + 1, i + n, i + n + 1); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(inner.concat(outer)); geo.addGroup(0, inner.length, 0); geo.addGroup(inner.length, outer.length, 1);
  geo.computeVertexNormals();
  return geo;
}
let glass = null;
function windows() { // one storey of one bay, 3.2 m by 3.2 m: a window in a plain wall
  if (glass) return glass;
  const make = (wall, pane, frame) => { const cv = document.createElement('canvas'), x = cv.getContext('2d'); cv.width = cv.height = 64; x.fillStyle = wall; x.fillRect(0, 0, 64, 64); if (frame) { x.fillStyle = frame; x.fillRect(18, 14, 28, 34); } x.fillStyle = pane; x.fillRect(20, 16, 24, 30); if (frame) { x.fillStyle = frame; x.fillRect(31, 16, 2, 30); } const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return (glass = { day: make('#ffffff', '#5a6875', '#e8e4dc'), night: make('#000000', '#ffd08a', null) });
}
// All the buildings as two shapes: walls (with windows) and roofs.
function town(blocks) {
  const wp = [], wn = [], wu = [], wc = [], rp = [], rc = [], c = new THREE.Color(), d = new THREE.Color();
  for (const b of blocks) {
    const n = b.r.length / 2, key = b.r[0] * 1.7 + b.r[1] * 0.3, y0 = b.low ? b.top - b.h + b.low : b.foot - 1, y1 = b.top, ring = [];
    let a2 = 0; for (let i = 0, j = n - 1; i < n; j = i++) a2 += b.r[j * 2] * b.r[i * 2 + 1] - b.r[i * 2] * b.r[j * 2 + 1];
    c.set(WALLS[(any(key) * WALLS.length) | 0]).offsetHSL(0, 0, (any(key + 5) - 0.5) * 0.08); d.set(b.h > 25 ? '#8b8781' : ROOFS[(any(key + 9) * ROOFS.length) | 0]);
    const storeys = Math.max(1, Math.round(b.h / 3.2)), v1 = storeys, v0 = v1 - (y1 - y0) / (b.h / storeys);
    for (let i = 0; i < n; i++) {
      const k = a2 > 0 ? i : n - 1 - i, q = a2 > 0 ? (i + 1) % n : (n - 2 - i + n) % n, ax = b.r[k * 2], az = b.r[k * 2 + 1], bx = b.r[q * 2], bz = b.r[q * 2 + 1], len = Math.hypot(bx - ax, bz - az);
      ring.push(new THREE.Vector2(ax, az));
      if (len < 0.05) continue;
      const u = len < 2.4 ? 0.12 : Math.max(1, Math.round(len / 3.2)), nx = (bz - az) / len, nz = -(bx - ax) / len; // a short wall has no window
      wp.push(ax, y0, az, ax, y1, az, bx, y1, bz, ax, y0, az, bx, y1, bz, bx, y0, bz); wu.push(0, v0, 0, v1, u, v1, 0, v0, u, v1, u, v0);
      for (let m = 0; m < 6; m++) { wn.push(nx, 0, nz); wc.push(c.r, c.g, c.b); }
    }
    for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) for (const m of [t[0], t[2], t[1]]) { rp.push(ring[m].x, y1, ring[m].y); rc.push(d.r, d.g, d.b); }
  }
  const geo = (p, col, nor, uv) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals(); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g; };
  return [geo(wp, wc, wn, wu), geo(rp, rc)];
}
let shared = null;
export const lamplight = (night) => { if (shared) shared.walls.emissiveIntensity = night * 0.55; };
// Everything of a real place except its trees and the sea, as a list of meshes. `grain` is the stage's fine grey pattern, `rest` its landscape material.
export function drawPlace(sc, grain, rest) {
  shared = shared || { walls: new THREE.MeshStandardMaterial({ vertexColors: true, map: windows().day, emissive: 0xffffff, emissiveMap: windows().night, emissiveIntensity: 0, roughness: 0.9 }), roofs: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), wire: new THREE.LineBasicMaterial({ color: 0x2a2630 }) };
  const top = new THREE.MeshStandardMaterial({ map: paint(sc.real, grain), roughness: 1 }), out = [], ground = new THREE.Mesh(land(sc), [top, rest]);
  ground.receiveShadow = true; ground.userData.own = [top]; out.push(ground);
  if (sc.real.blocks.length) for (const [i, g] of town(sc.real.blocks).entries()) { const m = new THREE.Mesh(g, i ? shared.roofs : shared.walls); m.castShadow = m.receiveShadow = true; out.push(m); }
  if (sc.real.wires.length) {
    const p = []; for (const w of sc.real.wires) for (let i = 0; i < w.r.length; i += 2) { const x = w.r[i], z = w.r[i + 1], y = sc.ground(x, z), h = w.w * 0.8; p.push(x, y, z, x, y + h, z); if (i + 3 < w.r.length) for (const o of [-1, 0, 1]) p.push(x + o, y + h, z + o, w.r[i + 2] + o, sc.ground(w.r[i + 2], w.r[i + 3]) + h, w.r[i + 3] + o); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); out.push(new THREE.LineSegments(g, shared.wire));
  }
  for (const m of out) m.matrixAutoUpdate = false;
  return out;
}
