// Swoopera trees: grown by a recipe instead of loaded from model files, so they cost almost nothing to download.
//
// A tree is a trunk and branches (smooth tubes with a generated bark picture) carrying hundreds of small flat
// "cards". Each card shows a generated picture of a spray of leaves or a pine bough, with see-through gaps, so
// the tree's outline is made of real leaf and needle shapes rather than solid lumps. Foliage is painted darker
// deep inside the crown and brighter at the edges, which is what gives a tree its depth.
//
// Every style has several variants grown from different seeds, plus a lighter version for trees far away.
// Shapes, pictures, and materials are made once and shared by every tree.

import * as THREE from 'three';

const V3 = THREE.Vector3, lerp = (a, b, t) => a + (b - a) * t, clamp01 = (x) => Math.min(1, Math.max(0, x));
const UP = new V3(0, 1, 0);
// A repeatable random number maker: the same seed always grows the same tree.
const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- building blocks -------------------------------------------------------------------------------------

// Collects corners and triangles for two materials: 0 = bark, 1 = foliage.
function builder() {
  const pos = [], nor = [], uv = [], col = [], idx = [[], []];
  return {
    idx,
    count: () => pos.length / 3,
    vert(p, n, u, v, c) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); col.push(c.r, c.g, c.b); },
    done() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx[0].concat(idx[1]));
      g.addGroup(0, idx[0].length, 0); g.addGroup(idx[0].length, idx[1].length, 1);
      g.computeBoundingSphere();
      return g;
    },
  };
}

// A round, tapering tube through the given points: trunks and branches.
function tube(B, pts, radii, sides, tint) {
  const t = new V3(), n = new V3(), b = new V3(), p = new V3(), d = new V3(), ref = new V3(1, 0, 0.3).normalize();
  let len = 0, prev = -1;
  for (let i = 0; i < pts.length; i++) {
    t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    n.copy(ref).addScaledVector(t, -ref.dot(t));
    if (n.lengthSq() < 1e-6) n.set(0, 0, 1).addScaledVector(t, -t.z);
    n.normalize(); ref.copy(n); b.crossVectors(t, n);
    if (i) len += pts[i].distanceTo(pts[i - 1]);
    const ring = B.count();
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      d.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
      B.vert(p.copy(pts[i]).addScaledVector(d, radii[i]), d, (j / sides) * 2, len * 0.45, tint);
    }
    if (i) for (let j = 0; j < sides; j++) B.idx[0].push(prev + j, prev + j + 1, ring + j, prev + j + 1, ring + j + 1, ring + j);
    prev = ring;
  }
}

// A flat card from `base`, `U` long and `V` wide, drooping by `sag` at its tip. Visible from both sides.
// `normalAt` says which way each corner faces for lighting: we point them outward from the crown so the
// whole tree shades like one soft volume instead of a pile of flat cards.
const _p = new V3(), _c = new THREE.Color();
function card(B, base, U, V, sag, normalAt, c0, c1) {
  const first = B.count(), rows = sag ? 2 : 1;
  for (let i = 0; i <= rows; i++) {
    const s = i / rows;
    for (let k = 0; k < 2; k++) {
      _p.copy(base).addScaledVector(U, s).addScaledVector(V, k - 0.5); _p.y -= sag * s * s;
      B.vert(_p, normalAt(_p), s, k, _c.copy(c0).lerp(c1, s));
    }
  }
  for (let i = 0; i < rows; i++) { const a = first + i * 2; B.idx[1].push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); }
}

const shade = (green, k, r, hue = 0.035) => new THREE.Color().copy(green).multiplyScalar(k).offsetHSL((r() - 0.5) * hue, 0, 0);

// ---- recipes ---------------------------------------------------------------------------------------------

