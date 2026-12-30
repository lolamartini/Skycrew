// The DualSense's own tricks: triggers that push back, and small rumbles.
//
// A browser's gamepad support reads how far a trigger is squeezed, but it cannot make one push back. For that
// Swoopera talks to the controller directly (WebHID, in Chrome and Edge), after the person has allowed it once.
// Only over a USB cable: over Bluetooth the same message switches the controller into another way of reporting,
// which could stop the sticks from working, so there it is left alone. Reading the sticks never changes.

export const SONY = 0x054c, PADS = [0x0ce6, 0x0df2]; // DualSense, DualSense Edge

// One trigger's instruction: 11 bytes. The pull is split into ten zones, each with a strength from 0 to 8.
export function triggerEffect(e) {
  const b = new Uint8Array(11);
  b[0] = 0x05; // relaxed
  if (!e || !e.zones || !e.zones.some((v) => v > 0)) return b;
  let on = 0, force = 0;
  e.zones.forEach((v, i) => { if (i < 10 && v > 0) { on |= 1 << i; force += (Math.min(8, Math.round(v)) - 1) * 2 ** (3 * i); } });
  b[0] = e.shake ? 0x26 : 0x21; // a rattle, or steady resistance
  b[1] = on & 255; b[2] = on >> 8;
  for (let i = 0; i < 4; i++) b[3 + i] = Math.floor(force / 2 ** (8 * i)) & 255;
  if (e.shake) b[9] = e.shake; // rattles a second
  return b;
}
// The message for both triggers. The flags say "only the triggers", so lights and rumble are left as they are.
export function triggerReport(left, right, size = 47) {
  const d = new Uint8Array(Math.max(47, size));
  d[0] = 0x04 | 0x08;
  d.set(triggerEffect(right), 10); d.set(triggerEffect(left), 21);
  return d;
}

// What the triggers should feel like now. Flying: a spring that stiffens the further you squeeze, so a slow zoom is
// easy to hold, and a rattle when the lens has reached its end. A lens that cannot zoom gives a hard stop.
const SPRING = { zones: [0, 1, 1, 2, 2, 3, 4, 5, 6, 7] }, STOP = { zones: [0, 0, 5, 5, 5, 5, 5, 5, 5, 5], shake: 28 }, WALL = { zones: [0, 8, 8, 8, 8, 8, 8, 8, 8, 8] };
export function feelFor(mode, focal, drone) {
  // Planning: nothing to push against. The triggers carry the Director's view along, and that should flow.
  if (mode !== 'fly') return { left: null, right: null, id: 'off' };
  if (drone.focalMin >= drone.focalMax) return { left: WALL, right: WALL, id: 'fixed' };
  const wide = focal <= drone.focalMin + 0.05, long = focal >= drone.focalMax - 0.05;
  return { left: wide ? STOP : SPRING, right: long ? STOP : SPRING, id: wide ? 'wide' : long ? 'long' : 'mid' };
}

export function createFeel() {
  let dev = null, size = 47, last = '', busy = false, state = 'off';
  const usable = (d) => d.vendorId === SONY && PADS.includes(d.productId);
  const reportSize = (d) => { // how long this controller says its USB message is; null when there is none (Bluetooth)
    for (const c of d.collections || []) for (const r of c.outputReports || []) if (r.reportId === 0x02) return Math.ceil((r.items || []).reduce((n, i) => n + (i.reportSize || 0) * (i.reportCount || 0), 0) / 8) || 47;
    return null;
  };
  async function use(d) {
    const n = reportSize(d);
    if (n == null) { state = 'bluetooth'; return state; }
    try { if (!d.opened) await d.open(); dev = d; size = n; last = ''; state = 'on'; } catch { dev = null; state = 'busy'; }
    return state;
  }
  const can = typeof navigator !== 'undefined' && !!navigator.hid;
  if (can) navigator.hid.addEventListener('disconnect', (e) => { if (e.device === dev) { dev = null; state = 'off'; last = ''; } });
  return {
    can, get state() { return state; },
    // Asks the person which controller to use; must come from a click. Later visits need no asking (`resume`).
    async connect() {
      if (!can) return (state = 'none');
      const picked = await navigator.hid.requestDevice({ filters: PADS.map((productId) => ({ vendorId: SONY, productId })) });
      return picked[0] ? use(picked[0]) : state;
    },
    async resume() { if (can && !dev) { const d = (await navigator.hid.getDevices()).find(usable); if (d) return use(d); } return state; },
    set(f) { // sends only when the feeling changes
      if (!dev || busy || f.id === last) return;
      busy = true; const id = f.id;
      dev.sendReport(0x02, triggerReport(f.left, f.right, size)).then(() => { last = id; }, () => { dev = null; state = 'off'; }).finally(() => { busy = false; });
    },
    release() { if (dev) { last = 'off'; dev.sendReport(0x02, triggerReport(null, null, size)).catch(() => {}); } },
  };
}

// A short rumble through the browser's own gamepad support: works for most controllers, by cable or Bluetooth.
// `level` from 0 to 1 scales how strong it is.
export function rumble(kind, level = 0.5) {
  const R = { key: [60, 0.1, 0.5], rec: [180, 0.6, 0.4], stop: [90, 0.5, 0.2], ground: [110, 0.8, 0.1], warn: [260, 0.7, 0.7] }[kind];
  for (const p of navigator.getGamepads ? navigator.getGamepads() : []) {
    const m = p && p.connected && p.vibrationActuator;
    if (m && m.playEffect) Promise.resolve(m.playEffect('dual-rumble', { duration: R[0], strongMagnitude: R[1] * level, weakMagnitude: R[2] * level })).catch(() => {});
  }
}
