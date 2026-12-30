// "A real place, from a map": the dialog that asks for a point, fetches the map round it and shows it from above. DOM only; the work is in realmap.js.

import { gatherPlace, placeWorld, readPoint, CREDIT, NEAR } from './realmap.js';
import { TREE_SHAPES } from './terrain.js';

const TRY = [['Griffith Observatory', 34.1187, -118.3004], ['Neuschwanstein Castle', 47.5567, 10.7503], ['Santorini', 36.4613, 25.3750], ['Monument Valley', 36.998, -110.0985]];

export function createMapImport({ dlg, openDialog, esc, use }) {
  let job = null;
  const $ = (q) => dlg.querySelector(q), mine = () => job && dlg.open && !!$('#map-box');
  dlg.addEventListener('close', () => stop());
  function stop() { if (job && job.stop) job.stop.abort(); job = null; }

  async function get(url, from, length) {
    const h = length ? { Range: `bytes=${from}-${from + length - 1}` } : {}, late = AbortSignal.timeout(45000), signal = AbortSignal.any ? AbortSignal.any([late, job.stop.signal]) : job.stop.signal;
    for (let go = 0; ; go++) {
      try {
        const r = await fetch(url, { headers: h, signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!r.ok || (length && r.status !== 206)) throw new Error(`The map server answered ${r.status}.`);
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) { if (go > 1 || signal.aborted) throw e; await new Promise((d) => setTimeout(d, 600 * (go + 1))); }
    }
  }
  async function pixels(bytes) { // the colors are numbers, so the browser must not adjust them
    const b = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
    cv.width = b.width; cv.height = b.height; x.drawImage(b, 0, 0);
    return { w: b.width, h: b.height, rgba: x.getImageData(0, 0, b.width, b.height).data };
  }

  function open(point = '', name = '', trouble = '') {
    stop();
    openDialog(`<div id="map-box"><h1>A real place, from a map</h1>
      <p class="sub">Swoopera brings in the real shape of the ground, the buildings, roads, woods, and water round one point: about 1 km across in detail, and the hills beyond.</p>
      ${trouble ? `<p class="warn">${esc(trouble)}</p>` : ''}
      <div class="form"><label class="row"><span>Where</span><input type="text" id="map-point" value="${esc(point)}" placeholder="40.4168, -3.7038" autocomplete="off"></label>
      <p class="hint">Find the spot in a maps app, right-click it (on a phone, hold it) and copy the two numbers. Pasting a link from Google Maps or OpenStreetMap often works too.</p>
      <label class="row"><span>Name</span><input type="text" id="map-name" value="${esc(name)}" placeholder="My location" maxlength="40"></label></div>
      <p class="hint">Just curious? ${TRY.map((t, i) => `<button class="mini" data-map-try="${i}">${t[0]}</button>`).join(' ')}</p>
      <p class="hint">This asks two free public map services on Amazon's servers for the area, usually 1 to 15 MB. They see which area you ask for, and nothing about you or your film from Swoopera. The place is then kept in the film, so it works without the internet.</p>
      <div class="buttons"><span class="grow"></span><button data-close>Cancel</button><button class="primary" data-map="go">Fetch the place</button></div></div>`);
    $('#map-point').focus();
  }
  async function fetchPlace() {
    const text = $('#map-point').value, name = $('#map-name').value.trim(), at = readPoint(text);
    if (!at) return open(text, name, /^https?:/i.test(text.trim()) ? 'There is no point in that link. Short links hide it: open the link first, then right-click the spot and copy the two numbers.' : 'Those are not two numbers for a place. They look like this: 40.4168, -3.7038');
    const me = job = { stop: new AbortController() };
    openDialog(`<div id="map-box"><h1>Fetching ${esc(name || 'the place')}</h1><p class="sub" id="map-say">Starting…</p><div class="clipbar"><b id="map-fill" style="width:2%"></b></div><div class="buttons"><span class="grow"></span><button data-map="back">Stop</button></div></div>`);
    job = me; // opening a dialog may close the one before
    try {
      const data = await gatherPlace({ ...at, name: name || 'My location' }, { get, pixels, say: (t, part) => { if (job === me && $('#map-say')) { $('#map-say').textContent = t; $('#map-fill').style.width = Math.round(part * 100) + '%'; } } });
      if (job !== me || !mine()) return;
      me.data = data; show();
    } catch (e) {
      if (job !== me || me.stop.signal.aborted) return;
      const net = e instanceof TypeError || e.name === 'TimeoutError';
      open(text, name, net ? 'The map servers could not be reached. Check the internet connection, then try again.' : `The map could not be read. ${e.message || ''} Trying again sometimes helps.`);
    }
  }
  function show() {
    const d = job.data, w = placeWorld('look', d, TREE_SHAPES);
    let lo = 0, hi = 0; for (let x = -300; x <= 300; x += 20) for (let z = -300; z <= 300; z += 20) { const g = w.ground(x, z); lo = Math.min(lo, g); hi = Math.max(hi, g); }
    const notes = [`${d.count ? `${d.count.toLocaleString()} buildings` : 'No buildings'}${d.count && d.guessed ? `, ${d.guessed === d.count ? 'all' : d.guessed.toLocaleString()} with a guessed height, because the map does not give it` : ''}.`, `The ground goes ${Math.round(-lo)} m down and ${Math.round(hi)} m up within 300 m of the middle.`];
    if (w.hit(0, w.ground(0, 0) + 1, 0, 0)) notes.push('The middle of your set is inside a building or a tree. Another place a few meters away would be easier to film in.');
    if (d.wired) notes.push('There are power lines or cables here. The flight check knows the ones on the map, but there may be more.');
    openDialog(`<div id="map-box"><h1>${esc(d.name)}</h1><p class="sub">From above, north at the top. The orange mark is the middle of your set.</p>
      <canvas id="map-plan" width="840" height="560" style="width:100%;border-radius:10px;display:block"></canvas>
      <ul class="hint">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <p class="warn">A map is not permission, and it is never complete. Trees, wires, cranes, and new buildings may be missing, and tree positions inside woods are made up. Check the rules for flying there, and look at the place yourself before you fly.</p>
      <p class="hint">${esc(CREDIT)}</p>
      <div class="buttons stay"><button data-map="back">Another place</button><span class="grow"></span><button data-map="film">Use for the whole film</button><button class="primary" data-map="scene">Use for this scene</button></div></div>`);
    const cv = $('#map-plan'), x = cv.getContext('2d'), k = 0.9, C = ['#c9d6ab', '#8fae7c', '#b9c493', '#dccf95', '#cfc5b4', '#efe3bd', '#8fb9d6', '#d3cfca', '#aacf8e', '#f4f6fa', '#b3c6a4'];
    const trace = (r) => { x.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) x.lineTo(r[i], r[i + 1]); };
    x.fillStyle = C[w.real.kindAt(0, 0)] || C[0]; x.fillRect(0, 0, 840, 560); x.setTransform(k, 0, 0, k, 420, 280);
    for (const p of w.real.patches) { x.fillStyle = C[p.kind] || C[0]; x.beginPath(); for (const r of p.rings) { trace(r); x.closePath(); } x.fill('evenodd'); }
    if (d.sea != null) { x.fillStyle = C[6]; for (let i = -470; i < 470; i += 6) for (let j = -315; j < 315; j += 6) if (w.ground(i + 3, j + 3) < d.sea + 0.3) x.fillRect(i, j, 6.5, 6.5); }
    x.lineCap = x.lineJoin = 'round'; for (const q of w.real.roads) { x.strokeStyle = q.kind === 1 ? '#a98f66' : q.kind === 2 ? '#6d6660' : '#fffaf2'; x.lineWidth = Math.max(1.4, q.w); x.beginPath(); trace(q.r); x.stroke(); }
    x.fillStyle = '#8d7d72'; for (const b of w.real.blocks) { x.beginPath(); trace(b.r); x.closePath(); x.fill(); }
    x.strokeStyle = '#c0392b'; x.lineWidth = 1.6; x.setLineDash([7, 5]); for (const q of w.real.wires) { x.beginPath(); trace(q.r); x.stroke(); } x.setLineDash([]);
    x.strokeStyle = '#e0632f'; x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 11, 0, 7); x.moveTo(-18, 0); x.lineTo(18, 0); x.moveTo(0, -18); x.lineTo(0, 18); x.stroke();
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#2a2420'; x.fillRect(16, 536, 100 * k, 3); x.font = '15px system-ui,sans-serif'; x.fillText('100 m', 16, 529); x.fillText('N ↑', 800, 24);
  }
  dlg.addEventListener('click', (e) => {
    const t = e.target.closest('button[data-map-try]'), b = e.target.closest('button[data-map]');
    if (t) { const [n, la, lo] = TRY[t.dataset.mapTry]; $('#map-point').value = `${la}, ${lo}`; $('#map-name').value = n; return fetchPlace(); }
    if (!b) return;
    const what = b.dataset.map;
    if (what === 'go') fetchPlace();
    else if (what === 'back') open();
    else if (job && job.data) { const d = job.data; dlg.close(); use(d, what === 'film'); }
  });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target.id === 'map-point' || e.target.id === 'map-name')) { e.preventDefault(); fetchPlace(); } });
  return { open, get job() { return job; } };
}
