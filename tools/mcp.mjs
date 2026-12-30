#!/usr/bin/env node
// Swoopera for AI agents: an MCP server (Model Context Protocol, over stdin and stdout). Needs Node 20 or later and nothing else.
//   node tools/mcp.mjs        (an MCP client such as Claude Code starts this by itself: see docs/AGENTS.md)
//
// It works in two ways. By itself it opens, changes and saves film files. After `open_app` it works in the Swoopera that is open in the
// browser: every change appears there at once and can be undone there, and the agent can ask for pictures. The film tools are in
// web/js/agent.js. The link to the browser stays on this computer, and only a page that has the secret from the address can use it.

import http from 'node:http';
import zlib from 'node:zlib';
import { readFile, writeFile, stat, rename } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createInterface } from 'node:readline';
import { dirname, join, resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), WEB = join(ROOT, 'web'), mod = (f) => import(pathToFileURL(join(WEB, 'js', f)).href);
const { TOOLS, runTool, useMap, checkInput } = await mod('agent.js');
const { validProject, upgrade } = await mod('model.js'), { tidyFilm } = await mod('film.js'), { gatherPlace, readPoint } = await mod('realmap.js');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const HOW = `Swoopera plans drone camera moves for films. Units: metres, seconds, compass degrees. The middle of the set is 0, 0. x is east, z is SOUTH (north is negative), y is up.
Start with get_film. A film has scenes; a scene has a place, an hour and shots. Put people and things on the set (add_thing), then add shots from ready-made moves (add_shot with move), which size themselves and keep up with a walking person; use keyframes only for a path no move gives.
After each shot, read what the flight check says; fix_shot settles most problems. With open_app the person sees every change live, and "look" gives you pictures: look at your shots before you say they are good. Without it, use open_film and save_film.
Safety: plans from Swoopera have not been flown on a real drone. Never say that a plan is safe to fly. A person has to test it in a simulator and be the pilot.`;

const str = (description) => ({ type: 'string', description }), obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const HOST = [
  { name: 'open_app', title: 'Work in the open app', annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, description: 'Opens Swoopera in the browser and works there from now on, so the person sees each change live and can undo it. If a film was opened or started here first, it is shown there.', inputSchema: obj({ browser: { type: 'boolean', description: 'false: only give the address, for the person to open' } }) },
  { name: 'look', title: 'See a picture', annotations: { readOnlyHint: true, openWorldHint: false }, description: 'A picture of a moment of a shot, from the app (needs open_app). "drone": what the drone\'s camera sees. "set": the set from outside, with the flight path drawn.', inputSchema: obj({ shot: str('shot id or name; the one that is open if left out'), time: { type: 'number', description: 'seconds into the shot; halfway if left out', minimum: 0 }, view: { type: 'string', enum: ['drone', 'set'], description: 'whose view' }, from: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'for "set": where to look from, [x, y, z]; a view of the whole path if left out' } }) },
  { name: 'play', title: 'Play in the app', annotations: { readOnlyHint: true, openWorldHint: false }, description: 'Plays the film, one scene or one shot in the app, for the person to watch (needs open_app).', inputSchema: obj({ what: { type: 'string', enum: ['film', 'scene', 'shot', 'stop'], description: 'what to play' }, shot: str('start here') }, ['what']) },
  { name: 'undo', title: 'Undo', annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, description: 'Takes back the last change to the film. In the app this may be a change the person made.', inputSchema: obj({}) },
  { name: 'open_film', title: 'Open a film file', annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, description: 'Opens a film (.swoopera.json) from this computer. In the app, the film that was open stays under Open.', inputSchema: obj({ path: str('full path of the file') }, ['path']) },
  { name: 'save_film', title: 'Save the film as a file', annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, description: 'Saves the film as a .swoopera.json file.', inputSchema: obj({ path: str('full path; left out: the file it was opened from'), overwrite: { type: 'boolean', description: 'replace another file that is already there; ask the person first' } }) },
  { name: 'save_plan', title: 'Save a drone file', annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }, description: 'Like export_plan, but written to a file.', inputSchema: obj({ format: str('kind of file, as in export_plan'), shot: str('shot id or name, for formats that hold one shot'), path: str('full path of the file to write'), overwrite: { type: 'boolean', description: 'replace a file that is already there; ask the person first' } }, ['format', 'path']) },
  { name: 'add_real_place', title: 'Film in a real place', annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }, description: 'Fetches real ground, buildings, roads, woods and water round a point from open map data (Overture Maps, OpenStreetMap, AWS terrain tiles) and puts a scene there. The map servers see the area asked for.', inputSchema: obj({ point: str('"latitude, longitude", or a link from a maps website that has them'), name: str('what to call the place'), scene: str('scene id or name; the whole film if left out') }, ['point']) },
];

