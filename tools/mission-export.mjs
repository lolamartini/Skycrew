// Developers only: writes every shot of the example films as an ArduPilot mission, with the plan beside it (plans.json),
// for mission-fly.py to fly in ArduPilot's simulator.   node tools/mission-export.mjs <empty folder>
import fs from 'fs';
const out = process.argv[2]; if (!out) throw new Error('Say which folder to write to.');
const J = new URL('../web/js/', import.meta.url).href;
const { EXAMPLES } = await import(J + 'examples.js'), { ADAPTERS, takeoffOnMap } = await import(J + 'exporters.js'), P = await import(J + 'path.js'), { scenery } = await import(J + 'terrain.js'), { shotDuration } = await import(J + 'model.js');
const plans = [];
for (const e of EXAMPLES) {
  const p = (e.make || e.build || e.film)(); P.setWorld(scenery(p.settings.location)); p.settings.home = { lat: 51.5, lon: -1.5 };
  for (const s of p.shots) {
    const W = P.wholeFlight(s, p.things, p.drone.maxAccel, 1), mid = P.sampleShot(s, p.things, 0.1), end = W.pre + shotDuration(s), T = P.takeoffOf(p), D = [];
    // ten readings a second: the shot itself, with the run-up and the run-out as the mission has them
    const line = (list) => { for (let i = 0; i + 1 < list.length; i++) for (let k = 0; k < 10; k++) { const a = list[i], b = list[i + 1], f = k / 10, q = { t: a.t + (b.t - a.t) * f, yaw: a.yaw + P.angDiff(b.yaw, a.yaw) * f }; for (const c of ['x', 'y', 'z', 'pitch']) q[c] = a[c] + (b[c] - a[c]) * f; D.push(q); } };
    const before = W.samples.filter((q) => q.t < W.pre - 1e-6), after = W.samples.filter((q) => q.t > end + 1e-6);
    if (before.length) line([...before, { ...mid[0], t: W.pre }]);
    for (const q of mid) D.push({ ...q, t: q.t + W.pre });
    if (after.length) { line([{ ...mid.at(-1), t: end }, ...after]); D.push(after.at(-1)); }
    const f = ADAPTERS.find((a) => a.id === 'mavlink').run(p, s), name = `${e.id}-${f.filename}`;
    fs.writeFileSync(`${out}/${name}`, f.text);
    plans.push({ name, pad: takeoffOnMap(p, T), plan: D.map((q) => [q.t, q.x - T.x, T.z - q.z, q.y - T.y, q.yaw, q.pitch]) });
  }
}
fs.writeFileSync(`${out}/plans.json`, JSON.stringify(plans));
console.log(`${plans.length} missions written`);
