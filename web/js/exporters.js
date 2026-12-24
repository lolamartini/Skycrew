// Drone adapters: each one turns a Skycrew shot into a file some drone software understands.
// To support another drone, add an object to ADAPTERS with the same shape. See docs/ADAPTERS.md.

import { sampleShot, toENU, toLatLon, dirFromYawPitch, aimAt } from './path.js';
import { aspectOf, shotDuration } from './model.js';

const r = (v, d = 2) => Number(v.toFixed(d));
const safeName = (s) => (s || 'shot').trim().replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'shot';
const hasHome = (p) => Number.isFinite(p.settings.home.lat) && Number.isFinite(p.settings.home.lon);

// One shot in the open Skycrew flight plan form (docs/FLIGHT-PLAN-FORMAT.md).
export function planShot(project, shot, rate = 10) {
  const target = shot.lookAt && project.things.find((t) => t.id === shot.lookAt);
  const aim = target ? aimAt(target, shot.clock || 0) : null, moving = !!(target && target.walk && target.walk.length);
  return {
    name: shot.name, scene: (project.scenes || []).find((q) => q.id === shot.scene)?.name ?? null, duration: r(shotDuration(shot)), sampleRate: rate,
    lookAt: aim ? { name: target.name, moving, ...mapENU(aim) } : null,
    keyframes: shot.keys.map((k) => ({ t: k.t, ...mapENU(k), focal35: k.focal })),
    samples: sampleShot(shot, project.things, 1 / rate).map((s) => {
      const d = dirFromYawPitch(s.yaw, s.pitch);
      return { t: r(s.t), ...mapENU(s), heading: r(s.yaw, 1), gimbalPitch: r(s.pitch, 1), focal35: r(s.focal, 1),
        speed: r(s.speed), look: [r(d.x, 4), r(-d.z, 4), r(d.y, 4)] };
    }),
  };
}
const mapENU = (p) => { const q = toENU(p); return { e: r(q.e), n: r(q.n), u: r(q.u) }; };

export const ADAPTERS = [
  {
    id: 'skycrew', name: 'Skycrew flight plan', ext: '.flightplan.json', scope: 'film',
    blurb: 'The open Skycrew format: every shot as a timed path (10 points a second) with heading, camera tilt and zoom. For your own drone software.',
    run(project) {
      const plan = {
        format: 'skycrew-flightplan', version: 1, film: project.name,
        frame: 'ENU metres from the take-off point; heading in compass degrees; gimbalPitch 0 = level, -90 = straight down',
        home: hasHome(project) ? project.settings.home : null,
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
    blurb: 'A "QGC WPL 110" mission file that Mission Planner and QGroundControl can open. One waypoint a second. Waypoint missions fly at a set speed between points, so timing is close but not exact.',
    run(project, shot) {
      const home = project.settings.home;
      const target = shot.lookAt && project.things.find((t) => t.id === shot.lookAt);
      const samples = sampleShot(shot, project.things, 1);
      const rows = [];
      // index, current, frame (0 = absolute, 3 = height above home), command, p1..p4, lat, lon, alt, autocontinue
      const add = (frame, cmd, p, lat = 0, lon = 0, alt = 0) => rows.push([rows.length, rows.length === 0 ? 1 : 0, frame, cmd, ...p, lat, lon, alt, 1]);
      const ll = (s) => { const q = toENU(s); return toLatLon(home, q.e, q.n); };
      add(0, 16, [0, 0, 0, 0], home.lat, home.lon, 0); // home
      add(3, 22, [0, 0, 0, 0], home.lat, home.lon, Math.max(2, samples[0].y)); // take off
      const fixed = target && !(target.walk && target.walk.length); // a walking subject can't be a fixed point of interest
      if (fixed) { const a = aimAt(target, 0), g = ll(a); add(3, 201, [0, 0, 0, 0], g.lat, g.lon, a.y); } // keep camera on the subject
      samples.forEach((s, i) => {
        const g = ll(s), next = samples[Math.min(samples.length - 1, i + 1)];
        const speed = Math.max(0.5, i < samples.length - 1 ? Math.hypot(next.x - s.x, next.y - s.y, next.z - s.z) / Math.max(0.1, next.t - s.t) : s.speed);
        if (!fixed) {
          add(3, 115, [r(s.yaw, 1), 0, 0, 0]); // turn to heading
          add(3, 205, [r(s.pitch, 1), 0, 0, 0], 0, 0, 2); // tilt the camera
        }
        add(3, 16, [0, 0, 0, 0], g.lat, g.lon, s.y); // fly to
        add(3, 178, [1, r(speed), -1, 0]); // speed for the next leg
      });
      if (fixed) add(3, 201, [0, 0, 0, 0], 0, 0, 0); // release the camera
      add(3, 20, [0, 0, 0, 0]); // come home
      const fmt = (v, i) => (i >= 8 && i <= 9 ? v.toFixed(8) : i === 10 || (i >= 4 && i <= 7) ? v.toFixed(3) : String(v));
      const text = 'QGC WPL 110\n' + rows.map((row) => row.map(fmt).join('\t')).join('\n') + '\n';
      return { filename: safeName(shot.name) + this.ext, text };
    },
  },
  {
    id: 'csv', name: 'Spreadsheet (CSV)', ext: '.csv', scope: 'shot',
    blurb: 'The path as a table: time, position, heading, tilt, zoom and speed. Handy for checking numbers or feeding other tools.',
    run(project, shot) {
      const head = 'time_s,east_m,north_m,up_m,heading_deg,gimbal_pitch_deg,focal35_mm,speed_m_s';
      const lines = sampleShot(shot, project.things, 0.1).map((s) => {
        const q = toENU(s);
        return [r(s.t), r(q.e), r(q.n), r(q.u), r(s.yaw, 1), r(s.pitch, 1), r(s.focal, 1), r(s.speed)].join(',');
      });
      return { filename: safeName(shot.name) + this.ext, text: [head, ...lines].join('\n') + '\n' };
    },
  },
];

export const canRun = (adapter, project) => !adapter.needsHome || hasHome(project);