// ---------------------------------------------------------------- the film when the app is not open

const desk = { film: null, models: null, path: null, past: [], saved: null, get unsaved() { return this.film !== this.saved; } };
const nothing = 'No film is open. Use new_film or open_film to work on a file, or open_app to work in the app.';

// ---------------------------------------------------------------- the link to the browser

const link = { server: null, port: 0, secret: randomBytes(18).toString('base64url'), page: null, jobs: new Map(), n: 0, wait: [], lost: false };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg' };
const local = (h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h || ''), mayAsk = (o) => { try { return local(new URL(o).host); } catch { return false; } };
const right = (s) => { const a = Buffer.from(String(s || '')), b = Buffer.from(link.secret); return a.length === b.length && timingSafeEqual(a, b); };

async function serve(req, res) {
  const end = (code, text = '') => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (!local(req.headers.host)) return end(403); // a name on the internet that points here
  const url = new URL(req.url, 'http://localhost'), origin = req.headers.origin;
  if (url.pathname.startsWith('/agent/')) {
    if ((origin && !mayAsk(origin)) || !right(url.searchParams.get('key'))) return end(403);
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin), res.setHeader('Vary', 'Origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (req.method === 'GET' && url.pathname === '/agent/jobs') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); res.write(': hello\n\n');
      if (link.page) { link.page.write('event: replaced\ndata: {}\n\n'); link.page.end(); } // the newest window is the one that counts
      link.page = res; link.lost = false; for (const f of link.wait.splice(0)) f();
      const beat = setInterval(() => res.write(': \n\n'), 15000);
      req.on('close', () => { clearInterval(beat); if (link.page === res) { link.page = null; link.lost = true; for (const [, j] of link.jobs) j.no(new Error('The Swoopera window was closed.')); link.jobs.clear(); } });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/agent/done') {
      const parts = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 4e8) return req.destroy(); parts.push(c); }
      let m; try { m = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return end(400); }
      const j = link.jobs.get(m.id); link.jobs.delete(m.id); if (j) m.error ? j.no(new Error(m.error)) : j.yes(m.result);
      return end(204);
    }
    return end(404);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
  let name; try { name = decodeURIComponent(url.pathname); } catch { return end(400); }
  const file = resolve(WEB, '.' + (name.endsWith('/') ? name + 'index.html' : name));
  if (!file.startsWith(WEB + sep) || name.includes('\0')) return end(404);
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { end(404, 'Not found'); }
}
const listen = (port) => new Promise((yes, no) => { const s = http.createServer((q, r) => serve(q, r).catch(() => r.destroy())); s.once('error', no); s.listen(port, 'localhost', () => yes(s)); });
// Films are kept by the browser for each address, so the usual one (8780) is used whenever that is possible: the person finds their own films there.
async function address() {
  if (!link.server) {
    let there = false; try { there = (await fetch('http://localhost:8780/js/agentlink.js', { signal: AbortSignal.timeout(1500) })).ok; } catch { /* nothing there */ }
    link.base = there ? 8780 : 0;
    for (const p of there ? [8795, 8796, 8797, 8798, 8799, 0] : [8780, 8795, 8796, 8797, 8798, 8799, 0]) { try { link.server = await listen(p); break; } catch { /* the next one */ } }
    link.port = link.server.address().port; link.base = link.base || link.port;
  }
  return `http://localhost:${link.base}/?agent=${link.port}.${link.secret}`;
}
function show(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { const c = spawn(cmd, args, { stdio: 'ignore', detached: true }); c.on('error', () => {}); c.unref(); } catch { /* the address is in the answer */ }
}
const inApp = (tool, args = {}, secs = 90) => new Promise((yes, no) => {
  if (!link.page) return no(new Error(link.lost ? 'The Swoopera window is closed. Use open_app to open it again, or open_film to work on a file.' : 'This needs the app: use open_app first.'));
  const id = ++link.n, t = setTimeout(() => { link.jobs.delete(id); no(new Error('Swoopera did not answer in time.')); }, secs * 1000);
  link.jobs.set(id, { yes: (v) => { clearTimeout(t); yes(v); }, no: (e) => { clearTimeout(t); no(e); } });
  link.page.write(`data: ${JSON.stringify({ id, tool, args })}\n\n`);
});
// Whether the film to work on is the one in the app. After the window has closed, nothing is done quietly somewhere else.
const appHas = () => { if (link.page) return true; if (link.lost && !desk.film) throw new Error('The Swoopera window is closed. Use open_app to open it again, or open_film or new_film to work on a file.'); return false; };