// A conifer: a straight trunk with whorls of boughs that droop at the bottom and reach up near the top.
function pine(seed, green, fine) {
  const r = rng(seed), B = builder(), H = 8.4, lean = (r() - 0.5) * 0.5, bend = (r() - 0.5) * 0.4;
  const axis = (y) => new V3(lean * (y / H) ** 2, y, bend * (y / H) ** 2);
  const bark = new THREE.Color('#a8846a'), n = fine ? 7 : 3, pts = [], rad = [];
  for (let i = 0; i <= n; i++) { pts.push(axis(-0.4 + (H + 0.3) * (i / n))); rad.push(lerp(0.3, 0.02, (i / n) ** 0.8)); }
  tube(B, pts, rad, fine ? 8 : 5, bark);

  const _n = new V3(), normalAt = (p) => { const a = axis(p.y); return _n.set(p.x - a.x, 0, p.z - a.z).normalize().multiplyScalar(0.65).addScaledVector(UP, 0.72).normalize(); };
  const levels = fine ? 15 : 6, per = fine ? 6 : 4, wide = fine ? 1 : 1.6;
  const dir = new V3(), side = new V3(), upv = new V3(), U = new V3(), V = new V3();
  for (let i = 0; i < levels; i++) {
    const f = i / (levels - 1), y = lerp(1.35, H - 0.8, f), cnt = f > 0.78 ? Math.max(3, per - 2) : per, spin = r() * 6.28;
    for (let k = 0; k < cnt; k++) {
      const az = spin + ((k + (r() - 0.5) * 0.6) / cnt) * 6.28, L = lerp(2.75, 0.5, f ** 0.9) * (0.78 + r() * 0.38);
      const el = lerp(-0.38, 0.62, f) + (r() - 0.5) * 0.3, roll = (r() - 0.5) * 1.0;
      dir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      side.set(-Math.sin(az), 0, Math.cos(az)); upv.crossVectors(side, dir);
      const base = axis(y + (r() - 0.5) * 0.35), W = L * 0.6 * wide, sag = fine ? L * 0.24 * (1 - f) : 0; // far trees skip the droop: half the triangles
      const tone = 0.84 + r() * 0.32, c0 = shade(green, 0.42 * (0.8 + 0.3 * f) * tone, r), c1 = shade(green, 1.3 * (0.86 + 0.2 * f) * tone, r);
      U.copy(dir).multiplyScalar(L);
      card(B, base, U, V.copy(side).multiplyScalar(Math.cos(roll)).addScaledVector(upv, Math.sin(roll)).multiplyScalar(W), sag, normalAt, c0, c1);
      // a second card on edge, hanging a little, so the bough has body when seen from the side
      base.addScaledVector(upv, -W * 0.14);
      card(B, base, U, V.copy(upv).multiplyScalar(Math.cos(roll * 0.6)).addScaledVector(side, Math.sin(roll * 0.6)).multiplyScalar(W * 0.72), 0, normalAt, c0, c1);
    }
  }
  for (let k = 0; k < 3; k++) { // the pointed top
    const az = k * 2.09 + r();
    card(B, axis(H - 1.25), U.set(0, 1.6, 0), V.set(Math.cos(az) * 0.8, 0, Math.sin(az) * 0.8), 0, normalAt, shade(green, 0.7, r), shade(green, 1.3, r));
  }
  return B.done();
}

// Leaf cards scattered through a crown: some hug the branch ends, the rest fill out the outline.
function crown(B, r, green, C, R, Ry, tips, count, size, spread) {
  const _n = new V3(), normalAt = (p) => _n.subVectors(p, C).normalize().multiplyScalar(0.85).addScaledVector(UP, 0.4).normalize();
  const at = new V3(), out = new V3(), pl = new V3(), U = new V3(), V = new V3();
  for (let i = 0; i < count; i++) {
    if (tips.length && r() < 0.42) at.copy(tips[Math.floor(r() * tips.length)]).add(out.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(spread));
    else {
      const y = lerp(-0.42, 1, r()), a = r() * 6.28, h = Math.sqrt(Math.max(0, 1 - y * y)), k = 0.62 + r() * 0.38;
      at.set(C.x + Math.cos(a) * h * R * k, C.y + y * Ry * k, C.z + Math.sin(a) * h * R * k);
    }
    out.subVectors(at, C);
    const q = clamp01(Math.hypot(out.x / R, out.y / Ry, out.z / R)); // 0 deep inside, 1 at the edge
    pl.copy(out).normalize().add(U.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.5)).normalize();
    U.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(pl).normalize(); V.crossVectors(pl, U);
    const s = size * (0.75 + r() * 0.6), light = lerp(0.36, 1.32, q ** 1.4) * (0.8 + 0.28 * clamp01((at.y - C.y + Ry) / (2 * Ry))) * (0.86 + r() * 0.28);
    const c = shade(green, light, r, 0.05);
    card(B, at.addScaledVector(U, -s / 2), U.multiplyScalar(s), V.multiplyScalar(s), 0, normalAt, c, c);
  }
}

