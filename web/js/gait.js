// How people walk and run. Pure (no DOM, no three.js), covered by tests.html.
//
// Everything is measured on a grown-up figure: hips 0.82 m up, thigh and shin 0.38 m each, the ankle 0.06 m off the ground.
// A foot on the ground stays exactly where it was put while the body travels over it; in the air it swings through on a
// curve. The hips ride at their own height, and the knee bends to whatever joins the two.
export const THIGH = 0.38, SHIN = 0.38, ANKLE = 0.06, HIPS = THIGH + SHIN + ANKLE;
const mix = (a, b, k) => a + (b - a) * k, clamp01 = (v) => Math.min(1, Math.max(0, v)), ease = (v) => v * v * (3 - 2 * v), TAU = Math.PI * 2;

// How far one full stride (a left step and a right step) carries someone at this speed (m/s), in meters.
export const strideOf = (v) => (v < 1.4 ? 0.7 + 0.35 * Math.max(0.2, v) : v < 3 ? mix(1.19, 2.05, (v - 1.4) / 1.6) : Math.min(3, 2.05 + 0.3 * (v - 3)));
// 0 for walking, 1 for running.
export const runness = (v) => ease(clamp01((v - 1.7) / 1.1));

// Where one foot is. `u` is how far through its stride it is (0 to 1; 0 is when it lands), z is ahead (+) of the hips.
function foot(u, run, half, down, out) {
  if (u < down) { const k = u / down; out.z = half * (1 - 2 * k); out.y = 0; out.tip = ease(clamp01((k - 0.55) / 0.45)) * mix(0.5, 0.75, run); } // on the ground; the heel comes up as it pushes off
  else {
    const k = (u - down) / (1 - down), w = -half * (1 - k) ** 2 * (1 + 2 * k) + half * k * k * (3 - 2 * k); // swinging through
    out.z = w - Math.sin(k * Math.PI) * mix(0.02, 0.06, run) * (1 - k);
    out.y = mix(0.06, 0.25, run) * Math.sin(Math.PI * k ** mix(0.8, 0.62, run)) ** 1.3; // heels kick up behind a runner
    out.tip = mix(0.5, 0.75, run) * (1 - k) ** 2 + run * 0.5 * Math.sin(Math.PI * k) * (1 - k);
  }
}
const f = { z: 0, y: 0, tip: 0 };
// The pose at a point of the stride. `phase` is in radians (one stride is a full turn), `v` the speed. Fills and returns
// `out`: hips (change of height), and for each side a thigh, knee, ankle, shoulder, and elbow angle in radians, forward positive.
export function gait(phase, v, out) {
  const run = runness(v), down = mix(0.58, 0.35, run), half = Math.min(0.37, (strideOf(v) * down) / 2), u0 = (((phase / TAU) % 1) + 1) % 1;
  const beat = Math.cos(2 * TAU * (u0 - down / 2)); // 1 when one leg is straight under the body
  out.run = run; out.hips = mix(-0.047 + 0.042 * beat, -0.088 - 0.04 * beat, run) - 0.08 * run * (1 - run); // a walker is highest over the leg, a runner lowest
  for (let i = 0; i < 2; i++) {
    const u = (u0 + i * 0.5) % 1;
    foot(u, run, half, down, f); f.z -= 0.06 * run; // a runner lands nearly under the body and pushes off well behind it
    const heel = 0.1 * Math.sin(f.tip), dy = THIGH + SHIN + out.hips - f.y - heel, d = Math.min(THIGH + SHIN - 0.002, Math.max(0.2, Math.hypot(f.z, dy)));
    const bend = Math.acos(Math.min(1, d / (THIGH + SHIN))), thigh = Math.atan2(f.z, dy) + bend; // two bones of the same length
    out.thigh[i] = thigh; out.knee[i] = 2 * bend; out.ankle[i] = 2 * bend - thigh - f.tip;
    const sw = -Math.cos((u - 0.06) * TAU); // the arm goes with the other leg
    out.shoulder[i] = sw * mix(0.34, 0.6, run) - 0.12 * run; out.wide[i] = mix(0.28, 0.36, run); // held out far enough that the hands clear a flared dress (see tests.html)
    out.elbow[i] = mix(0.28 + 0.12 * sw, 1.5 + 0.2 * sw, run);
  }
  return out;
}
export const newPose = () => ({ run: 0, hips: 0, thigh: [0, 0], knee: [0, 0], ankle: [0, 0], shoulder: [0, 0], elbow: [0, 0], wide: [0, 0] });
