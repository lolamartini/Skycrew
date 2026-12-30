// Swoopera outlines: the shape of an imported 3D model, as the flight check sees it. Pure: no screen, no 3D.
//
// One box around a model is far too cautious: a drone could never fly through an archway or beside a leaning
// tower. Instead the model is looked at from above through a grid of square cells. Each cell remembers the lowest
// and highest point of the model inside it, so the outline follows the model's plan and its roofline, and a gap
// underneath (an arch, a bridge, a tree's canopy) stays open. The outline is small (a few hundred numbers) and is
// saved inside the film, so the flight check still works on a computer that doesn't have the model file.
//
// Model coordinates: meters at size 1, centered on x and z, standing on y = 0, before the model is turned.

import { editsOf, inBox, nearBox } from './reshape.js';
import { solidNear, wasSeen, roofOver } from './space.js';

const r1 = (v) => Math.round(v * 10) / 10;

// Start an outline for a model `w` wide (x) and `d` deep (z). Feed it every triangle with add(), then done().
export function outlineBuilder(w, d, cells = 20) {
  const cell = Math.max(w, d, 1e-6) / cells, nx = Math.max(1, Math.ceil(w / cell - 1e-9)), nz = Math.max(1, Math.ceil(d / cell - 1e-9));
  const lo = new Float32Array(nx * nz).fill(Infinity), hi = new Float32Array(nx * nz).fill(-Infinity);
  const mark = (x, y, z) => {
    const i = Math.min(nx - 1, Math.max(0, Math.floor((x + w / 2) / cell))), j = Math.min(nz - 1, Math.max(0, Math.floor((z + d / 2) / cell))), c = j * nx + i;
    if (y < lo[c]) lo[c] = y;
    if (y > hi[c]) hi[c] = y;
  };
  return {
    // A triangle is covered with points about half a cell apart, so big flat walls and roofs fill every cell they cross.
    add(ax, ay, az, bx, by, bz, cx, cy, cz) {
      const long = Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - ax, cz - az), Math.hypot(cx - bx, cz - bz));
      const n = Math.min(64, Math.max(1, Math.ceil(long / (cell * 0.5))));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, q = 1 - u - v;
        mark(ax * q + bx * u + cx * v, ay * q + by * u + cy * v, az * q + bz * u + cz * v);
      }
    },
    done() {
      const L = [], H = [];
      for (let c = 0; c < nx * nz; c++) { const full = hi[c] >= lo[c]; L.push(full ? r1(lo[c]) : null); H.push(full ? r1(hi[c]) : null); }
      return { nx, nz, w: r1(w), d: r1(d), lo: L, hi: H };
    },
  };
}

// Is the point (x, y, z), in model coordinates, inside the outline or within `margin` meters of it?
export function outlineHit(o, x, y, z, margin = 0) {
  if (!o || !o.nx) return false;
  const cx = o.w / o.nx, cz = o.d / o.nz;
  const i0 = Math.max(0, Math.floor((x - margin + o.w / 2) / cx)), i1 = Math.min(o.nx - 1, Math.floor((x + margin + o.w / 2) / cx));
  const j0 = Math.max(0, Math.floor((z - margin + o.d / 2) / cz)), j1 = Math.min(o.nz - 1, Math.floor((z + margin + o.d / 2) / cz));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * o.nx + i;
    if (o.hi[c] != null && y < o.hi[c] + margin && y > o.lo[c] - margin) return true;
  }
  return false;
}

// The same question for a model standing on the set: `th` has x, z, size, turn (compass degrees) and shape;
// `base` is the ground height under it. The safety margin is in real meters whatever the model's scale.
// A place mapped from a video is full of air, so it has its own, finer map (`vox`, see space.js) and a smaller margin: rooms are tight.
function into(th, base, x, y, z) { const s = th.size || 1, a = (-(th.turn || 0) * Math.PI) / 180, dx = x - th.x, dz = z - th.z; return [(Math.cos(a) * dx - Math.sin(a) * dz) / s, (y - base) / s, (Math.sin(a) * dx + Math.cos(a) * dz) / s]; }
export const isPlace = (th) => th.kind === 'model' && !!(th.shape && th.shape.vox);
export const unseenIn = (th, base, x, y, z) => { const p = into(th, base, x, y, z), e = editsOf(th); return wasSeen(th.shape.vox, ...p) === false && !(e && e.open.some((b) => inBox(b, ...p))); };
export const insidePlace = (th, base, x, y, z) => wasSeen(th.shape.vox, ...into(th, base, x, y, z)) !== null;
export const roofIn = (th, base, x, y, z) => roofOver(th.shape.vox, ...into(th, base, x, y, z));
export const WALLS = 0.4; // how far a drone keeps from walls and furniture in a mapped room, unless the film says otherwise (settings.wallDistance)
export function modelHit(th, base, x, y, z, margin = isPlace(th) ? WALLS : 1) {
  if (th.shape.vox) { const p = into(th, base, x, y, z), m = margin / (th.size || 1), e = editsOf(th); return solidNear(th.shape.vox, ...p, m, e && e.open.length ? e.open : null) || !!(e && e.solid.some((b) => nearBox(b, ...p, m))); }
  const s = th.size || 1, a = (-(th.turn || 0) * Math.PI) / 180, dx = x - th.x, dz = z - th.z;
  const lx = Math.cos(a) * dx - Math.sin(a) * dz, lz = Math.sin(a) * dx + Math.cos(a) * dz;
  return outlineHit(th.shape, lx / s, (y - base) / s, lz / s, margin / s);
}

// How much of the surrounding box the outline actually fills, 0 to 1 (for telling the user how much room it freed).
export function outlineFill(o) {
  const top = Math.max(0, ...o.hi.filter((v) => v != null));
  if (!(top > 0)) return 1;
  let sum = 0;
  for (let c = 0; c < o.hi.length; c++) if (o.hi[c] != null) sum += Math.max(0.1, o.hi[c] - o.lo[c]);
  return Math.min(1, sum / (o.hi.length * top));
}
