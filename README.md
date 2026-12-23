# ✦ Skycrew

**Your camera crew in the sky.** Skycrew is a free, open-source tool for designing drone camera moves for films,
without needing to be technical. Lay out your set, pick a move (orbit, reveal, dolly zoom…), see exactly what
the drone's camera will see, fly it yourself with a game controller if you like, and export a flight plan a drone can follow.

> **Status: early (version 0.1).** The planner, the camera preview, the flight simulator and the file exports work.
> Skycrew has **not yet been flown on a real drone**. Treat exported files as something to try in a simulator first.

## What you can do

- **Build your set**: people, trees and buildings you drag around a 3D stage.
- **Pick a camera move**: Orbit, Reveal, Push in, Crane up, Side slide, Bird's eye, Dolly zoom. Each is a starting
  point you can reshape.
- **See what the drone sees**: a live drone-camera view with the right field of view for the lens, your frame shape
  (cinema 2.39:1, 16:9, vertical 9:16…) and a rule-of-thirds grid. Swap it with the director's view any time.
- **Shape the move with keyframes**: a keyframe is "be here, looking like this, at this moment". Drag them in 3D,
  slide them along the timeline, change height and zoom. Skycrew draws the smooth flight between them.
- **Keep the camera on someone**: choose a person and the camera stays on them for the whole shot.
- **Fly it yourself**: Fly mode is a small flight simulator. Use a game controller or the keyboard, press Record,
  and your flight becomes a shot with tidy keyframes you can edit.
- **Flight check**: plain-language warnings when a move is too fast, too high, too low, too close to a person, or
  goes through a tree, with the moment marked in red on the timeline.
- **Export for a drone**: the open Skycrew flight plan (for your own drone software), a MAVLink waypoint file
  (ArduPilot / PX4, experimental), or a spreadsheet.

## Run it

**Windows:** double-click `Start Skycrew.bat`. A small window opens (keep it open) and Skycrew appears in your browser.
Nothing to install.

**Anything else:** serve the `web` folder with any static web server and open it, for example
`python -m http.server --directory web 8780`.

Your film is saved in the browser automatically. Use **Save** to keep a `.skycrew.json` file you can back up or share,
and **Open** to load one.

## Controls

| | Plan mode | Fly mode |
|---|---|---|
| Play / pause | `Space` | |
| Add a keyframe | `K` | `K`, or **A** on a controller |
| Swap the two views | `V` | `V` |
| Switch Plan / Fly | `F` | `F` |
| Step through time | `←` `→` (with `Shift`: 1 second) | |
| Delete the selected keyframe | `Delete` | |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` | |
| Move | | `W` `A` `S` `D`, or the right stick |
| Up / down, turn | | `Space` / `Shift`, `Q` `E`, or the left stick |
| Tilt camera, zoom | | `↑` `↓`, `Z` `X`, or bumpers and triggers |
| Record a flight | | `R`, or **Y** on a controller |

## For developers

Plain JavaScript modules, no build step, one dependency ([three.js](https://threejs.org), MIT, kept in `web/vendor`).

- [DESIGN.md](DESIGN.md): the whole design, architecture and roadmap.
- [docs/FLIGHT-PLAN-FORMAT.md](docs/FLIGHT-PLAN-FORMAT.md): the open file format drones read.
- [docs/ADAPTERS.md](docs/ADAPTERS.md): how to add support for another drone.
- Tests: open `/tests.html` while Skycrew is running; every line should say `ok`.

## Safety

You are the pilot. Skycrew's flight check is a helper, not a guarantee: it knows nothing about wind, batteries,
GPS error, power lines, or the trees you didn't draw. Follow the drone rules where you fly, keep the drone in sight,
and test new flight plans in a simulator or in an open field first.

## Licence

Dual-licensed under either of [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
Contributions are accepted under the same terms.