// A broadleaf: a leaning trunk that forks into limbs and twigs, under a full crown of leaves.
function round(seed, green, fine) {
  const r = rng(seed), B = builder(), bark = new THREE.Color('#a39382');
  const h0 = 2.5 + r() * 0.8, lx = (r() - 0.5) * 1.1, lz = (r() - 0.5) * 1.1, pts = [], rad = [];
  for (let i = 0; i <= 4; i++) { const t = i / 4; pts.push(new V3(lx * t * t + (i % 2 ? 0.05 : -0.03), -0.4 + (h0 + 0.4) * t, lz * t * t)); rad.push(lerp(0.36, 0.2, t ** 0.7)); }
  tube(B, pts, rad, fine ? 9 : 5, bark);
  const top = pts[4], R = 2.55 + r() * 0.5, Ry = R * 0.8, C = new V3(top.x + lx * 0.3, top.y + 2.15, top.z + lz * 0.3), tips = [];
  const limbs = fine ? 6 : 3, d = new V3();
  for (let k = 0; k < limbs; k++) {
    const az = ((k + r() * 0.7) / limbs) * 6.28, el = k === 0 ? 1.35 : 0.42 + r() * 0.6, len = (k === 0 ? 2.6 : 2.2) + r() * 0.9;
    d.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const a = k % 2 ? pts[3].clone().lerp(top, 0.4) : top.clone(), m = a.clone().addScaledVector(d, len * 0.5), e = a.clone().addScaledVector(d, len); e.y += len * 0.22;
    tube(B, [a, m, e], [0.15, 0.09, 0.03], fine ? 6 : 4, bark);
    tips.push(e, m);
    if (fine) for (let j = 0; j < 2; j++) { // twigs
      const az2 = az + (j ? 0.9 : -0.9) + (r() - 0.5) * 0.5, s = m.clone().lerp(e, j * 0.4), t = s.clone().add(new V3(Math.cos(az2) * 1.2, 0.55 + r() * 0.5, Math.sin(az2) * 1.2));
      tube(B, [s, t], [0.05, 0.015], 4, bark); tips.push(t);
    }
  }
  crown(B, r, green, C, R, Ry, tips, fine ? 240 : 46, fine ? 1.75 : 3.3, 1.3);
  return B.done();
}

// Desert scrub: a few bare stems and a low, airy clump of small leaves.
function shrub(seed, green, fine) {
  const r = rng(seed), B = builder(), bark = new THREE.Color('#8f7d68'), tips = [];
  for (let k = 0; k < (fine ? 5 : 0); k++) {
    const az = r() * 6.28, e = new V3(Math.cos(az) * 0.55, 0.5 + r() * 0.35, Math.sin(az) * 0.55);
    tube(B, [new V3(0, -0.15, 0), e.clone().multiplyScalar(0.5).setY(0.2), e], [0.035, 0.025, 0.01], 4, bark); tips.push(e);
  }
  crown(B, r, green, new V3(0, 0.42, 0), 0.95, 0.6, tips, fine ? 26 : 7, fine ? 0.8 : 1.3, 0.4);
  return B.done();
}

