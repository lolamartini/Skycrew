// Drone adapters: each one turns a Skycrew shot into a file some drone software understands.
// To support another drone, add an object to ADAPTERS with the same shape. See docs/ADAPTERS.md.

import { sampleShot, wholeFlight, toENU, toLatLon, dirFromYawPitch, aimAt, takeoffOf, tripOf } from './path.js';
import { aspectOf, shotDuration, forScene } from './model.js';

const r = (v, d = 2) => Number(v.toFixed(d));
const safeName = (s) => (s || 'shot').trim().replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'shot';
const hasHome = (p) => Number.isFinite(p.settings.home.lat) && Number.isFinite(p.settings.home.lon);

// Skycrew's own axes start at the middle of the set. Every exported position is measured from the take-off spot instead,
// because that is where a drone's own zero is.
const fromTakeoff = (T) => (p) => { const q = toENU({ x: p.x - T.x, y: p.y - T.y, z: p.z - T.z }); return { e: r(q.e), n: r(q.n), u: r(q.u) }; };
// `settings.home` is the middle of the set on the map; this is the take-off spot on the map.
export function takeoffOnMap(project, T = takeoffOf(project)) {
  const q = toENU({ x: T.x, y: 0, z: T.z });
  return hasHome(project) ? toLatLon(project.settings.home, q.e, q.n) : null;
}

// One shot in the open Skycrew flight plan form (docs/FLIGHT-PLAN-FORMAT.md).
export function planShot(project, shot, rate = 10) {
  const T = takeoffOf(project), map = fromTakeoff(T);
  const target = shot.lookAt && project.things.find((t) => t.id === shot.lookAt), { samples: list, pre, post } = wholeFlight(shot, project.things, project.drone.maxAccel, 1 / rate);
  const aim = target ? aimAt(target, (shot.clock || 0) - pre) : null, moving = !!(target && target.walk && target.walk.length);
  return {
    name: shot.name, scene: (project.scenes || []).find((q) => q.id === shot.scene)?.name ?? null, duration: r(list[list.length - 1]?.t || 0), sampleRate: rate,
    ...(pre || post ? { film: { from: r(pre), to: r(pre + shotDuration(shot)) } } : {}), // the drone gets up to speed before, and slows down after
   
    travelHeight: r(tripOf(forScene(project, shot.scene), shot, list).height - T.y, 1),
    lookAt: aim ? { name: target.name, moving, centred: !shot.place, ...map(aim) } : null,
    keyframes: shot.keys.map((k) => ({ t: r(k.t + pre), ...map(k), focal35: k.focal })),
    samples: list.map((s) => {
      const d = dirFromYawPitch(s.yaw, s.pitch);
      return { t: r(s.t), ...map(s), heading: r(s.yaw, 1), gimbalPitch: r(s.pitch, 1), focal35: r(s.focal, 1),
        speed: r(s.speed), look: [r(d.x, 4), r(-d.z, 4), r(d.y, 4)] };
    }),
  };
}

