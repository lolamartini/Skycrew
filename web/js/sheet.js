// The shot sheet: a page to print and take to the field, with everything a person needs to fly each shot by hand.
// Pure: it turns numbers and pictures into text.

import { isPlace, insidePlace } from './outline.js';
import { floorPlan } from './space.js';
import { editsOf, inBox } from './reshape.js';
import { toSet } from './rooms.js';
import { shotDuration, inScene, manyPlaces } from './model.js';
import { withPlace, scenery } from './terrain.js';
import { thingAt, takeoffOf, groundAt } from './path.js';
import { compassName } from './presets.js';
import { intoOf, transitionLabel } from './film.js';
import { timeName } from './terrain.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (v) => String(Math.round(v)), n1 = (v) => (Math.round(v * 10) / 10).toFixed(1), clock = (t) => `${Math.floor(t / 60)}:${n1(t % 60).padStart(4, '0')}`;
const bearing = (from, to) => (Math.atan2(to.x - from.x, -(to.z - from.z)) * 180 / Math.PI + 360) % 360;

// The mapped room a shot is flown in, if it is: indoors everything is measured finer, from the floor and from the room, not from the take-off spot.
export const roomFor = (project, shot, samples) => project.things.find((t) => t.solid !== false && isPlace(t) && inScene(t, shot.scene) && [0, samples.length >> 1, samples.length - 1].filter((i) => insidePlace(t, groundAt(t.x, t.z), samples[i].x, samples[i].y, samples[i].z)).length > 1) || null;

