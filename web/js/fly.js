// Swoopera flight simulator input: flying the drone by hand with a game controller or the keyboard.
//
// Two controller layouts (button names are PlayStation / Xbox):
//   "game", like a first-person game:
//     left stick = move (forward/back, slide left/right),  right stick = look (turn, tilt the camera)
//     R1 / RB = up,  L1 / LB = down
//   "drone", like most drone remotes ("mode 2"):
//     left stick = up/down and turn,  right stick = move
//     R1 / RB = tilt camera up,  L1 / LB = tilt camera down
//   Both: R2 / RT = zoom in,  L2 / LT = zoom out,  ✕ / A = drop a keyframe,  △ / Y = start/stop recording.
//   Browsers hide a controller until one of its buttons is pressed, so the first press "wakes" it.
// Keyboard: W S A D move, Q E turn, Space up, Shift down, arrow up/down tilt, Z X zoom.
//
// Touch screens: two sticks and four buttons over the picture (`touch`; app.js draws them), laid out like the controller.
//
// Outside Fly mode the same keys and sticks can move the Director's view instead ("roaming", see `roam`):
//   W S A D move, Q E turn, R up, C down, Shift faster. Controller: left stick moves, right stick looks round,
//   R1 / L1 up and down, R2 / L2 closer and further. Space and the arrows are left alone: they play and step the shot.

import { clamp, norm360 } from './path.js';

const DEG = Math.PI / 180;
const dead = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);

const ROAM_KEYS = /^(Key[WASDQERC]|Shift(Left|Right))$/;

export const LAYOUTS = {
  game: { name: 'Game style', left: 'Move', right: 'Look around', l1: 'Down', r1: 'Up' },
  drone: { name: 'Drone remote', left: 'Up / down and turn', right: 'Move', l1: 'Tilt camera down', r1: 'Tilt camera up' },
};

