// Drone adapters: each one turns a Swoopera shot into a file some drone software understands.
// To support another drone, add an object to ADAPTERS with the same shape. See docs/ADAPTERS.md.

import { sampleShot, wholeFlight, toENU, toLatLon, dirFromYawPitch, aimAt, takeoffOf, tripOf, angDiff } from './path.js';
import { aspectOf, shotDuration, forScene, manyPlaces, atPlace } from './model.js';
import { withPlace, scenery } from './terrain.js';

const r = (v, d = 2) => Number(v.toFixed(d));
const safeName = (s) => (s || 'shot').trim().replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'shot';
const hasHome = (p) => Number.isFinite(p.settings.home.lat) && Number.isFinite(p.settings.home.lon);

// Swoopera's own axes start at the middle of the set. Every exported position is measured from the take-off spot instead,
// because that is where a drone's own zero is.
const fromTakeoff = (T) => (p) => { const q = toENU({ x: p.x - T.x, y: p.y - T.y, z: p.z - T.z }); return { e: r(q.e), n: r(q.n), u: r(q.u) }; };
// `settings.home` is the middle of the set on the map; this is the take-off spot on the map.
export function takeoffOnMap(project, T = takeoffOf(project)) {
  const q = toENU({ x: T.x, y: 0, z: T.z });
  return hasHome(project) ? toLatLon(project.settings.home, q.e, q.n) : null;
}

// One shot in the open Swoopera flight plan form (docs/FLIGHT-PLAN-FORMAT.md).
export const planShot = (project, shot, rate = 10) => withPlace(project, shot.scene, (p) => planOne(p, shot, rate, manyPlaces(project)));
const limitsOf = (s) => ({ ceiling: s.ceiling, floor: s.floor, safeDistance: s.safeDistance, ...(s.wallDistance != null ? { wallDistance: s.wallDistance } : {}) });
function planOne(project, shot, rate, many) {
  const T = takeoffOf(project), map = fromTakeoff(T);
  const target = shot.lookAt && project.things.find((t) => t.id === shot.lookAt), { samples: list, pre, post } = wholeFlight(shot, project.things, project.drone.maxAccel, 1 / rate);
  const aim = target ? aimAt(target, (shot.clock || 0) - pre) : null, moving = !!(target && target.walk && target.walk.length);
  return {
    name: shot.name, scene: (project.scenes || []).find((q) => q.id === shot.scene)?.name ?? null, duration: r(list[list.length - 1]?.t || 0), sampleRate: rate,
    ...(pre || post ? { film: { from: r(pre), to: r(pre + shotDuration(shot)) } } : {}), // the drone gets up to speed before, and slows down after
   
    travelHeight: r(tripOf(forScene(project, shot.scene), shot, list).height - T.y, 1),
    ...(many ? { place: scenery(project.settings.location).L.name, home: takeoffOnMap(project), drone: project.drone, limits: limitsOf(project.settings) } : {}), // a film in several places: each has its own drone and take-off spot
    lookAt: aim ? { name: target.name, moving, centred: !shot.place, ...map(aim) } : null,
    keyframes: shot.keys.map((k) => ({ t: r(k.t + pre), ...map(k), focal35: k.focal })),
    samples: list.map((s) => {
      const d = dirFromYawPitch(s.yaw, s.pitch);
      return { t: r(s.t), ...map(s), heading: r(s.yaw, 1), gimbalPitch: r(s.pitch, 1), focal35: r(s.focal, 1),
        speed: r(s.speed), look: [r(d.x, 4), r(-d.z, 4), r(d.y, 4)] };
    }),
  };
}

