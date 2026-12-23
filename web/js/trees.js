// Skycrew trees: grown by a recipe instead of loaded from model files, so they cost almost nothing to download.
//
// Each tree is built from a seed: a trunk, branches, and layers of foliage whose edges are pushed in and out
// so no two layers match. Colour is painted in per corner (darker inside and underneath, lighter at the tips),
// and a small generated texture adds leaf or needle grain. Every style has several variants, and a simple
// version for trees far away.

import * as THREE from 'three';
import { hash } from './terrain.js';

const lerp = (a, b, t) => a + (b - a) * t;

// Paint every corner of a shape with fn(x, y, z) -> colour.
function paint(g, fn) {
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(c, p.getX(i), p.getY(i), p.getZ(i)); c.toArray(col, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// Push corners in and out. Corners that share a place move together, so no cracks open.
function roughen(g, seed, amount, keep = () => 1) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (hash(Math.round(x * 97), Math.round(z * 97) + Math.round(y * 31) * 7, seed) - 0.5) * 2 * amount * keep(x, y, z);
    p.setXYZ(i, x * k, y, z * k);
  }
  return g;
}
// Join painted shapes into one, with flat facets that catch the light.
function join(parts) {
  const list = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const n = list.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3); col.set(g.attributes.color.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeVertexNormals();
  return out;
}

const BARK = new THREE.Color('#6b4f3a'), BARK_DARK = new THREE.Color('#3f2e22');
function trunk(rTop, rBase, h, seed, lean = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBase, h, 7, 3).translate(0, h / 2, 0);
  roughen(g, seed, 0.14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + lean * (y / h) ** 2); } // a gentle bend
  return paint(g, (c, x, y) => c.copy(BARK_DARK).lerp(BARK, 0.35 + 0.65 * hash(Math.round(y * 9), Math.round(x * 40), seed)));
}
function branch(len, r, y, turn, tilt, seed) {
  const g = new THREE.CylinderGeometry(r * 0.45, r, len, 5, 1).translate(0, len / 2, 0).rotateZ(-tilt).rotateY(turn).translate(0, y, 0);
  return paint(g, (c) => c.copy(BARK_DARK).lerp(BARK, 0.5));
}

// A conifer: a tall trunk and skirts of drooping, ragged boughs that get smaller towards a pointed top.
function pine(seed, green, fine) {
  const rnd = (i) => hash(i, 3, seed), H = 8.4, n = fine ? 7 : 3, parts = [trunk(0.07, 0.3, H * 0.93, seed, (rnd(1) - 0.5) * 0.5)];
  const deep = green.clone().multiplyScalar(0.62), tip = green.clone().lerp(new THREE.Color('#e9f2c4'), 0.42);
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1), r = lerp(2.35, 0.5, f ** 0.85) * (0.88 + rnd(10 + i) * 0.24), h = lerp(2.7, 1.5, f), y0 = lerp(1.3, H - 1.5, f);
    const g = new THREE.ConeGeometry(r, h, fine ? 11 : 7, fine ? 2 : 1, true);
    roughen(g, seed + i * 13, fine ? 0.3 : 0.16, (x, y) => (y < h * 0.4 ? 1 : 0)); // ragged edge, tidy point
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { // boughs droop at the rim
      const rad = Math.hypot(p.getX(k), p.getZ(k)) / r;
      p.setY(k, p.getY(k) - rad * rad * h * (0.1 + 0.22 * hash(Math.round(p.getX(k) * 50), Math.round(p.getZ(k) * 50), seed + i)));
    }
    paint(g, (c, x, y, z) => c.copy(deep).lerp(tip, Math.min(1, (Math.hypot(x, z) / r) ** 1.5) * (0.6 + 0.4 * f)).multiplyScalar(0.86 + 0.28 * hash(Math.round(x * 30), Math.round(z * 30), seed + i)));
    g.rotateY(rnd(30 + i) * 6.28).translate((rnd(50 + i) - 0.5) * 0.22, y0 + h / 2, (rnd(70 + i) - 0.5) * 0.22);
    parts.push(g);
  }
  return join(parts);
}