// One shot in plain words and a few rows: where the drone is, measured from the person the shot is about.
export function shotFacts(project, shot, samples, height) {
  const who = project.things.find((t) => t.id === (shot.lookAt || shot.watch || (shot.live && shot.live.target))), room = roomFor(project, shot, samples), T = room ? { x: room.x, z: room.z, y: groundAt(room.x, room.z) } : takeoffOf(project), m = room ? n1 : n0, least = room ? 0.5 : 2;
  const ref = (s) => (who ? thingAt(who, s.w) : T), name = who ? who.name : room ? `the middle of ${room.name}` : 'the take-off spot';
  const place = (s) => { const p = ref(s), d = Math.hypot(s.x - p.x, s.z - p.z); return d < (room ? 0.3 : 1) ? `over ${name}` : `${m(d)} m ${compassName(bearing(p, s))} of ${name}`; };
  const a = samples[0], b = samples[samples.length - 1], dur = shotDuration(shot), top = Math.max(...samples.map((s) => s.speed));
  let round = 0; // how far the drone goes round the subject, in degrees
  if (who) for (let i = 1; i < samples.length; i++) { const p = bearing(ref(samples[i - 1]), samples[i - 1]), q = bearing(ref(samples[i]), samples[i]); round += ((q - p + 540) % 360) - 180; }
  const da = Math.hypot(a.x - ref(a).x, a.z - ref(a).z), db = Math.hypot(b.x - ref(b).x, b.z - ref(b).z), words = [];
  if (Math.abs(round) > 40) words.push(`circle ${round > 0 ? 'clockwise' : 'counterclockwise'} about ${n0(Math.abs(round) / 5) * 5}° round ${name}`);
  if (Math.abs(db - da) > least) words.push(`${db > da ? 'back away' : 'close in'} from ${m(da)} to ${m(db)} m`);
  if (Math.abs(b.y - a.y) > (room ? 0.3 : 1)) words.push(`${b.y > a.y ? 'rise' : 'come down'} from ${n1(a.y - T.y)} to ${n1(b.y - T.y)} m`);
  if (Math.abs(b.focal - a.focal) > 2) words.push(`zoom ${b.focal > a.focal ? 'in' : 'out'} from ${n0(a.focal)} to ${n0(b.focal)} mm`);
  if (!words.length) words.push(Math.hypot(b.x - a.x, b.z - a.z) > least ? `travel ${m(Math.hypot(b.x - a.x, b.z - a.z))} m ${compassName(bearing(a, b))}` : 'hold still');
  const count = Math.min(7, Math.max(2, Math.round(dur / 3) + 1)), rows = [];
  for (let i = 0; i < count; i++) { const s = samples[Math.round(((samples.length - 1) * i) / (count - 1))]; rows.push({ t: s.t, place: place(s), up: s.y - T.y, face: s.yaw, tilt: s.pitch, focal: s.focal, speed: s.speed }); }
  const first = words.join(', ');
  return { name, room, dur, top, rows, travel: height - T.y, start: `Start ${place(a)}, ${n1(a.y - T.y)} m up${shot.roll && shot.roll.in ? `, already moving at ${n1(a.speed)} m/s: begin further back` : ''}.`, move: `${first[0].toUpperCase()}${first.slice(1)}, in ${n1(dur)} seconds${shot.roll && shot.roll.out ? ', and keep going past the end' : ''}.`,
    camera: who && shot.lookAt ? `Keep ${name} ${shot.place && (shot.place.x || shot.place.y) ? `on the ${[shot.place.y > 0 ? 'upper' : shot.place.y < 0 ? 'lower' : '', shot.place.x < 0 ? 'left' : shot.place.x > 0 ? 'right' : ''].filter(Boolean).join(' ')} third` : 'in the middle'} of the picture.` : 'Aim by the table below.' };
}
// The set from above, north up, with the drone's path.
export function planSVG(project, shot, samples, size = 230) {
  const T = takeoffOf(project), at = shot.clock || 0, things = project.things.filter((t) => inScene(t, shot.scene)), xs = samples.map((s) => s.x), zs = samples.map((s) => s.z);
  const who = things.find((t) => t.id === (shot.lookAt || shot.watch)); if (who) for (const t of [0, shotDuration(shot)]) { const p = thingAt(who, at + t); xs.push(p.x); zs.push(p.z); }
  const rooms = things.filter((t) => isPlace(t));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), span = Math.max(x1 - x0, z1 - z0, rooms.length ? 4.5 : 12) * 1.35, k = size / span, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const X = (x) => n1((x - cx) * k + size / 2), Y = (z) => n1((z - cz) * k + size / 2), inside = (p) => Math.abs(p.x - cx) < span / 2 && Math.abs(p.z - cz) < span / 2;
  const line = (list) => list.map((p) => `${X(p.x)},${Y(p.z)}`).join(' '), bar = [1, 2, 5, 10, 20, 50, 100].find((m) => m * k > 34) || 200, a = samples[0], b = samples[samples.length - 1];
  // the rooms, as the video showed them: walls dark, furniture light, what was taken away or cut open left out
  const plan = rooms.map((t) => { const v = t.shape.vox, g = floorPlan(v), e = editsOf(t), free = (x, z) => e && e.open.some((b) => inBox(b, x, 1, z)), out = ['', '', '', '']; for (let j = 0; j < v.nz; j++) for (let i = 0, s = 0; i <= v.nx; i++) { const kind = (n) => { if (n >= v.nx) return 0; const c = g[j * v.nx + n]; return c > 1 && free(v.ox + (n + 0.5) * v.cell, v.oz + (j + 0.5) * v.cell) ? 1 : c; }; if (i < v.nx && kind(i) === kind(s)) continue; const c = kind(s); if (c > 1) { const zz = v.oz + (j + 0.5) * v.cell, p = toSet(t, v.ox + s * v.cell, zz), q = toSet(t, v.ox + i * v.cell, zz); if (inside({ x: p[0], z: p[1] }) || inside({ x: q[0], z: q[1] })) out[c] += `M${X(p[0])} ${Y(p[1])}L${X(q[0])} ${Y(q[1])}`; } s = i; } return [[2, '#dccfbe'], [3, '#8d857c']].map(([c, col]) => `<path d="${out[c]}" stroke="${col}" stroke-width="${n1(v.cell * (t.size || 1) * k * 1.08)}" fill="none"/>`).join(''); }).join('');
  const dots = plan + things.map((t) => { if (rooms.includes(t)) return ''; const p = thingAt(t, at); if (!inside(p)) return ''; const person = t.kind === 'person' || t === who, q = thingAt(t, at + shotDuration(shot));
    return `${Math.hypot(q.x - p.x, q.z - p.z) > 1 ? `<line x1="${X(p.x)}" y1="${Y(p.z)}" x2="${X(q.x)}" y2="${Y(q.z)}" stroke="#2a7f78" stroke-dasharray="3 3"/>` : ''}<circle cx="${X(p.x)}" cy="${Y(p.z)}" r="${person ? 4 : 5}" fill="${person ? '#2a7f78' : '#b9b2a6'}"/>${person || t.kind === 'block' ? `<text x="${n1(+X(p.x) + 7)}" y="${n1(+Y(p.z) + 4)}" font-size="10" fill="#333">${esc(t.name)}</text>` : ''}`; }).join('');
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#f7f4ee"/>${dots}<polyline points="${line(samples)}" fill="none" stroke="#e0632f" stroke-width="2.2"/>
    <circle cx="${X(a.x)}" cy="${Y(a.z)}" r="4.5" fill="#e0632f"/><circle cx="${X(b.x)}" cy="${Y(b.z)}" r="4.5" fill="#fff" stroke="#e0632f" stroke-width="2"/>${inside(T) ? `<text x="${X(T.x)}" y="${Y(T.z)}" font-size="13" font-weight="700" text-anchor="middle" fill="#444">H</text>` : ''}
    <text x="${size - 12}" y="16" font-size="12" text-anchor="middle" fill="#333">N ↑</text><line x1="10" x2="${n1(10 + bar * k)}" y1="${size - 10}" y2="${size - 10}" stroke="#333" stroke-width="1.5"/><text x="10" y="${size - 15}" font-size="10" fill="#333">${bar} m</text></svg>`;
}
// `items`: one for every shot, { shot, samples, height, problems: [text], pics: [three pictures as data URLs] }.
export function shotSheet(project, items, today = '') {
  let n = 0;
  const T = takeoffOf(project), many = manyPlaces(project), inside = items.length > 0 && items.every((q) => withPlace(project, q.shot.scene, (p) => roomFor(p, q.shot, q.samples)));
  const pad = (t) => `${n0(Math.hypot(t.x, t.z))} m ${Math.hypot(t.x, t.z) < 1 ? 'from' : compassName(bearing({ x: 0, z: 0 }, t)) + ' of'} the middle of the set`, where = (sc) => (many ? withPlace(project, sc.id, (p) => `<p class="note">At ${esc(scenery(p.settings.location).L.name)}. The take-off spot is ${pad(takeoffOf(p))}.</p>`) : '');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(project.name)}: shot sheet</title><style>
  body{font:13px/1.45 "Segoe UI",system-ui,sans-serif;color:#1d1a18;background:#fff;margin:24px auto;max-width:860px;padding:0 16px} h1{font:600 28px Georgia,serif;margin:0} h2{font:600 18px Georgia,serif;margin:26px 0 4px;border-bottom:1px solid #bbb;padding-bottom:4px}
  article{break-inside:avoid;border:1px solid #ccc;border-radius:8px;padding:12px 14px;margin:12px 0} h3{margin:0;font-size:15px} h3 small{font-weight:400;color:#666;margin-left:8px} .pics{display:flex;gap:6px;margin:8px 0} .pics img{flex:1;min-width:0;max-height:200px;object-fit:contain}
  .cols{display:flex;gap:14px} .cols>div{flex:1;min-width:0} svg{flex:none;border:1px solid #ddd} table{border-collapse:collapse;width:100%;font-size:11.5px;margin-top:6px} td,th{text-align:left;padding:2px 6px 2px 0;border-bottom:1px solid #e5e0d8} p{margin:4px 0} .bad{color:#a3171f;font-weight:600} .note{color:#666} .tick{float:right;color:#444}
  @media print{body{margin:0;max-width:none}} </style>
  <h1>${esc(project.name)}</h1><p class="note">Shot sheet${today ? ` · ${esc(today)}` : ''} · ${items.length} shot${items.length === 1 ? '' : 's'} · ${inside ? 'Heights are above the floor.' : `Heights are above the take-off spot (H on the plans), which is ${many ? 'given for each scene' : pad(T)}.${items.some((q) => withPlace(project, q.shot.scene, (p) => roomFor(p, q.shot, q.samples))) ? ' In a mapped room they are above the floor.' : ''}`} Orange is the drone: filled dot = start, open dot = end.</p>
  <p class="note">Swoopera's plans have not been flown on a real drone yet. You are the pilot: look before every move, keep the drone in sight, and follow the rules where you fly.</p>
  ${project.scenes.map((sc, i) => { const mine = items.filter((q) => q.shot.scene === sc.id); return mine.length ? `<h2>Scene ${i + 1}: ${esc(sc.name)} <small class="note">${esc(timeName(sc.time))}</small></h2>${where(sc)}${mine.map((q) => {
    n++; const f = withPlace(project, sc.id, (p) => shotFacts(p, q.shot, q.samples, q.height));
    return `<article><span class="tick">☐ done&nbsp; take ____</span><h3>${n}. ${esc(q.shot.name)}<small>${n1(f.dur)} s · top speed ${n1(f.top)} m/s · ${esc(transitionLabel(intoOf(project, q.shot), n === 1 ? 'start' : 'mid'))}</small></h3>
      <div class="pics">${q.pics.map((u) => `<img src="${u}" alt="">`).join('')}</div>
      <div class="cols"><div><p><b>${esc(f.start)}</b></p><p>${esc(f.move)}</p><p>${esc(f.camera)}</p><p class="note">${f.room ? `In ${esc(f.room.name)}. The room was mapped from a video and is only good to about 20 cm: walk the path first.` : `Travel to and from this shot at ${n0(f.travel)} m.`}</p>${q.problems.map((m) => `<p class="bad">⚠ ${esc(m)}</p>`).join('')}
      <table><tr><th>Time</th><th>Where</th><th>Up</th><th>Facing</th><th>Tilt</th><th>Lens</th><th>Speed</th></tr>${f.rows.map((r) => `<tr><td>${clock(r.t)}</td><td>${esc(r.place)}</td><td>${n1(r.up)} m</td><td>${n0(r.face)}°</td><td>${n0(r.tilt)}°</td><td>${n0(r.focal)} mm</td><td>${n1(r.speed)}</td></tr>`).join('')}</table></div>${withPlace(project, sc.id, (p) => planSVG(p, q.shot, q.samples))}</div></article>`;
  }).join('')}` : ''; }).join('')}</html>`;
}
