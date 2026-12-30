// Swoopera: the four tools for places mapped from a video: a tape measure, joining two rooms at a doorway, changing the simple shapes,
// and wiping the pictures clean. Only the screen part is here; the sums are in rooms.js and reshape.js, which are pure.

import { isPlace } from './outline.js';
import { facesOf } from './simple.js';
import { groundAt } from './path.js';
import { droneOf } from './model.js';
import { toRoom, toSet, joinAt, around } from './rooms.js';
import { lengthOf, halfway } from './bends.js';
import { kindOf, turnShape, stretch, lookBack, named, shapeIn, change, slideShape, remove, addBlock, addWall, addDoor, dropDoor, copyShape, wipe, pickFace } from './reshape.js';

const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2), hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export function createTools({ pass, S, stage, thing, commit, redraw, inspect, toast, esc, director, carry, settle }) {
  let tool = null; // { kind, room, … }
  const bar = document.querySelector('#tool-bar'), say = document.querySelector('#tool-say'), more = document.querySelector('#tool-more');
  const room = () => (tool ? thing(tool.room) : null), base = (r) => groundAt(r.x, r.z);
  const inside = (r, { o, d }) => { const a = toRoom(r, o[0], o[2]), b = toRoom(r, o[0] + d[0], o[2] + d[2]), k = r.size || 1; return { o: [a[0], (o[1] - base(r)) / k, a[1]], d: [b[0] - a[0], d[1] / k, b[1] - a[1]] }; };
  const outside = (r, p) => { const [x, z] = toSet(r, p[0], p[2]); return [x, base(r) + p[1] * (r.size || 1), z]; };
  const mine = (r) => { if (!r.shapes) { const s = stage.shapesOf(r); if (!s) return null; r.shapes = JSON.parse(JSON.stringify(named(s))); } return r.shapes; }; // the first change makes the shapes this room's own

  function start(kind) {
    const r = thing(S.selThing); if (kind !== 'tape' && (!r || !isPlace(r))) return;
    if (tool && tool.kind === kind) return stop();
    if (kind !== 'tape' && !stage.hasModel(r.model)) return toast('The 3D file of this place is not on this computer. Choose it again first.');
    if (kind === 'join' && !S.project.things.some((t) => t !== r && isPlace(t))) return toast('There is only one room on the set. Add another with "Place from a video…" first.');
    if (kind === 'pass' && !S.project.things.some((t) => isPlace(t) && ((stage.shapesOf(t) || {}).walls || []).some((w) => (w.doors || []).length))) return toast('No doorway here yet. Join this room to another, or cut a doorway with "Change shapes".');
    director(); tool = { kind, room: r ? r.id : null, pts: [], id: null, r: 0.25, off: [0, 0] };
    if ((kind === 'shape' && r.look !== 'simple' && r.look !== 'dressed') || (kind === 'wipe' && r.look !== 'dressed')) { r.look = 'dressed'; commit(); }
    document.querySelector('#toast').classList.remove('show'); show(); inspect(); redraw();
  }
  function stop() { if (!tool) return; tool = null; show(); inspect(); redraw(); }
  // called whenever the selection may have changed: a tool belongs to the room it was started on
  function check() { if (tool && ((tool.room && !thing(tool.room)) || (tool.kind !== 'tape' && S.selThing !== tool.room) || S.mode === 'fly' || S.playAll || S.board)) { tool = null; show(); } else if (tool) { const r = room(); if (tool.kind === 'shape' && tool.id && !(shapeIn(stage.shapesOf(r) || { walls: [], blocks: [] }, tool.id))) tool.id = null; marks(); } }

  function show() {
    document.body.dataset.tool = tool ? tool.kind : ''; bar.hidden = !tool; more.innerHTML = ''; if (!tool) return stage.setMarks(null);
    if (tool.kind === 'tape') {
      const n = tool.pts.length, d = n === 2 ? length() : 0; say.textContent = n === 0 ? 'Click the first end' : n === 1 ? 'Now click the other end' : `${f2(d)} m`;
      if (n === 2) { const a = tool.pts[0].thing, t = a && a === tool.pts[1].thing && thing(a); more.innerHTML = t && isPlace(t) ? `<label>Really <input type="number" id="tape-real" min="0.05" max="1000" step="0.01" placeholder="${f2(d)}"> m</label><button data-tool-do="resize" title="Makes the whole room bigger or smaller, so this distance comes out right">Correct the size of ${esc(t.name)}</button>` : ''; }
    } else if (tool.kind === 'join') say.textContent = tool.spot ? 'Now click the same doorway on a wall of the other room' : `Click a wall of ${room().name}, where the doorway is`;
    else if (tool.kind === 'pass') say.textContent = 'Click the doorway to fly through. The drone starts on your side of it';
    else if (tool.kind === 'shape') say.textContent = tool.id ? 'Drag the arrows, or use the numbers on the right' : 'Click a wall or a box to change it';
    else { say.textContent = 'Brush over a smear to wipe it away'; more.innerHTML = `<label>Brush <input type="range" id="wipe-size" min="0.08" max="0.8" step="0.02" value="${tool.r}"></label>`; }
    marks();
  }
  const length = () => Math.hypot(...tool.pts[0].p.map((v, i) => v - tool.pts[1].p[i]));
  function marks() {
    if (!tool) return stage.setMarks(null);
    if (tool.kind === 'tape') return stage.setMarks({ dots: tool.pts.flatMap((q) => q.p), lines: tool.pts.length === 2 ? tool.pts.flatMap((q) => q.p) : [] });
    if (tool.kind === 'join') return stage.setMarks({ dots: tool.spot ? outside(room(), [tool.spot.p[0], 1, tool.spot.p[1]]) : [] });
    if (tool.kind === 'wipe') return stage.setMarks({ lines: tool.ring || [] });
    const r = room(), S0 = r && stage.shapesOf(r), s = S0 && tool.id && shapeIn(S0, tool.id); if (!s) return stage.setMarks(null);
    const { edges } = facesOf({ floor: [], walls: s.axis ? [s] : [], blocks: kindOf(s) === 'block' ? [s] : [], bends: s.line ? [s] : [] }), lines = []; for (let i = 0; i < edges.length; i += 3) { const p = outside(r, edges.slice(i, i + 3)); lines.push(p[0] + tool.off[0], p[1] + 0.01, p[2] + tool.off[1]); }
    const m = s.line && halfway(s.line), c = m ? [m[0], s.h / 2, m[1]] : s.axis ? (s.axis === 'x' ? [s.at, s.h / 2, (s.from + s.to) / 2] : [(s.from + s.to) / 2, s.h / 2, s.at]) : [s.x, s.h, s.z]; stage.setMarks({ lines, grip: outside(r, c) });
  }

  // A click (not a drag) in the picture. True if a tool used it.
  function ray(q) {
    if (!tool) return false;
    if (tool.kind === 'tape') { const h = q.hit(); if (!h) { toast('There is nothing there to measure from.'); return true; } if (tool.pts.length === 2) tool.pts = []; tool.pts.push(h); show(); const el = document.querySelector('#tape-real'); if (el) el.focus(); return true; }
    if (tool.kind === 'wipe') return true;
    if (tool.kind === 'shape') { const r = room(), k = pickFace(facesOf(stage.shapesOf(r)).faces, ...Object.values(inside(r, q)), (f) => f.kind !== 'floor'); tool.id = k ? k.face.id : null; show(); inspect(); redraw(); const top = document.querySelector('#shape-head'); if (tool.id && top) top.scrollIntoView({ block: 'start' }); return true; }
    if (tool.kind === 'pass') { // the nearest doorway along the line of sight, whichever room it belongs to
      let hit = null; for (const t of S.project.things) { const sh = isPlace(t) && stage.shapesOf(t); if (!sh) continue; const L = inside(t, q); for (const w of sh.walls) for (const o of w.doors || []) { const i = w.axis === 'x' ? 0 : 2, j = 2 - i, k = (w.at - L.o[i]) / L.d[i]; if (!(k > 0)) continue; const a = L.o[j] + L.d[j] * k, h = L.o[1] + L.d[1] * k; if (Math.abs(a - o.at) < o.w / 2 + 0.15 && h > -0.1 && h < o.h + 0.15 && (!hit || k < hit.k)) hit = { k, t, w, o }; } }
      if (!hit) { toast('Click in the opening of a doorway.'); return true; } tool = null; show(); pass(hit.t, hit.w, hit.o, q.o); return true;
    }
    // joining: walls only, whatever stands in front of them, doorways counted as wall
    const r = room(); let best = null; for (const t of S.project.things) { if (!isPlace(t) || (!tool.spot && t !== r) || (tool.spot && t === r)) continue; const sh = stage.shapesOf(t); if (!sh) continue; const k = pickFace(facesOf({ floor: [], blocks: [], walls: sh.walls.map((w) => ({ ...w, doors: null })), bends: sh.bends }).faces, ...Object.values(inside(t, q))); if (k && (!best || k.t < best.k.t)) best = { t, k }; }
    if (!best) { toast(tool.spot ? 'Click on a wall of the other room, from the inside.' : `Click on a wall of ${r.name}, from the inside.`); return true; }
    const w = shapeIn(stage.shapesOf(best.t), best.k.face.id); if (!w.axis) { toast('Rooms can only be joined at a wall that is neither slanted nor curved. Choose another one, or drag the room into place by hand.'); return true; }
    const i = w.axis === 'x' ? 2 : 0, near = (w.doors || []).find((o) => Math.abs(o.at - best.k.p[i]) < 0.8), at = near ? near.at : Math.min(w.to - 0.5, Math.max(w.from + 0.5, best.k.p[i])), spot = { wall: w.id, at, room: best.t.id, p: w.axis === 'x' ? [w.at, at] : [at, w.at], n: w.axis === 'x' ? [w.face, 0] : [0, w.face] };
    if (!tool.spot) { tool.spot = spot; show(); return true; }
    // the same doorway, found in both videos: if its width differs a lot, one of the rooms has the wrong size
    const other = best.t, seenAs = [[r, tool.spot], [other, spot]].map(([t, s]) => { const d = (shapeIn(stage.shapesOf(t), s.wall).doors || []).find((o) => Math.abs(o.at - s.at) < 0.8 && o.seen); return d ? d.w * (t.size || 1) : 0; }), odd = seenAs[0] && seenAs[1] && Math.max(...seenAs) / Math.min(...seenAs) > 1.2; carry(r); Object.assign(r, joinAt(r, tool.spot, other, spot)); settle();
    const cut = [[r, tool.spot], [other, spot]].map(([t, s]) => { const had = shapeIn(stage.shapesOf(t), s.wall); const i = (had.doors || []).findIndex((o) => Math.abs(o.at - s.at) < 0.8); if (i < 0) return addDoor(mine(t), s.wall, s.at); if (had.doors[i].seen) { const M = mine(t), w = shapeIn(M, s.wall); change(M, s.wall, { doors: w.doors.map((q, j) => (j === i ? { ...q, seen: undefined } : q)) }); } return true; }); for (const t of [r, other]) if (t.look !== 'simple' && t.look !== 'dressed') t.look = 'dressed';
    tool = null; commit(); show(); toast(`${r.name} now meets ${other.name} there${cut.every(Boolean) ? ', with a doorway through both walls' : '. One of the walls is too short for a doorway'}. Undo takes it back.${odd ? ` But this doorway is ${Math.round(seenAs[0] * 100)} cm wide in ${r.name} and ${Math.round(seenAs[1] * 100)} cm in ${other.name}, so one of the rooms has the wrong size: check both with 📏 Measure.` : ''}`); return true;
  }
  // The brush. True while it is being used, so the view does not turn.
  let brushing = false;
  function brush(type, q) {
    if (!tool || tool.kind !== 'wipe') return false; if (type === 'up') { const was = brushing; brushing = false; if (was) commit(); return was; }
    const r = room(), S0 = stage.shapesOf(r), k = S0 && pickFace(facesOf(S0).faces, ...Object.values(inside(r, q)));
    if (!k) { tool.ring = null; marks(); return brushing; }
    const ring = [], at = (a) => outside(r, k.p.map((v, i) => v + (k.face.u[i] * Math.cos(a) + k.face.v[i] * Math.sin(a)) * (tool.r / (r.size || 1)) + k.face.n[i] * 0.01)); for (let i = 0; i < 28; i++) ring.push(...at((i * Math.PI) / 14), ...at(((i + 1) * Math.PI) / 14)); tool.ring = ring; marks();
    if (type === 'down') brushing = true; if (!brushing) return false; if (k.face.flat) { if (type === 'down') toast('This one is painted plain, so there is nothing to wipe.'); return true; }
    const p = k.face.pic || k.face, spot = p.o.map((v, i) => v + p.u[i] * p.w * k.a + p.v[i] * p.h * k.b), rad = tool.r / (r.size || 1), last = tool.last;
    if (type === 'down' || !last || last.id !== k.face.id || last.side !== k.face.side || Math.hypot(...spot.map((v, i) => v - last.p[i])) > rad * 0.6) { wipe(mine(r), k.face.id, k.face.side, spot, rad); tool.last = { id: k.face.id, side: k.face.side, p: spot }; if (performance.now() - (tool.drawn || 0) > 180) { redraw(); tool.drawn = performance.now(); } }
    return true;
  }
  function drag(dx, dz) { if (tool) { tool.off = [dx, dz]; marks(); } }
  function drop() { // the arrows were let go; true if it was one of ours
    if (!tool || tool.kind !== 'shape' || !tool.id) return false; const r = room(), [dx, dz] = tool.off; tool.off = [0, 0]; if (Math.hypot(dx, dz) > 0.005) { const [x, z] = toRoom(r, r.x + dx, r.z + dz); slideShape(mine(r), tool.id, x, z); } commit(); return true;
  }

  // ---- the panel on the right
  function panel(th) {
    const on = (k) => (tool && tool.kind === k ? 'on' : ''), n = (k, label, v, min, max, unit = 'm') => `<label class="row"><span>${label}</span><input type="number" data-shape="${k}" value="${Math.round(v * 100) / 100}" min="${min}" max="${max}" step="0.05"><em>${unit}</em></label>`;
    let h = `<div class="pair"><button data-tool="tape" class="${on('tape')}" title="Click two points to see how far apart they are, and correct the size of the room">📏 Measure</button><button data-tool="join" class="${on('join')}" title="Put this room against another one, doorway to doorway">🚪 Join to a room</button></div>
      <div class="pair"><button data-tool="shape" class="${on('shape')}" title="Move, resize, paint, add, or delete walls and boxes, and cut doorways">✎ Change shapes</button><button data-tool="wipe" class="${on('wipe')}" title="Brush away smears and people who were in the video">🖌 Clean pictures</button></div><button data-tool="pass" class="${on('pass')}" title="Makes a new shot that flies straight through a doorway you click">🎬 Fly through a doorway</button>`;
    if (droneOf(S.project, S.sceneId).profile !== 'indoor') h += '<button data-tool-do="indoors" title="A small slow drone, 1 m from people, a low ceiling. All of it can be changed in the Drone panel">Set the drone up for indoors</button>';
    if (!tool || tool.kind !== 'shape') return h;
    const S0 = stage.shapesOf(th), s = S0 && tool.id && shapeIn(S0, tool.id);
    h += `<h2 class="sub2" id="shape-head">${s ? { wall: 'This wall', block: 'This box', bend: s.line && s.line.length > 4 ? 'This curved wall' : 'This slanted wall' }[kindOf(s)] : 'Shapes'}</h2>`;
    if (s) {
      h += `<label class="row"><span>Color</span><input type="color" data-shape="paint" value="${hex(s.paint || s.color)}"></label>${s.paint && (!s.own || s.like) ? '<button data-tool-do="unpaint">Use the pictures again</button>' : ''}`;
      if (s.axis) h += n('len', 'Length', s.to - s.from, 0.1, 100) + n('h', 'Height', s.h, 0.1, 20) + `<button data-tool-do="turnwall" title="Which side of the wall can be seen">Face the other way</button><button data-tool-do="door">＋ Cut a doorway</button>` + (s.doors || []).map((q, i) => `<div class="doorbox">${n(`door.${i}.at`, `Doorway ${i + 1}, along`, q.at - s.from, 0, 100)}${n(`door.${i}.w`, 'Width', q.w, 0.4, 10)}${n(`door.${i}.h`, 'Height', q.h, 0.5, 10)}<button data-tool-do="undoor" data-i="${i}">✕ Fill it in</button></div>`).join('');
      else if (s.line) h += n('len', 'Length', lengthOf(s.line), 0.1, 100) + n('h', 'Height', s.h, 0.1, 20) + '<button data-tool-do="turnwall" title="Which side of the wall can be seen">Face the other way</button>';
      else h += n('w', 'Width', s.w, 0.05, 50) + n('d', 'Depth', s.d, 0.05, 50) + n('h', 'Height', s.h, 0.05, 20);
      if (kindOf(s) !== 'block') h += (s.doors || []).length ? '<p class="hint">A wall with a doorway cannot be slanted.</p>' : '<div class="pair"><button data-tool-do="spin" data-by="-5" title="Five degrees counterclockwise, seen from above">↺ Turn 5°</button><button data-tool-do="spin" data-by="5" title="Five degrees clockwise, seen from above">↻ Turn 5°</button></div>';
      h += '<div class="pair"><button data-tool-do="copy" title="Ctrl+D">⧉ Duplicate</button><button data-tool-do="remove" title="Delete">✕ Delete it</button></div>';
    } else h += '<p class="hint">Click a wall or a box in the picture.</p>';
    h += `<div class="pair"><button data-tool-do="addblock">＋ A box</button><button data-tool-do="addwall">＋ A wall</button></div>${th.shapes ? '<button data-tool-do="reset" title="Back to the shapes Swoopera found, with their pictures">↺ Start again from the video</button>' : ''}
      <p class="hint">The flight check believes you: what you delete or cut open counts as free, and what you add or move counts as solid. So only change what is true of the real room.</p>`;
    return h;
  }
  function act(b) {
    if (b.dataset.tool) return start(b.dataset.tool); const what = b.dataset.toolDo;
    if (what === 'resize') { const t = thing(tool.pts[0].thing), v = Number(document.querySelector('#tape-real').value), k = v / length(); if (!(v > 0) || !(k > 0.02 && k < 50)) return toast('Type the real distance first, in meters.'); carry(t); around(t, S.project.things.filter((q) => q !== t && isPlace(q)), () => { t.size = Math.round((t.size || 1) * k * 1000) / 1000; }); settle(); tool.pts = []; commit(); show(); return toast(`${t.name} is now ${k > 1 ? 'bigger' : 'smaller'}, so that distance is ${f2(v)} m.`); }
    if (what === 'indoors') return 'indoors';
    const r = room(), M = r && mine(r), s = M && tool.id && shapeIn(M, tool.id); if (!M) return;
    const spot = () => { const v = stage.viewpoint().t, e = r.shape.vox, lim = (q, a, n) => Math.min(a + n * e.cell - 0.5, Math.max(a + 0.5, q)), [x, z] = toRoom(r, v[0], v[2]); return [lim(x, e.ox, e.nx), lim(z, e.oz, e.nz)]; };
    if (what === 'addblock') tool.id = addBlock(M, ...spot()); else if (what === 'addwall') tool.id = addWall(M, ...spot());
    else if (what === 'reset') { delete r.shapes; tool.id = null; }
    else if (!s) return;
    else if (what === 'copy') tool.id = copyShape(M, tool.id);
    else if (what === 'remove') { remove(M, tool.id); tool.id = null; } else if (what === 'unpaint') change(M, tool.id, { paint: undefined }); else if (what === 'turnwall') lookBack(M, tool.id); else if (what === 'spin') turnShape(M, tool.id, Number(b.dataset.by));
    else if (what === 'door') { let ok = false; const mid = (s.from + s.to) / 2; for (let d = 0; !ok && d < (s.to - s.from) / 2; d += 0.25) ok = addDoor(M, tool.id, mid + d) || addDoor(M, tool.id, mid - d); if (!ok) return toast('This wall has no space for another doorway.'); }
    else if (what === 'undoor') dropDoor(M, tool.id, Number(b.dataset.i));
    commit(); show(); inspect();
  }
  function set(el) { // a number or a color in the panel
    const r = room(), M = r && mine(r), s = M && tool.id && shapeIn(M, tool.id), k = el.dataset.shape; if (!s) return;
    if (k === 'paint') change(M, tool.id, { paint: rgb(el.value) });
    else { const v = Number(el.value); if (el.value.trim() === '' || !Number.isFinite(v)) return inspect(); const c = Math.min(Number(el.max), Math.max(Number(el.min), v)); if (k === 'len' && s.line) stretch(M, tool.id, c); else if (k === 'len') { const m = (s.from + s.to) / 2; change(M, tool.id, { from: m - c / 2, to: m + c / 2 }); } else if (k.startsWith('door.')) { const [, i, f] = k.split('.'), doors = s.doors.map((q, j) => (j === Number(i) ? { ...q, seen: undefined, [f]: f === 'at' ? s.from + c : c } : q)); change(M, tool.id, { doors: doors.map((q) => ({ ...q, h: Math.min(q.h, s.h), w: Math.min(q.w, s.to - s.from - 0.1) })) }); } else change(M, tool.id, { [k]: c }); }
    commit(); show(); inspect();
  }
  // Keys that would otherwise act on the whole room: while a tool is out they act on the chosen wall or box, never on the room.
  // `what` is 'remove', 'copy' or [dx, dz, up] in meters on the set. True if it was used up here.
  function key(what) {
    if (!tool || (tool.kind === 'tape' && !tool.room)) return false; if (tool.kind !== 'shape') { if (what === 'remove') toast('Press Done first, then Delete takes away what is chosen.'); return true; }
    if (!tool.id) { toast('Click a wall or a box first.'); return true; } if (typeof what === 'string') { act({ dataset: { toolDo: what } }); return true; }
    const r = room(), M = mine(r), [dx, dz, up] = what; if (up) { const s = shapeIn(M, tool.id); change(M, tool.id, { h: s.h + up }); } else { const [x, z] = toRoom(r, r.x + dx, r.z + dz); slideShape(M, tool.id, x, z); } commit(); show(); inspect(); return true;
  }
  bar.addEventListener('click', (e) => { const b = e.target.closest('[data-tool-do]'); if (b) act(b); else if (e.target.closest('#tool-done')) stop(); });
  bar.addEventListener('input', (e) => { if (e.target.id === 'wipe-size' && tool) tool.r = Number(e.target.value); });
  bar.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'tape-real') act(bar.querySelector('[data-tool-do=resize]')); });
  return { start, stop, check, key, ray, brush, drag, drop, panel, act, set, get on() { return tool ? tool.kind : null; }, get grip() { return !tool ? null : tool.kind === 'shape' && tool.id ? 'grip' : 'on'; }, get state() { return tool; } };
}