// ---------------------------------------------------------------- files

const clean = (p) => resolve(p.replace(/^~(?=[\\/])/, process.env.HOME || process.env.USERPROFILE || '~'));
async function writeSafely(path, text, may) {
  if (existsSync(path) && !may) throw new Error(`There is already a file at ${path}. Ask the person before replacing it, then use overwrite: true, or choose another name.`);
  const tmp = `${path}.${process.pid}.part`; await writeFile(tmp, text); await rename(tmp, path); // a half-written file never takes the place of a good one
}
async function readFilm(path) {
  if (!/\.json$/i.test(path)) throw new Error('A Swoopera film is a .swoopera.json file.');
  if ((await stat(path).catch(() => { throw new Error(`There is no file at ${path}.`); })).size > 4e8) throw new Error('That file is too big.');
  let p; try { p = JSON.parse(await readFile(path, 'utf8')); } catch { throw new Error('That file could not be read as a film.'); }
  if (!validProject(p)) throw new Error('That file is not a Swoopera film.');
  const models = p.models; delete p.models; upgrade(p); tidyFilm(p); return { film: p, models };
}
// The height tiles are PNG pictures whose colours are numbers: 8 bits a colour, not interlaced.
async function pixels(bytes) {
  const b = Buffer.from(bytes), id = []; let i = 8, w = 0, h = 0, c = 3;
  while (i < b.length) { const n = b.readUInt32BE(i), t = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); c = d[9] === 6 ? 4 : 3; if (d[8] !== 8 || ![2, 6].includes(d[9]) || d[12]) throw new Error('The height map came in a form Swoopera does not know.'); } if (t === 'IDAT') id.push(d); i += 12 + n; }
  const q = zlib.inflateSync(Buffer.concat(id)), out = new Uint8Array(w * h * 4), row = w * c; let up = new Uint8Array(row), k = 0;
  for (let y = 0; y < h; y++) {
    const f = q[k++], line = new Uint8Array(row);
    for (let x = 0; x < row; x++) { const a = x >= c ? line[x - c] : 0, u = up[x], e = x >= c ? up[x - c] : 0, g = a + u - e, A = Math.abs(g - a), U = Math.abs(g - u), E = Math.abs(g - e); line[x] = q[k++] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (A <= U && A <= E ? a : U <= E ? u : e) : 0); }
    for (let x = 0; x < w; x++) { for (let j = 0; j < 3; j++) out[(y * w + x) * 4 + j] = line[x * c + j]; out[(y * w + x) * 4 + 3] = 255; }
    up = line;
  }
  return { w, rgba: out };
}
async function get(url, from, length) {
  const r = await fetch(url, { headers: length ? { Range: `bytes=${from}-${from + length - 1}` } : {}, signal: AbortSignal.timeout(40000) }).catch(() => { throw new Error('The map servers could not be reached.'); });
  if (!r.ok) throw new Error(`The map servers answered ${r.status}.`);
  return new Uint8Array(await r.arrayBuffer());
}

