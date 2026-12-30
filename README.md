<p align="center"><img src="web/logo-wordmark.svg" alt="Swoopera: your whole film, in one fell swoop" width="440"></p>

# Swoopera

**Your whole film, in one fell swoop.** Swoopera is a free, open-source planner for drone camera moves in films. Build a set, shape the flight
path, and watch the film through the drone's camera while everything is still on the ground. Then save it as a video, fly it yourself in
the simulator, or export a flight plan. It runs in your browser, with nothing to install, and it is made for people who are not technical.

![Two cars race across a desert; an orange line shows the drone's path, a white box shows where its camera looks, and a small picture shows what it sees](docs/pictures/chase.jpg)

> **Status: early (version 0.5).** The planner, the preview, the flight simulator, the video, and the file exports work. **No plan from
> Swoopera has been flown on a real drone yet.** Try exported files in a simulator first.

**[Run it](#run-it)** · **[What it does](#what-it-does)** · **[AI agents](#ai-agents)** · **[Controls](#controls)** · **[Safety](#safety)**

## What it does

### Shape the flight

![A flight path spirals up round a log cabin beside a mountain lake](docs/pictures/spiral.jpg)

- **Ready-made moves:** Orbit, Reveal, Follow, Push in, Crane up, Side slide, Bird's eye, and Dolly zoom. Each keeps up when the person it is
  about changes route, and every number can be changed.
- **Keyframes:** "be here, looking like this, at this moment". Drag them in 3D, slide them along the timeline, or type exact numbers.
  Swoopera draws the smooth flight between them, with even speed if you like.
- **The camera stays on someone** for the whole shot, in the middle or on a thirds line. Or stand somewhere in the set and press
  **Put the drone here**.
- **Two views at once:** the set from outside with the path, and what the drone's camera sees, with the right lens and frame shape
  (cinema 2.39:1, 16:9, vertical 9:16 and more).

### Tell a story

![The Film board, with scenes in rows and a picture of every shot](docs/pictures/film-board.jpg)

- **Scenes and shots:** each scene has its own light and its own place. The Film board shows all of it; drag shots about and choose cuts,
  dissolves and dips to black or white.
- **A living set:** people with hairstyles, glasses, and outfits, cars, cats, birds, a bumblebee, trees, and log cabins. They follow routes
  with pauses and changes of pace, look at each other, and hold hands when they meet.
- **Light, wind, and places:** an alpine valley, a red desert, or an island coast, from dawn to dusk. The light can move during a scene.
- **Titles, credits, and music:** your own words, a beat that keyframes snap to, and fades.
- **Save as video:** an MP4 of the film, a scene, or a shot. In Chrome and Edge it is drawn one picture at a time, so it stays smooth on a slow
  computer.
- **Three example films** to watch or take apart: *The Getaway* (the one Swoopera opens with, a 42-second desert chase), *The Shade Tree*
  (sixty years in one unbroken camera move) and *Home before dark* (a small story in four scenes).

### Film somewhere real

![A flight path over the rooftops of Santorini](docs/pictures/real-town.jpg)

*Santorini, from open map data; many building heights are guesses. © OpenStreetMap contributors, Overture Maps Foundation. See
[Map data](#map-data).*

- **From a map:** paste coordinates and Swoopera brings in the real ground, buildings, roads, woods, and water. It is kept in the film and
  works offline afterward. Buildings are plain blocks, and wires, cranes, and new buildings may be missing.
- **From a video:** walk through a room or garden with your phone and Swoopera turns the video into a set, on your own computer. Correct its
  size with a tape measure, join rooms at a doorway, tidy the walls, and plan with a small, slow indoor drone. The mapping tool (105 MB) is
  fetched once. It gives a sketch, not a survey: mirrors, glass, and bare walls confuse it.
- **From 3D software:** import `.glb` models from Blender, Unreal Engine, or another tool.

### Know if it can be flown

![The whole Swoopera window, with a shot that passes its flight check](docs/pictures/whole-app.jpg)

- **Flight check:** plain warnings when a move is too fast, too high, too close to a person, or goes through a tree, wall, or hillside, and
  when the person it is about is hidden. It also checks take-off and the way there and back. A 🔧 button tries the smallest change that
  settles it.
- **Fly it yourself** with the keyboard or a game controller. Record a flight and it becomes a shot you can edit. **Practice shot** lets you
  chase a pale drone that flies the plan, and says how close you came.
- **Borrow a move from a movie clip:** Swoopera works out how the camera flew from the picture alone. See its
  [honest limits](DESIGN.md#camera-moves-from-a-movie-clip).
- **Import a real flight** from CSV, GPX, KML, GeoJSON, JSON, or SRT. These readers have only been tried on made-up files.
- **Export:** the open Swoopera flight plan, a table, a printed shot sheet, and experimental missions for ArduPilot (flown in ArduPilot's
  simulator) and PX4 (not flown at all).

## AI agents

![Swoopera with a bar that says what the agent just did, and a Stop button](docs/pictures/agent.jpg)

Swoopera has a built-in [MCP](https://modelcontextprotocol.io) server, so Claude, or another agent that speaks MCP, can plan with you: 26
tools to build scenes, add people, and shots, look through the drone's camera, run the flight check, and fix what it finds. You watch it
happen in the app, can press **Stop**, and Undo works on its changes too. It never flies a drone.

It needs [Node](https://nodejs.org) 20 or later. In Claude Code, open the Swoopera folder and allow the "swoopera" server; from anywhere else:

```bash
claude mcp add swoopera -- node /full/path/to/swoopera/tools/mcp.mjs
```

Then ask: *"Open Swoopera and make a 20-second film of two people meeting by a lake at sunset."* Everything else is in
[docs/AGENTS.md](docs/AGENTS.md).

## Run it

**Windows:** double-click `Start Swoopera.bat`. A small window opens (keep it open) and Swoopera appears in your browser.
Nothing to install.

**Anything else:** serve the `web` folder with any static web server and open it, for example
`python -m http.server --directory web 8780`.

Your film is saved in the browser automatically. Use **Save** to keep a `.swoopera.json` file you can back up or share,
and **Open** to load one. **Open** also lists **Your films**: every film you change is kept in this browser, so
starting another never loses the last. Clearing the browser's data removes them, so save a file of anything you care about; **Back up all** puts every film in one file. A saved file includes any 3D models you imported, so it opens complete on another computer.

If Swoopera feels slow, **Measure drawing speed** in the Scene panel tells you how long your computer takes to draw
the picture (under 16 ms is smooth).

## Controls

| | Plan mode | Fly mode |
|---|---|---|
| Play / pause | `Space` | |
| Add a keyframe | `K` | `K`, or **A** on a controller |
| Swap the two views | `V` | `V` |
| Switch Plan / Fly | `F` | `F` |
| Open or close the Film board | `B` | |
| Put the drone where the Director's view is | `P` | |
| Mark this moment | `M` | |
| Let go of whatever is chosen | `Esc` | |
| Duplicate the chosen person or prop | `Ctrl+D` | |
| Stop a playing film and go back to editing | `Esc` (or **✎ Edit** on the film's bar, or **Plan**) | |
| While a film plays, watch from the Director's view and move about | `V`, then drag, scroll, or `W A S D` | sticks and triggers |
| Step through time | `←` `→` (with `Shift`: 1 second) | |
| Delete the selected keyframe | `Delete` | |
| Nudge what is selected half a meter | `Ctrl` + arrows (with `Shift`: up and down) | |
| Practice the planned shot | | `G`, or D-pad up |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` | |
| Move | | `W` `A` `S` `D` |
| Up / down, turn | | `Space` / `Shift`, `Q` `E` |
| Tilt camera, zoom | | `↑` `↓`, `Z` `X` |
| Record a flight | | `R` |
| Show or hide the controller picture | | `H` |

### Game controllers

Connect a controller by USB or Bluetooth, then press any button on it once so the browser notices it. In Fly mode,
pick a layout in the bar under the picture (button names are PlayStation / Xbox):

| | Game style (default) | Drone remote |
|---|---|---|
| Left stick | Move: forward, back, slide sideways | Up / down and turn |
| Right stick | Look: turn, tilt the camera | Move |
| R1 / RB, L1 / LB | Up, down | Tilt camera up, down |
| R2 / RT, L2 / LT | Zoom in, out | Zoom in, out |
| ✕ / A | Drop a keyframe | Drop a keyframe |
| △ / Y | Start / stop recording | Start / stop recording |

**⚙ Controller settings** in the same bar (in Plan mode too) has sensitivity for moving, looking, and zooming (100% is the standard feel), "Invert
look", small rumbles with their own strength, and a live picture of the sticks and triggers. These are remembered on your computer, not in the film.

**DualSense triggers:** with the controller on a USB cable, in Chrome or Edge, "Connect the triggers" makes L2 and R2
push back like a spring and rattle when the lens can go no further. Over Bluetooth everything else works, but not
that. Tried on one real DualSense, in Fly mode.

## For developers

Plain JavaScript modules, no build step, two dependencies kept in `web/vendor`: [three.js](https://threejs.org) (MIT, with its sky
shader and camera controls) and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT), which is loaded only when a place is
mapped from a video. The network it runs, [Depth Anything 3 small](https://huggingface.co/depth-anything/DA3-SMALL) by ByteDance Seed
(Apache 2.0), in [this form for browsers](https://huggingface.co/onnx-community/depth-anything-v3-small), is fetched on request and is
not part of this repository.

- [DESIGN.md](DESIGN.md): the whole design, architecture, and roadmap.
- [docs/FLIGHT-PLAN-FORMAT.md](docs/FLIGHT-PLAN-FORMAT.md): the open file format drones read.
- [docs/ADAPTERS.md](docs/ADAPTERS.md): how to add support for another drone.
- [docs/AGENTS.md](docs/AGENTS.md): the MCP server and its tools.
- Tests: open `/tests.html` while Swoopera is running; every line should say `ok`. With Node installed, `node tools/test.mjs` runs the same checks from a terminal in about half a minute (`--all` lists every line).

## Map data

Real places are fetched from two public services on Amazon's servers, which see the area asked for: ground heights from the Mapzen/AWS terrain
tiles, and everything else from Overture Maps. The data is not part of this repository and has its own terms: © OpenStreetMap contributors,
Overture Maps Foundation (ODbL); land cover from ESA WorldCover 2021 (CC BY 4.0); ground heights from USGS, NOAA, Copernicus and
[national surveys](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Credit them in what you publish.

## Safety

You are the pilot. Swoopera's flight check is a helper, not a guarantee: it knows nothing about wind,
GPS error, how full your battery really is, power lines, or the trees you didn't draw. Follow the drone rules where you fly, keep the drone in sight,
and test new flight plans in a simulator or in an open field first.

## License

Copyright © 2026 [Lola Rosa Martinez](https://lola.art).

Dual-licensed under either of [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
Contributions are accepted under the same terms.
