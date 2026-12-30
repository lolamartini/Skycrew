// More checks, run by tests.html after its own: awkward files, damaged films, and thousands of made-up shots, routes
// and edits. The made-up ones come from a fixed seed, so a failure is the same failure every time.
// From the command line: node tools/test.mjs

import { emptyProject, newThing, upgrade, validProject, shotDuration, aspectOf, forScene, bytesToBase64, base64ToBytes, uid, fovs, DRONES, KINDS, setPlace, placeOf, manyPlaces, atPlace, rigOf, droneOf, pickDrone, inScene } from './js/model.js';
import { poseAt, sampleShot, wholeFlight, checkShot, simplify, retime, angDiff, norm360, thingAt, aimAt, sizeAt, shiftShot, middleOf, evenOut, tripOf, checkView, takeoffOf, groundAt, worldNow, setWorld, setPicture } from './js/path.js';
import { scenery, withPlace, LOCATIONS } from './js/terrain.js';
import { PRESETS, buildMove, compassName } from './js/presets.js';
import { ADAPTERS, canRun } from './js/exporters.js';
import { parseFlightLog, splitAt } from './js/flightlog.js';
import { tidyFilm, newScene, filmDuration, moveShot, nudgeShot, moveScene, removeScene, copyScene, overlayAt, intoOf, endingOf, hourAt } from './js/film.js';
import { canFix, fixIssue, fixView } from './js/fixes.js';
import { demoFilm } from './js/demo.js';
import { EXAMPLES } from './js/examples.js';
import { shotSheet } from './js/sheet.js';
import { ago } from './js/films.js';
import { TOOLS, runTool, checkInput, useMap } from './js/agent.js';
import { simpleShapes, facesOf } from './js/simple.js';
import { stretches, lengthOf, before, halfway, asLine } from './js/bends.js';
import { named, shapeIn, change, turnShape, stretch, lookBack, slideShape, copyShape, remove, editsOf, inBox, pickFace } from './js/reshape.js';
import { edgesOf } from './js/rooms.js';
import { knowMaps, TREE_SHAPES } from './js/terrain.js';
import { readPoint, packPlace, placeWorld, soundPlace, cutRing, thin, insideRing, CREDIT } from './js/realmap.js';
import { openArchive, readTile, tileNumber, tileX, tileY, lonOf, latOf, newest } from './js/maptiles.js';

