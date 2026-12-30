# Adding support for another drone

An **adapter** turns a Swoopera shot into a file some drone software understands. They live in
`web/js/exporters.js`, in the `ADAPTERS` list, and each one is a small object:

```js
{
  id: 'mydrone',                     // short, unique
  name: 'My drone missions',         // shown in the Export dialog
  ext: '.mission',                   // file ending
  scope: 'shot',                     // 'shot' = the selected shot, 'film' = every shot in one file
  needsHome: true,                   // true if you need latitude and longitude
  experimental: true,                // shows a label until it has been flown
  blurb: 'One sentence a film-maker can understand.',
  warn(project, shot) { return ''; }, // optional: what this file leaves out, shown in the Export dialog
  run(project, shot) {
    return { filename: 'orbit.mission', text: '...' };
  },
}
```

Helpers you will want, all in `web/js/path.js`:

- `sampleShot(shot, project.things, dt)`: the flight as a list of moments `dt` seconds apart, each with
  `t, x, y, z, yaw, pitch, focal, speed`.
- `toENU(p)`: Swoopera's `x, y, z` to east, north, up.
- `toLatLon(home, east, north)`: meters to latitude and longitude.
- `takeoffOf(project)`: the take-off spot on the set. Measure everything from there, not from the middle of the set.
  `settings.home` is the middle of the set on the map; `takeoffOnMap(project)` in `exporters.js` gives the spot's own
  latitude and longitude.
- `tripOf(project, shot, samples)`: a height that is safe for flying to the shot and back, and what is wrong if none is.

Add a check to `web/tests.html` for the shape of your file, and say honestly in `blurb` what the drone will and
won't do (for example, waypoint missions can't hold exact timing).

## What exists

| Adapter | State |
|---|---|
| Swoopera flight plan | The reference. See `FLIGHT-PLAN-FORMAT.md`. |
| ArduPilot mission (`QGC WPL 110`) | Experimental. Flown in ArduPilot's simulator, never on a real drone. Goes straight up from the take-off spot to a safe height (22), crosses to above the first point, comes down, and holds three seconds (16), then flies the shot in spline waypoints (82), looking at the subject when it stands still in the middle of the picture, otherwise at a far point that moves with every stretch (201, with 112 for slow turns). Then up, back across, and down on the H (21). |
| PX4 mission (`QGC WPL 110`) | Experimental and not tried anywhere. The same, with one straight waypoint a second. |
| CSV | For spreadsheets and other tools. |

## Wanted

- A live MAVLink link (upload and telemetry) through a small bridge program.
- A player for the Swoopera flight plan on a companion computer (offboard position/velocity control), which would
  fly the timed path exactly.
- Formats for consumer drones that accept waypoint or "virtual stick" missions through their makers' SDKs.