export const ADAPTERS = [
  {
    id: 'skycrew', name: 'Skycrew flight plan', ext: '.flightplan.json', scope: 'film',
    blurb: 'The open Skycrew format: every shot as a timed path (10 points a second) with heading, camera tilt and zoom. For your own drone software.',
    run(project) {
      const plan = {
        format: 'skycrew-flightplan', version: 1, film: project.name,
        frame: 'ENU metres from the take-off point; heading in compass degrees; gimbalPitch 0 = level, -90 = straight down',
        home: takeoffOnMap(project),
        aspect: aspectOf(project),
        drone: project.drone,
        limits: { ceiling: project.settings.ceiling, floor: project.settings.floor, safeDistance: project.settings.safeDistance },
        shots: project.shots.map((s) => planShot(project, s)),
      };
      return { filename: safeName(project.name) + this.ext, text: JSON.stringify(plan, null, 1) };
    },
  },
  {
    id: 'mavlink', name: 'MAVLink waypoints (ArduPilot, PX4)', ext: '.waypoints', scope: 'shot', needsHome: true, experimental: true,
    blurb: 'A "QGC WPL 110" mission file that Mission Planner and QGroundControl can open. One waypoint a second. Waypoint missions fly at a set speed between points, so timing is close but not exact. It takes off from the take-off spot, crosses above the set, and lands where it started.',
    // What the file cannot say about this shot, in plain words.
    warn(project, shot) {
      const f = shot.keys.map((k) => k.focal), lo = Math.round(Math.min(...f)), hi = Math.round(Math.max(...f));
      return hi - lo > 1 ? `This shot zooms between ${lo} and ${hi} mm, and this kind of file cannot carry a zoom. The drone will fly the path with whatever lens is set; zoom by hand, or use the Skycrew flight plan.`
        : `Set the lens to ${lo} mm yourself: this kind of file does not carry it.`;
    },
    run(project, shot) {
      const home = project.settings.home, T = takeoffOf(project), pad = takeoffOnMap(project, T);
      const target = shot.lookAt && project.things.find((t) => t.id === shot.lookAt);
      const { samples } = wholeFlight(shot, project.things, project.drone.maxAccel, 1), high = tripOf(forScene(project, shot.scene), shot, sampleShot(shot, project.things)).height;
      const cruise = Math.min(5, project.drone.maxSpeed);
      const rows = [];
      // index, current, frame (0 = absolute, 3 = height above home), command, p1..p4, lat, lon, alt, autocontinue
      const add = (frame, cmd, p, lat = 0, lon = 0, alt = 0) => rows.push([rows.length, rows.length === 0 ? 1 : 0, frame, cmd, ...p, lat, lon, alt, 1]);
      const ll = (s) => { const q = toENU(s); return toLatLon(home, q.e, q.n); };
      const go = (s, y, hold = 0) => { const g = ll(s); add(3, 16, [hold, 0, 0, 0], g.lat, g.lon, y - T.y); };
      const speed = (v) => add(3, 178, [1, r(v), -1, 0]);
      const first = samples[0], last = samples[samples.length - 1];
      add(0, 16, [0, 0, 0, 0], pad.lat, pad.lon, 0); // home: the take-off spot
      add(3, 22, [0, 0, 0, 0], pad.lat, pad.lon, high - T.y); // straight up to a height that clears the set
      speed(cruise); go(first, high); // across, above everything
      const fixed = target && !shot.place && !(target.walk && target.walk.length); // a walking subject, or one kept off-centre, can't be a fixed point of interest
      if (fixed) { const a = aimAt(target, 0), g = ll(a); add(3, 201, [0, 0, 0, 0], g.lat, g.lon, a.y - T.y); } // keep camera on the subject
      samples.forEach((s, i) => {
        const next = samples[Math.min(samples.length - 1, i + 1)];
        const v = Math.max(0.5, i < samples.length - 1 ? Math.hypot(next.x - s.x, next.y - s.y, next.z - s.z) / Math.max(0.1, next.t - s.t) : s.speed);
        if (!fixed) {
          add(3, 115, [r(s.yaw, 1), 0, 0, 0]); // turn to heading
          add(3, 205, [r(s.pitch, 1), 0, 0, 0], 0, 0, 2); // tilt the camera
        }
        go(s, s.y, i ? 0 : 3); // fly to; three seconds' pause on the first point, so you can start the camera
        speed(v); // speed for the next leg
      });
      if (fixed) add(3, 201, [0, 0, 0, 0], 0, 0, 0); // release the camera
      go(last, high); speed(cruise); go(T, high); // up, and back the way it came
      add(3, 21, [0, 0, 0, 0], pad.lat, pad.lon, 0); // land where it took off
      const fmt = (v, i) => (i >= 8 && i <= 9 ? v.toFixed(8) : i === 10 || (i >= 4 && i <= 7) ? v.toFixed(3) : String(v));
      const text = 'QGC WPL 110\n' + rows.map((row) => row.map(fmt).join('\t')).join('\n') + '\n';
      return { filename: safeName(shot.name) + this.ext, text };
    },
  },
  {
    id: 'csv', name: 'Spreadsheet (CSV)', ext: '.csv', scope: 'shot',
    blurb: 'The path as a table: time, position, heading, tilt, zoom and speed, with the run-up and the slowing down of a shot that starts or ends on the move. Handy for checking numbers or feeding other tools.',
    run(project, shot) {
      const head = 'time_s,east_m,north_m,up_m,heading_deg,gimbal_pitch_deg,focal35_mm,speed_m_s,part';
      const map = fromTakeoff(takeoffOf(project));
      const { samples, pre } = wholeFlight(shot, project.things, project.drone.maxAccel, 0.1), end = pre + shotDuration(shot);
      const lines = samples.map((s) => {
        const q = map(s);
        return [r(s.t), q.e, q.n, q.u, r(s.yaw, 1), r(s.pitch, 1), r(s.focal, 1), r(s.speed), s.t < pre - 1e-6 ? 'run-up' : s.t > end + 1e-6 ? 'slowing down' : 'shot'].join(',');
      });
      return { filename: safeName(shot.name) + this.ext, text: [head, ...lines].join('\n') + '\n' };
    },
  },
];

export const canRun = (adapter, project) => !adapter.needsHome || hasHome(project);