// ---------------------------------------------------------------- the tools

const keep = (film) => { if (desk.film) { desk.past.push(desk.film); if (desk.past.length > 60) desk.past.shift(); } desk.film = film; };
const DO = {
  async open_app(a) {
    const url = await address();
    if (!link.page) {
      if (a.browser !== false) show(url);
      await new Promise((ok) => { const t = setTimeout(ok, a.browser === false ? 300 : 20000); link.wait.push(() => { clearTimeout(t); ok(); }); });
    }
    if (!link.page) return { say: `Ask the person to open this address in Chrome or Edge on this computer: ${url}\nIt works as soon as the page is open; there is no need to call open_app again.` };
    let more = ''; if (desk.film) { await inApp('load', { film: desk.film, models: desk.models }); more = ` “${desk.film.name}” is open there.`; Object.assign(desk, { film: null, models: null, past: [], saved: null }); }
    return { say: `Swoopera is open in the browser, and changes now appear there.${more}` };
  },
  async look(a) { const r = await inApp('look', a); return { say: r.say, picture: r.picture }; },
  play: (a) => inApp('play', a),
  async undo() {
    if (appHas()) return inApp('undo');
    if (!desk.film) throw new Error(nothing);
    if (!desk.past.length) return { say: 'There is nothing to undo.' };
    desk.film = desk.past.pop(); return { say: 'The last change is taken back.' };
  },
  async open_film(a) {
    const path = clean(a.path), { film, models } = await readFilm(path);
    if (link.page) { await inApp('load', { film, models }); desk.path = path; return { say: `“${film.name}” is open in the app.` }; }
    if (desk.film && desk.unsaved) throw new Error(`“${desk.film.name}” has changes that are not saved. Use save_film first, or undo them.`);
    Object.assign(desk, { film, models, path, past: [], saved: film });
    return { say: `“${film.name}” is open: ${film.scenes.length} scenes, ${film.shots.length} shots.` };
  },
  async save_film(a) {
    const app = appHas(); let film = desk.film, models = desk.models, more = '';
    if (app) { const r = await inApp('pack'); film = r.film; models = r.models; if (r.missing.length) more = ` Not in the file, because the browser no longer has it: ${r.missing.join(', ')}.`; }
    if (!film) throw new Error(nothing);
    if (!a.path && !desk.path) throw new Error('Say where to save it (path).');
    let path = a.path ? clean(a.path) : desk.path; if (!/\.(swoopera|skycrew)\.json$/i.test(path)) path = path.replace(/(\.json)?$/i, '.swoopera.json');
    await writeSafely(path, JSON.stringify(models && Object.keys(models).length ? { ...film, models } : film, null, 1), a.overwrite || path === desk.path);
    desk.path = path; if (!app) desk.saved = film; return { say: `Saved as ${path}.${more}` };
  },
  async save_plan(a) {
    const r = await film('export_plan', { format: a.format, ...(a.shot ? { shot: a.shot } : {}) }), path = clean(a.path), ext = r.data.file.slice(r.data.file.indexOf('.'));
    if (!path.toLowerCase().endsWith(ext)) throw new Error(`The name of this file should end in ${ext}.`);
    await writeSafely(path, r.data.text, a.overwrite); return { say: `Saved as ${path}. ${r.say}` };
  },
  async add_real_place(a) {
    const at = readPoint(a.point); if (!at) throw new Error('No latitude and longitude could be read from that. Write them as two numbers: 36.4613, 25.3750.');
    if (!appHas() && !desk.film) throw new Error(nothing);
    const data = await gatherPlace({ ...at, name: a.name || 'A real place' }, { get, pixels });
    if (link.page) return inApp('map', { data, scene: a.scene });
    const r = useMap(desk.film, a.scene, data); keep(r.project); return r;
  },
};
async function film(name, args) {
  if (appHas()) return inApp(name, args);
  if (!desk.film && name !== 'new_film') { if (name === 'get_options') return runTool(tidyFilm(upgrade(JSON.parse(BLANK))), name, args); throw new Error(nothing); }
  if (name === 'new_film' && desk.film && desk.unsaved) throw new Error(`“${desk.film.name}” has changes that are not saved. Use save_film first.`);
  const r = runTool(desk.film || JSON.parse(BLANK), name, args);
  if (r.fresh) Object.assign(desk, { film: r.project, models: null, path: null, past: [], saved: r.project }); else if (r.changed) keep(r.project);
  return r;
}
const BLANK = JSON.stringify(tidyFilm((await mod('model.js')).emptyProject()));