const RECIPES = { pine, round, shrub };
export const VARIANTS = 4;
const shapes = new Map();
// The shape of one tree. Same style, color, and variant always give the same tree.
export function treeGeometry(style, color, variant = 0, fine = true) {
  const key = `${style}|${color}|${variant}|${fine}`;
  if (!shapes.has(key)) shapes.set(key, (RECIPES[style] || pine)(1000 + variant * 7919 + style.length * 31, new THREE.Color(color), fine));
  return shapes.get(key);
}

// ---- generated pictures ----------------------------------------------------------------------------------

// Two canvases drawn together: the picture, and a cut-out mask (white = leaf, black = gap).
function pair(w, h, fill) {
  const mk = (bg) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); x.lineCap = 'round'; return x; };
  return [mk(fill), mk('#000')];
}
const textures = (c, a) => {
  const map = new THREE.CanvasTexture(c.canvas), alphaMap = new THREE.CanvasTexture(a.canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = alphaMap.anisotropy = 4;
  return { map, alphaMap };
};
const leafGreen = (l) => `rgb(${Math.round(l * 0.84)},${Math.round(Math.min(255, l))},${Math.round(l * 0.62)})`;

// A spray of leaves on twigs.
function leafMaps() {
  const [c, a] = pair(256, 256, '#b4c492'), r = rng(11);
  for (let i = 0; i < 9; i++) { // twigs
    const ang = r() * 6.28, len = 60 + r() * 50;
    for (const [x, col, w] of [[c, '#4f4032', 2.5], [a, '#fff', 3]]) { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(128, 128); x.quadraticCurveTo(128 + Math.cos(ang + 0.3) * len * 0.5, 128 + Math.sin(ang + 0.3) * len * 0.5, 128 + Math.cos(ang) * len, 128 + Math.sin(ang) * len); x.stroke(); }
  }
  const N = 300;
  for (let i = 0; i < N; i++) { // leaves: the darkest first, so brighter ones lie on top
    const f = i / N, ang = r() * 6.28, rad = Math.sqrt(r()) * 112, px = 128 + Math.cos(ang) * rad, py = 128 + Math.sin(ang) * rad;
    const rot = ang + (r() - 0.5) * 2.2, len = 15 + r() * 14, w = len * (0.4 + r() * 0.16), l = 120 + f * 95 + r() * 40;
    for (const x of [c, a]) {
      x.save(); x.translate(px, py); x.rotate(rot);
      x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(len * 0.45, -w, len, 0); x.quadraticCurveTo(len * 0.45, w, 0, 0);
      x.fillStyle = x === c ? leafGreen(l) : '#fff'; x.fill();
      if (x === c) { x.strokeStyle = 'rgba(40,60,25,0.4)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(0, 0); x.lineTo(len, 0); x.stroke(); x.strokeStyle = 'rgba(255,255,235,0.3)'; x.beginPath(); x.moveTo(len * 0.2, -w * 0.3); x.lineTo(len * 0.75, -w * 0.2); x.stroke(); }
      x.restore();
    }
  }
  return textures(c, a);
}

// A pine bough: a stem with side twigs, all bristling with needles. The base is on the left, the tip on the right.
function needleMaps() {
  const [c, a] = pair(256, 128, '#9fb58c'), r = rng(23);
  const twig = (x0, y0, ang, len, wood) => {
    for (let s = 0; s < len; s += 1.7) {
      const px = x0 + Math.cos(ang) * s, py = y0 + Math.sin(ang) * s;
      for (const sd of [-1, 1]) {
        const na = ang + sd * (0.55 + r() * 0.55), nl = (8 + r() * 8) * (0.7 + 0.3 * (1 - s / len)), l = 105 + r() * 135;
        const ex = px + Math.cos(na) * nl, ey = py + Math.sin(na) * nl;
        c.strokeStyle = leafGreen(l); c.lineWidth = 1.5; c.beginPath(); c.moveTo(px, py); c.lineTo(ex, ey); c.stroke();
        a.strokeStyle = '#fff'; a.lineWidth = 2.4; a.beginPath(); a.moveTo(px, py); a.lineTo(ex, ey); a.stroke();
      }
    }
    c.strokeStyle = '#5a4634'; c.lineWidth = wood; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len); c.stroke();
  };
  for (let s = 14, k = 0; s < 222; s += 13, k++) twig(s, 64, (k % 2 ? 1 : -1) * (0.62 + r() * 0.2), (1 - s / 256) * 62 + 12, 1.6);
  twig(2, 64, 0, 246, 3);
  return textures(c, a);
}

// Bark: furrows running up the trunk. Wraps around so the join doesn't show.
function barkMap() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
  const x = cv.getContext('2d'), r = rng(37);
  x.fillStyle = '#b3a393'; x.fillRect(0, 0, 128, 256); x.lineCap = 'round';
  for (let i = 0; i < 320; i++) {
    const dark = r() < 0.62, len = 30 + r() * 110, wob = [];
    let px = r() * 128; const py = r() * 256;
    for (let s = 0; s <= len; s += 9) { px += (r() - 0.5) * 5; wob.push(px); }
    x.strokeStyle = dark ? `rgba(38,26,18,${0.25 + r() * 0.45})` : `rgba(255,240,222,${0.12 + r() * 0.22})`; x.lineWidth = 1 + r() * 3.2;
    for (const dx of [-128, 0, 128]) for (const dy of [-256, 0, 256]) { x.beginPath(); wob.forEach((wx, k) => (k ? x.lineTo(wx + dx, py + dy + k * 9) : x.moveTo(wx + dx, py + dy))); x.stroke(); }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

const mats = new Map();

// Wind: trees lean and their leaves flutter. It is done on the graphics card (a few sums per corner), so the only
// cost is that the picture has to be redrawn continuously while the wind blows. `wind.amp` 0 is a still day.
export const wind = { time: { value: 0 }, amp: { value: 1 } };
function sways(material, flutter) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindT = wind.time; shader.uniforms.uWindA = wind.amp;
    shader.vertexShader = 'uniform float uWindT;\nuniform float uWindA;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 windAt = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 windAt = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      float windPh = windAt.x * 0.071 + windAt.z * 0.093;
      float windH = max(transformed.y, 0.0);
      float gust = 0.6 + 0.4 * sin(uWindT * 0.31 + windPh * 0.6);
      float lean = (sin(uWindT * 1.1 + windPh) + 0.45 * sin(uWindT * 2.3 + windPh * 1.9)) * gust * windH * windH * 0.0042 * uWindA;
      float flut = sin(uWindT * 5.3 + windPh * 7.0 + transformed.x * 2.9 + transformed.z * 2.3 + transformed.y * 1.7) * gust * ${flutter.toFixed(3)} * uv.x * uWindA;
      transformed.x += lean + flut * 0.6;
      transformed.z += lean * 0.55 + flut * 0.4;
      transformed.y += flut;`);
  };
  material.customProgramCacheKey = () => 'wind' + flutter;
  return material;
}
// The two materials a tree uses, in the order its shape expects: [bark, foliage].
// Trees far away keep more of each card solid, so they don't thin out into nothing at a distance.
export function treeMaterials(style, fine = true) {
  const kind = style === 'pine' ? 'needle' : 'leaf', key = `${kind}|${fine}`;
  if (!mats.has('bark')) { const t = barkMap(); mats.set('bark', sways(new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 0.6, vertexColors: true, roughness: 1 }), 0)); }
  if (!mats.has(kind)) mats.set(kind, kind === 'needle' ? needleMaps() : leafMaps());
  if (!mats.has(key)) mats.set(key, sways(new THREE.MeshStandardMaterial({ ...mats.get(kind), alphaTest: fine ? 0.38 : 0.12, alphaToCoverage: true, vertexColors: true, roughness: 0.82 }), kind === 'needle' ? 0.045 : 0.07));
  return [mats.get('bark'), mats.get(key)];
}

// ---- boulders --------------------------------------------------------------------------------------------

// A weathered boulder: a ball pushed in and out by layered noise, with a flat-ish underside, smooth shading,
// dark crevices and a paler, sun-bleached top. Three variants; each rock in the landscape is tinted, turned and
// stretched differently.
const rocks = new Map();
export function rockGeometry(variant = 0) {
  if (rocks.has(variant)) return rocks.get(variant);
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, n = p.count, seed = 300 + variant * 53;
  const col = new Float32Array(n * 3), v = new V3(), c = new THREE.Color();
  const bump = (x, y, z) => { // layered noise in 3D, made from the 2D kind
    let s = 0, a = 0.5, f = 1.1;
    for (let o = 0; o < 4; o++) { s += a * (hash3(x * f, y * f, z * f, seed + o) - 0.5); a *= 0.5; f *= 2.1; }
    return s;
  };
  // a few flat cuts, as if slabs had split off: this is what makes a boulder look like rock and not dough
  const rr = rng(seed), cuts = [];
  for (let j = 0; j < 7; j++) { const a = rr() * 6.28, y = rr() * 1.3 - 0.3, h = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))); cuts.push([new V3(Math.cos(a) * h, y, Math.sin(a) * h).normalize(), 0.52 + rr() * 0.3]); }
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const b = bump(v.x, v.y, v.z), ridge = Math.abs(bump(v.x * 2 + 9, v.y * 2 + 4, v.z * 2 + 2)) * 0.35;
    let k = 1 + b * 0.9 - ridge, cut = 0;
    for (const [cn, cd] of cuts) { const d = v.dot(cn); if (d > 0 && k * d > cd) { k = cd / d; cut = 1; } }
    c.setScalar(clamp01(0.8 + b * 1.1 - ridge * 2.2 + v.y * 0.25 + cut * 0.1)).toArray(col, i * 3);
    v.multiplyScalar(k); if (v.y < -0.35) v.y = -0.35 + (v.y + 0.35) * 0.25; // sits on the ground instead of balancing on a point
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // smooth shading: corners that share a place share one averaged direction
  g.computeVertexNormals();
  const nor = g.attributes.normal, sum = new Map(), key = (i) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  for (let i = 0; i < n; i++) { const k = key(i), s = sum.get(k) || sum.set(k, new V3()).get(k); s.x += nor.getX(i); s.y += nor.getY(i); s.z += nor.getZ(i); }
  for (let i = 0; i < n; i++) { const s = sum.get(key(i)); v.copy(s).normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
  rocks.set(variant, g);
  return g;
}
// Smooth 3D value noise.
function hash3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const h = (a, b, d) => { let q = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(d, 2147483647) ^ Math.imul(seed, 1274126177); q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
  const s = (t) => t * t * (3 - 2 * t), u = s(fx), w = s(fy), q = s(fz);
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(mix(h(xi, yi, zi), h(xi + 1, yi, zi), u), mix(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), w),
    mix(mix(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), mix(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), w), q);
}
// Stone: speckles, pits, and a few hairline cracks.
export function rockMaterial() {
  if (mats.has('rock')) return mats.get('rock');
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'), r = rng(71);
  x.fillStyle = '#c9c9c9'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { const s = 0.6 + r() * 2.4; x.fillStyle = r() < 0.55 ? `rgba(0,0,0,${0.05 + r() * 0.2})` : `rgba(255,255,255,${0.05 + r() * 0.22})`; x.beginPath(); x.arc(r() * 256, r() * 256, s, 0, 6.3); x.fill(); }
  x.lineCap = 'round';
  for (let i = 0; i < 26; i++) { let px = r() * 256, py = r() * 256, a = r() * 6.28; x.strokeStyle = `rgba(20,16,12,${0.25 + r() * 0.3})`; x.lineWidth = 0.6 + r() * 1.2; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 9; k++) { a += (r() - 0.5) * 1.1; px += Math.cos(a) * 9; py += Math.sin(a) * 9; x.lineTo(px, py); } x.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  mats.set('rock', new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 1.2, vertexColors: true, roughness: 0.96 }));
  return mats.get('rock');
}