export async function more(ok) {
  let seed = 20261228;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, R = (a, b) => a + (b - a) * rnd(), pick = (list) => list[(rnd() * list.length) | 0];
  // the first number that is not a number, as a path into the object ('' if all are fine)
  const odd = (o, at = '') => { if (typeof o === 'number') return Number.isFinite(o) ? '' : at || 'value'; if (o && typeof o === 'object') for (const k in o) { const r = odd(o[k], `${at}.${k}`); if (r) return r; } return ''; };
  const rising = (keys) => keys.every((k, i) => i === 0 || k.t > keys[i - 1].t);
  const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
  const log = (text) => { try { return parseFlightLog(text); } catch (e) { return { refused: e.message }; } };
  const reach = (r) => Math.max(...r.samples.map((q) => Math.hypot(q.x, q.z)));
  const section = async (name, fn) => { try { await fn(); } catch (e) { ok(`${name}: the checks ran to the end`, false, String(e.stack || e).split('\n').slice(0, 2).join(' | ')); } };

  // ---- real places from a map
  await section('map', async () => {
    const at = (t) => { const r = readPoint(t); return r ? `${r.lat},${r.lon}` : 'no'; };
    ok('map: two numbers, and links from the usual map sites, give the point', at('40.4168, -3.7038') === '40.4168,-3.7038' && at('(40.4168 -3.7038)') === '40.4168,-3.7038' && at('https://www.google.com/maps/place/X/@34.1,-118.3,17z/data=!3m1!3d34.1184!4d-118.3004') === '34.1184,-118.3004' && at('https://www.google.com/maps/@34.1,-118.3,17z') === '34.1,-118.3' && at('https://www.openstreetmap.org/#map=17/47.5576/10.7498') === '47.5576,10.7498' && at('https://maps.apple.com/?ll=1.5,2.5&z=3') === '1.5,2.5');
    ok('map: degrees, minutes and seconds too', at('47°33\'27.4"N 10°44\'59.3"E').startsWith('47.5576') && at('33°51′S, 151°12.5′E') === '-33.85,151.20833333333334');
    ok('map: what is not a place is refused', ['', 'hello', '40.4', '91, 10', '10, 200', 'https://maps.app.goo.gl/abc', '1, 2, 3', null, 'NaN, 3'].every((t) => at(t) === 'no'));
    ok('map: tiles are numbered as the format says', tileNumber(0, 0, 0) === 0 && [[0, 0], [0, 1], [1, 1], [1, 0]].every(([x, y], i) => tileNumber(1, x, y) === i + 1) && tileNumber(12, 3423, 1763) === 19078479 && new Set(Array.from({ length: 256 }, (_, i) => tileNumber(4, i % 16, i >> 4))).size === 256);
    let worst = 0; for (let i = 0; i < 200; i++) { const la = R(-84, 84), lo = R(-180, 180); worst = Math.max(worst, Math.abs(latOf(tileY(la, 14), 14) - la), Math.abs(lonOf(tileX(lo, 14), 14) - lo)); }
    ok('map: a point goes to its tile and back', worst < 1e-9, String(worst));
    ok('map: the newest release is found, also past ten in a day', newest('<Prefix>tiles/</Prefix><Prefix>tiles/2026-11-18.0/</Prefix><Prefix>tiles/2026-12-16.2/</Prefix><Prefix>tiles/2026-12-16.10/</Prefix>') === 'tiles/2026-12-16.10/' && newest('<x/>') === null);
    // a small archive written by hand: one tile with one house, behind a second directory
    const int = (n) => { const o = []; do { o.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; }, part = (tag, b) => [...int(tag), ...int(b.length), ...b], str = (t) => [...new TextEncoder().encode(t)], zig = (n) => int(n < 0 ? -2 * n - 1 : 2 * n);
    const geo = [...int(9), ...zig(100), ...zig(200), ...int(26), ...zig(50), ...zig(0), ...zig(0), ...zig(40), ...zig(-50), ...zig(0), ...int(15)];
    const tile = new Uint8Array(part(26, [...part(10, str('building')), ...part(18, [...part(18, [0, 0]), ...int(24), 3, ...part(34, geo)]), ...part(26, str('height')), ...part(34, [...int(48), ...zig(12)]), ...int(40), ...int(4096)]));
    const read = readTile(tile, ['building']).building;
    ok('map: a tile’s shapes and what is said about them are read', read.extent === 4096 && read.shapes.length === 1 && read.shapes[0].type === 3 && read.shapes[0].props.height === 12 && read.shapes[0].rings[0].join() === '100,200,150,200,150,240,100,240', JSON.stringify(read));
    const id = tileNumber(14, 5000, 6000), dir = (e) => [...int(1), ...int(e.id), ...int(e.run), ...int(e.size), ...int(e.at + 1)], leaf = dir({ id, run: 1, size: tile.length, at: 0 }), root = dir({ id: 7, run: 0, size: leaf.length, at: 0 });
    const file = new Uint8Array(127 + root.length + leaf.length + tile.length), V = new DataView(file.buffer); file.set(str('PMTiles')); file[7] = 3; file[100] = 0; file[101] = 14;
    V.setUint32(8, 127, true); V.setUint32(16, root.length, true); V.setUint32(40, 127 + root.length, true); V.setUint32(56, 127 + root.length + leaf.length, true); file.set(root, 127); file.set(leaf, 127 + root.length); file.set(tile, 127 + root.length + leaf.length);
    const A = await openArchive('x', async (u, a, n) => file.slice(a, a + n));
    ok('map: a tile is found through the archive’s directories, and an empty one is empty', (await A.tile(14, 5000, 6000)).join() === tile.join() && (await A.tile(14, 5000, 6003)) === null && A.maxZoom === 14);
    let refused = 0; for (const f of [() => openArchive('x', async () => new Uint8Array(200)), async () => readTile(tile.slice(0, 30), ['building'])]) try { await f(); } catch { refused++; }
    ok('map: something else than a map, or half a tile, is refused', refused === 2);
    // shapes
    const sq = [-10, -10, 10, -10, 10, 10, -10, 10], big = cutRing([-900, -50, 900, -50, 900, 50, -900, 50], 504);
    ok('map: areas are cut at the edge, and needless points left out', big.length === 8 && Math.max(...big) === 504 && cutRing([600, 0, 700, 0, 700, 9], 504).length === 0 && thin([-10, -10, 0, -10.1, 10, -10, 10, 10, -10, 10], 0.5).length === 8 && insideRing(sq, 9, 9) && !insideRing(sq, 11, 0));
    // a made-up place: a slope, a house, a tower with no height, a wood, a pond, a road and a power line
    const hill = (x, z) => 250 + x * 0.1, box = (x, z, a, b = a) => [[x - a, z - b, x + a, z - b, x + a, z + b, x - a, z + b]];
    const d = packPlace({ name: 'Test', lat: 45, lon: 7, release: '2026-01-01' }, hill, hill,
      [{ layer: 'building', type: 3, p: { id: 'a', height: 10 }, rings: box(60, 0, 8) }, { layer: 'building', type: 3, p: { id: 'a', height: 10 }, rings: box(60, 0, 8) }, { layer: 'building', type: 3, p: { id: 'b', class: 'church' }, rings: box(0, 90, 10) }],
      [{ layer: 'land_cover', type: 3, p: { subtype: 'forest' }, rings: box(-200, 0, 80) }, { layer: 'water', type: 3, p: { subtype: 'lake' }, rings: box(-200, 0, 20) }, { layer: 'infrastructure', type: 2, p: { class: 'power_line' }, rings: [[100, -600, 100, 600]] }],
      [{ layer: 'segment', type: 2, p: { subtype: 'road', class: 'residential' }, rings: [[-600, 40, 600, 40]] }]);
    const kb = JSON.stringify(d).length / 1024, w = placeWorld('m', JSON.parse(JSON.stringify(d)), TREE_SHAPES);
    ok('map: a place packs small, and the same house on two tiles is one house', kb < 90 && d.count === 2 && d.guessed === 1 && d.wired && d.elevation === 250, `${kb} ${d.count} ${d.guessed}`);
    ok('map: the ground comes back, with 0 in the middle', Math.abs(w.ground(0, 0)) < 0.01 && Math.abs(w.ground(300, 100) - 30) < 0.1 && Math.abs(w.ground(-1500, 0) + 150) < 0.3 && Math.abs(w.ground(470, 0) - 47) < 0.3 && Number.isFinite(w.ground(1e6, -1e6)));
    ok('map: houses, wires and trees are in the way, the air above them is not', w.hit(60, 8, 0) === 'building' && w.hit(69, 8, 0) === 'building' && w.hit(60, 22, 0) === '' && w.hit(0, 5, 90) === 'guess' && w.hit(104, 30, 200) === 'wires' && w.hit(104, 80, 200) === '' && w.hit(20, 3, 20) === '');
    ok('map: trees fill the wood, not the pond, the road or the houses', w.trees.length > 50 && w.trees.every((t) => t.x < -119 && !(Math.abs(t.x + 200) < 20 && Math.abs(t.z) < 20) && Math.abs(t.z - 40) > 3) && w.wet(-200, 0) && !w.wet(0, 0), String(w.trees.length));
    // in a film
    const p = demoFilm(); p.maps = { m1: d, broken: { v: 1, lat: 1, lon: 1 }, alpine: d }; p.scenes[1].location = 'm1'; p.scenes[2].location = 'broken'; knowMaps(p);
    ok('map: a damaged map is left out and its scene goes back to the film’s place', Object.keys(p.maps).join() === 'm1' && placeOf(p, p.scenes[1].id) === 'm1' && placeOf(p, p.scenes[2].id) === p.settings.location && !soundPlace(null));
    const q = tidyFilm(upgrade(JSON.parse(JSON.stringify(p)))); knowMaps(q);
    ok('map: it is kept when the film is saved and opened', placeOf(q, q.scenes[1].id) === 'm1' && JSON.stringify(q.maps) === JSON.stringify(p.maps));
    setPlace(p, null, 'm1');
    ok('map: the place on Earth comes along for the drone file', atPlace(p, p.scenes[0].id).settings.home.lat === 45 && atPlace(p, p.scenes[0].id).settings.home.lon === 7);
    const P = emptyProject(); P.maps = { m1: d }; P.settings.location = 'm1'; knowMaps(P); setWorld(scenery('m1'));
    const fly = (y, x0, x1, z) => { const sh = { id: 'q', name: 'q', scene: null, keys: [{ t: 0, x: x0, y: 0, z, yaw: 0, pitch: 0, focal: 24 }, { t: 40, x: x1, y: 0, z, yaw: 0, pitch: 0, focal: 24 }] }; for (const k of sh.keys) k.y = w.ground(k.x, z) + y; const s = sampleShot(sh, []); return { sh, kinds: checkShot(s, P).map((i) => i.kind) }; };
    const low = fly(5, 30, 80, 0), tower = fly(6, -30, 30, 90), wire = fly(30, 70, 130, 200);
    ok('map: the flight check finds the house, the tower of unknown height and the power line', low.kinds.includes('building') && tower.kinds.includes('building') && wire.kinds.includes('wires') && !fly(25, 30, 80, 0).kinds.includes('building'), [low.kinds, tower.kinds, wire.kinds].join(' | '));
    setWorld(scenery('alpine'));
    ok('map: the makers of the map are credited', /OpenStreetMap contributors/.test(CREDIT) && /Overture/.test(CREDIT) && /ESA WorldCover/.test(CREDIT));
  });
  // ---- slanted and curved walls
  await section('walls', () => {
    // a room from its outline, seen from above, with the surface a little rough, as a mapped one is
    const made = (line, rough) => {
      const pos = [], tri = [], quad = (o, u, v, n, m, r) => { const s = pos.length / 3; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) pos.push(...o.map((q, k) => q + (u[k] * i) / n + (v[k] * j) / m + R(-r, r))); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = s + j * (n + 1) + i; tri.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); } };
      for (const q of stretches([...line, line[0], line[1]])) quad([q.x, 0, q.z], [q.ux * q.l, 0, q.uz * q.l], [0, 2.5, 0], Math.max(1, Math.round(q.l / 0.09)), 26, rough);
      const n = Math.max(...line); for (let x = 0; x < n; x += 0.1) for (let z = 0; z < n; z += 0.1) if (insideRing(line, x + 0.05, z + 0.05)) quad([x, 0, z + 0.1], [0.1, 0, 0], [0, 0, -0.1], 1, 1, 0);
      return simpleShapes({ pos, tri, col: Array.from({ length: tri.length }, () => 120) });
    };
    const bow = [0, 0]; for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + (i / 24) * Math.PI; bow.push(3 + 2 * Math.cos(a), 2 + 2 * Math.sin(a)); } bow.push(5, 4, 0, 4);
    const plain = made([0, 0, 5, 0, 5, 4, 0, 4], 0.015), slant = made([0, 0, 3.5, 0, 5, 1.5, 5, 4, 0, 4], 0.015), curve = made(bow, 0.015), S = slant.bends[0], C = curve.bends[0];
    ok('walls: a square room has none that are slanted', plain.bends.length === 0 && plain.walls.length === 4);
    ok('walls: a cut-off corner becomes one slanted wall that meets its neighbours', slant.bends.length === 1 && slant.walls.length === 4 && S.line.length === 4 && [3.5, 0, 5, 1.5].every((v, i) => Math.abs(S.line[i] - v) < 0.05) && slant.walls.some((w) => w.axis === 'z' && Math.abs(w.to - 3.5) < 0.05), JSON.stringify(slant.bends));
    ok('walls: a round corner becomes one curved wall', curve.bends.length === 1 && C.line.length > 12 && Math.abs(lengthOf(C.line) - 4.1) < 0.2 && C.line.every((v, i) => i % 2 || Math.abs(Math.hypot(v - 3, C.line[i + 1] - 2) - 2) < 0.06), JSON.stringify(curve.bends));
    ok('walls: the floor stops at them, and they do not turn into furniture', slant.blocks.length === 0 && curve.blocks.length === 0 && Math.abs(slant.floor.reduce((q, f) => q + f.w * f.d, 0) - 18.9) < 0.6 && slant.floor.every((f) => before(S.line, f.x, f.z, 0) === null || before(S.line, f.x, f.z, 0) > -0.1));
    ok('walls: they face the room', before(S.line, 2.5, 2.5, 2) > 0 && before(C.line, 3, 2, 1) > 0 && facesOf(slant).faces.filter((f) => f.kind === 'wall').every((f) => (2 - f.o[0] - (f.u[0] * f.w) / 2) * f.n[0] + (2 - f.o[2] - (f.u[2] * f.w) / 2) * f.n[2] > 0));
    // changing them by hand
    const M = named(slant), id = M.bends[0].id, was = [...M.bends[0].line], e = () => editsOf({ shapes: M }), at = (l, d) => { const [x, z] = halfway(l), q = stretches(l)[0]; return [x + q.nx * d, 1, z + q.nz * d]; };
    slideShape(M, id, 0.5, 0.5);
    ok('walls: a moved one is solid where it is now and free where it was, and remembers its picture', e().solid.some((b) => inBox(b, ...at(shapeIn(M, id).line, -0.05))) && e().open.some((b) => inBox(b, ...at(was, 0))) && shapeIn(M, id).src.line.join() === was.join() && facesOf(M).faces.find((f) => f.id === id).pic.o[0] === was[0]);
    stretch(M, id, 3); lookBack(M, id);
    ok('walls: longer, and looking the other way', Math.abs(lengthOf(shapeIn(M, id).line) - 3) < 0.01 && before(shapeIn(M, id).line, 1, 1, 9) < 0);
    const c = copyShape(M, id); remove(M, id);
    ok('walls: copied and deleted', shapeIn(M, c) && shapeIn(M, c).own && !shapeIn(M, id) && M.gone.some((g) => g.id === id && g.line));
    const w = M.walls[0], len = w.to - w.from, line0 = asLine(w); turnShape(M, w.id, 30);
    const b = shapeIn(M, w.id), n0 = stretches(line0)[0], n1 = stretches(b.line)[0];
    ok('walls: a straight wall can be turned', b.line && Math.abs(lengthOf(b.line) - len) < 0.01 && Math.abs(n0.nx * n1.nx + n0.nz * n1.nz - Math.cos(Math.PI / 6)) < 0.001 && n0.ux * n1.uz - n0.uz * n1.ux > 0 && b.src.axis === w.axis);
    change(M, M.walls[0].id, { doors: [{ at: 2, w: 0.9, h: 2 }] }); ok('walls: not one with a doorway', !turnShape(M, M.walls[0].id, 5) && !turnShape(M, 'nobody', 5));
    const old = named(slant); delete old.bends; ok('walls: shapes from an older film still work', facesOf(old).faces.length > 4 && shapeIn(old, 'nobody') === null && edgesOf(old).x1 > 4.9 && turnShape(old, old.walls[0].id, 5) && old.bends.length === 1);
    { const p = emptyProject(); p.things = [{ id: 'r', kind: 'model', x: 0, z: 0, size: 1, shapes: { ...named(curve), bends: [...named(curve).bends, { id: 's9', line: [0, null, 1], h: 2, color: [1, 1, 1] }, null] } }]; upgrade(p); ok('walls: a damaged one in a film is left out, a good one kept', p.things.length === 1 && p.things[0].shapes.bends.length === 1); }
    const f = pickFace(facesOf(named(curve)).faces, [3, 1.2, 2], [Math.SQRT1_2, 0, -Math.SQRT1_2]); ok('walls: a click finds the curved one', f && f.face.id === 's0' && Math.abs(f.t - 2) < 0.05);
  });

  // ---- flight logs that are not tables
  await section('logs', () => {
    // the same flight in many coats: 20 s due north at 5 m/s, climbing from 10 to 20 m
    const N = 21, la = (i) => (45 + (i * 5) / 111131.8).toFixed(8), up = (i) => 10 + i / 2, iso = (i) => `2026-12-28T10:00:${String(i).padStart(2, '0')}Z`, all = (f, by = '\n') => Array.from({ length: N }, (_, i) => f(i)).join(by);
    const fits = (r, from = 0, long = 20) => !r.refused && Math.abs(r.duration - long) < 0.2 && Math.abs(r.samples[r.samples.length - 1].z + 100) < 0.5 && Math.abs(r.samples[r.samples.length - 1].x) < 0.1 && Math.abs(r.samples[r.samples.length - 1].y - r.samples[0].y - 10) < 0.05 + from, why = (r) => r.refused || `${r.duration} ${JSON.stringify(r.samples[r.samples.length - 1])}`;
    const t = (name, text, from, long) => { const r = log(text); ok(`logs: ${name}`, fits(r, from, long), why(r)); return r; };
    t('GPX, a track with times', `<?xml version="1.0"?><gpx><trk><trkseg>${all((i) => `<trkpt lat="${la(i)}" lon="7"><ele>${300 + up(i)}</ele><time>${iso(i)}</time></trkpt>`)}</trkseg></trk></gpx>`, 0.6);
    const g = t('GPX, a route without times', `<gpx>${all((i) => `<rtept lon='7' lat='${la(i)}'><ele>${up(i)}</ele></rtept>`)}</gpx>`, 0.6, 20.1); ok('logs: it says when the times are its own', !g.refused && g.notes.some((n) => /assumed 5 m a second/.test(n)));
    t('KML, a track', `<kml xmlns:gx="x"><gx:Track><altitudeMode>relativeToGround</altitudeMode>${all((i) => `<when>${iso(i)}</when>`)}${all((i) => `<gx:coord>7 ${la(i)} ${up(i)}</gx:coord>`)}</gx:Track></kml>`);
    t('KML, a line', `<kml><Point><coordinates>7,45,0</coordinates></Point><LineString><altitudeMode>relativeToGround</altitudeMode><coordinates>\n${all((i) => `7,${la(i)},${up(i)}`, ' ')}\n</coordinates></LineString></kml>`, 0, 20.1);
    const srt = (f) => all((i) => `${i + 1}\n00:00:${String(i).padStart(2, '0')},000 --> 00:00:${String(i + 1).padStart(2, '0')},000\n${f(i)}\n`);
    const s = t('subtitles under the video', srt((i) => `<font size="28">[iso : 110] [shutter : 1/200] [focal_len : 280] [latitude: ${la(i)}] [longitude: 7.0] [rel_alt: ${up(i)} abs_alt: 300.1] [gb_yaw: 90.0 gb_pitch: -20.0]</font>`)); ok('logs: with camera and lens', !s.refused && s.samples[5].yaw === 90 && s.samples[5].pitch === -20 && s.samples[5].focal === 28, why(s));
    t('older subtitles', srt((i) => `F/2.8, SS 206, ISO 150, GPS (7.0, ${la(i)}, 19), D 5m, H ${up(i)}m, H.S 5.00m/s`));
    ok('logs: subtitles that are only words are refused', /subtitles/.test(log('1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:02,000 --> 00:00:03,000\nthere\n').refused));
    t('JSON, a list inside other things', JSON.stringify({ app: 'x', flight: { points: Array.from({ length: N }, (_, i) => ({ time: iso(i), position: { latitude: Number(la(i)), longitude: 7 }, height: up(i) })) } }));
    t('JSON, one object a line', all((i) => JSON.stringify({ time: i, lat: Number(la(i)), lng: 7, height: up(i) })));
    t('GeoJSON', JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { coordTimes: Array.from({ length: N }, (_, i) => iso(i)) }, geometry: { type: 'LineString', coordinates: Array.from({ length: N }, (_, i) => [7, Number(la(i)), up(i)]) } }] }), 0.6);
    t('lines that name their numbers', all((i) => `time:12:00:${String(i).padStart(2, '0')} lat:${la(i)} lon:7.0 height:${up(i)}m yaw:0`));
    t('a table after some lines about the drone', `Model: X\nFirmware, 1.2.3\n\ntime_s,OSD.latitude,OSD.longitude,OSD.height [m]\n${all((i) => `${i},${la(i)},7,${up(i)}`)}`);
    t('degrees as whole numbers', `time_s,lat,lon,height\n${all((i) => `${i},${Math.round(Number(la(i)) * 1e7)},70000000,${up(i)}`)}`);
    ok('logs: a log in code says so, and what to look for', /\.txt or \.csv/.test(log('LOG\0\0\x01\x02' + 'x'.repeat(100)).refused) && /\.txt or \.csv/.test(log('\uFFFD\uFFFDab'.repeat(40)).refused));
    ok('logs: numbers without names are refused, not guessed', /no names/.test(log(all((i) => `${i},${la(i)},7,${up(i)}`)).refused));
    ok('logs: what holds no flight is refused in words', ['<gpx></gpx>', '<kml><coordinates>1,2</coordinates></kml>', '{"a":1}', '[]', '[1,2,3]', '{broken', '', null].every((q) => { const r = log(q).refused; return r && r.length > 20 && !/undefined|is not|cannot read/i.test(r); }), JSON.stringify(['<gpx></gpx>', '{"a":1}', '[]', '{broken', null].map((q) => log(q).refused)));
  });

  // ---- a film in several places
  await section('places', () => {
    const film = () => { const p = emptyProject(); p.things = [newThing('person', 0, 0, 1)]; p.scenes = [newScene(1), newScene(2), newScene(3)]; p.shots = p.scenes.map((s, i) => ({ id: 's' + i, name: 'S' + i, scene: s.id, keys: [{ t: 0, x: 150, y: 40, z: 150, yaw: 0, pitch: 0, focal: 24 }, { t: 5, x: 170, y: 40, z: 150, yaw: 0, pitch: 0, focal: 24 }] })); return tidyFilm(p); };
    const p = film(), [a, b, c] = p.scenes.map((s) => s.id), room = { id: 'room', kind: 'model', name: 'Flat', x: 0, z: 0, size: 1, shape: { vox: {} } };
    ok('places: a film in one place is the very same film at every scene', atPlace(p, b) === p && !manyPlaces(p) && droneOf(p, b) === p.drone);
    pickDrone(p, 'indoor'); p.settings.location = 'plain'; p.things.push(room); p.settings.takeoff = { x: 3, z: 4 };
    const stayed = setPlace(p, b, 'desert');
    ok('places: one scene moves, the others stay', placeOf(p, a) === 'plain' && placeOf(p, b) === 'desert' && placeOf(p, c) === 'plain' && manyPlaces(p));
    ok('places: a mapped room stays behind, people come along', stayed.join() === 'Flat' && !inScene(room, b) && inScene(room, a) && inScene(p.things[0], b));
    ok('places: outdoors gets an outdoor drone, and the room keeps its small one', rigOf(p, b).drone.profile === 'cine' && rigOf(p, b).settings.ceiling > 50 && p.drone.profile === 'indoor' && p.settings.ceiling < 10, JSON.stringify(rigOf(p, b).settings.ceiling));
    ok('places: each has its own take-off spot', atPlace(p, a).settings.takeoff.x === 3 && atPlace(p, b).settings.takeoff === undefined && takeoffOf(atPlace(p, a)).chosen);
    rigOf(p, b).settings.ceiling = 77; droneOf(p, b).maxSpeed = 9;
    ok('places: a limit changed in one place is not changed in the other', atPlace(p, b).settings.ceiling === 77 && atPlace(p, b).drone.maxSpeed === 9 && atPlace(p, a).settings.ceiling < 10 && p.drone.maxSpeed !== 9);
    ok('places: a place knows only its own shots', atPlace(p, b).shots.map((s) => s.id).join() === 's1' && atPlace(p, c).shots.map((s) => s.id).join() === 's0,s2');
    const back = tidyFilm(upgrade(JSON.parse(JSON.stringify(p))));
    const tidy = (o) => (o && typeof o === 'object' ? (Array.isArray(o) ? o.map(tidy) : Object.fromEntries(Object.keys(o).sort().map((k) => [k, tidy(o[k])]))) : o), same = (x, y) => JSON.stringify(tidy(JSON.parse(JSON.stringify(x)))) === JSON.stringify(tidy(JSON.parse(JSON.stringify(y))));
    ok('places: saved and opened again, nothing is different', same(back, p));
    p.things = p.things.filter((t) => t !== room);
    setWorld(scenery('plain')); const flat = groundAt(150, 150), hill = withPlace(p, b, () => groundAt(150, 150));
    ok('places: the ground is that of the scene, and the old one is put back', flat === 0 && hill === scenery('desert').ground(150, 150) && hill !== 0 && worldNow() === scenery('plain'));
    p.settings.home = { lat: 10, lon: 20 }; rigOf(p, b).settings.home = { lat: 30, lon: 40 };
    const plan = JSON.parse(ADAPTERS[0].run(p).text), [mav] = [ADAPTERS.find((q) => q.id === 'mavlink')], lat = (s) => Number(mav.run(p, s).text.split('\n')[1].split('\t')[8]);
    ok('places: the flight plan says where each shot is, with its drone', plan.shots[1].place === 'Desert canyon' && plan.shots[1].limits.ceiling === 77 && plan.shots[0].limits.ceiling < 10 && plan.shots[1].home.lat > 29.9);
    ok('places: a drone file takes off at its own place on the map', Math.abs(lat(p.shots[0]) - 10) < 0.01 && Math.abs(lat(p.shots[1]) - 30) < 0.01 && canRun(mav, p, p.shots[1]), `${lat(p.shots[0])}, ${lat(p.shots[1])}`);
    const html = shotSheet(p, p.shots.map((s) => ({ shot: s, samples: sampleShot(s, p.things), height: 50, pics: [], problems: [] })));
    ok('places: the shot sheet names the place of every scene', html.includes('At Desert canyon.') && html.includes('At Plain ground.'));
    setPlace(p, a, 'desert'); setPlace(p, c, 'desert');
    ok('places: when every scene is in one place again, so is the film', !manyPlaces(p) && p.settings.location === 'desert' && !p.settings.spots && p.settings.ceiling === 77 && p.settings.home.lat === 30 && p.scenes.every((s) => !('location' in s)));
    const q = film(); q.settings.ceiling = 55; q.settings.takeoff = { x: 1, z: 2 }; setPlace(q, null, 'coast');
    ok('places: moving a whole film keeps its limits and take-off spot, as before', q.settings.location === 'coast' && q.settings.ceiling === 55 && q.settings.takeoff.x === 1 && !manyPlaces(q));
    const bad = film(); bad.scenes[1].location = 'desert'; bad.scenes[2].location = 7; bad.settings.spots = { desert: { ceiling: 'x', drone: { profile: 'nope', maxSpeed: null } } }; upgrade(bad);
    ok('places: a damaged place is mended', !odd(rigOf(bad, bad.scenes[1].id)) && rigOf(bad, bad.scenes[1].id).settings.ceiling === 120 && rigOf(bad, bad.scenes[1].id).drone.maxSpeed > 0 && placeOf(bad, bad.scenes[2].id) === 'alpine');
    for (let i = 0; i < 200; i++) { const f = i % 20 ? bad : film(); setPlace(f, rnd() < 0.2 ? null : pick(f.scenes).id, pick(Object.keys(LOCATIONS))); const s = JSON.stringify(f), again = upgrade(JSON.parse(s)); if (odd(f) || !same(again, f) || f.scenes.some((x) => !rigOf(f, x.id).drone.maxSpeed || (x.location && !f.settings.spots[x.location])) || Object.keys(f.settings.spots || {}).some((k) => !f.scenes.some((x) => x.location === k))) { ok('places: 200 random moves leave a sound film', false, s.slice(0, 300)); return; } }
    ok('places: 200 random moves leave a sound film', true);
    setWorld(null);
  });

  // ---- flight logs from the wild
  await section('flight logs', () => {
    const flat = 'time_s,east_m,north_m,up_m,heading_deg\n';
    const a = log(flat + rows(50, (i) => [i * 0.2, i, 0, 10, i % 5 ? 90 : ''].join(',')));
    ok('log: an empty heading box keeps the heading of the row before, it is not north', a.samples.every((q) => q.yaw === 90), a.refused || String(a.samples[3].yaw));
    const b = log('time_s,east_m,north_m,up_m\n' + rows(50, (i) => [i * 0.2, i, 0, i % 5 ? 10 : ''].join(',')));
    ok('log: an empty height box does not drop the drone to the ground', b.samples.every((q) => q.y === 10), b.refused || String(Math.min(...b.samples.map((q) => q.y))));
    const c = log('time_s,east_m,north_m,up_m\n' + rows(50, (i) => [i * 0.2, '', 0, 10].join(',')));
    ok('log: rows with no position are left out, not put at the start', !!c.refused);
    const d = log('time_s;east_m;north_m;up_m\n' + rows(50, (i) => [(i * 0.2).toFixed(1), (i * 1.5).toFixed(1), '0,0', '10,5'].map((v) => v.replace('.', ',')).join(';')));
    ok('log: 12,5 means 12.5 when the columns are split by ; (European files)', !d.refused && d.duration === 9.8 && Math.abs(reach(d) - 73.5) < 0.01 && d.samples[0].y === 10.5, d.refused || `${d.duration} s, ${reach(d)} m`);
    const e = log('time_s,east_m,north_m\n' + rows(50, (i) => [(i * 0.2).toFixed(1), (i * 1.5).toFixed(1), 0].join(',')));
    ok('log: 12.5 still means 12.5 when the columns are split by commas', !e.refused && Math.abs(reach(e) - 73.5) < 0.01);
    const f = log('timestamp,latitude,longitude,altitude\n' + rows(50, (i) => [1700000000000 + i * 100, 46 + i * 1e-5, 8, 500 + i].join(',')));
    ok('log: times in thousandths of a second are read as such, and the reader says so', !f.refused && f.duration === 4.9 && f.notes.some((n) => /thousandths/.test(n)), f.refused || `${f.duration} s`);
    const g = log('timestamp,latitude,longitude,altitude\n' + rows(50, (i) => [1700000000 + i, 46 + i * 1e-5, 8, 500 + i].join(',')));
    ok('log: times in whole seconds since 1970 stay seconds', !g.refused && g.duration === 49 && !g.notes.some((n) => /thousandths/.test(n)));
    ok('log: a height called "altitude" is measured from the first row', g.samples[0].y === 0.5 && Math.abs(g.samples[g.samples.length - 1].y - 49) < 0.01 && g.notes.some((n) => /first row/.test(n)));
    const h = log('datetime,latitude,longitude,height\n' + rows(50, (i) => [new Date(1700000000000 + i * 500).toISOString(), 46 + i * 1e-5, 8, 20].join(',')));
    ok('log: dates and times of day are understood', !h.refused && h.duration === 24.5, h.refused || String(h.duration));
    const h2 = log('time,east_m,north_m\n' + rows(50, (i) => [`00:01:${(i * 0.5 + 10).toFixed(1).padStart(4, '0')}`, i, 0].join(',')));
    ok('log: a clock like 00:01:12.5 is understood', !h2.refused && h2.duration === 24.5, h2.refused || String(h2.duration));
    const i1 = log('time_s,east_m,north_m,up_m,yaw\n' + rows(50, (i) => [i * 0.2, i, 0, 10, -170 + i * 8].join(',')));
    ok('log: headings of -180 to 180 become compass headings', !i1.refused && i1.samples[0].yaw === 190 && i1.samples.every((q) => q.yaw >= 0 && q.yaw < 360));
    const i2 = log('time_s,east_m,north_m\n' + rows(40, (i) => [((i * 7) % 40) * 0.2, Math.cos(i) * 9, Math.sin(i) * 9].join(',')));
    ok('log: no heading is ever written as 360', !i2.refused && i2.samples.every((q) => q.yaw >= 0 && q.yaw < 360), String(Math.max(...(i2.samples || []).map((q) => q.yaw))));
    const j = log('time_s,latitude,longitude\n' + rows(40, (i) => { const lon = 179.9999 + i * 1e-5; return [i * 0.2, 10, lon > 180 ? lon - 360 : lon].join(','); }));
    ok('log: a flight across the date line stays a few metres long', !j.refused && reach(j) < 50, j.refused || `${Math.round(reach(j))} m`);
    const k = log('time_s,latitude,longitude\n' + rows(40, (i) => [i * 0.2, 46 + (i === 20 ? 5 : i * 1e-5), 8].join(',')));
    ok('log: one row where the GPS lost its place is left out, and the reader says so', !k.refused && reach(k) < 50 && k.notes.some((n) => /far from all the others/.test(n)), k.refused || `${Math.round(reach(k))} m`);
    const k2 = log('time_s,latitude,longitude\n' + rows(40, (i) => [i * 0.2, i < 5 ? 0 : 46 + i * 1e-5, i < 5 ? 0 : 8].join(',')));
    ok('log: rows at 0°, 0° (no GPS fix yet) are left out', !k2.refused && reach(k2) < 50);
    const l = log('time_s,latitude,longitude\n' + rows(40, (i) => [i * 0.2, -33.9 + i * 1e-5, 151.2].join(',')));
    ok('log: south of the equator, flying north is still north', !l.refused && l.samples[l.samples.length - 1].z < -30 && Math.abs(l.samples[l.samples.length - 1].x) < 0.5);
    const m = log('\uFEFF"Time_S" , "Latitude" , "Longitude" , "Height_ft"\r\n' + Array.from({ length: 40 }, (_, i) => `"${i * 0.2}" , "${46 + i * 1e-5}" , "8" , "100"`).join('\r\n') + '\r\n\r\n');
    ok('log: quotes, spaces, capitals, Windows line ends and a byte-order mark are all fine; feet become metres', !m.refused && m.samples.length === 79 && m.samples[0].y === 30.48, m.refused || `${m.samples.length}, ${m.samples[0].y}`);
    const n = log('time_s\teast_m\tsouth_m\n' + rows(40, (i) => [i * 0.2, 0, i].join('\t')));
    ok('log: tabs between columns, and "south" for the way down the map', !n.refused && n.samples[n.samples.length - 1].z > 38 && n.samples[5].yaw === 180);
    const o = log('time_s,east_m,north_m\n' + rows(9000, (i) => [i * 0.1, i * 0.1, 0].join(',')));
    ok('log: a long flight is cut at ten minutes, and the reader says so', !o.refused && o.duration === 600 && o.samples.length === 6001 && o.notes.some((q) => /10 minutes/.test(q)));
    const p = log('time_s,east_m,north_m,up_m\n' + rows(40, (i) => [i * 0.2, 0, 0, 10].join(',')));
    ok('log: a drone that only hovers is still a flight', !p.refused && p.samples.length === 79 && reach(p) === 0, p.refused || '');
    const q = log('time_s,east_m,north_m\n' + rows(40, (i) => [Math.floor(i / 2) * 0.4, i, 0].join(',')));
    ok('log: two rows at the same moment do no harm', !q.refused && !odd(q.samples));
    for (const [name, text] of [['nothing', ''], ['one row', 'time_s,east_m,north_m\n0,0,0'], ['words', 'hello\nworld\nthis is not a log'], ['letters where numbers go', 'time_s,east_m,north_m\n' + rows(40, () => 'a,b,c')], ['half a second', 'time_s,east_m,north_m\n0,0,0\n0.2,1,0\n0.5,2,0']])
      ok(`log: ${name} is refused in plain words`, typeof log(text).refused === 'string' && /^(That|I couldn't)/.test(log(text).refused), String(log(text).refused));
    let bad = '';
    for (let t = 0; t < 150 && !bad; t++) {
      const head = ['time_s', 'latitude', 'longitude', 'height', 'heading', 'gimbal_pitch', 'focal'].filter((_, i) => i < 3 || rnd() < 0.6), cell = (hd, i) => (rnd() < 0.08 ? '' : hd === 'time_s' ? (i * R(0.05, 0.6)).toFixed(2) : hd === 'latitude' ? 46 + i * 1e-5 * R(0, 2) : hd === 'longitude' ? 8 + i * 1e-5 * R(0, 2) : hd === 'heading' ? R(-400, 400).toFixed(1) : R(-100, 200).toFixed(1));
      const r = log(head.join(',') + '\n' + rows(4 + ((rnd() * 60) | 0), (i) => head.map((hd) => cell(hd, i)).join(',')));
      if (!r.refused && (odd(r.samples) || r.samples.some((s) => s.yaw < 0 || s.yaw >= 360 || s.y < 0.5 || s.pitch < -90 || s.pitch > 30 || s.focal <= 5) || r.samples.some((s, i) => i && s.t <= r.samples[i - 1].t))) bad = `try ${t}: ${odd(r.samples) || 'out of range'}`;
    }
    ok('log: 150 made-up logs with boxes missing at random give clean flights or a plain refusal', !bad, bad);
  });

  // ---- angles and small sums
  await section('angles', () => {
    let worst = 0, wrong = 0;
    for (let i = 0; i < 2000; i++) { const a = R(-5000, 5000), b = R(-5000, 5000), d = angDiff(a, b); if (!(d >= -180 && d < 180)) wrong++; worst = Math.max(worst, Math.abs(norm360(b + d) - norm360(a))); }
    ok('angles: the short way round is always between -180° and 180°, however big the angles', wrong === 0 && (worst < 1e-6 || Math.abs(worst - 360) < 1e-6), `${wrong} wrong, ${worst}`);
    ok('angles: compass names for odd headings', compassName(-1) === 'north' && compassName(359) === 'north' && compassName(22.5) === 'north-east' && compassName(7290) === 'east');
    ok('lens: a longer lens always sees less, in every frame shape', [2.39, 16 / 9, 1, 9 / 16].every((asp) => [12, 16, 24, 35, 50, 85, 160].every((f, i, all) => i === 0 || (fovs(f, asp).h < fovs(all[i - 1], asp).h && fovs(f, asp).v < fovs(all[i - 1], asp).v))));
    ok('films: "when" that is not a time gives no text, not "Invalid Date"', ago(NaN) === '' && ago(undefined) === '' && ago(Date.now() - 5000) === 'just now' && ago(Date.now() + 60000) === 'just now');
    for (const n of [0, 1, 2, 3, 0x8000, 0x8001, 70000]) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 31 + n) & 255), c = base64ToBytes(bytesToBase64(b)); if (c.length !== n || c.some((v, i) => v !== b[i])) ok(`files inside a film: ${n} bytes come back the same`, false); }
    ok('files inside a film: bytes come back the same, for empty, small and large files', true);
  });

  // ---- every move, on every location, with made-up numbers
  await section('moves', () => {
    const tally = { moves: 0, fixes: 0 }; let bad = '';
    const say = (what) => { if (!bad) bad = what; };
    for (const loc of Object.keys(LOCATIONS)) {
      setWorld(scenery(loc)); setPicture(2.39);
      for (let n = 0; n < 6; n++) {
        const p = tidyFilm(Object.assign(emptyProject(), {})); p.settings.location = loc;
        const hero = newThing('person', R(-40, 40), R(-40, 40), 1);
        if (n % 2) Object.assign(hero, { walk: Array.from({ length: 1 + ((rnd() * 4) | 0) }, () => ({ x: R(-50, 50), z: R(-50, 50) })), pace: R(0.2, 14), repeat: pick(['once', 'loop', 'ping']) });
        p.things.push(hero, newThing('tree', R(-30, 30), R(-30, 30), 2), newThing('block', R(-30, 30), R(-30, 30), 3));
        for (const preset of PRESETS) {
          const P = {}; for (const q of preset.params) if (typeof q.min === 'number') P[q.key] = rnd() < 0.25 ? pick([q.min, q.max]) : R(q.min, q.max);
          const clock = R(0, 30), m = buildMove(p, { id: preset.id, P, target: hero.id }, clock), where = `${preset.id} in ${loc} ${JSON.stringify(P)}`;
          if (!m) { say(`no move: ${where}`); continue; }
          tally.moves++;
          const sh = { id: uid(), name: preset.id, scene: p.scenes[0].id, keys: m.keys, lookAt: m.lookAt, clock }, d0 = shotDuration(sh);
          if (odd(m.keys) || !rising(m.keys) || m.keys[0].t !== 0) say(`keyframes: ${where}`);
          const s = sampleShot(sh, p.things), w = wholeFlight(sh, p.things, p.drone.maxAccel, 0.1);
          if (odd(s) || odd(w.samples) || Math.abs(s[s.length - 1].t - d0) > 1e-6 || s.some((q) => q.yaw < 0 || q.yaw >= 360 || q.pitch < -90 || q.pitch > 45)) say(`samples: ${where}`);
          for (const t of [-5, 0, d0 + 3, NaN]) if (odd(poseAt(sh, t, p.things))) say(`pose at ${t}: ${where}`);
          p.shots = [sh];
          for (const q of checkShot(s, p)) { if (typeof q.message !== 'string' || !q.message || /NaN|undefined/.test(q.message) || !(q.to >= q.from)) say(`flight check wording (${q.kind}): ${where}`); if (!canFix(q.kind)) continue; const c = JSON.parse(JSON.stringify(p)); fixIssue(c, c.shots[0], q); tally.fixes++; if (odd(c.shots[0].keys) || !rising(c.shots[0].keys) || c.shots[0].keys.length < 2) say(`fix for "${q.kind}": ${where}`); }
          for (const a of ADAPTERS) { p.settings.home = n % 3 ? { lat: R(-80, 80), lon: R(-179, 179) } : { lat: null, lon: null }; if (!canRun(a, p)) continue; const o = a.run(p, sh); if (/NaN|undefined|Infinity/.test(o.text)) say(`${a.id} file: ${where}`); }
          for (const nd of [d0 * 2, d0 / 3, 1, 0.2]) { const c = JSON.parse(JSON.stringify(sh)); retime(c, nd); if (!rising(c.keys) || Math.abs(shotDuration(c) - nd) > 0.31) say(`new length ${nd}: ${where}`); }
          for (const T of [0.03, 0.5, d0 / 2, d0 - 0.5, d0 - 0.03]) { const [a, b] = splitAt(sh, T, poseAt(sh, T, p.things)); if (a.keys.length < 2 || b.keys.length < 2 || !rising(a.keys) || !rising(b.keys) || odd(a.keys) || odd(b.keys) || a.keys[0].t !== 0 || b.keys[0].t !== 0 || Math.abs(shotDuration(a) + shotDuration(b) - d0) > 0.11) say(`cut at ${T} of ${d0}: ${where}`); }
          for (const tol of [0.05, 0.4, 5]) { const k = simplify(s, tol, 40); if (k.length < 2 || k.length > 40 || !rising(k) || odd(k) || k[0].t !== 0 || Math.abs(k[k.length - 1].t - d0) > 0.011) say(`smoothing at ${tol}: ${where}`); }
        }
      }
    }
    ok(`moves: ${tally.moves} made-up moves on every location give sound keyframes, samples, files, cuts, new lengths and smoothed copies`, !bad && tally.moves > 150, bad);
    ok(`moves: ${tally.fixes} "Fix it" repairs leave a shot that still flies in order`, !bad && tally.fixes > 20, bad || String(tally.fixes));
    setWorld(scenery('alpine'));
    const two = { keys: [{ t: 0, x: 0, y: 5, z: 0, yaw: 0, pitch: 0, focal: 24 }, { t: 4, x: 8, y: 5, z: 0, yaw: 0, pitch: 0, focal: 24 }, { t: 60, x: 9, y: 5, z: 0, yaw: 0, pitch: 0, focal: 24 }], lookAt: null };
    retime(two, 0.02); ok('a shot squeezed to almost nothing keeps its keyframes at different moments', rising(two.keys), two.keys.map((k) => k.t).join());
    const same = JSON.stringify(two); retime(two, 0); retime(two, -3); retime(two, NaN); ok('a length of zero, less, or no number changes nothing', JSON.stringify(two) === same);
    ok('a thing that grows in no time at all is simply the new size', sizeAt({ size: 1, grow: { to: 2, time: 0, start: 3 } }, 3.01) === 2 && sizeAt({ size: 1, grow: { to: 2, time: 0, start: 3 } }, 2.9) === 1);
  });

  // ---- people and things on the move
  await section('routes', () => {
    setWorld(scenery('alpine')); let bad = '', tried = 0;
    for (let n = 0; n < 700 && !bad; n++) {
      const th = newThing(pick(['person', 'car', 'cat', 'bird']), R(-30, 30), R(-30, 30), 1), k = (rnd() * 6) | 0;
      th.walk = Array.from({ length: k }, () => (rnd() < 0.15 ? { x: th.x, z: th.z } : { x: R(-40, 40), z: R(-40, 40), ...(rnd() < 0.3 ? { wait: R(0, 4) } : {}), ...(rnd() < 0.3 ? { pace: R(0, 9) } : {}), ...(rnd() < 0.2 ? { y: R(0, 10) } : {}) }));
      if (k > 1 && rnd() < 0.2) th.walk[1] = { ...th.walk[0] };
      th.pace = rnd() < 0.1 ? 0 : R(0.1, 14); th.repeat = pick(['once', 'loop', 'ping', undefined]);
      if (rnd() < 0.5) th.smooth = true; if (rnd() < 0.3) th.delay = R(0, 5); if (rnd() < 0.2) th.face = R(0, 360); if (rnd() < 0.2) th.grow = { to: R(0.5, 2), time: rnd() < 0.3 ? 0 : R(1, 9), start: R(0, 3) };
      for (const t of [0, 0.01, 1, 3.3, 7, 20, 99.9, 1000, -3]) { const q = thingAt(th, t), a = aimAt(th, t); if (odd({ x: q.x, y: q.y, z: q.z, h: q.heading ?? 0, d: q.dist, s: q.speed, st: q.step, z2: sizeAt(th, t), a })) bad = `not a number at ${t} s: ${JSON.stringify(th).slice(0, 260)}`; if (q.heading != null && (q.heading < 0 || q.heading >= 360)) bad = `heading ${q.heading}`; }
      if (th.walk.length && !th.repeat) { tried++; const vmax = Math.max(th.pace || 1.4, ...th.walk.map((w) => w.pace || 0), 0.05); for (let t = 0; t < 30 && !bad; t += 0.05) { const a = thingAt(th, t), b = thingAt(th, t + 0.05), d = Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y); if (d > vmax * 0.15 + 0.02) bad = `a jump of ${d.toFixed(2)} m at ${t.toFixed(2)} s: ${JSON.stringify(th).slice(0, 260)}`; } }
    }
    ok(`routes: 700 made-up routes (waits, repeats, twice the same place, a pace of nothing) never give a place that is not a number, and nobody jumps`, !bad && tried > 100, bad);
    const still = newThing('person', 3, 4, 1); still.walk = [{ x: 3, z: 4 }];
    ok('routes: a route that goes nowhere leaves them standing', thingAt(still, 5).x === 3 && thingAt(still, 5).z === 4 && !odd(thingAt(still, 5).speed));
  });

  // ---- moving a whole shot, and even speed
  await section('whole shots', () => {
    let worst = 0;
    for (let n = 0; n < 100; n++) {
      const sh = { keys: Array.from({ length: 4 }, (_, i) => ({ t: i * 2, x: R(-20, 20), y: R(2, 30), z: R(-20, 20), yaw: R(0, 360), pitch: R(-80, 20), focal: 24 })), lookAt: null }, c = JSON.parse(JSON.stringify(sh)), d = { dx: R(-9, 9), dy: R(-2, 2), dz: R(-9, 9), turn: R(-180, 180) }, piv = middleOf(c);
      shiftShot(c, d, piv); shiftShot(c, { turn: -d.turn }, { x: piv.x + d.dx, z: piv.z + d.dz, y: piv.y }); shiftShot(c, { dx: -d.dx, dy: -d.dy, dz: -d.dz }, piv);
      worst = Math.max(worst, ...c.keys.map((k, i) => Math.hypot(k.x - sh.keys[i].x, k.y - sh.keys[i].y, k.z - sh.keys[i].z) + Math.abs(angDiff(k.yaw, sh.keys[i].yaw)) / 10));
    }
    ok('a whole shot moved and turned, then turned and moved back, is where it was', worst < 0.12, worst.toFixed(3));
    let bad = '';
    for (let n = 0; n < 200 && !bad; n++) {
      const sh = { flow: { in: R(0, 5), out: R(0, 5) }, lookAt: null, keys: [] }; let t = 0;
      for (let i = 0, k = 2 + ((rnd() * 5) | 0); i < k; i++) { sh.keys.push({ t: Math.round(t * 100) / 100, x: rnd() < 0.2 ? 0 : R(-30, 30), y: 5, z: rnd() < 0.2 ? 0 : R(-30, 30), yaw: R(0, 360), pitch: 0, focal: 24 }); t += R(0.3, 5); }
      evenOut(sh); const s = sampleShot(sh, []), e = s[s.length - 1], k = sh.keys[sh.keys.length - 1];
      if (odd(s)) bad = `not a number (${odd(s)})`; else if (Math.abs(e.t - shotDuration(sh)) > 0.11 || Math.hypot(e.x - k.x, e.z - k.z) > 0.3 || Math.hypot(s[0].x - sh.keys[0].x, s[0].z - sh.keys[0].z) > 0.3) bad = 'does not start and end on its keyframes';
    }
    ok('even speed: 200 made-up shots, some standing still, start and end on their keyframes', !bad, bad);
    const one = { keys: [{ t: 0, x: 1, y: 5, z: 2, yaw: 10, pitch: -5, focal: 24 }], lookAt: null, name: 'still' }, p = tidyFilm(emptyProject()); one.scene = p.scenes[0].id; p.shots = [one]; p.settings.home = { lat: 1, lon: 1 };
    let threw = '';
    try { const s = sampleShot(one, []); wholeFlight(one, [], 6, 0.1); checkShot(s, p); tripOf(p, one, s); checkView(s, p, one); simplify(s); retime(one, 5); middleOf(one); evenOut(one); if (odd(poseAt(one, 3, []))) threw = 'pose'; for (const a of ADAPTERS) if (/NaN|undefined/.test(a.run(p, one).text)) threw = a.id; } catch (e) { threw = String(e); }
    ok('a shot with a single keyframe (a drone that hangs still) samples, checks and exports', !threw, threw);
  });

  // ---- editing the film
  await section('film', () => {
    let bad = '';
    for (let n = 0; n < 120 && !bad; n++) {
      const p = tidyFilm(emptyProject()); for (let i = 2, k = 1 + ((rnd() * 4) | 0); i <= k; i++) p.scenes.push(newScene(i));
      for (let i = 0, k = (rnd() * 9) | 0; i < k; i++) p.shots.push({ id: `s${i}`, name: `S${i}`, scene: pick(p.scenes).id, keys: [{ t: 0, x: 0, y: 5, z: 0, yaw: 0, pitch: 0, focal: 24 }, { t: 1 + i, x: 5, y: 5, z: 0, yaw: 0, pitch: 0, focal: 24 }] });
      p.things.push({ ...newThing('person', 0, 0, 1), scenes: [p.scenes[0].id] }); tidyFilm(p);
      for (let k = 0; k < 30 && !bad; k++) {
        const before = p.shots.map((s) => s.id).sort().join(), dur = filmDuration(p), sc = pick(p.scenes), sh = p.shots.length ? pick(p.shots) : null, op = (rnd() * 5) | 0, shots = p.shots.length, scenes = p.scenes.length, inScene = p.shots.filter((s) => s.scene === sc.id).length;
        if (op === 0 && sh) nudgeShot(p, sh.id, pick([-1, 1])); else if (op === 1 && sh) moveShot(p, sh.id, sc.id, rnd() < 0.5 ? pick(p.shots).id : null); else if (op === 2) moveScene(p, sc.id, pick([-1, 1]));
        else if (op === 3) { copyScene(p, sc.id); if (p.shots.length !== shots + inScene || p.scenes.length !== scenes + 1) bad = 'a copied scene did not bring its shots'; }
        else if (op === 4) { const went = removeScene(p, sc.id); if (went ? p.shots.length !== shots - inScene || p.scenes.length !== scenes - 1 : scenes > 1) bad = 'removing a scene took the wrong shots'; }
        if (op < 3 && (before !== p.shots.map((s) => s.id).sort().join() || Math.abs(dur - filmDuration(p)) > 1e-9)) bad = `moving things (${op}) lost or changed a shot`;
        const order = p.scenes.map((s) => s.id), at = p.shots.map((s) => order.indexOf(s.scene));
        if (at.includes(-1) || at.some((v, i) => i && v < at[i - 1]) || !p.scenes.length || new Set(p.shots.map((s) => s.id)).size !== p.shots.length || new Set(order).size !== order.length) bad = `after ${op}: shots out of film order, or two with one name tag`;
        if (p.things.some((t) => t.scenes && (!t.scenes.length || t.scenes.some((id) => !order.includes(id))))) bad = 'someone is on set in a scene that does not exist';
        for (const s of p.shots) { const o = overlayAt(p, s, 0.2, s === p.shots[p.shots.length - 1]); intoOf(p, s); if (!Number.isFinite(hourAt(p, s, 0.5))) bad = 'the hour of a scene is not a number'; if (o && odd(o)) bad = 'a fade that is not a number'; }
        endingOf(p);
      }
    }
    ok('film: 3,600 made-up edits (move a shot, nudge it, move, copy and remove scenes) keep every shot, in film order', !bad, bad);
  });

  // ---- the example films, through everything that writes a file
  await section('files', () => {
    const films = [['the opening film', demoFilm()], ...EXAMPLES.map((e) => [e.name, e.make()])]; let bad = '', n = 0, sheets = 0;
    const sorted = (o) => (Array.isArray(o) ? o.map(sorted) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sorted(o[k])])) : o);
    for (const [name, p] of films) {
      tidyFilm(p);
      const was = JSON.stringify(sorted(p)), now = JSON.stringify(sorted(tidyFilm(upgrade(JSON.parse(JSON.stringify(p))))));
      if (was !== now) bad = `opening "${name}" changed it`;
      setWorld(scenery(p.settings.location)); setPicture(aspectOf(p)); p.settings.home = { lat: 46.5, lon: 8.1 };
      p.name = 'My "film", part 1\n<script>alert(1)</script> & co'; p.shots[0].name = 'Shot, "one"\nline 2 <img src=x onerror=alert(1)>'; p.things[0].name = 'Mi"ra, <b>the</b> hero'; p.scenes[0].name = '<i>dawn</i>';
      for (const a of ADAPTERS) for (const sh of a.scope === 'shot' ? p.shots.slice(0, 3) : [null]) {
        const o = a.run(p, sh); n++;
        if (/NaN|undefined|Infinity/.test(o.text)) bad = `${a.id}: a number that is not a number, in "${name}"`;
        if (/[\\/:*?"<>|\n\r]/.test(o.filename) || !/\.[a-z]+$/.test(o.filename) || o.filename.length > 120) bad = `${a.id}: a file name Windows would refuse: ${JSON.stringify(o.filename)}`;
        if (a.id === 'swoopera') { const plan = JSON.parse(o.text); if (plan.shots.length !== p.shots.length || plan.film !== p.name || plan.shots[0].name !== p.shots[0].name) bad = 'the flight plan lost a shot or a name'; if (plan.shots.some((q) => q.path && q.path.some((r, i) => i && r.t <= q.path[i - 1].t))) bad = 'flight plan times not in order'; }
        if (a.id === 'csv') { const L = o.text.trim().split('\n'), w = L[0].split(',').length; if (L.length < 3 || L.some((l) => l.split(',').length !== w)) bad = 'the spreadsheet has rows of different widths'; if (L.slice(1).some((l, i, all) => i && Number(l.split(',')[0]) <= Number(all[i - 1].split(',')[0]))) bad = 'the spreadsheet times are not in order'; }
        if (a.id === 'mavlink') { const L = o.text.trim().split('\n'); if (L[0] !== 'QGC WPL 110' || L.slice(1).some((l, i) => l.split('\t').length !== 12 || Number(l.split('\t')[0]) !== i)) bad = 'the ArduPilot mission has a broken row'; }
      }
      const items = p.shots.map((sh) => { const view = forScene(p, sh.scene), samples = sampleShot(sh, view.things), trip = tripOf(view, sh, samples); for (const note of checkView(samples, view, sh)) { const c = JSON.parse(JSON.stringify(p)); fixView(c, c.shots.find((s) => s.id === sh.id), note); if (odd(c.shots)) bad = 'a view repair wrote a number that is not a number'; } return { shot: sh, samples, height: trip.height, pics: [], problems: checkShot(samples, view).map((q) => q.message) }; });
      const html = shotSheet(p, items, 'today'); sheets++;
      if (/<script>alert|<img src=x|<b>the|<i>dawn/.test(html)) bad = 'the shot sheet shows a name as HTML: a name could run code';
      if (/NaN|undefined|Infinity/.test(html)) bad = `the shot sheet of "${name}" has a number that is not a number`;
      if (!p.shots.every((_, i) => html.includes(`<h3>${i + 1}. `))) bad = 'the shot sheet is missing a shot';
    }
    ok(`files: ${n} exported files from ${films.length} films, with quotes, commas, new lines and HTML in the names, are well-formed and safely named`, !bad && n >= 20, bad);
    ok(`files: ${sheets} shot sheets show names as text, never as HTML, and list every shot`, !bad, bad);
    ok('files: opening a good film changes nothing in it', !bad, bad);
    setWorld(scenery('alpine'));
  });

  // ---- films that someone, or something, has damaged
  await section('damaged films', () => {
    for (const junk of [null, undefined, 3, 'x', [], {}, { format: 'swoopera-project' }, { format: 'other', shots: [], things: [], drone: {}, settings: {} }, { format: emptyProject().format, shots: {}, things: [], drone: {}, settings: {} }])
      if (validProject(junk)) ok(`damaged: ${JSON.stringify(junk)} is not taken for a film`, false);
    ok('damaged: things that are not films are turned away', true);
    const early = { ...emptyProject(), format: 'skycrew-project' }; // the app's name until 2026-12-30
    ok('a film saved as Skycrew still opens, and is saved as Swoopera', validProject(early) && validProject(upgrade(early)) && early.format === emptyProject().format && early.format === 'swoopera-project');
    const good = (t) => ({ t, x: t, y: 5, z: 0, yaw: 90, pitch: -10, focal: 24 }), F = emptyProject().format;
    const p = tidyFilm(upgrade({ format: F, name: 7, drone: { profile: 'no-such-drone', maxSpeed: 'fast', maxClimb: -2, focalMax: null }, settings: { aspect: 'weird', time: 'noon', ceiling: -5, floor: null, safeDistance: NaN, home: null },
      things: [null, 5, { kind: 'unicorn', x: 0, z: 0 }, { kind: 'person', x: 'left', z: 0 }, { id: 'a', kind: 'person', x: 1, z: 2, size: -1, name: 9, walk: [{ x: 1, z: 1 }, null, { x: 'q', z: 0 }], pace: 0 }, { id: 'a', kind: 'tree', x: 3, z: 3, walk: 'yes' }],
      shots: [null, 'shot', { keys: 'none' }, { id: 's', name: 3, keys: [] }, { id: 's', lookAt: 'ghost', live: { id: 'orbit' }, keys: [good(4), { t: 'x' }, good(2), null, { ...good(2), x: 99 }, { t: 6, x: 6, y: 5, z: 0, yaw: null, pitch: 'up', focal: 0 }, { t: 7, x: NaN, y: 5, z: 0 }] }, { id: 't', lookAt: 'a', keys: [good(0), good(3)], live: { id: 'orbit', P: {}, target: 'a' } }] }));
    const [s1, s2] = p.shots, a = p.things[0];
    ok('damaged: things with no place or an unknown kind are left out; the rest keep their places', p.things.length === 2 && a.x === 1 && a.z === 2 && p.things[1].kind === 'tree');
    ok('damaged: two things with one name tag get different ones', a.id !== p.things[1].id && a.id === 'a');
    ok('damaged: a size, name, pace or route that makes no sense is put right', a.size === 1 && a.name === KINDS.person.label && a.pace === undefined && a.walk.length === 1 && p.things[1].walk === undefined);
    ok('damaged: shots with nothing to fly are left out', p.shots.length === 2, String(p.shots.length));
    ok('damaged: keyframes are put in order, start at 0, and two at one moment become one', s1.keys.map((k) => k.t).join() === '0,2,4' && s1.keys[0].x === 2 && rising(s1.keys), s1.keys.map((k) => `${k.t}:${k.x}`).join());
    ok('damaged: a keyframe without a heading, tilt or lens takes them from the one before', s1.keys[2].yaw === 90 && s1.keys[2].pitch === -10 && s1.keys[2].focal === 24 && !odd(s1.keys));
    ok('damaged: a camera kept on somebody who is not on the set is let go, and a mended shot is no longer a live move', s1.lookAt === null && s1.live === undefined && typeof s1.name === 'string' && s1.id !== s2.id);
    ok('damaged: a shot with nothing wrong is left exactly as it was', s2.keys.length === 2 && s2.lookAt === 'a' && s2.live && s2.live.target === 'a');
    ok('damaged: settings that are not numbers go back to the usual ones', p.settings.time === 17.5 && p.settings.ceiling === 120 && p.settings.floor === 1 && p.settings.safeDistance === 3 && p.settings.home.lat === null && p.name === 'Untitled film' && aspectOf(p) === 16 / 9);
    ok('damaged: a drone with numbers missing gets the usual drone’s', p.drone.maxSpeed === DRONES.cine.maxSpeed && p.drone.maxClimb === DRONES.cine.maxClimb && p.drone.focalMax === DRONES.cine.focalMax && !odd(p.drone));
    ok('damaged: every scene has an hour, and every shot a scene', p.scenes.length === 1 && p.scenes[0].time === 17.5 && p.shots.every((s) => s.scene === p.scenes[0].id));
    let threw = '';
    try { setWorld(scenery('alpine')); for (const sh of p.shots) { const s = sampleShot(sh, p.things); if (odd(s)) threw = 'samples'; checkShot(s, p); tripOf(p, sh, s); } for (const ad of ADAPTERS) if (canRun(ad, p)) ad.run(p, p.shots[0]); } catch (e) { threw = String(e); }
    ok('damaged: the mended film samples, checks and exports', !threw, threw);
    const far = upgrade({ format: F, drone: { profile: 'cine' }, settings: { home: { lat: 95, lon: 200 }, time: 30 }, things: [], shots: [] });
    ok('damaged: a place on the map that is not on Earth, or a 30th hour, is forgotten', far.settings.home.lat === null && far.settings.home.lon === null && far.settings.time === 17.5);
    let bad = '';
    const wreck = (o, depth = 0) => { if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) o[i] = rnd() < 0.04 ? pick([null, 'x', NaN, {}, -1]) : wreck(o[i], depth + 1); return o; } if (o && typeof o === 'object') { for (const k of Object.keys(o)) { if (depth === 0 && ['format', 'shots', 'things', 'drone', 'settings'].includes(k)) { wreck(o[k], 1); continue; } if (rnd() < 0.03) delete o[k]; else o[k] = rnd() < 0.04 ? pick([null, 'x', NaN, {}, [], -1, 1e9]) : wreck(o[k], depth + 1); } return o; } return o; };
    const films = [demoFilm(), ...EXAMPLES.map((e) => e.make())].map((f) => JSON.stringify(tidyFilm(f)));
    for (let n = 0; n < 60 && !bad; n++) {
      const q = wreck(JSON.parse(pick(films)));
      try {
        if (!validProject(q)) continue;
        const f = tidyFilm(upgrade(q)); setWorld(scenery(LOCATIONS[f.settings.location] ? f.settings.location : 'alpine'));
        for (const sh of f.shots) { if (!rising(sh.keys) || sh.keys[0].t !== 0 || odd(sh.keys.map((k) => [k.t, k.x, k.y, k.z, k.yaw, k.pitch, k.focal]))) { bad = `try ${n}: keyframes still broken`; break; } }
        if (odd(f.things.map((t) => [t.x, t.z, t.size])) || odd([f.settings.time, f.settings.ceiling, f.settings.floor, f.settings.safeDistance])) bad = `try ${n}: a number still broken`;
      } catch (e) { bad = `try ${n}: ${String(e.stack || e).split('\n').slice(0, 2).join(' | ')}`; }
    }
    ok('damaged: 60 films with boxes wrecked at random open with sound keyframes, things and settings', !bad, bad);
    setWorld(scenery('alpine'));
  });
  // ---------------------------------------------------------------- the tools for AI agents
  await section('agent tools', () => {
    const said = (f) => { try { f(); return ''; } catch (e) { return String(e.message); } }, plain = (m) => m && !/undefined|NaN|\[object|is not a (function|constructor)|is not iterable|Cannot read/.test(m);
    setWorld(scenery('alpine')); const ground = worldNow();
    let p = tidyFilm(emptyProject()); const go = (name, args) => { const r = runTool(p, name, args); p = r.project; return r; };
    const before = JSON.stringify(p), first = runTool(p, 'add_thing', { kind: 'person', name: 'Ana', x: 0, z: 0, route: [{ x: 20, z: 0 }], pace: 2 });
    ok('agent: a tool works on a copy and leaves the film it was given alone', JSON.stringify(p) === before && first.changed && first.project.things.length === p.things.length + 1); p = first.project;
    const add = go('add_shot', { move: { id: 'orbit', target: 'ana', numbers: { radius: 12, time: 20 } } });
    ok('agent: a ready-made move is added by name, live, and checked at once', p.shots.length === 1 && p.shots[0].live && Math.abs(shotDuration(p.shots[0]) - 20) < 0.01 && /flight check/i.test(add.say), add.say);
    go('add_shot', { name: 'By hand', keyframes: [{ t: 0, x: 0, y: 6, z: 25 }, { t: 8, x: 12, y: 9, z: 22 }], lookAt: 'Ana', into: { kind: 'dissolve' } });
    go('edit_shot', { shot: 'By hand', duration: 12, before: add.data.shot.id });
    ok('agent: a shot by hand is stretched and moved to the front', p.shots[0].name === 'By hand' && shotDuration(p.shots[0]) === 12 && p.shots[0].keys[1].x === 12);
    go('add_scene', { name: 'Desert', place: 'desert', time: 6 });
    ok('agent: a scene can be in another place with its own light', p.scenes.length === 2 && placeOf(p, p.scenes[1].id) === 'desert' && p.scenes[1].time === 6);
    ok('agent: the ground under the maths is put back after every tool', worldNow() === ground);
    const wrong = [['nothing_like_it', {}], ['add_shot', { foo: 1 }], ['add_shot', { keyframes: [{ t: 1, x: 0, y: 5, z: 20 }] }], ['add_shot', { move: { id: 'orbit', target: 'Nobody' } }], ['edit_thing', { thing: 'Ana', color: 'red' }], ['add_thing', { kind: 'dragon', x: 0, z: 0 }], ['add_thing', { kind: 'person', x: NaN, z: 0 }], ['add_thing', { kind: 'person', x: '3', z: 0 }], ['get_shot', {}], ['get_shot', null], ['export_plan', { format: 'mavlink', shot: 'By hand' }]];
    const silent = wrong.filter(([n, a]) => { const was = JSON.stringify(p), m = said(() => runTool(p, n, a)); return !plain(m) || JSON.stringify(p) !== was; });
    ok('agent: wrong input is refused in a plain sentence and changes nothing', !silent.length, silent.map((q) => `${JSON.stringify(q)} → ${said(() => runTool(p, ...q))}`).join(' | '));
    go('edit_home', { lat: 36.4, lon: 25.4 }); const f = runTool(p, 'export_plan', { format: 'mavlink', shot: 'By hand' });
    ok('agent: a drone file comes with the warning that nothing has been flown', !f.changed && f.file.text.length > 200 && /real drone/.test(f.say));
    for (const e of EXAMPLES) { const r = runTool(p, 'new_film', { example: e.id }), c = runTool(r.project, 'check_film', {}); ok(`agent: the example “${e.id}” opens and passes the check`, !c.changed && /pass/i.test(c.say), c.say); }
    // made-up input that fits or nearly fits each tool's schema: it works, or it says why not, and the film stays sound
    const spare = ['Ana', 'By hand', 'Desert', 'Scene 1', '', 'x', '🐝'];
    const make = (s, d = 0) => {
      if (rnd() < 0.03) return pick([null, 'x', -1, NaN, {}, [], true]);
      const type = Array.isArray(s.type) ? pick(s.type) : s.type;
      if (type === 'null') return null; if (s.enum) return pick(s.enum); if (type === 'boolean') return rnd() < 0.5;
      if (type === 'number') { const lo = s.minimum ?? 0, hi = Math.min(s.maximum ?? 50, 60); return pick([lo, hi, lo + rnd() * (Math.max(hi, lo) - lo)]); }
      if (type === 'string') return s.pattern ? '#a0b1c2' : pick(spare);
      if (type === 'array') return Array.from({ length: Math.floor(rnd() * 4) }, () => make(s.items, d + 1));
      const o = {}; for (const [k, q] of Object.entries(s.properties || {})) if ((s.required || []).includes(k) || rnd() < 0.35) o[k] = make(q, d + 1); return o;
    };
    let bad = '', done = 0; const odd = (o) => { let n = false; JSON.stringify(o, (k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) n = true; return v; }); return n; };
    for (let n = 0; n < 260 && !bad; n++) {
      const t = pick(TOOLS), a = make(t.inputSchema);
      try { const r = runTool(p, t.name, a); done++; if (r.project.shots.length < 7 && r.project.things.length < 9) p = r.project; if (!r.say || /undefined|NaN/.test(r.say) || odd(r.project.shots) || odd(r.project.things)) bad = `${t.name} ${JSON.stringify(a)} → ${r.say}`; if (t.annotations.readOnlyHint && r.changed) bad = `${t.name} says it only reads`; } catch (e) { if (!plain(String(e.message))) bad = `${t.name} ${JSON.stringify(a)} → ${String(e.stack).slice(0, 300)}`; }
    }
    ok('agent: 260 made-up calls either work or say plainly why not', !bad && done > 60, bad || `${done} worked`);
    ok('agent: every tool has a title, a description and a closed schema', TOOLS.every((t) => t.title && t.description.length > 10 && t.inputSchema.type === 'object' && t.inputSchema.additionalProperties === false) && new Set(TOOLS.map((t) => t.name)).size === TOOLS.length);
    ok('agent: a real place needs a scene that exists', plain(said(() => useMap(p, 'No such scene', {}))));
    setWorld(scenery('alpine'));
  });
}
