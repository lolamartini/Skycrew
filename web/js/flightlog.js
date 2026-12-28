// Skycrew flight logs and takes: reading a real drone's flight log, and cutting one shot into two.
// Pure: no screen, no 3D. Everything ends up as samples { t, x, y, z, yaw, pitch, focal } in Skycrew's own
// metres (x east, y up from take-off, z south), the same shape the simulator records.

const r2 = (v) => Math.round(v * 100) / 100;
const angDiff = (a, b) => ((((a - b + 540) % 360) + 360) % 360) - 180;

// Reads a table of flight data (CSV, also with ; or tabs). Column names are matched loosely, so logs from
// different tools work: it needs a position (latitude + longitude, or east + north in metres) and uses time,
// height, heading, camera tilt and zoom when they are there. Throws an Error with a plain message if it can't.
export function parseFlightLog(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 3) throw new Error('That file has no rows of flight data.');
  const sep = [',', ';', '\t'].reduce((best, s) => (lines[0].split(s).length > lines[0].split(best).length ? s : best), ',');
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const find = (...pats) => { for (const p of pats) { const i = head.findIndex((h) => p.test(h)); if (i >= 0) return i; } return -1; };
  const col = {
    t: find(/^time_s$/, /^t$/, /^time.*(milli|\bms\b)/, /^elapsed/, /^offsettime/, /^time/, /timestamp/, /date/),
    lat: find(/^lat/), lon: find(/^lon/, /^lng/),
    e: find(/^east/, /^x(_m)?$/), n: find(/^north/), s: find(/^south/, /^z(_m)?$/),
    up: find(/^up/, /height_above_takeoff/, /rel.*alt/, /^height/, /^alt/, /^y(_m)?$/),
    yaw: find(/compass_heading/, /^heading/, /^yaw/), pitch: find(/gimbal.*pitch/, /^pitch/, /^tilt/), focal: find(/focal/),
  };
  const geo = col.lat >= 0 && col.lon >= 0, flat = col.e >= 0 && (col.n >= 0 || col.s >= 0);
  if (!geo && !flat) throw new Error("I couldn't find where the drone was in that file. It needs latitude and longitude columns, or east and north in metres.");
  const h = (i) => (i >= 0 ? head[i] : ''), feet = /feet|\bft\b|_ft/.test(h(col.up)), ms = /milli|\bms\b/.test(h(col.t));
  const absolute = /^alt/.test(h(col.up)) && !/rel|above|agl/.test(h(col.up));
  // 12,5 with ; or tabs between the columns is how much of Europe writes 12.5
  const body = lines.slice(1, 60), comma = sep !== ',' && body.some((l) => /\d,\d/.test(l)) && !body.some((l) => /\d\.\d/.test(l));
  const clock = (v) => { const m = /^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(v); return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Date.parse(v) / 1000; };
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(sep).map((v) => { const q = v.trim().replace(/^"|"$/g, '').trim(); return comma ? q.replace(',', '.') : q; });
    const num = (k) => (k >= 0 && c[k] ? Number(c[k]) : NaN); // an empty box is "not known", not zero
    let t = col.t >= 0 ? num(col.t) : (i - 1) * 0.1;
    if (!Number.isFinite(t) && col.t >= 0 && c[col.t]) t = clock(c[col.t]);
    const row = { t: ms ? t / 1000 : t, a: geo ? num(col.lat) : num(col.e), b: geo ? num(col.lon) : col.n >= 0 ? num(col.n) : -num(col.s),
      up: num(col.up) * (feet ? 0.3048 : 1), yaw: num(col.yaw), pitch: num(col.pitch), focal: num(col.focal) };
    if (Number.isFinite(row.t) && Number.isFinite(row.a) && Number.isFinite(row.b) && !(geo && row.a === 0 && row.b === 0)) rows.push(row);
  }
  if (rows.length < 2) throw new Error('That file has no rows of flight data I can read.');
  rows.sort((p, q) => p.t - q.t);
  const notes = [], mid = (list) => list.slice().sort((p, q) => p - q)[list.length >> 1];
  // Times that step by 15 or more a row are thousandths of a second, whatever the column is called.
  if (!ms && col.t >= 0) { const steps = rows.slice(1).map((q, i) => q.t - rows[i].t).filter((d) => d > 0); if (steps.length && mid(steps) >= 15) { for (const q of rows) q.t /= 1000; notes.push('the times looked like thousandths of a second, so I read them that way'); } }
  // A GPS that loses its place for a moment writes a row far from all the others. Those rows are left out.
  if (geo) { const la = mid(rows.map((q) => q.a)), lo = mid(rows.map((q) => q.b)), turn = (d) => ((((d + 540) % 360) + 360) % 360) - 180, n = rows.length;
    for (let i = n - 1; i >= 0; i--) if (Math.abs(rows[i].a - la) > 0.5 || Math.abs(turn(rows[i].b - lo)) * Math.cos((la * Math.PI) / 180) > 0.5) rows.splice(i, 1);
    if (rows.length < n) notes.push(`${n - rows.length} row${n - rows.length > 1 ? 's' : ''} far from all the others ${n - rows.length > 1 ? 'were' : 'was'} left out`);
    if (rows.length < 2) throw new Error('That file has no rows of flight data I can read.'); }
  // A box left empty keeps the value of the row before it (or, at the start, of the first row that has one).
  const fill = (key) => { const firstOk = rows.find((q) => Number.isFinite(q[key])); if (!firstOk) return false; let last = firstOk[key]; for (const q of rows) { if (Number.isFinite(q[key])) last = q[key]; else q[key] = last; } return true; };
  const hasUp = fill('up'), hasYaw = fill('yaw'); fill('pitch'); fill('focal');
  if (!hasYaw) col.yaw = -1;
  const first = rows[0], t0 = first.t, up0 = absolute && hasUp ? first.up : 0, k = Math.cos((first.a * Math.PI) / 180) * 111320;
  const east = (lon) => ((((lon - first.b + 540) % 360) + 360) % 360) - 180; // also right across the date line
  if (col.t < 0) notes.push('no time column, so I assumed ten rows a second');
  if (!hasUp) notes.push('no height column, so I used 10 m');
  if (absolute && hasUp) notes.push('heights were measured from the first row');
  if (col.pitch < 0) notes.push('no camera tilt, so I used a gentle downward tilt');
  const raw = rows.map((q) => ({
    t: q.t - t0, x: geo ? east(q.b) * k : q.a - first.a, z: geo ? -(q.a - first.a) * 110540 : -(q.b - first.b),
    y: Math.max(0.5, hasUp ? q.up - up0 : 10), yaw: q.yaw, pitch: Number.isFinite(q.pitch) ? Math.max(-90, Math.min(30, q.pitch)) : -12,
    focal: Number.isFinite(q.focal) && q.focal > 5 ? q.focal : 24,
  }));
  // heading from the direction of travel when the log has none
  if (col.yaw < 0) {
    notes.push('no heading, so the camera faces the way the drone travels');
    let last = 0;
    raw.forEach((q, i) => { const p = raw[Math.min(i + 1, raw.length - 1)], o = raw[Math.max(i - 1, 0)], dx = p.x - o.x, dz = p.z - o.z; if (Math.hypot(dx, dz) > 0.3) last = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360; q.yaw = last; });
  }
  // even ten-a-second samples, like the simulator records
  let dur = raw[raw.length - 1].t;
  if (!(dur > 1)) throw new Error('That flight is under a second long.');
  if (dur > 600) { dur = 600; notes.push('only the first 10 minutes were kept'); }
  const samples = [];
  for (let t = 0, i = 0; t <= dur + 1e-6; t += 0.1) {
    while (i < raw.length - 2 && raw[i + 1].t < t) i++;
    const a = raw[i], b = raw[i + 1], f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0, mix = (p, q) => p + (q - p) * f;
    samples.push({ t: r2(t), x: r2(mix(a.x, b.x)), y: r2(mix(a.y, b.y)), z: r2(mix(a.z, b.z)), yaw: r2((((a.yaw + angDiff(b.yaw, a.yaw) * f) % 360) + 360) % 360) % 360, pitch: r2(mix(a.pitch, b.pitch)), focal: r2(mix(a.focal, b.focal)) });
  }
  return { samples, notes, duration: r2(dur), home: geo ? { lat: first.a, lon: first.b } : null };
}

