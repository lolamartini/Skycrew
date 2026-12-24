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

- A **film** (project) has a **set**, a **drone**, a list of **scenes** and a list of **shots**.
- A **scene** is a bundle of shots with a name and its own light (time of day). Every shot names its scene, and
  the shots are kept in film order. A shot can carry the **transition** into it (cut, dissolve, dip to black or
  white), so the first shot of a scene holds the transition between scenes.
- Anything on the set can have a **route**: points to travel through, with a pace, pauses, a speed per point and,
  for things that fly, a height. A shot's **story clock** says how far into those routes it starts, which is how
  movement carries on from one shot to the next.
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
  js/path.js        flight maths: curve, sampling, flight check, walking subjects, simplifying a recorded flight
  js/terrain.js     locations: the landscape's shape, its trees and rocks, and a simple sun for time of day
  js/presets.js     ready-made camera moves
  js/film.js        scenes, the order of shots, transitions and what lies over the picture while a film plays
  js/demo.js        the example film, "Home before dark"
  js/exporters.js   drone adapters (Skycrew flight plan, MAVLink waypoints, CSV)
  js/hair.js        hairstyles for the people on set, sculpted from a scalp, locks, buns, plaits and ribbons
  js/trees.js       trees grown from a recipe: bark-covered trunk and branches, foliage made of generated leaf and needle pictures
  js/stage.js       3D drawing with three.js: landscape, sky and light, the set, drone, path, both views
  js/flightlog.js   reading a real drone's flight log (CSV), cutting a shot in two, smoothness settings
  js/outline.js     the shape of an imported 3D model as the flight check sees it
  js/fly.js         flight simulator input: controller and keyboard
  js/app.js         the interface and the glue: lists, inspector, timeline, dialogs, undo, saving
  tests.html        checks for model, path, terrain, presets and exporters
  vendor/           three.js (MIT)
