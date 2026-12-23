# Skycrew design

## The idea

Filmmakers think in shots: "circle her slowly as the sun sets", "start on his face and pull back to show the valley".
Drones think in coordinates, speeds and gimbal angles. Skycrew sits between the two. You design the shot the way
you'd describe it, you see the picture before anything leaves the ground, and Skycrew writes the numbers.

Three promises shape every decision:

1. **No jargon needed.** Height, not altitude AGL. "Keep camera on Hero", not ROI. Lenses in the millimetres
   photographers already know. Problems explained in sentences, with the fix.
2. **What you see is what the drone will shoot.** The preview uses the real field of view for the lens and frame shape.
3. **Open at both ends.** An open project file, an open flight-plan format, and small adapters for each kind of drone.

## How a film is described

- A **film** (project) has a **set**, a **drone** and a list of **shots**.
- The **set** is made of things: people, trees, buildings. Positions are in metres from the take-off point.
- A **shot** is a list of **keyframes**. A keyframe says: at this time, the drone is here, facing this way, camera
  tilted this much, zoomed this far. A shot can also **lock the camera** onto one thing on the set.
- Between keyframes Skycrew flies a smooth curve (cubic Hermite with Catmull-Rom tangents) that starts and ends at rest,
  because real aircraft can't start or stop instantly.

Coordinates: `x` east, `y` up, `z` south, in metres. Heading is compass degrees (0 = north). Tilt is 0 level,
−90 straight down. Lens is 35 mm-equivalent focal length.

## Architecture

```
web/
  index.html, styles.css   the screen
  js/model.js       what a project is: set pieces, drone profiles, frame shapes, lens maths
  js/path.js        flight maths: curve, sampling, flight check, simplifying a recorded flight, metres <-> lat/lon
  js/presets.js     ready-made camera moves
  js/exporters.js   drone adapters (Skycrew flight plan, MAVLink waypoints, CSV)
  js/stage.js       3D drawing with three.js: the set, drone, path, both views
  js/fly.js         flight simulator input: controller and keyboard
  js/app.js         the interface and the glue: lists, inspector, timeline, dialogs, undo, saving
  tests.html        checks for model, path, presets and exporters
  vendor/           three.js (MIT)
serve.ps1           tiny local web server for Windows (localhost only)
```

`model`, `path`, `presets` and `exporters` are pure: no screen, no three.js. That is deliberate. They are the part a
drone, a command-line tool or a different interface could reuse, and the part that must be right, so they are the
part with tests.

No build step and no framework: the files in `web/` are what the browser runs. Anyone can read them, and the app can
be hosted as a static site.

## Speed

Speed is a design goal, not a later optimisation.

- **Draw only on change.** The render loop runs every screen refresh but draws nothing unless something moved
  (`dirty` flag in `stage.js`). An idle Skycrew uses no GPU time.
- **One canvas, two views.** The director's view and the drone camera are two rectangles of the same WebGL canvas,
  so the set lives on the GPU once.
- **Shared shapes and materials.** Ten trees are ten positions, not ten copies of a tree.
- **Reused buffers.** The path line updates in place and only reallocates when a shot gets longer.
- **Shadows on demand.** The shadow map is redrawn only when something on the set moves.
- **Cheap edits.** While you drag, only the current shot is recomputed and no lists are rebuilt; everything else
  waits until you let go.

Measured on an integrated laptop GPU (Intel UHD), the demo set draws both views in about 1.5 ms: roughly a tenth
of the time available at 60 frames a second.

Next steps when sets get big: instanced meshes for repeated set pieces, a web worker for the flight check, and a
spatial index for collisions (the check is currently every sample against every thing).

## Roadmap

**0.1 (now):** set, presets, keyframes, drone-camera preview, flight simulator with recording, flight check,
three exporters, save/open, undo.

**0.2 Moving subjects and whole films**
- People and vehicles that walk a path, so the camera can follow action.
- Play all shots back to back; a storyboard strip with a thumbnail per shot; export a preview video.
- Draw a path directly on the ground with the mouse.

**0.3 Real places**
- Import terrain and a satellite picture for a real location; import 3D scans and models (glTF).
- Take-off point picked on a map. No-fly zones and height limits drawn on the set.

**0.4 Cinematic light**
- Sun and sky by date, time and place, so you can plan for golden hour and see where shadows fall.
- Film lights on the set, using real lamp data (IES files).
- White balance and exposure controls on the drone camera; depth of field from aperture and focus distance.
- An offline high-quality preview render.
- Source notes: the author's `polartrace` project (MIT/Apache-2.0) has IES and EULUMDAT lamp-file readers and CIE
  colour and colour-temperature code that fit here. Its ray tracer is built for lens and polarization design, not
  for rendering scenes, so sun, sky and soft shadows should come from three.js instead.

**0.5 Live drones**
- A live link to a drone or simulator (MAVLink over a small bridge) to upload a plan and watch telemetry on the stage.
- Skycrew reference firmware/companion app: an open drone-side player for the Skycrew flight plan, which flies the
  timed path exactly rather than approximating it with waypoints.
- More adapters (see `docs/ADAPTERS.md`).

**Later:** several drones in one shot with separation checks; a physics-based flight model with wind; virtual-reality
scouting; shared projects.

## Known limits in 0.1

- Not flown on a real drone. The MAVLink export is checked for format only, not in a ground station or simulator.
- The set is flat ground with simple shapes. No terrain, no real locations.
- Subjects stand still.
- The flight check treats buildings and trees as upright boxes and knows nothing about wind or battery.
- Lens field of view uses the 35 mm-equivalent width; real cameras differ slightly by sensor and crop mode.
- A desktop tool. It opens on a phone but is not designed for one yet.