// Cuts a shot in two at time T. `pose` is where the drone is at T; it becomes the last keyframe of the first
// part and the first of the second. A kept recording is cut at the same moment.
export function splitAt(shot, T, pose) {
  const at = (t) => ({ t, x: r2(pose.x), y: r2(pose.y), z: r2(pose.z), yaw: r2(pose.yaw), pitch: r2(pose.pitch), focal: r2(pose.focal) });
  const copy = JSON.parse(JSON.stringify(shot)), a = { ...copy, name: `${shot.name} · part 1` }, b = { ...JSON.parse(JSON.stringify(shot)), name: `${shot.name} · part 2` };
  a.keys = [...copy.keys.filter((k) => k.t < T - 0.05), at(r2(T))];
  b.keys = [at(0), ...b.keys.filter((k) => k.t > T + 0.05).map((k) => ({ ...k, t: r2(k.t - T) }))];
  if (a.keys.length < 2 && copy.keys.length) a.keys.unshift({ ...copy.keys[0], t: 0 });
  if (b.keys.length < 2 && copy.keys.length) { const end = copy.keys[copy.keys.length - 1]; b.keys.push({ ...end, t: r2(Math.max(end.t - T, 0.05)) }); }
  a.roll = { ...copy.roll, out: true }; b.roll = { ...copy.roll, in: true }; // the drone flies straight through the cut
  if (shot.source) {
    a.source = { ...copy.source, samples: copy.source.samples.filter((s) => s[0] <= T) };
    b.source = { ...b.source, samples: b.source.samples.filter((s) => s[0] >= T).map((s) => [r2(s[0] - T), ...s.slice(1)]) };
  }
  return [a, b];
}

// How closely a refitted path follows the recording, for a smoothness setting of 0 (faithful) to 10 (flowing):
// the largest drift, in metres, the fit is allowed before it adds another knot.
export const smoothTolerance = (v) => r2(0.15 * 1.45 ** v);
