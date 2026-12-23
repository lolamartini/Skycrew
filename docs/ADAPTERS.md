# Adding support for another drone

An **adapter** turns a Skycrew shot into a file some drone software understands. They live in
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
  run(project, shot) {
    return { filename: 'orbit.mission', text: '...' };
  },
}
```

Helpers you will want, all in `web/js/path.js`:

- `sampleShot(shot, project.things, dt)`: the flight as a list of moments `dt` seconds apart, each with
  `t, x, y, z, yaw, pitch, focal, speed`.
- `toENU(p)`: Skycrew's `x, y, z` to east, north, up.
- `toLatLon(home, east, north)`: metres to latitude and longitude.

Add a check to `web/tests.html` for the shape of your file, and say honestly in `blurb` what the drone will and
won't do (for example, waypoint missions can't hold exact timing).

## What exists

| Adapter | State |
|---|---|
| Skycrew flight plan | The reference. See `FLIGHT-PLAN-FORMAT.md`. |
| MAVLink waypoints (`QGC WPL 110`) | Experimental. File shape is tested; not yet loaded into a ground station or flown. Uses take-off (22), region of interest (201) or yaw (115) and gimbal (205), waypoints (16), speed changes (178), return to launch (20). |
| CSV | For spreadsheets and other tools. |

## Wanted

- A live MAVLink link (upload and telemetry) through a small bridge program.
- A player for the Skycrew flight plan on a companion computer (offboard position/velocity control), which would
  fly the timed path exactly.
- Formats for consumer drones that accept waypoint or "virtual stick" missions through their makers' SDKs.
