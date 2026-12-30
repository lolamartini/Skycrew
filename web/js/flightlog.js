// Swoopera flight logs and takes: reading a real drone's flight log, and cutting one shot into two.
// Pure: no screen, no 3D. Everything ends up as samples { t, x, y, z, yaw, pitch, focal } in Swoopera's own
// meters (x east, y up from take-off, z south), the same shape the simulator records.

import { metresPerDegree } from './path.js';

const r2 = (v) => Math.round(v * 100) / 100;
const angDiff = (a, b) => ((((a - b + 540) % 360) + 360) % 360) - 180;

// ---- other kinds of file, turned into the table that parseFlightLog reads
const num = '(-?\\d+(?:\\.\\d+)?)', table = (head, rows) => [head.join(','), ...rows.map((r) => r.map((v) => (v === undefined || v === null || Number.isNaN(v) ? '' : String(v).replace(/[,\r\n]/g, ' '))).join(','))].join('\n');
const attr = (s, k) => (new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`).exec(s) || [])[1], inTag = (s, k) => (new RegExp(`<(?:\\w+:)?${k}\\b[^>]*>\\s*([^<]*?)\\s*<`).exec(s) || [])[1];
// A line on a map without times: as if flown at 5 m/s
const timed = (pts) => { let t = 0; return pts.map((p, i) => { if (i) { const q = pts[i - 1], K = metresPerDegree(p[0]); t += Math.max(0.1, Math.hypot((p[0] - q[0]) * K.lat, (p[1] - q[1]) * K.lon, (p[2] || 0) - (q[2] || 0)) / 5); } return [r2(t), ...p]; }); };
const NO_TIME = 'the file says where, but not when, so I assumed 5 m a second', NOTHING = "I couldn't find a flight in that file.";
// { text, notes }: the same flight as a table, or the text as it was
export function asTable(text) {
  text = String(text).replace(/^\uFEFF/, ''); const top = text.slice(0, 3000);
  if (/\0/.test(top) || (top.length > 40 && [...top].filter((c) => c === '\uFFFD').length > top.length * 0.02)) throw new Error('That log is written in a code only the drone maker’s own app can read. Some apps save a second file beside it, ending in .txt or .csv, or can export the flight: try that one.');
  if (/<gpx\b/i.test(top)) {
    const rows = [...text.matchAll(/<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g)].map((m) => [inTag(m[3] || '', 'time'), attr(m[2], 'lat'), attr(m[2], 'lon'), inTag(m[3] || '', 'ele'), inTag(m[3] || '', 'course')]); if (rows.length < 2) throw new Error(NOTHING);
    return rows.every((r) => r[0]) ? { text: table(['time', 'lat', 'lon', 'altitude', 'heading'], rows), notes: [] } : { text: table(['time_s', 'lat', 'lon', 'altitude'], timed(rows.map((r) => [Number(r[1]), Number(r[2]), r[3] === undefined ? undefined : Number(r[3])]))), notes: [NO_TIME] };
  }
  if (/<kml\b/i.test(top)) {
    const up = /relativeToGround/.test(text) ? 'height_above_takeoff' : 'altitude', when = [...text.matchAll(/<when>\s*([^<]*?)\s*<\/when>/g)].map((m) => m[1]), at = [...text.matchAll(/<gx:coord>\s*([^<]*?)\s*<\/gx:coord>/g)].map((m) => m[1].split(/\s+/).map(Number));
    if (at.length > 1 && when.length >= at.length) return { text: table(['time', 'lat', 'lon', up], at.map((c, i) => [when[i], c[1], c[0], c[2]])), notes: [] };
    const all = at.length > 1 ? [at] : [...text.matchAll(/<coordinates>([^<]*)<\/coordinates>/g)].map((m) => m[1].trim().split(/\s+/).map((c) => c.split(',').map(Number)).filter((c) => c.length > 1 && c.every(Number.isFinite))), line = all.sort((a, b) => b.length - a.length)[0]; if (!line || line.length < 2) throw new Error(NOTHING);
    return { text: table(['time_s', 'lat', 'lon', up], timed(line.map((c) => [c[1], c[0], c[2]]))), notes: [NO_TIME] };
  }
  if (/^\s*[[{]/.test(top)) {
    let j; try { j = JSON.parse(text); } catch { try { j = text.trim().split(/\r?\n/).map((l) => JSON.parse(l)); } catch { return { text, notes: [] }; } } // one object a line is common too
    let best = null, line = null; const flat = (o, d = 0) => { const out = {}; for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object' && !Array.isArray(v) && d < 3) { for (const [a, b] of Object.entries(flat(v, d + 1))) if (!(a in out)) out[a] = b; } else if (typeof v === 'number' || typeof v === 'string') out[k] = v; return out; };
    const look = (o, d = 0) => { if (!o || typeof o !== 'object' || d > 6) return; if (o.type === 'LineString' && Array.isArray(o.coordinates) && (!line || o.coordinates.length > line.at.length)) line = { at: o.coordinates, when: null }; if (o.type === 'Feature' && o.geometry && o.geometry.type === 'LineString') { look(o.geometry, d + 1); const w = o.properties && (o.properties.coordTimes || o.properties.times); if (line && line.at === o.geometry.coordinates && Array.isArray(w)) line.when = w; return; } if (Array.isArray(o) && o.length > 1 && o[0] && typeof o[0] === 'object' && !Array.isArray(o[0])) { const f = flat(o[0]); if (Object.keys(f).some((k) => /^lat/i.test(k)) && (!best || o.length > best.length)) best = o; } for (const v of Object.values(o).slice(0, 400)) if (v && typeof v === 'object') look(v, d + 1); };
    look(j);
    if (best) { const rows = best.filter((o) => o && typeof o === 'object').map((o) => flat(o)), head = [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r)))]; return { text: table(head.map((h) => h.replace(/,/g, ' ')), rows.map((r) => head.map((h) => r[h]))), notes: [] }; }
    if (line && line.at.length > 1) return line.when && line.when.length === line.at.length ? { text: table(['time', 'lat', 'lon', 'altitude'], line.at.map((c, i) => [line.when[i], c[1], c[0], c[2]])), notes: [] } : { text: table(['time_s', 'lat', 'lon', 'altitude'], timed(line.at.map((c) => [c[1], c[0], c[2]]))), notes: [NO_TIME] };
    throw new Error(NOTHING);
  }
  if (/\d\d:\d\d:\d\d[,.]\d+\s*-->/.test(top)) { // subtitles: some drones write where they are under every second of the video
    const rows = []; for (const b of text.split(/\r?\n\s*\r?\n/)) {
      const m = /(\d+):(\d\d):(\d\d)[,.](\d+)\s*-->/.exec(b); if (!m) continue; const get = (...names) => { for (const n of names) { const q = new RegExp(`\\b${n}\\s*[:=]?\\s*${num}`, 'i').exec(b); if (q) return Number(q[1]); } return undefined; };
      let la = get('latitude', 'lat'), lo = get('longitude', 'longtitude', 'lon', 'lng'), rel = get('rel_alt', 'relative_altitude', 'height', 'H'), abs = get('abs_alt', 'altitude'); const g = new RegExp(`GPS\\s*\\(\\s*${num}\\s*,\\s*${num}`, 'i').exec(b); if (g && la === undefined) { lo = Number(g[1]); la = Number(g[2]); }
      if (la === undefined || lo === undefined) continue; let mm = get('focal_len'); if (mm > 200) mm /= 10; rows.push([Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number('0.' + m[4]), la, lo, rel, abs, get('gb_yaw', 'yaw'), get('gb_pitch', 'pitch'), mm]);
    }
    if (rows.length < 2) throw new Error('Those subtitles do not say where the drone was.'); const rel = rows.some((r) => r[3] !== undefined); return { text: table(['time_s', 'lat', 'lon', rel ? 'height_above_takeoff' : 'altitude', 'yaw', 'gimbal_pitch', 'focal'], rows.map((r) => [r[0], r[1], r[2], rel ? r[3] : r[4], r[5], r[6], r[7]])), notes: [] };
  }
  // lines that name every number: "time: 12:00:01, lat: 45.1, lon: 7.2, height = 12.5 m"
  const pairs = (l) => { const o = {}, clock = /\b\d{1,2}:\d\d:\d\d(?:\.\d+)?/.exec(l); for (const m of l.replace(/\d{1,2}:\d\d:\d\d(?:\.\d+)?/, '').matchAll(new RegExp(`([a-z][a-z_ ]*?)\\s*[:=]\\s*${num}`, 'gi'))) { const k = m[1].trim().toLowerCase(); if (!(k in o)) o[k] = m[2]; } if (clock) o.time = clock[0]; return o; };
  const lines = text.split(/\r?\n/).filter((l) => l.trim()), named = lines.slice(0, 60).map(pairs).filter((o) => Object.keys(o).some((k) => /^(gps )?lat/.test(k)) && Object.keys(o).some((k) => /^(gps )?(lon|lng)/.test(k)));
  if (named.length > 2) { const head = [...new Set(named.flatMap((o) => Object.keys(o)))]; return { text: table(head, lines.map(pairs).map((o) => head.map((h) => o[h]))), notes: [] }; }
  return { text, notes: [] };
}

// Reads a table of flight data (CSV, also with ; or tabs). Column names are matched loosely, so logs from
// different tools work: it needs a position (latitude + longitude, or east + north in meters) and uses time,
// height, heading, camera tilt, and zoom when they are there. Throws an Error with a plain message if it can't.
export function parseFlightLog(text) {
  const table = asTable(text), lines = table.text.split(/\r?\n/).filter((l) => l.trim());
  // some logs begin with a few lines about the drone: the names of the columns are on the first line that has a position in it
  const titles = lines.slice(0, 60).findIndex((l) => /[,;\t]/.test(l) && ((/\blat/i.test(l.replace(/_/g, ' ')) && /\b(lon|lng)/i.test(l.replace(/_/g, ' '))) || (/(^|[,;\t"\s])east/i.test(l) && /(^|[,;\t"\s])north/i.test(l)))); if (titles > 0) lines.splice(0, titles);
  if (lines.length < 3) throw new Error('That file has no rows of flight data.');
  const sep = [',', ';', '\t'].reduce((best, s) => (lines[0].split(s).length > lines[0].split(best).length ? s : best), ',');
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, '').replace(/^(osd|gps|drone|aircraft|uav)[ ._]+(?=\w)/, ''));
  const find = (...pats) => { for (const p of pats) { const i = head.findIndex((h) => p.test(h)); if (i >= 0) return i; } return -1; };
  const col = {
    t: find(/^time_s$/, /^t$/, /^time.*(milli|\bms\b)/, /^elapsed/, /^offsettime/, /^time/, /timestamp/, /date/),
    lat: find(/^lat/), lon: find(/^lon/, /^lng/),
    e: find(/^east/, /^x(_m)?$/), n: find(/^north/), s: find(/^south/, /^z(_m)?$/),
    up: find(/^up/, /height_above_takeoff/, /rel.*alt/, /^height/, /^alt/, /^y(_m)?$/),
    yaw: find(/compass_heading/, /^heading/, /^yaw/), pitch: find(/gimbal.*pitch/, /^pitch/, /^tilt/), focal: find(/focal/),
  };
  const geo = col.lat >= 0 && col.lon >= 0, flat = col.e >= 0 && (col.n >= 0 || col.s >= 0);
  if (!geo && !flat) throw new Error("I couldn't find where the drone was in that file. It needs latitude and longitude columns, or east and north in meters." + (/^[-\d.,;:\s]+$/.test(lines[0]) ? ' The columns have no names, so I cannot tell which number is which.' : ''));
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
  const notes = [...table.notes], mid = (list) => list.slice().sort((p, q) => p - q)[list.length >> 1];
  // Times that step by 15 or more a row are thousandths of a second, whatever the column is called.
  if (!ms && col.t >= 0) { const steps = rows.slice(1).map((q, i) => q.t - rows[i].t).filter((d) => d > 0); if (steps.length && mid(steps) >= 15) { for (const q of rows) q.t /= 1000; notes.push('the times looked like thousandths of a second, so I read them that way'); } }
  // Some drones write degrees as whole numbers, ten million to a degree.
  if (geo && Math.abs(mid(rows.map((q) => q.a))) > 90) { for (const q of rows) { q.a /= 1e7; q.b /= 1e7; } if (rows.some((q) => Math.abs(q.a) > 90 || Math.abs(q.b) > 180)) throw new Error('The latitude and longitude in that file are not places on Earth.'); }
  // A GPS that loses its place for a moment writes a row far from all the others. Those rows are left out.
  if (geo) { const la = mid(rows.map((q) => q.a)), lo = mid(rows.map((q) => q.b)), turn = (d) => ((((d + 540) % 360) + 360) % 360) - 180, n = rows.length;
    for (let i = n - 1; i >= 0; i--) if (Math.abs(rows[i].a - la) > 0.5 || Math.abs(turn(rows[i].b - lo)) * Math.cos((la * Math.PI) / 180) > 0.5) rows.splice(i, 1);
    if (rows.length < n) notes.push(`${n - rows.length} row${n - rows.length > 1 ? 's' : ''} far from all the others ${n - rows.length > 1 ? 'were' : 'was'} left out`);
    if (rows.length < 2) throw new Error('That file has no rows of flight data I can read.'); }
  // A box left empty keeps the value of the row before it (or, at the start, of the first row that has one).
  const fill = (key) => { const firstOk = rows.find((q) => Number.isFinite(q[key])); if (!firstOk) return false; let last = firstOk[key]; for (const q of rows) { if (Number.isFinite(q[key])) last = q[key]; else q[key] = last; } return true; };
  const hasUp = fill('up'), hasYaw = fill('yaw'); fill('pitch'); fill('focal');
  if (!hasYaw) col.yaw = -1;
  const first = rows[0], t0 = first.t, up0 = absolute && hasUp ? first.up : 0, K = geo ? metresPerDegree(first.a) : null;
  const east = (lon) => ((((lon - first.b + 540) % 360) + 360) % 360) - 180; // also right across the date line
  if (col.t < 0) notes.push('no time column, so I assumed ten rows a second');
  if (!hasUp) notes.push('no height column, so I used 10 m');
  if (absolute && hasUp) notes.push('heights were measured from the first row');
  if (col.pitch < 0) notes.push('no camera tilt, so I used a gentle downward tilt');
  const raw = rows.map((q) => ({
    t: q.t - t0, x: geo ? east(q.b) * K.lon : q.a - first.a, z: geo ? -(q.a - first.a) * K.lat : -(q.b - first.b),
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
// the largest drift, in meters, the fit is allowed before it adds another knot.
export const smoothTolerance = (v) => r2(0.15 * 1.45 ** v);