serve.ps1           tiny local web server for Windows (localhost only)
```

`model`, `path`, `terrain`, `presets`, `film`, `demo`, `exporters`, `flightlog` and `outline` are pure: no screen, no three.js. That is deliberate. They are the part a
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
- **Pictures only when asked.** The film board's thumbnails and the outgoing picture of a dissolve are single
  frames copied from the drone view, one at a time, and kept until the shot changes. Fades and title cards are
  plain page elements over the picture, touched only while a film plays.
- **Cheap edits.** While you drag, only the current shot is recomputed and no lists are rebuilt; everything else
  waits until you let go.

- **Instanced forests.** A thousand trees are one shape drawn a thousand times in a single call; only the nearby
  ones cast shadows.
- **Storyboard pictures one at a time.** A shot's picture is retaken only when something it shows has changed, and
  the stage takes at most one per frame, in a corner of the main canvas that the normal draw then covers.
- **Landscape built once.** The terrain is generated from a seed when the location changes, never per frame. The
  forest has a coarse grid so the flight check can ask "is there a tree here?" without looking at every tree.

An earlier reading on an integrated laptop GPU (Intel UHD) put the alpine valley (3.4 km of terrain, 1,100 detailed
trees, lake, sky with clouds) at about 11 ms a draw, the coast at about 3 ms and the desert under 1 ms, but those
readings were taken in a throttled test browser and were not consistent. "Measure drawing speed" in the Scene
panel now gives a number that can be trusted: it times 24 real draws, waiting each time until the graphics card
has finished, and reports both views, each view alone, and a draw with the shadows redrawn. It has not yet been
run on the author's computer; the target is under 16 ms for the alpine valley.

Next steps when sets get big: a web worker for the flight check, and level-of-detail for the terrain.

## Locations and light

A location is a landscape generated from a seed (`terrain.js`): rolling ground, mountains or mesas, water, and
scattered trees and rocks. The middle 60 m is always a flat meadow at height 0, so the set and the flight maths stay
simple; beyond it `ground(x, z)` gives the height anywhere and the flight check uses it. Drone heights are always
measured from the take-off point in the meadow.

The sky is three.js's physically based sky with clouds. A time-of-day slider moves a simple sun (east at 6, south at
noon, west at 18) and the sun colour, shadows, haze and exposure follow. It is for choosing a look, not a forecast
of where the real sun will be.

## Recorded flights, scenes and variations

A shot can carry a `source`: the flight as it was actually flown, as raw samples `[t, x, y, z, yaw, pitch, focal]`.
The keyframes are a tidy, editable version of it. Today the source comes from the simulator; the same field is where
a real drone's flight log will land. This gives one route for three things:

- **Import a real flight:** read the drone's log into `source` samples, then simplify to keyframes.
- **Plot scenes from a flight:** cut a long source into several shots by marking in and out points on it.
- **Prototype variations:** duplicate a shot, reshape its keyframes, and compare against the source (drawn as a
  faint line). "Back to the original recording" throws the edits away.

## Storyboard and preview video

The storyboard strip above the timeline shows every shot as the drone camera sees it halfway through. Clicking a
picture selects the shot. It can be hidden; the choice is kept per computer.

"Video" plays the film (or one shot) once through the drone camera and records the canvas with the browser's own
recorder (`MediaRecorder` on `canvas.captureStream`), at 1280 or 1920 pixels on the long side, as MP4 where the
browser can and WebM otherwise. While it records, the canvas is exactly the video's size and shows only the drone
camera. It records in real time, so a slow computer gives a video with fewer pictures a second, and the picture has
no frame lines, numbers or shot names. An exact, faster-than-real-time export would need the browser's video
encoder plus a file writer, which is a later step.

## Imported models: the file and the outline

A model file is too big for the film's autosave, so it lives in the browser's storage (IndexedDB). **Save** writes
the files into the `.skycrew.json` as text under `models` (`{ id: { file, data } }`, base64), and **Open** moves
them back into storage, so a saved film opens complete on another computer. A film with large models makes a
large file: about a third bigger than the models themselves.

For the flight check, a model is looked at from above through a grid of up to 20 × 20 cells; each cell keeps the
lowest and highest point of the model inside it (`outline.js`). The check asks whether the drone is inside a
filled cell, with a one-metre margin, after undoing the model's position, turn and scale. So the outline follows
the plan and the roofline, and the space under an arch or a canopy stays open. It is stored on the thing as
`shape`, so it works even where the file is missing. Limits: one span per cell, so a model with two floors and a
gap between them is solid from the lower floor to the upper roof; cells are a twentieth of the model's longer
side, so a 400 m backdrop has 20 m cells.

## Camera moves from a movie clip (design, not built)

The aim: load a clip, get back the camera's path, aim and zoom, and bring them in as a shot `source`, the same way
a flight log comes in. The existing tools then apply: Smoothness, knots, Bend, cutting, the faint original line.

**What comes out is a flight log.** The solver writes Skycrew's own spreadsheet columns (`time_s, east_m,
north_m, up_m, heading_deg, gimbal_pitch_deg, focal35_mm`) and Skycrew imports it with the reader it already has.
That keeps the heavy part outside the app and lets anyone swap the solver.

**Why a helper program and not the browser.** Solving a camera needs feature matching and a large least-squares
fit ("bundle adjustment"). Nothing that runs in a web page today does this well; a page can track points and guess
depth, which is enough for a rough preview but not for a path worth flying. So the solve is a small separate
program, `skycrew-track`, written in Python and run on the user's computer:

1. **Cuts.** Split the clip at every cut (PySceneDetect, BSD). Each piece is solved alone and becomes one shot.
2. **Frames.** Take 3 to 5 pictures a second (ffmpeg, called as a separate program). More adds time, not accuracy.
3. **Mask what moves.** People and vehicles confuse the solve, so their pixels are left out. First version: the
   user draws a box round the subject on one frame in Skycrew and the helper follows it; later a segmenter.
4. **Solve.** COLMAP (through `pycolmap`, BSD, installs on Windows with pip, runs without a graphics card) finds
   points that stay put in the world and the camera that explains how they slide across the frame.
5. **Zoom, separately.** No tool checked in December 2026 solves a zoom during the shot reliably; solvers assume
   one lens per clip. So the helper solves the clip in short windows, each with its own lens, takes a lens guess for
   a few single frames from a learned model (MoGe-2, MIT), and fits one smooth zoom curve through both. The curve
   comes into Skycrew as the `focal35_mm` column, where it can be redrawn by hand. When the background barely
   shifts, a zoom and a move toward the subject cannot be told apart; the helper says so and asks which it was.
6. **Scale and level.** A clip has no metres in it and no "up". In Skycrew the user answers two questions on a
   frame: "this is the ground" (three points, or the horizon) and "this is 1.7 m" (a person) or "the move covers
   30 m". The path is turned and stretched to match before it becomes a shot.
7. **An honest report.** How many frames were solved, how far the points miss by, and a plain warning when the
   result is weak: a camera that only turns on a tripod has no path to recover (it comes in as a turn in place); a
   crowd or water filling the frame leaves nothing still to follow.

**What it would need installed.** Python 3.10 or newer, `pip install pycolmap scenedetect opencv-python`, and
ffmpeg. That route is all BSD, MIT or Apache licensed and works on a laptop without a graphics card, at minutes
per shot. The lens guess adds PyTorch and a model download of a few hundred megabytes and is slow without a
graphics card, so it is optional and used on a handful of frames.

**A better solve for those with an NVIDIA graphics card** (or a rented one): NVIDIA's ViPE is the strongest
packaged tool found. It handles moving people itself and installs with pip, on Linux. It is a second, optional
backend writing the same columns. Caution: its own code is Apache-2.0, but some models it downloads are for
non-commercial use only, so Skycrew must not bundle it and must tell the user which licences apply. The same
goes for most learned alternatives (MegaSaM, VGGT, MASt3R, CoTracker): good research tools with weights that
restrict commercial use.

**In Skycrew itself:** "Import a movie clip…" beside "Import a flight log…" explains the helper and takes its
output file; a new alignment step (ground, scale) shows a frame of the clip; and the drone-camera view can show
the clip's frames beside the preview so the recreated shot can be compared with the original. Films are only
linked, never copied into the project, and the user is reminded that the clip itself may be someone's copyright
while a camera move is not.

**Order of building:** (1) the helper with cuts, frames and a one-lens COLMAP solve, checked against a clip
filmed in Skycrew itself (export a preview video of a known shot, solve it, compare with the shot it came from:
the video export makes this test possible); (2) alignment in the app; (3) masking; (4) zoom; (5) the ViPE backend.

Not verified: every licence above was read from the projects' own pages in December 2026 and should be read again
before anything is bundled; speeds are estimates; none of this has been run.

## Roadmap

**0.1:** set, presets, keyframes, drone-camera preview, flight simulator with recording, flight check, three
exporters, save/open, undo.

**0.2:** three locations with terrain, forests, water and sky; light by time of day; walking subjects and the
Follow move; whole-film playback; recorded flights keep their original recording.

**0.3:** trees made of generated leaves, needles and bark; weathered boulders; wind; import of flight logs
(CSV); cutting a shot into scenes; shaping a flown path (smoothness refit, a bend per knot); import of 3D models
(.glb) as props or backdrops.

**0.4 (now):** scenes as tabs, each with its own light; the film board with thumbnails, drag-and-drop order and
transitions; title cards; planned routes for people, cars, birds, bees and models (pauses, speeds, heights, loops);
the story clock; people with hair, skin and glasses; a cabin with lit windows; and a story as the example film.

Honest limits of 0.4: a dissolve melts from a still of the outgoing shot rather than playing both shots at once;
people move by simple rules (a walk, a jog, an idle sway, a turn of the head, joined hands), not by animation you
can edit, and they have no elbows or knees; the cabin door opens by itself for anyone near it (it cannot be set by hand); the cabin has a furnished room, but the flight check still treats the cabin as one solid box, so a shot from indoors is flagged; transitions and title cards are for the preview and are not part
of any drone file; a scene changes the light but not the location or the set.

**Next: flights as footage**
- Flight logs in the formats real drones write, beyond plain CSV, starting with whatever the author's Ruko produces.
- Side-by-side variations of a shot, with the original shown behind them.
- Done since 0.3: a storyboard strip with a picture per shot; the film preview saved as a video. Still to do:
  transitions and title cards in the saved video, a printable shot sheet, draw a path on the ground with the mouse.
- Scenes in different locations. Wing-beat animation. Music and sound markers on the film board.
- **Camera moves from a movie clip.** Load a clip, recover the camera's path and zoom from it, and bring it in as a
  shot source, the same way a flight log comes in, so a famous shot can be recreated and reshaped. The approach is
  designed in "Camera moves from a movie clip" above; nothing is built.

**0.4 Real places**
- Import terrain and a satellite picture for a real location.
- Imported models (.glb): done since 0.3, an outline that follows the model for the flight check, and models that
  travel inside the saved film. Next: compressed files (Draco, Meshopt) and more than one span per outline cell.
- Take-off point picked on a map. No-fly zones and height limits drawn on the set.

**0.5 More cinematic light**
- Sun by real date, time and place, so golden hour and shadow directions can be planned for a real shoot.
- Film lights on the set, using real lamp data (IES files).
- White balance and exposure controls on the drone camera; depth of field from aperture and focus distance.
- Bloom, colour grades and an offline high-quality preview render.
- Source notes: the author's `polartrace` project (MIT/Apache-2.0) has IES and EULUMDAT lamp-file readers and CIE
  colour and colour-temperature code that fit here. Its ray tracer is built for lens and polarization design, not
  for rendering scenes, so sun, sky and soft shadows should come from three.js instead.

**0.6 Live drones**
- A live link to a drone or simulator (MAVLink over a small bridge) to upload a plan and watch telemetry on the stage.
- Skycrew reference firmware/companion app: an open drone-side player for the Skycrew flight plan, which flies the
  timed path exactly rather than approximating it with waypoints.
- More adapters (see `docs/ADAPTERS.md`).
- First real test drone: the author's Ruko. Consumer drones like it are flown from the maker's phone app and usually
  have no public programming interface, so the first step is to find out what its app can import (waypoints, a
  flight log) and, failing that, to use Skycrew as a rehearsal: fly the shot by hand from a printed shot sheet,
  then import the log and compare it with the plan.

**Later:** several drones in one shot with separation checks; a physics-based flight model with wind; virtual-reality
scouting; shared projects.

## Known limits in 0.3

- Not flown on a real drone. The MAVLink export is checked for format only, not in a ground station or simulator.
- Locations are invented landscapes, not real places. The building is one log cabin design. People are small stylised figures, simple on purpose, with nine sculpted hairstyles and a
  choice of hair colour, skin and glasses; their hair does not move as they walk. The cabin's evening glow is painted on (brighter materials and soft halos), not real light, so it does
  not light the people standing near it.
- Walkers move in straight lines at one pace and restart at the beginning of every shot.
- The sun is a simple model, not the real sun for a date and place.
- The flight check treats buildings and trees as upright boxes (imported models have a closer outline), does not
  know about scattered rocks, and knows nothing about wind or battery.
- Lens field of view uses the 35 mm-equivalent width; real cameras differ slightly by sensor and crop mode.
- Imported 3D models travel inside a film you Save, but not inside the browser's autosave, so "Save" is what moves
  a film between computers. Unreal's own materials and lighting do not carry over exactly. Tested with small
  hand-made models only, not with a real Unreal or Blender export.
- The preview video is recorded in real time by the browser. It was tested in headless Chromium (MP4, 1280 wide),
  not yet in the author's browser, and not opened in an editing program.
- Flight-log import reads CSV tables. It has not been tried on a log from a real drone.
- Cutting a shot makes the drone ease to a stop at the cut, and walking subjects restart in the second part.
- Wind moves the trees but not their shadows.
- A desktop tool. It opens on a phone but is not designed for one yet.