// A broadleaf: a bent trunk, a few boughs, and a crown made of several lumpy clumps of leaves.
function round(seed, green, fine) {
  const rnd = (i) => hash(i, 5, seed), parts = [trunk(0.14, 0.36, 3.9, seed, (rnd(1) - 0.5) * 0.9)];
  const deep = green.clone().multiplyScalar(0.6), tip = green.clone().lerp(new THREE.Color('#f1f4b0'), 0.3);
  const n = fine ? 8 : 3;
  if (fine) for (let i = 0; i < 3; i++) parts.push(branch(1.9 + rnd(20 + i), 0.11, 2.5 + rnd(25 + i) * 0.9, (i / 3 + rnd(30 + i) * 0.2) * 6.28, 0.7 + rnd(35 + i) * 0.4, seed));
  for (let i = 0; i < n; i++) {
    const a = (i / n + rnd(40 + i) * 0.12) * 6.28, d = i === 0 ? 0 : (fine ? 0.8 : 0.6) + rnd(50 + i) * 0.85, r = i === 0 ? 1.75 : 1.0 + rnd(60 + i) * 0.75;
    const cx = Math.cos(a) * d, cz = Math.sin(a) * d, cy = i === 0 ? 5.25 : 4.1 + rnd(70 + i) * 1.6;
    const g = new THREE.IcosahedronGeometry(r, fine ? 1 : 0).scale(1, 0.8, 1);
    roughen(g, seed + i * 17, fine ? 0.2 : 0.1);
    paint(g, (c, x, y, z) => c.copy(deep).lerp(tip, Math.min(1, Math.max(0, 0.5 + y / (r * 1.5)))).multiplyScalar(0.85 + 0.3 * hash(Math.round(x * 25), Math.round(z * 25) + Math.round(y * 25), seed + i)));
    parts.push(g.translate(cx, cy, cz));
  }
  return join(parts);
}

// Desert scrub: low, dry, twiggy clumps.
function shrub(seed, green, fine) {
  const rnd = (i) => hash(i, 7, seed), parts = [];
  const deep = green.clone().multiplyScalar(0.5), tip = green.clone().lerp(new THREE.Color('#e6dfa8'), 0.4);
  const n = fine ? 5 : 2;
  for (let i = 0; i < n; i++) {
    const a = rnd(10 + i) * 6.28, d = i === 0 ? 0 : 0.35 + rnd(20 + i) * 0.5, r = 0.42 + rnd(30 + i) * 0.42;
    const g = new THREE.IcosahedronGeometry(r, fine ? 1 : 0).scale(1, 0.72, 1);
    roughen(g, seed + i * 19, fine ? 0.3 : 0.15);
    paint(g, (c, x, y) => c.copy(deep).lerp(tip, Math.min(1, Math.max(0, 0.5 + y / r))).multiplyScalar(0.85 + 0.3 * hash(Math.round(x * 40), Math.round(y * 40), seed + i)));
    parts.push(g.translate(Math.cos(a) * d, r * 0.55, Math.sin(a) * d));
  }
  if (fine) for (let i = 0; i < 3; i++) parts.push(branch(0.9, 0.03, 0.1, rnd(40 + i) * 6.28, 0.5 + rnd(50 + i) * 0.5, seed));
  return join(parts);
}

const RECIPES = { pine, round, shrub };
export const VARIANTS = 4;
const cache = new Map();
// The shape of one tree. Same style, colour and variant always give the same tree; shapes are made once and reused.
export function treeGeometry(style, color, variant = 0, fine = true) {
  const key = `${style}|${color}|${variant}|${fine}`;
  if (!cache.has(key)) cache.set(key, (RECIPES[style] || pine)(1000 + variant * 77 + style.length, new THREE.Color(color), fine));
  return cache.get(key);
}

// A small grain of leaves or needles, drawn once into a 128-pixel picture and repeated over the foliage.
export function foliageTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 128, 128);
  let n = 1;
  const rnd = () => hash(n++, 11, 5);
  for (let i = 0; i < 900; i++) {
    const px = rnd() * 128, py = rnd() * 128, len = 3 + rnd() * 6, a = rnd() * 6.28, light = rnd() < 0.5;
    x.strokeStyle = light ? `rgba(255,255,255,${0.25 + rnd() * 0.4})` : `rgba(0,0,0,${0.12 + rnd() * 0.25})`;
    x.lineWidth = 1 + rnd() * 1.6; x.lineCap = 'round';
    for (const dx of [-128, 0, 128]) for (const dy of [-128, 0, 128]) { // wraps, so the repeat doesn't show
      x.beginPath(); x.moveTo(px + dx, py + dy); x.lineTo(px + dx + Math.cos(a) * len, py + dy + Math.sin(a) * len); x.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(5, 4);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