// `settings()` returns the player's choices: { layout: 'game' | 'drone', invertY: boolean, move, look, zoom }; the last
// three are sensitivities for the controller (1 is the standard feel). The keyboard is never scaled.
const sens = (v) => (v > 0 ? v : 1);
// A trigger squeezed a little creeps and squeezed fully goes at full speed, so slow zooms are easy to hold.
const squeeze = (v) => (v || 0) ** 1.5;
export function createFly(settings = () => ({ layout: 'game', invertY: false, move: 1, look: 1, zoom: 1 })) {
  const held = new Set();
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  let active = false;
  window.addEventListener('keydown', (e) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!active) { if (ROAM_KEYS.test(e.code)) held.add(e.code); return; } // not flying: only the keys that move the Director's view are watched
    held.add(e.code);
    if (/^(Space|Arrow)/.test(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  const vel = { f: 0, r: 0, u: 0, yaw: 0 };
  let prevButtons = [], padKnown = false;
  const touch = { lx: 0, ly: 0, rx: 0, ry: 0, up: 0, zoom: 0 }; // from -1 to 1, like a controller's; `up` stands for R1 / L1
  const letGo = () => { for (const a in touch) touch[a] = 0; };
  const k = (a, b) => (held.has(a) ? 1 : 0) - (held.has(b) ? 1 : 0);

  function pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.axes.length >= 4) return p;
    return null;
  }

  function sticks(inp, cfg, lx, ly, rx, ry, bumpers) { // what two sticks and the shoulder buttons mean in the chosen layout
    const m = sens(cfg.move), l = sens(cfg.look);
    if (cfg.layout === 'drone') { inp.yaw += lx * l; inp.u += -ly * m; inp.r += rx * m; inp.f += -ry * m; inp.tilt += bumpers * l; }
    else { inp.r += lx * m; inp.f += -ly * m; inp.yaw += rx * l; inp.tilt += (cfg.invertY ? ry : -ry) * 1.3 * l; inp.u += bumpers * m; }
  }

  // Reads the controls. `pressed` lists buttons that went down since the last read.
  function read() {
    const p = pad();
    const inp = { f: k('KeyW', 'KeyS'), r: k('KeyD', 'KeyA'), u: k('Space', 'ShiftLeft'), yaw: k('KeyE', 'KeyQ'),
      tilt: k('ArrowUp', 'ArrowDown'), zoom: k('KeyX', 'KeyZ'), pressed: {}, pad: p ? p.id : null };
    if (p) {
      padKnown = true;
      const b = p.buttons.map((x) => x.value || (x.pressed ? 1 : 0));
      const cfg = settings();
      sticks(inp, cfg, dead(p.axes[0]), dead(p.axes[1]), dead(p.axes[2]), dead(p.axes[3]), (b[5] || 0) - (b[4] || 0));
      inp.zoom += (squeeze(b[7]) - squeeze(b[6])) * sens(cfg.zoom);
      inp.pressed.key = b[0] > 0.5 && !(prevButtons[0] > 0.5);
      inp.pressed.rec = b[3] > 0.5 && !(prevButtons[3] > 0.5);
      inp.pressed.again = b[1] > 0.5 && !(prevButtons[1] > 0.5);
      inp.pressed.play = b[2] > 0.5 && !(prevButtons[2] > 0.5);
      inp.pressed.practise = b[12] > 0.5 && !(prevButtons[12] > 0.5);
      prevButtons = b;
    }
    sticks(inp, settings(), dead(touch.lx), dead(touch.ly), dead(touch.rx), dead(touch.ry), touch.up); inp.zoom += touch.zoom * 0.6;
    for (const a of ['f', 'r', 'u', 'yaw', 'zoom']) inp[a] = clamp(inp[a], -2, 2);
    inp.tilt = clamp(inp.tilt, -2.6, 2.6);
    return inp;
  }

  // Moves the drone for one frame. Speeds ease in and out so it feels like a real aircraft, not a cursor.
  function step(pose, inp, dt, drone, ground = 0) {
    const top = Math.min(drone.maxSpeed, 14) * 0.7, ease = Math.min(1, dt * (drone.maxSpeed < 3 ? 2.2 : 3.2));
    vel.f += (clamp(inp.f * top, -drone.maxSpeed, drone.maxSpeed) - vel.f) * ease;
    vel.r += (clamp(inp.r * top, -drone.maxSpeed, drone.maxSpeed) - vel.r) * ease;
    vel.u += (clamp(inp.u * 0.9, -1, 1) * (inp.u > 0 ? drone.maxClimb : drone.maxDescent) - vel.u) * ease;
    vel.yaw += (clamp(inp.yaw * Math.min(drone.maxYawRate, 80), -drone.maxYawRate, drone.maxYawRate) - vel.yaw) * Math.min(1, dt * 5);
    pose.yaw = norm360(pose.yaw + vel.yaw * dt);
    const y = pose.yaw * DEG;
    pose.x += (Math.sin(y) * vel.f + Math.cos(y) * vel.r) * dt;
    pose.z += (-Math.cos(y) * vel.f + Math.sin(y) * vel.r) * dt;
    pose.y = Math.max(ground + 0.3, pose.y + vel.u * dt);
    if (pose.y <= ground + 0.3 && vel.u < 0) vel.u = 0;
    pose.pitch = clamp(pose.pitch + inp.tilt * 45 * dt, -90, 30);
    pose.focal = clamp(pose.focal * Math.exp(inp.zoom * 0.9 * dt), drone.focalMin, drone.focalMax);
    pose.speed = Math.hypot(vel.f, vel.r, vel.u);
    return Math.abs(vel.f) + Math.abs(vel.r) + Math.abs(vel.u) + Math.abs(vel.yaw) > 0.002 || inp.tilt !== 0 || inp.zoom !== 0;
  }

  // Moving the Director's view about while planning. Returns null while nothing is pressed (so nothing is redrawn),
  // otherwise eased amounts from -1 to 1: forward, right, up, turn, tilt, closer; `fast` with Shift held.
  // The controller is only asked once one has shown itself, and always uses the game-style sticks: this is a view, not a drone.
  const rv = { f: 0, r: 0, u: 0, yaw: 0, tilt: 0, zoom: 0, fast: false };
  window.addEventListener('gamepadconnected', () => { padKnown = true; });
  function roam(dt, padOnly) { // padOnly: the letters are busy with something else
    const on = padOnly ? 0 : 1;
    let f = on * k('KeyW', 'KeyS'), r = on * k('KeyD', 'KeyA'), u = on * k('KeyR', 'KeyC'), yaw = on * k('KeyE', 'KeyQ'), tilt = 0, zoom = 0;
    const p = padKnown ? pad() : null;
    if (p) {
      const b = p.buttons.map((x) => x.value || (x.pressed ? 1 : 0));
      const c = settings(), m = sens(c.move), l = sens(c.look);
      r += dead(p.axes[0]) * m; f -= dead(p.axes[1]) * m; yaw += dead(p.axes[2]) * l; tilt += (c.invertY ? 1 : -1) * dead(p.axes[3]) * l;
      u += (b[5] || 0) - (b[4] || 0); zoom += ((b[7] || 0) - (b[6] || 0)) * sens(c.zoom); // evenly, from the first touch: this is travelling, not a lens
    }
    const ease = Math.min(1, dt * 7), glide = Math.min(1, dt * 4.5), want = [f, r, u, yaw, tilt, zoom], keys = ['f', 'r', 'u', 'yaw', 'tilt', 'zoom'];
    let any = 0;
    for (let i = 0; i < 6; i++) { const w = clamp(want[i], -2, 2); rv[keys[i]] += (w - rv[keys[i]]) * (i === 5 ? glide : ease); if (Math.abs(rv[keys[i]]) < 0.004 && !w) rv[keys[i]] = 0; any += Math.abs(rv[keys[i]]); }
    rv.fast = held.has('ShiftLeft') || held.has('ShiftRight');
    return any ? rv : null;
  }
  const still = () => { rv.f = rv.r = rv.u = rv.yaw = rv.tilt = rv.zoom = 0; };

  // How far the sticks and triggers are pushed right now, for the settings screen.
  function raw() { const p = pad(); return p ? { id: p.id, axes: [...p.axes].slice(0, 4), l2: p.buttons[6]?.value || 0, r2: p.buttons[7]?.value || 0 } : null; }

  return { halt() { vel.f = vel.r = vel.u = vel.yaw = 0; }, raw, read, step, roam, still, touch, setActive(v) { active = v; held.clear(); letGo(); vel.f = vel.r = vel.u = vel.yaw = 0; } };
}
