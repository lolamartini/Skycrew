// Practising a planned shot by hand: where the plan is from where you are, and how close a flight came to it. Pure.

import { angDiff } from './path.js';

// The plan at time t: `plan` is a list of samples 0.1 s apart (wholeFlight), from a standstill to a standstill.
export function planAt(plan, t) {
  const n = plan.length - 1, q = Math.min(Math.max(t, 0) / 0.1, n), i = Math.min(Math.floor(q), Math.max(0, n - 1)), f = Math.min(1, q - i), a = plan[i], b = plan[Math.min(n, i + 1)], mix = (k) => a[k] + (b[k] - a[k]) * f;
  return { x: mix('x'), y: mix('y'), z: mix('z'), yaw: a.yaw + angDiff(b.yaw, a.yaw) * f, pitch: mix('pitch'), focal: mix('focal') };
}
// How to get from `me` to the plan, as someone holding the sticks sees it: metres ahead, to the right and up, and
// degrees to turn (right is +) and tilt (up is +).
export function wayTo(me, plan) {
  const a = (me.yaw * Math.PI) / 180, dx = plan.x - me.x, dz = plan.z - me.z;
  return { ahead: dx * Math.sin(a) - dz * Math.cos(a), right: dx * Math.cos(a) + dz * Math.sin(a), up: plan.y - me.y, turn: angDiff(plan.yaw, me.yaw), tilt: plan.pitch - me.pitch, far: Math.hypot(dx, dz, plan.y - me.y) };
}
const n1 = (v) => (Math.round(v * 10) / 10).toString();
// The one or two things most worth doing now, in words.
export function sayWay(w) {
  const list = [[Math.abs(w.ahead), w.ahead > 0 ? 'forward' : 'back'], [Math.abs(w.right), w.right > 0 ? 'right' : 'left'], [Math.abs(w.up), w.up > 0 ? 'up' : 'down']].filter((q) => q[0] > 0.7).sort((p, q) => q[0] - p[0]).slice(0, 2);
  const move = list.map((q) => `${q[1]} ${n1(q[0])} m`), turn = Math.abs(w.turn) > 8 ? [`turn ${w.turn > 0 ? 'right' : 'left'} ${Math.round(Math.abs(w.turn))}°`] : [];
  return move.concat(turn).join(' · ') || 'Right on it';
}
// How close a flight came. `flown`: poses with `t` on the plan's clock; only the part between `from` and `to` (the shot itself) counts.
// `off` is the distance to where the plan was at that very moment; `path` is the distance to the nearest point of its path,
// so a flight on the right line but late has a small `path` and a big `off`.
export function compareFlight(plan, flown, from, to) {
  const list = flown.filter((q) => q.t >= from - 0.05 && q.t <= to + 0.05);
  if (list.length < 5) return null;
  let off = 0, path = 0, aim = 0, lens = 0, late = 0, height = 0, worst = { d: -1, t: 0 };
  for (const q of list) {
    const p = planAt(plan, q.t), d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    let near = Infinity, at = q.t; for (let i = Math.max(0, Math.round((q.t - 4) * 10)), z = Math.min(plan.length, Math.round((q.t + 4) * 10)); i < z; i++) { const e = Math.hypot(plan[i].x - q.x, plan[i].y - q.y, plan[i].z - q.z); if (e < near - 1e-6) { near = e; at = i * 0.1; } }
    off += d; path += near; late += q.t - at; height += q.y - p.y; lens += Math.abs(p.focal / q.focal - 1);
    aim += Math.hypot(angDiff(p.yaw, q.yaw) * Math.cos((p.pitch * Math.PI) / 180), p.pitch - q.pitch);
    if (d > worst.d) worst = { d, t: q.t - from };
  }
  const n = list.length, r = { off: off / n, path: path / n, aim: aim / n, lens: lens / n, late: late / n, height: height / n, worst };
  const long = (l) => l.reduce((s, q, i) => (i ? s + Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y, q.z - l[i - 1].z) : 0), 0), way = long(plan.filter((q) => q.t >= from - 0.05 && q.t <= to + 0.05));
  r.share = way > 1 ? long(list) / way : 1; // how much of the way was flown at all
  const tips = [];
  if (r.share < 0.5) tips.push('You covered only a small part of the path. Push further on the left stick, or make the shot longer while you learn it.');
  else if (r.path < 2 && r.path < r.off * 0.6 && r.off > 1 && Math.abs(r.late) > 0.4) tips.push(`Your line was good, but you were about ${n1(Math.abs(r.late))} s ${r.late > 0 ? 'late' : 'early'}.`);
  if (Math.abs(r.height) > 0.8) tips.push(`You flew about ${n1(Math.abs(r.height))} m too ${r.height > 0 ? 'high' : 'low'}.`);
  if (r.aim > 8) tips.push(`The camera pointed about ${Math.round(r.aim)}° away from the plan.`);
  if (r.lens > 0.12) tips.push('The zoom was off.');
  if (!tips.length && r.off > 1.5) tips.push(`The hardest moment was ${n1(Math.max(0, worst.t))} s in, ${n1(worst.d)} m away.`);
  r.tips = tips;
  r.word = r.off < 1 && r.aim < 5 ? 'Superb: that is the shot.' : r.off < 2 && r.aim < 10 ? 'Very close.' : r.off < 4 && r.aim < 20 ? 'Getting there.' : 'A first try. Chase the pale drone, and go again.';
  return r;
}