// A mission file for drone autopilots, one waypoint a second. `curved` uses spline waypoints: with straight ones the drone
// brakes for every corner, and a shot took twice as long as planned in ArduPilot's simulator (DESIGN.md, "The drone file in a simulator").
function mission({ id, name, blurb, curved }) {
  return {
    id, name, blurb, ext: '.waypoints', scope: 'shot', needsHome: true, experimental: true,
    // What the file cannot say about this shot, in plain words.
    warn(project, shot) {
      const f = shot.keys.map((k) => k.focal), lo = Math.round(Math.min(...f)), hi = Math.round(Math.max(...f)), top = Math.max(0, ...sampleShot(shot, project.things).map((q) => q.speed));
      return (hi - lo > 1 ? `This shot zooms between ${lo} and ${hi} mm, and this kind of file cannot carry a zoom. The drone will fly the path with whatever lens is set; zoom by hand, or use the Swoopera flight plan.`
        : `Set the lens to ${lo} mm yourself: this kind of file does not carry it.`)
        + (curved && top > 3 ? ' This is a fast shot: in ArduPilot’s simulator, shots like it took up to half as long again as planned, because the drone speeds up and brakes gently. If people or cars must be in step with it, slow the shot down first.' : '');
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
      const go = (s, y, hold = 0, cmd = 16) => { const g = ll(s); add(3, cmd, [hold, 0, 0, 0], g.lat, g.lon, y - T.y); };
      const speed = (v) => add(3, 178, [1, r(v), -1, 0]);
      const first = samples[0], last = samples[samples.length - 1];
      add(0, 16, [0, 0, 0, 0], pad.lat, pad.lon, 0); // home: the take-off spot
      add(3, 22, [0, 0, 0, 0], pad.lat, pad.lon, high - T.y); // straight up to a height that clears the set
      speed(cruise); go(first, high); // across, above everything
      const fixed = target && !shot.place && !(target.walk && target.walk.length); // a walking subject, or one kept off-center, can't be a fixed point of interest
      if (fixed) { const a = aimAt(target, 0), g = ll(a); add(3, 201, [0, 0, 0, 0], g.lat, g.lon, a.y - T.y); } // keep camera on the subject
      // A point for the camera to look at during the second before sample i. (Plain headings do not work: at each waypoint
      // the drone first swings its nose round to where it is going.) It is far off, so that flying past it changes little.
      const look = (i) => {
        const s = samples[i], p = samples[Math.max(0, i - 1)], yaw = p.yaw + angDiff(s.yaw, p.yaw) / 2, pitch = Math.max(-87, (p.pitch + s.pitch) / 2), d = dirFromYawPitch(yaw, pitch), far = pitch < -75 ? 250 : 80; // straight down has no heading, so then the point is a little ahead and deep below
        const g = ll({ x: (p.x + s.x) / 2 + d.x * far, z: (p.z + s.z) / 2 + d.z * far });
        add(3, 201, [0, 0, 0, 0], g.lat, g.lon, (p.y + s.y) / 2 + d.y * far - T.y);
      };
      const gap = (a, b) => Math.hypot(samples[a].x - samples[b].x, samples[a].y - samples[b].y, samples[a].z - samples[b].z), n = samples.length - 1;
      if (!fixed) look(0);
      go(first, first.y, 3); // three seconds' pause on the first point, so you can start the camera
      // Stretches: a second each, or longer where the drone hardly moves. Points closer than about 1.5 m make it overshoot or stop.
      const stops = [0];
      for (let i = 1, way = 0; i <= n; i++) { way += gap(i, i - 1); if (!curved || way >= 1.5) { stops.push(i); way = 0; } else if (i === n) { if (stops.length > 1) stops.pop(); stops.push(n); } }
      const left = samples.map(() => 0); for (let i = n - 1; i >= 0; i--) left[i] = left[i + 1] + gap(i, i + 1); // meters to the end
      for (let q = 1; q < stops.length; q++) {
        const a = stops[q - 1], b = stops[q], time = samples[b].t - samples[a].t; let way = 0;
        for (let i = a + 1; i <= b; i++) way += gap(i, i - 1);
        const even = Math.max(0.3, way / Math.max(0.1, time)), wait = Math.round(time - way / even), v = curved ? Math.max(0.3, Math.min(Math.max(even, samples[b].speed), Math.sqrt(2 * 0.8 * (left[b] + way / 2)))) : even; // eases off in time to stop gently: on its standard settings ArduPilot brakes at about 1 m/s², and runs past the end of a shot that asks for more
        speed(v);
        if (!fixed) for (let i = a + 1; i <= b; i++) { if (i > a + 1) add(3, 112, [r(samples[i].t - samples[i - 1].t), 0, 0, 0]); look(i); } // turn on, second by second
        go(samples[b], samples[b].y, wait + (b === n ? 1 : 0), curved ? 82 : 16);
      }
      add(3, 201, [0, 0, 0, 0], 0, 0, 0); // release the camera
      go(last, high); speed(cruise); go(T, high); // up, and back the way it came
      add(3, 21, [0, 0, 0, 0], pad.lat, pad.lon, 0); // land where it took off
      const fmt = (v, i) => (i >= 8 && i <= 9 ? v.toFixed(8) : i === 10 || (i >= 4 && i <= 7) ? v.toFixed(3) : String(v));
      const text = 'QGC WPL 110\n' + rows.map((row) => row.map(fmt).join('\t')).join('\n') + '\n';
      return { filename: safeName(shot.name) + this.ext, text };
    },
  };
}

export const ADAPTERS = [
  {
    id: 'swoopera', name: 'Swoopera flight plan', ext: '.flightplan.json', scope: 'film',
    blurb: 'The open Swoopera format: every shot as a timed path (10 points a second) with heading, camera tilt, and zoom. For your own drone software.',
    run(project) {
      const plan = {
        format: 'swoopera-flightplan', version: 1, film: project.name,
        frame: 'ENU meters from the take-off point; heading in compass degrees; gimbalPitch 0 = level, -90 = straight down',
        home: takeoffOnMap(project),
        aspect: aspectOf(project),
        drone: project.drone,
        limits: limitsOf(project.settings),
        shots: project.shots.map((s) => planShot(project, s)),
      };
      return { filename: safeName(project.name) + this.ext, text: JSON.stringify(plan, null, 1) };
    },
  },
  mission({ id: 'mavlink', name: 'ArduPilot mission', curved: true,
    blurb: 'A "QGC WPL 110" waypoint file for drones that run ArduPilot; Mission Planner and QGroundControl open it. It takes off from the take-off spot, crosses above the set, flies the shot in smooth curves, and lands where it started. Flown in ArduPilot’s own simulator, not yet on a real drone.' }),
  mission({ id: 'px4', name: 'PX4 mission', curved: false,
    blurb: 'The same flight for drones that run PX4, in straight lines from point to point because PX4 has no curved waypoints. Not tried in any simulator: expect it to fly slower than planned.' }),
  {
    id: 'csv', name: 'Spreadsheet (CSV)', ext: '.csv', scope: 'shot',
    blurb: 'The path as a table: time, position, heading, tilt, zoom, and speed, with the run-up and the slowing down of a shot that starts or ends on the move. Handy for checking numbers or feeding other tools.',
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

// A shot's file is made at the shot's own place, with that place's drone, landscape, and take-off spot.
for (const a of ADAPTERS) if (a.scope === 'shot') for (const k of ['run', 'warn']) if (a[k]) { const f = a[k]; a[k] = (project, shot) => withPlace(project, shot.scene, (p) => f.call(a, p, shot)); }

export const canRun = (adapter, project, shot) => !adapter.needsHome || hasHome(shot ? atPlace(project, shot.scene) : project);
