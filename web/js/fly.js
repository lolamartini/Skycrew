// Skycrew flight simulator input: flying the drone by hand with a game controller or the keyboard.
//
// Controller (standard layout, "mode 2" like most drone remotes):
//   left stick  up/down = climb/descend, left/right = turn
//   right stick up/down = forward/back,  left/right = slide sideways
//   LB / RB = tilt camera down / up,  LT / RT = zoom out / in,  A = drop a keyframe,  Y = start/stop recording
// Keyboard: W S A D move, Q E turn, Space up, Shift down, arrow up/down tilt, Z X zoom.

import { clamp, norm360 } from './path.js';

const DEG = Math.PI / 180;
const dead = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);

export function createFly() {
  const held = new Set();
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  let active = false;
  window.addEventListener('keydown', (e) => {
    if (!active || typing(e) || e.ctrlKey || e.metaKey) return;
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
      inp.yaw += dead(p.axes[0]); inp.u += -dead(p.axes[1]); inp.r += dead(p.axes[2]); inp.f += -dead(p.axes[3]);
      inp.tilt += (b[5] || 0) - (b[4] || 0); inp.zoom += (b[7] || 0) - (b[6] || 0);
      inp.pressed.key = b[0] > 0.5 && !(prevButtons[0] > 0.5);
      inp.pressed.rec = b[3] > 0.5 && !(prevButtons[3] > 0.5);
      prevButtons = b;
    }
    for (const a of ['f', 'r', 'u', 'yaw', 'tilt', 'zoom']) inp[a] = clamp(inp[a], -1, 1);
    return inp;
  }

  // Moves the drone for one frame. Speeds ease in and out so it feels like a real aircraft, not a cursor.
  function step(pose, inp, dt, drone) {
    const top = Math.min(drone.maxSpeed, 14) * 0.7, ease = Math.min(1, dt * 3.2);
    vel.f += (inp.f * top - vel.f) * ease;
    vel.r += (inp.r * top - vel.r) * ease;
    vel.u += (inp.u * (inp.u > 0 ? drone.maxClimb : drone.maxDescent) * 0.9 - vel.u) * ease;
    vel.yaw += (inp.yaw * Math.min(drone.maxYawRate, 80) - vel.yaw) * Math.min(1, dt * 5);
    pose.yaw = norm360(pose.yaw + vel.yaw * dt);
    const y = pose.yaw * DEG;
    pose.x += (Math.sin(y) * vel.f + Math.cos(y) * vel.r) * dt;
    pose.z += (-Math.cos(y) * vel.f + Math.sin(y) * vel.r) * dt;
    pose.y = Math.max(0.3, pose.y + vel.u * dt);
    if (pose.y <= 0.3 && vel.u < 0) vel.u = 0;
    pose.pitch = clamp(pose.pitch + inp.tilt * 45 * dt, -90, 30);
    pose.focal = clamp(pose.focal * Math.exp(inp.zoom * 0.9 * dt), drone.focalMin, drone.focalMax);
    pose.speed = Math.hypot(vel.f, vel.r, vel.u);
    return Math.abs(vel.f) + Math.abs(vel.r) + Math.abs(vel.u) + Math.abs(vel.yaw) > 0.002 || inp.tilt !== 0 || inp.zoom !== 0;
  }

  return { read, step, setActive(v) { active = v; held.clear(); vel.f = vel.r = vel.u = vel.yaw = 0; } };
}
