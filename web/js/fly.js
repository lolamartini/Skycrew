// Skycrew flight simulator input: flying the drone by hand with a game controller or the keyboard.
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

// `settings()` returns the player's choices: { layout: 'game' | 'drone', invertY: boolean }.
export function createFly(settings = () => ({ layout: 'game', invertY: false })) {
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
  let prevButtons = [];
  const k = (a, b) => (held.has(a) ? 1 : 0) - (held.has(b) ? 1 : 0);

  function pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected && p.axes.length >= 4) return p;
    return null;
  }

  // Reads the controls. `pressed` lists buttons that went down since the last read.
  function read() {
    const p = pad();
    const inp = { f: k('KeyW', 'KeyS'), r: k('KeyD', 'KeyA'), u: k('Space', 'ShiftLeft'), yaw: k('KeyE', 'KeyQ'),
      tilt: k('ArrowUp', 'ArrowDown'), zoom: k('KeyX', 'KeyZ'), pressed: {}, pad: p ? p.id : null };
    if (p) {
      const b = p.buttons.map((x) => x.value || (x.pressed ? 1 : 0));
      const cfg = settings(), lx = dead(p.axes[0]), ly = dead(p.axes[1]), rx = dead(p.axes[2]), ry = dead(p.axes[3]);
      const bumpers = (b[5] || 0) - (b[4] || 0);
      if (cfg.layout === 'drone') { inp.yaw += lx; inp.u += -ly; inp.r += rx; inp.f += -ry; inp.tilt += bumpers; }
      else { inp.r += lx; inp.f += -ly; inp.yaw += rx; inp.tilt += (cfg.invertY ? ry : -ry) * 1.3; inp.u += bumpers; }
      inp.zoom += (b[7] || 0) - (b[6] || 0);
      inp.pressed.key = b[0] > 0.5 && !(prevButtons[0] > 0.5);
      inp.pressed.rec = b[3] > 0.5 && !(prevButtons[3] > 0.5);
      prevButtons = b;
    }
    for (const a of ['f', 'r', 'u', 'yaw', 'zoom']) inp[a] = clamp(inp[a], -1, 1);
    inp.tilt = clamp(inp.tilt, -1.3, 1.3);
    return inp;
  }

  // Moves the drone for one frame. Speeds ease in and out so it feels like a real aircraft, not a cursor.
  function step(pose, inp, dt, drone, ground = 0) {
    const top = Math.min(drone.maxSpeed, 14) * 0.7, ease = Math.min(1, dt * 3.2);
    vel.f += (inp.f * top - vel.f) * ease;
    vel.r += (inp.r * top - vel.r) * ease;
    vel.u += (inp.u * (inp.u > 0 ? drone.maxClimb : drone.maxDescent) * 0.9 - vel.u) * ease;
    vel.yaw += (inp.yaw * Math.min(drone.maxYawRate, 80) - vel.yaw) * Math.min(1, dt * 5);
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
  let padKnown = false;
  window.addEventListener('gamepadconnected', () => { padKnown = true; });
  function roam(dt) {
    let f = k('KeyW', 'KeyS'), r = k('KeyD', 'KeyA'), u = k('KeyR', 'KeyC'), yaw = k('KeyE', 'KeyQ'), tilt = 0, zoom = 0;
    const p = padKnown ? pad() : null;
    if (p) {
      const b = p.buttons.map((x) => x.value || (x.pressed ? 1 : 0));
      r += dead(p.axes[0]); f -= dead(p.axes[1]); yaw += dead(p.axes[2]); tilt += (settings().invertY ? 1 : -1) * dead(p.axes[3]);
      u += (b[5] || 0) - (b[4] || 0); zoom += (b[7] || 0) - (b[6] || 0);
    }
    const ease = Math.min(1, dt * 7), want = [f, r, u, yaw, tilt, zoom], keys = ['f', 'r', 'u', 'yaw', 'tilt', 'zoom'];
    let any = 0;
    for (let i = 0; i < 6; i++) { const w = clamp(want[i], -1, 1); rv[keys[i]] += (w - rv[keys[i]]) * ease; if (Math.abs(rv[keys[i]]) < 0.004 && !w) rv[keys[i]] = 0; any += Math.abs(rv[keys[i]]); }
    rv.fast = held.has('ShiftLeft') || held.has('ShiftRight');
    return any ? rv : null;
  }
  const still = () => { rv.f = rv.r = rv.u = rv.yaw = rv.tilt = rv.zoom = 0; };

  return { read, step, roam, still, setActive(v) { active = v; held.clear(); vel.f = vel.r = vel.u = vel.yaw = 0; } };
}