async function call(name, args = {}) {
  const own = HOST.find((t) => t.name === name);
  if (own) checkInput(own.inputSchema, args); else if (!TOOLS.some((t) => t.name === name)) throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
  const r = own ? await DO[name](args) : await film(name, args), content = [{ type: 'text', text: r.say }];
  if (r.data) content.push({ type: 'text', text: name === 'export_plan' ? r.data.text : JSON.stringify(r.data) });
  if (r.picture) content.push({ type: 'image', data: r.picture, mimeType: 'image/jpeg' });
  return { content };
}

// ---------------------------------------------------------------- MCP

const DOCS = [['plan-format', 'Swoopera flight plan format', 'docs/FLIGHT-PLAN-FORMAT.md'], ['adapters', 'Adding support for another drone', 'docs/ADAPTERS.md'], ['agents', 'Swoopera for AI agents', 'docs/AGENTS.md']].map(([id, name, file]) => ({ uri: `swoopera://docs/${id}`, name, mimeType: 'text/markdown', file }));
const HANDLE = {
  initialize: (q) => ({ protocolVersion: VERSIONS.includes(q.protocolVersion) ? q.protocolVersion : VERSIONS[0], capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'swoopera', title: 'Swoopera', version: '0.5.0' }, instructions: HOW }),
  ping: () => ({}),
  'tools/list': () => ({ tools: [...HOST, ...TOOLS] }),
  async 'tools/call'(q) { try { return await call(q.name, q.arguments || {}); } catch (e) { if (e.code === -32602) throw e; return { content: [{ type: 'text', text: e.message }], isError: true }; } },
  'resources/list': () => ({ resources: DOCS.map(({ file, ...d }) => d) }),
  'resources/templates/list': () => ({ resourceTemplates: [] }),
  'resources/read'(q) { const d = DOCS.find((r) => r.uri === q.uri); if (!d) throw Object.assign(new Error('Resource not found'), { code: -32002 }); return { contents: [{ uri: d.uri, mimeType: d.mimeType, text: readFileSync(join(ROOT, d.file), 'utf8') }] }; },
};
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
let line = Promise.resolve(), open = 0, closing = false; // one tool at a time, in the order they were asked for
const leave = () => { if (closing && !open) process.exit(0); };
async function answer(m) {
  const f = Object.hasOwn(HANDLE, m.method) && HANDLE[m.method];
  if (!f) return send({ id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } });
  try { send({ id: m.id, result: await f(m.params || {}) }); } catch (e) { send({ id: m.id, error: { code: e.code || -32603, message: e.message } }); }
}
createInterface({ input: process.stdin }).on('line', (text) => {
  if (!text.trim()) return;
  let m; try { m = JSON.parse(text); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return send({ id: null, error: { code: -32600, message: 'Invalid Request' } });
  if (m.id === undefined || m.id === null || typeof m.method !== 'string') return; // notifications, and answers to questions this server never asks
  open++; const done = () => { open--; leave(); };
  if (m.method === 'tools/call') line = line.then(() => answer(m)).then(done, done); else answer(m).then(done, done);
}).on('close', () => { closing = true; leave(); });
