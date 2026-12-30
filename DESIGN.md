# Swoopera design

## The idea

Filmmakers think in shots: "circle her slowly as the sun sets", "start on his face and pull back to show the valley".
Drones think in coordinates, speeds, and gimbal angles. Swoopera sits between the two. You design the shot the way
you'd describe it, you see the picture before anything leaves the ground, and Swoopera writes the numbers.

Three promises shape every decision:

1. **No jargon needed.** Height, not altitude AGL. "Keep camera on Hero", not ROI. Lenses in the millimeters
   photographers already know. Problems explained in sentences, with the fix.
2. **What you see is what the drone will shoot.** The preview uses the real field of view for the lens and frame shape.
3. **Open at both ends.** An open project file, an open flight-plan format, and small adapters for each kind of drone.

## How a film is described

- A **film** (project) has a **set**, a **drone**, a list of **scenes**, and a list of **shots**.
- A **scene** is a bundle of shots with a name and its own light (time of day). Every shot names its scene, and
  the shots are kept in film order. A shot can carry the **transition** into it (cut, dissolve, dip to black or
  white), so the first shot of a scene holds the transition between scenes.
- Anything on the set can have a **route**: points to travel through, with a pace, pauses, a speed per point and,
  for things that fly, a height. A shot's **story clock** says how far into those routes it starts, which is how
  movement carries on from one shot to the next.
- The **set** is made of things: people, trees, buildings. Positions are in meters from the take-off point.
- A **shot** is a list of **keyframes**. A keyframe says: at this time, the drone is here, facing this way, camera
  tilted this much, zoomed this far. A shot can also **lock the camera** onto one thing on the set.
- Between keyframes Swoopera flies a smooth curve (cubic Hermite with Catmull-Rom tangents) that starts and ends at rest
  (unless the shot's `roll` says it is already moving at its start or end),
  because real aircraft can't start or stop instantly.

Coordinates: `x` east, `y` up, `z` south, in meters. Heading is compass degrees (0 = north). Tilt is 0 level,
−90 straight down. Lens is 35 mm-equivalent focal length.

## Architecture

```
web/
  index.html, styles.css   the screen
  js/model.js       what a project is: set pieces, drone profiles, frame shapes, lens math
  js/path.js        flight math: curve, sampling, flight check, walking subjects, simplifying a recorded flight
  js/terrain.js     locations: the landscape's shape, its trees and rocks, and a simple sun for time of day
  js/presets.js     ready-made camera moves
  js/film.js        scenes, the order of shots, transitions, and what lies over the picture while a film plays
  js/demo.js        the example film, "Home before dark"
  js/examples.js    the example gallery, and "The Shade Tree"
  js/gait.js        how people walk and run (knees, elbows, planted feet)
  js/films.js       "Your films": every film kept in the browser (IndexedDB)
  js/fixes.js       "Fix it" in the flight check: the smallest change that settles a complaint (pure)
  js/practice.js    practicing a planned shot by hand: where the plan is from here, and how close a flight came (pure)
  js/mp4.js         writes an MP4 file from compressed pictures and sound (pure)
  js/exporters.js   drone adapters (Swoopera flight plan, ArduPilot and PX4 missions, CSV)
  js/hair.js        hairstyles for the people on set, sculpted from a scalp, locks, buns, braids, and ribbons
  js/trees.js       trees grown from a recipe: bark-covered trunk and branches, foliage made of generated leaf, and needle pictures
  js/stage.js       3D drawing with three.js: landscape, sky and light, the set, drone, path, both views
  js/flightlog.js   reading a real drone's flight log (CSV), cutting a shot in two, smoothness settings
  js/outline.js     the shape of an imported 3D model as the flight check sees it
  js/clip.js        the camera solver: follows details through a movie clip and works out how the camera moved
  js/clipui.js      the screens for importing a movie clip (play and choose a part, watch it work, size and place)
  js/fly.js         flight simulator input: controller and keyboard
  js/app.js         the interface and the glue: lists, inspector, timeline, dialogs, undo, saving
  tests.html        checks for model, path, terrain, presets, exporters, and the clip solver
  tests2.js         more checks, run by tests.html: awkward flight logs, damaged films, and made-up shots, routes, and edits from a fixed seed
  vendor/           three.js (MIT)
serve.ps1           tiny local web server for Windows (localhost only)
tools/              for developers only: films a known shot in Swoopera and checks the clip solver against it (needs Node and Playwright)
```

`model`, `path`, `terrain`, `presets`, `film`, `demo`, `exporters`, `flightlog`, `outline` and `clip` are pure: no screen, no three.js. That is deliberate. They are the part a
drone, a command-line tool, or a different interface could reuse, and the part that must be right, so they are the
part with tests.

No build step and no framework: the files in `web/` are what the browser runs. Anyone can read them, and the app can
be hosted as a static site.

## Speed

Speed is a design goal, not a later optimization.

- **Draw only on change.** The render loop runs every screen refresh but draws nothing unless something moved
  (`dirty` flag in `stage.js`). An idle Swoopera uses no GPU time.
- **One canvas, two views.** The director's view and the drone camera are two rectangles of the same WebGL canvas,
  so the set lives on the GPU once.
- **Shared shapes and materials.** Ten trees are ten positions, not ten copies of a tree.
- **Reused buffers.** The path line updates in place and only reallocates when a shot gets longer.
- **Shadows on demand.** The shadow map is redrawn only when something on the set moves.
- **Pictures only when asked.** The film board's thumbnails are single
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
trees, lake, sky with clouds) at about 11 ms a draw, the coast at about 3 ms, and the desert under 1 ms, but those
readings were taken in a throttled test browser and were not consistent. "Measure drawing speed" in the Scene
panel now gives a number that can be trusted: it times 24 real draws, waiting each time until the graphics card
has finished, and reports both views, each view alone, and a draw with the shadows redrawn. It has not yet been
run on the author's computer; the target is under 16 ms for the alpine valley.

Next steps when sets get big: a web worker for the flight check, and level-of-detail for the terrain.

## Locations and light

A location is a landscape generated from a seed (`terrain.js`): rolling ground, mountains or mesas, water, and
scattered trees and rocks. The middle 60 m is always a flat meadow at height 0, so the set and the flight math stay
simple; beyond it `ground(x, z)` gives the height anywhere and the flight check uses it. Drone heights are always
measured from the take-off point in the meadow.

The sky is three.js's physically based sky with clouds. A time-of-day slider moves a simple sun (east at 6, south at
noon, west at 18) and the sun color, shadows, haze, and exposure follow. It is for choosing a look, not a forecast
of where the real sun will be.

## Recorded flights, scenes, and variations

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
no frame lines, numbers, or shot names. An exact, faster-than-real-time export would need the browser's video
encoder plus a file writer, which is a later step.

## Imported models: the file and the outline

A model file is too big for the film's autosave, so it lives in the browser's storage (IndexedDB). **Save** writes
the files into the `.swoopera.json` as text under `models` (`{ id: { file, data } }`, base64), and **Open** moves
them back into storage, so a saved film opens complete on another computer. A film with large models makes a
large file: about a third bigger than the models themselves.

For the flight check, a model is looked at from above through a grid of up to 20 × 20 cells; each cell keeps the
lowest and highest point of the model inside it (`outline.js`). The check asks whether the drone is inside a
filled cell, with a one-meter margin, after undoing the model's position, turn, and scale. So the outline follows
the plan and the roofline, and the space under an arch or a canopy stays open. It is stored on the thing as
`shape`, so it works even where the file is missing. Limits: one span per cell, so a model with two floors and a
gap between them is solid from the lower floor to the upper roof; cells are a twentieth of the model's longer
side, so a 400 m backdrop has 20 m cells.

## Camera moves from a movie clip

Built after 0.4. Load a clip, get back the camera's path, aim, and lens, and bring them in as a shot `source`, the
same way a flight log comes in. The existing tools then apply: Smoothness, knots, Bend, cutting, the faint
original line.

**It runs inside Swoopera, and it is written from scratch.** The first design was a separate Python helper built
on COLMAP. That would have meant installing Python, three packages, and ffmpeg before importing a single clip,
which is a wall for the people Swoopera is for. Learned solvers (ViPE, MegaSaM, VGGT) are stronger on hard footage,
but need an NVIDIA graphics card and download models whose licenses forbid commercial use. So the solver is plain
JavaScript in `web/js/clip.js` (pure, no dependencies, about 800 lines), the browser's own video player reads the
frames, and nothing is installed, downloaded, or uploaded. Training a network of our own was not seriously on the
table: the geometry of a moving camera is exact mathematics, and there is nothing a small home-trained network
would add to it. The door stays open for a stronger outside solver: anything that writes Swoopera's flight-log
columns (`time_s, east_m, north_m, up_m, heading_deg, gimbal_pitch_deg, focal35_mm`) already imports.

**How it works** (`clip.js`):

1. **Follow details.** Each frame is shrunk to 640 pixels and made gray. `createTracker` finds about 500 corners
   spread over the picture and follows each to the next frame (Lucas-Kanade on four sizes of the picture, with a
   there-and-back check that throws out anything that does not return to where it started). New corners replace
   lost ones. If nearly all are lost at once, the film has cut, and reading stops there.
2. **Key frames.** Frames that differ enough from the last one (the details have shifted about 3% of the width).
3. **Did the camera travel?** For pairs of key frames it finds the pure turn that best explains the shift. What
   is left over is parallax: the sign of travel. If there is never any, the camera only turned, and the result is
   a turn in place (a wide enough turn shows the lens too).
4. **Two views.** From the pair with the most parallax it finds the turn and the direction of travel together,
   starting from three guesses (all turn, no turn, roll only), because sliding sideways looks like panning. Flat
   ground can be explained by two different moves equally well; a third frame chooses.
5. **Grow.** Details get a place in space where two sight lines meet; each further key frame is placed from the
   details already known; and after each one, every camera and every detail are polished together (bundle
   adjustment: Levenberg-Marquardt with the details folded out, Huber weights so stray details count for little).
   If a key frame is too big a step, a frame halfway is solved first.
6. **The lens.** It is one more unknown in the polish. The solve is run from three lens guesses, three times
   apart. If two arrive at the same lens, it was measured. If not, the clip cannot tell (a camera that never
   turns, or flat ground filling the frame), a 30 mm lens is assumed, and the result says so. A zoom during the
   shot is solved only when asked for: one lens per key frame, held to a smooth curve.
7. **Every frame**, then a last polish with about a hundred frames in it.
8. **Into the set** (`placeClip`). "Up" is the direction none of the cameras' sideways axes lean into, since
   film cameras are held level. If the camera never turns, the flattest spread of details below it is taken as
   the ground; failing that the tilt is a guess and the screen says so. The size comes from the user: how far the
   camera traveled, or how high it started when the ground is in view.
9. **A second opinion.** A solve can fit its details closely and still be wrong: a flat wall filling the frame
   can be explained by two different moves. So the details are dealt into two piles that share nothing, each pile
   is solved on its own with the lens already found, and the two camera paths are compared (`report.steady`, the
   widest gap as a percentage of the path). Over 12%, or if a pile shows no travel at all, the result is marked
   as a rough sketch. This came from the first real clip, where one shot solved to under a pixel and was wrong.
10. **People** (`boxRoute`). A box the user drags round someone is followed by the middle motion of a grid of
   points inside it. Their head and feet give the camera's height above the ground in meters, whatever the size
   of the solve; their feet on that ground, frame by frame, give a walk with a pace for each stretch.

**Choosing the part** (`clipui.js`). The first screen plays the clip, and under it is a strip of small pictures
of the whole clip with the chosen part framed in orange. Drag on the strip to look through the clip, drag the
orange ends to trim, or use "Start here" and "End here" (I and O). While the screen is open a second, hidden player
runs through the clip at eight times speed, comparing 32 × 18 pixel pictures (`pictureGap`); a jump that stands
clear of the movement around it is a cut (`findCuts`), and each cut is then settled to the frame by looking
halfway again and again. The cuts are white marks on the strip, a double-click chooses a whole shot, and until a
part is chosen by hand the first whole shot is offered. Where the browser cannot report each picture it shows, the
clip is stepped through instead, which is slower.

**How well it works.** Measured only on footage filmed inside Swoopera, where the true camera is known, drawn by a
software renderer at 640 pixels wide (December 2026):

| Clip | Path, worst error | Aim | Lens |
|---|---|---|---|
| Orbit of the cabin, 54 m, 10 s | 1.3% of the distance | within 2° | 24.4 mm (true 24) |
| Same clip, blurred, noisy, and squeezed to 240 KB | 1.6% | within 2° | 24 mm |
| Flight over the meadow with a turn, 105 m | 0.7% | within 0.4° | 23.8 mm (true 24) |
| Following a runner at eye level, 22 m | 2.1% | within 1.1° | not measurable (no turn) |
| Pull-back at dusk, 87 m, no turn | 9% with the tilt guessed, 1.3% with it given | heading within 0.4°; tilt 5° off until given | 24.4 mm (true 24) |
| Turn on the spot, 55° | no path, as it should be | within 0.5° | 35 mm (true 35) |

The runner was placed within 1.6 m of where she really was over seven seconds, from a box dragged with the mouse.
A ten-second clip takes about twenty seconds to import in a headless browser.

**One real clip** (December 2026): a 48-second street montage filmed on a phone, 1920 × 840, H.264, sixteen shots
of two to four seconds, mostly slow pushes forward with a turn of a few degrees. There is no true path to compare
against, so these are sanity checks, not accuracy:

- All seventeen cuts were found, each within about a frame of where ffmpeg puts it. Looking through the clip took
  about 20 seconds in a headless browser.
- All sixteen shots went through without an error, in 7 to 25 seconds each. Thirteen came out as a traveling
  camera, two as a turn on the spot (a parked truck against a blank wall, and a look up at a tower), one as a
  rough guess (a dark stairwell with 95 details).
- The details miss by 0.4 to 1.3 pixels. Solved again from two separate halves of the details, twelve of the
  thirteen paths agree to within 0.3% to 7% of their length. The thirteenth, a tiled wall filling the frame, gave
  two quite different paths and is now marked as a rough sketch (it was not before; see step 9).
- Three shots were compared with the eye, frame against frame: forward down the alley and leftwards past the
  stairs match plainly; up and back under the theater sign is consistent with the picture. The rest were not
  compared this way.
- No shot showed its lens or its tilt: the moves are short and the camera hardly turns. So every one came in with
  a 30 mm lens assumed and the tilt guessed as level, including shots that plainly look upward. The screen says so.
- Eight shots carry the warning that the background barely shifts. Slow b-roll moves only a few centimeters.
- A woman walking down steps toward the camera was followed through all 34 frames from a dragged box. The box
  stayed on her but ended too small (113 pixels against about 155), and steps are not the flat ground the walk
  assumes, so her route is roughly placed at best.

**Honest limits.**
- **Accuracy on real footage is not known.** One real clip has been through it (above), and nothing broke, but a
  real clip has no true path to measure against. Rendered pictures are kinder than film: no motion blur, no
  rolling shutter, no lens distortion, no grain that changes from frame to frame. Expect real clips to do worse
  than the table, and short slow moves to give a direction and a rough shape rather than a measured path.
- The camera has to travel past things with detail on them. Sky, water, mist, crowds, and heavy blur leave nothing
  to follow. A dolly zoom is the worst case by design: the zoom is there to cancel the travel.
- A clip has no meters, no compass and, if the camera never turns, no certain "down". The size and the heading
  are asked for; the tilt is asked for when it is a guess.
- The lens is assumed to sit in the middle of the picture with no distortion. A cropped clip or a very wide,
  bulging lens breaks that. A zoom is not noticed by itself: the box has to be ticked.
- People are followed from the start frame only, by a simple tracker that loses them behind things. They stand on
  flat ground at the height the camera started over, so slopes put them off. Their walk is a path and a pace,
  not their pose.
- One shot at a time. Clips over 40 seconds are read at fewer frames a second.
- The clip plays beside the recreated shot only in the session that imported it: the film does not store the clip.
  The set is not the clip's location, so the comparison is of the move, not of the picture.
- "Check it by eye" shows whether the solved camera fits the picture. A wrong move can fit a flat wall too; only
  the second opinion catches that.

**A stronger solve, later.** For hard footage, an optional outside helper could still write the flight-log
columns: COLMAP through `pycolmap` (BSD) on any laptop, or NVIDIA's ViPE for those with an NVIDIA card (its code
is Apache-2.0, but some models it downloads are for non-commercial use only, so Swoopera must never bundle it).
Licences were read from the projects' own pages in December 2026 and should be read again before relying on them.

## Moves that stay live, checks, music, and the controller (after 0.4)

- **Live moves.** `shot.live = { id, P, target }` keeps the recipe of a preset. `refreshLive` rebuilds its keyframes
  whenever anything changes, so the drone keeps up with an edited route. A hand edit moves the recipe to `shot.was`.
- **Framing.** `shot.place = { x, y }` (each -1, 0, or 1) offsets the aim so that the subject sits on the thirds lines,
  worked out from the lens and the frame shape at every moment.
- **Checks.** `checkShot` has acceleration and upward tilt as well. `tripOf` tries take-off, the way there and back and
  the time in the air (against 70% of the drone's stated minutes). `checkView` casts a line from the camera to the
  subject and reports when it is blocked or they are out of the picture. The last two run after a change, not during a drag.
- **Take-off spot.** `settings.takeoff`, or the nearest clear level place. All exports are measured from it.
- **Cast by scene.** `thing.scenes` lists scene ids; absent means the whole film.
- **Music.** `music.js` finds one steady tempo by comparing the sound's rises with themselves at each spacing. Music
  that changes tempo needs marks tapped by hand. The file sits in the browser's storage, like models.
- **DualSense.** `dualsense.js` sends the trigger settings by WebHID over USB only: over Bluetooth a controller would
  have to be switched to a different kind of report, which could upset the browser's own reading of it. The report layout
  is from public descriptions; Lola felt it working on a real DualSense in Fly mode.

## Roadmap

**0.1:** set, presets, keyframes, drone-camera preview, flight simulator with recording, flight check, three
exporters, save/open, undo.

**0.2:** three locations with terrain, forests, water, and sky; light by time of day; walking subjects and the
Follow move; whole-film playback; recorded flights keep their original recording.

**0.3:** trees made of generated leaves, needles, and bark; weathered boulders; wind; import of flight logs
(CSV); cutting a shot into scenes; shaping a flown path (smoothness refit, a bend per knot); import of 3D models
(.glb) as props or backdrops.

**0.4 (now):** scenes as tabs, each with its own light; the film board with thumbnails, drag-and-drop order and
transitions; title cards; planned routes for people, cars, birds, bees, and models (pauses, speeds, heights, loops);
the story clock; people with hair, skin, and glasses; a cabin with lit windows; and a story as the example film.

Honest limits of 0.4: a dissolve melted from a still of the outgoing shot (since 2026-12-25 both shots play);
people move by simple rules (a walk, a jog, an idle sway, a turn of the head, joined hands), not by animation you
can edit; the cabin door opens by itself for anyone near it (it cannot be set by hand); the cabin has a furnished room, but the flight check still treats the cabin as one solid box, so a shot from indoors is flagged; transitions and title cards are for the preview and are not part
of any drone file; a scene changes the light and who is on set, but not the location (since 2026-12-28 it does).

**Next: flights as footage**
- Whatever flight log the author's Ruko produces, once there is one to look at (GPX, KML, SRT, JSON: done, on made-up files).
- Side-by-side variations of a shot, with the original shown behind them.
- Done since 0.3: a storyboard strip with a picture per shot; the film preview saved as a video. Since 0.4: a printable
  shot sheet, music, and marks on the film board. Still to do: draw a path on the ground with the mouse.
- **Camera moves from a movie clip:** built (see "Camera moves from a movie clip" above). Next: real footage with
  a known camera path (a drone clip with its flight log would do it); choose between the two answers on a flat
  wall instead of only flagging it; zoom into the strip for long films; follow people without a box being drawn;
  notice a zoom without being told.

**0.4 Real places**
- A satellite picture for a real location (its ground, buildings, and woods: done).
- Imported models (.glb): done since 0.3, an outline that follows the model for the flight check, and models that
  travel inside the saved film. Next: compressed files (Draco, Meshopt) and more than one span per outline cell.
- Take-off point picked on a map. No-fly zones and height limits drawn on the set.

**0.5 More cinematic light**
- Sun by real date, time, and place, so golden hour and shadow directions can be planned for a real shoot.
- Film lights on the set, using real lamp data (IES files).
- White balance and exposure controls on the drone camera; depth of field from aperture and focus distance.
- Bloom, color grades, and an offline high-quality preview render.
- Source notes: the author's `polartrace` project (MIT/Apache-2.0) has IES and EULUMDAT lamp-file readers and CIE
  color and color-temperature code that fit here. Its ray tracer is built for lens and polarization design, not
  for rendering scenes, so sun, sky, and soft shadows should come from three.js instead.

**0.6 Live drones**
- A live link to a drone or simulator (MAVLink over a small bridge) to upload a plan and watch telemetry on the stage.
- Swoopera reference firmware/companion app: an open drone-side player for the Swoopera flight plan, which flies the
  timed path exactly rather than approximating it with waypoints.
- More adapters (see `docs/ADAPTERS.md`).
- First real test drone: the author's Ruko. Consumer drones like it are flown from the maker's phone app and usually
  have no public programming interface, so the first step is to find out what its app can import (waypoints, a
  flight log) and, failing that, to use Swoopera as a rehearsal: fly the shot by hand from a printed shot sheet,
  then import the log and compare it with the plan.

**Later:** several drones in one shot with separation checks; a physics-based flight model with wind; virtual-reality
scouting; shared projects.

## Known limits in 0.3

- Not flown on a real drone. The ArduPilot file has been flown in ArduPilot's simulator (see the end); the PX4 file nowhere.
- Locations are invented landscapes, or real places from open map data. The building is one log cabin design. People are small stylized figures, simple on purpose, with nine sculpted hairstyles and a
  choice of hair color, skin, and glasses; their hair does not move as they walk. The cabin's evening glow is painted on (brighter materials and soft halos), not real light, so it does
  not light the people standing near it.
- Walkers move in straight lines at one pace and restart at the beginning of every shot.
- The sun is a simple model, not the real sun for a date and place.
- The flight check treats buildings and trees as upright boxes (imported models have a closer outline), does not
  know about scattered rocks, and knows nothing about wind. Its battery check is only
  the shot's length plus the way there and back against the minutes you typed in.
- Lens field of view uses the 35 mm-equivalent width; real cameras differ slightly by sensor and crop mode.
- Imported 3D models travel inside a film you Save, but not inside the browser's autosave, so "Save" is what moves
  a film between computers. Unreal's own materials and lighting do not carry over exactly. Tested with small
  hand-made models only, not with a real Unreal or Blender export.
- The preview video is recorded in real time by the browser, from a picture composed of the drone's view plus the
  film's fades, dissolves, and title cards. It was tested in headless Chromium (MP4, 1280 wide, looked at as
  frames), not yet in the author's browser, and not opened in an editing program. The title cards are drawn again
  for the video, so their type may differ slightly from the screen's.
- Flight-log import reads CSV tables. It has not been tried on a log from a real drone.
- Cutting a shot makes the drone ease to a stop at the cut, and walking subjects restart in the second part.
- Wind moves the trees but not their shadows.
- A desktop tool. It opens on a phone but is not designed for one yet.

## Shots that begin or end on the move, and "The Shade Tree" (2026-12-25)

`shot.roll = { in, out }` lets a shot begin or end at speed (Starts and Ends in the shot panel); absent means at rest,
as before. `wholeFlight` in `path.js` adds what a real drone then needs: a straight run-up from a standstill and a
straight run-out, both gentle for the chosen drone. The flight check looks at them and every export includes them. The
flight-plan file says which part is for the film (`film`), and so does the last column of the CSV; the MAVLink file does not, so the extra seconds are
simply trimmed in the edit. "Cut into two shots here" now flies straight through the cut.

"The Shade Tree" is one continuous path (`FLIGHT` in `examples.js`) divided over six scenes. The first version cut hard
between the years, and Lola's recording of it (a steady 30 frames a second, no hitch over 61 ms) showed why it felt
jerky: the camera was continuous but the picture was not. The tree doubled in size, the light jumped by hours, and people
changed places, all in one frame. So now:

- One tree grows through the film: `thing.grow = { to, start, time }` on the story clock, read with `sizeAt` (`path.js`).
- The sun travels: a scene may have `until`, the hour at its end; `hourAt` (`film.js`) gives the hour at any moment.
- People keep their places by the tree and melt from one age to the next.
- Dissolves are live: `melt` (`app.js`) draws the outgoing shot a moment past its end into the ghost layer
  (`stage.echo`). When two shots are `joined` (same place, both moving) both are drawn from the very same camera. This
  costs a second drawing for as long as the dissolve lasts, and applies to every film and to saved videos.
- Lola's second recording showed the price: the picture fell from about 30 to about 20 a second in every blend. So when
  two joined shots also share the moment of the story and the light, `stage.fuse(from, k)` does it instead: the set is
  drawn once and only the people and props that differ are drawn over it, faded (`shoot`; `FADE`, `shade` for their
  shadows). In the headless browser such a frame now takes as long as an ordinary one (it was 2.5 to 3 times). The old way
  remains for other dissolves ("Home before dark" has some). `quickCut` updates the panels one a frame, and `warm` draws
  everything once before a film starts, so nothing is built at a cut.
- People have knees, elbows, and ankles, and a stride of their own (`gait.js`, pure): a planted foot stays where it was put,
  the hips ride at a set height and the knee bends to fit. `thingAt().step` is how far through the stride they are, so
  the rhythm carries on evenly when the pace changes.

"The Getaway" is the opposite of "The Shade Tree": nine short shots of one continuous chase, all on one story clock, so
both cars carry on across every cut. The flight check passes for the generic cinema drone, but filming real moving cars
this close is a job for a closed set and a professional crew; nobody has flown it. Cars can have an open top
(`thing.open`), a driver (`thing.rider`, a person's look) and a cat beside them (`thing.cat`); only the roof has a
control in the app so far. In the desert, cars throw up dust: at most 22 soft puffs a car, worked out from the time
alone like every other pose, so scrubbing and recording show the same dust.

### Moving the Director's view

Every way of moving in (wheel, triggers) goes through `push` in `stage.js`. The point the view turns about is carried
along ahead, so there is no distance at which moving in stops. Near the ground only the downward part eases off, so the
view skims along instead of stopping. The same movements work while a film plays, on the big or the small Director's view.

### Polishing (2026-12-25)

- **Your films.** `project.id` names a film. `shelve` (`app.js`) puts the film on the shelf (`films.js`) a moment after each
  change, and before another film takes its place. An example or an empty film joins only once it is changed
  (`SHELF.born`). Opening an older file of a film already there gives it a new id, so it never overwrites the newer one.
- **Steady video.** `steadyVideo` draws each picture for its own moment and hands it to the browser's compressor
  (WebCodecs), and `mp4.js` writes the file: AAC sound, or Opus where the browser has no AAC. The frame loop stands aside
  meanwhile. The old recorder (`MediaRecorder`) stays as the second choice.
- **Even speed.** `shot.flow = { in, out }`: the keyframes say where, not when. `flowOf` (`path.js`) measures the path once
  into a table; `covered` turns time into a share of the way. `evenOut` writes the passing times back into the
  keyframes. A pause (two keyframes in one place) disappears when speed is even.
- **Fix it.** `fixIssue` tries changes on a copy and accepts one only if the real flight check agrees and nothing else goes
  wrong, apart from speed, which is settled last. The way there and back has its own (`findPad`), and so have the picture notes (`fixView`).
- **Flying with the actors.** `FLY` (`app.js`): rehearse, a 3-2-1 before a take, try again. `lookOut` runs the flight check on
  the drone's present place ten times a second. The warnings are for the simulator only; they do not protect a real drone.

### Second round (2026-12-25)

- **Practice a shot.** `practise` (`app.js`) flies the plan (`wholeFlight`) as a pale drone one second ahead of where you should be
  (`stage.setGuide`, `moveGuide`: the only helpers the drone's camera may see, and never in films or thumbnails). The ring
  is where the plan's camera points right now, the little map where the plan is. `practice.js` does the sums.
- **The whole shot.** `shiftShot` (`path.js`) moves, turns, or raises every keyframe and the kept recording. `S.selShot` is the shot
  with its handle showing. `nudge` is Ctrl and the arrow keys, for whatever is chosen; a run of presses is one Undo.
- **Drawing a route.** `S.draw`; `groundHit` in `stage.js` finds the ground under the pointer.
- **Words.** `scene.words = { big, small }`, `titleOf`; `settings.credits = { text, time }`, `creditsOf`, over the last shot. The screen
  (`#title-card`, `#credits`) and the video (`videoTitle`, `videoCredits`) are drawn separately: change both.
- **Music** has `fadeIn` and `fadeOut`; `loudness` (`music.js`) is the one place that decides the level.
- **One scene as a video**: `v.scope` is 'film', 'scene' or 'shot'. A scene on its own does not melt out of the one before it.
- **Back up all**: one file, `format: 'swoopera-films'`; `restore` never writes over a film that is already there.

### The drone file in a simulator (2026-12-25)

The mission file was flown in ArduPilot's own simulator (Copter 4.5.7, its standard settings, no wind): all 27 shots of the
three examples. Before that it had only been checked for its format, and flying it found faults no format check could:

- The heading was sent as an angle (command 115). At every waypoint ArduPilot first turns the nose to where it is going, so the
  camera swung up to 80 degrees away once a second. Now each stretch has a far-off point to look at (201).
- Straight waypoints a second apart made it brake at each one: 12.3 s for a 6.5 s shot. Now they are spline waypoints (82).
- Points closer than about 1.5 m are rushed through, or take three times too long with a wait at each. Now a slow part is one
  stretch, and the camera turns along it second by second (112).

As it is now: every flight takes off, flies the shot, and lands on its H. It stays within 1.3 m of the line (0.2 m on average),
the tilt within 3 degrees, the heading within 25 (34 in the straight-down shot; 3 on average). Slow shots take 10 to 25% longer than planned and the fast
chase up to 53%, because on its standard settings ArduPilot speeds up and brakes at about 1 m/s². **So people or cars moving
on cue will not be in step with the drone in a fast shot**; the export window says so. A tuned drone could do better; a real one has wind.
PX4 has no spline waypoints and gets straight ones, untested.

To run it again after touching `exporters.js`: `tools/mission-export.mjs`, then `tools/mission-fly.py` (developers only; needs
ArduPilot's source, built for its simulator, and pymavlink).

## A real place from a video (2026-12-26)

Lola: "take in a video of a space and use it to reconstruct a full map of the space and create this space within a programmable
scene", with an existing free package if one runs efficiently.

**What does the hard part.** Depth Anything 3, small (ByteDance Seed, Apache 2.0). Shown several pictures together, it gives the distance of every
point and where each picture was taken from. 105 MB, run in the browser by ONNX Runtime Web (MIT), on the graphics card (WebGPU) or
else the processor. Looked at and not used: Depth Anything 3 large (its makers' table says non-commercial), MapAnything (Apache form is 4.9 GB),
Pi3X and MoGe-2 (non-commercial), VGGT (commercial form on request), OpenMVS (AGPL), COLMAP, and Brush (free, but a separate program
to install, and Brush needs the camera positions first). The base size of the same network was a little better and three times slower.

**What Swoopera adds** (`space.js`, pure). A small network can only hold a few pictures at a time, so a walk has to be put together:

1. `spaceui.js` picks pictures by how far the view slides (`slide`), not by the clock, the sharpest of each few. This matters most of all: see the table.
2. `spacework.js` (a worker) shows the network groups of 8, three shared with the next group. Each group has its own size and direction.
3. `joinGroups` turns, moves, and scales every group so the shared pictures agree. `findLoops` finds places the camera came back to, those are
   shown to the network together as extra groups, and everything is settled again. This is what takes the bend out of a long walk.
4. `upright`: level from the way cameras are held and the flat surfaces, floor from the lowest broad level, walls squared to the map, size from
   the camera's height. One over the distance changes evenly across anything flat, which is how flat things are recognized.
5. `fuse` (signed distances in a grid), `surface` (surface nets), `paint`, and `dress` (each patch takes its colors from the picture that saw it best),
   `toGLB`: an ordinary .glb with one picture, unlit, because the light is already in the video.
6. `solidMap`: cells of about 20 cm, each solid, seen as air, or unknown. `walkedThrough` frees the air along the walk.

**Simple shapes** (`simple.js`, pure; Lola: "a simple reskin, with simpler geometries … get the general dimensions"). `simpleShapes` finds walls (tall piles
of upright surface, one height, corners joined, gaps under 1.1 m closed), a floor, and boxes for furniture (largest rectangles of one height). `skin` presses the filmed
surface near each face flat onto it as a new picture; unfilmed parts are filled softly from round about. `thing.look`: 'dressed', 'simple', or as filmed.
Made from the 3D file when first shown (`simpleOf` in `stage.js`) and not saved, so any place already built can have it. The flight check uses
the filmed map, not the simple shapes, apart from what a person has changed in them (see Rooms). Slanted and curved walls: see "Everything on the list".

**In the app** the place is an ordinary 3D model whose `shape.vox` holds the solid map (`isPlace`). `modelHit` uses it with a 0.4 m margin;
`checkShot` adds `unseen`; `tripOf` says plainly when a shot is under a roof. The location "Plain ground" gives it a bare floor.
Keyframe dots are smaller while a place is on the set.

**Measured** on real handheld footage with the true path known (TUM RGB-D, CC BY 4.0; for testing only, not in the repository):

| Footage | Pictures | Error along the path, before and after coming back |
|---|---|---|
| Round an office desk, 21 m | 60 | 0.20 m, then 0.06 m |
| Quick turn round a room, 16 m | 96 | 0.18 m, then 0.15 m |
| The same, too few pictures | 48 | 0.55 m, then 0.37 m: visibly bent |
| The same | 32 | useless |

Neighboring groups disagree more when this happens (`rough`, `worst`), and the result screen then says not to trust it. The floor was
found within 2 degrees of level. A 49 s video took a little over 3 minutes on a processor with four cores.

### Rooms

Lola asked what would make this feature soar. Trying it showed that a room could be built but hardly used: every ready-made move ended outside a
5 m office, unnoticed. So:

- **Moves that fit** (`rooms.js`). `paramsFor` gives a move sliders of a room's size; `fitMove` tries sizes, heights, directions, and arcs, biggest
  first, against the real flight check, and takes the first clean one, or the least bad (the dialog says so). In the test office, with the indoor
  drone, about half of the eight moves or more come out clean, depending on where the person stands.
- **Outside is a problem** (`left` in `checkShot`): if anyone on set, or any part of the shot, is in a mapped room, the rest should be too. Behind a wall
  there may be another wall that nobody filmed. `pullIn` shrinks a hand-made path toward a clear spot, and swings it round if that is not enough.
- **Indoor drone** (`pickDrone`): slow, 1 m from people, a 5 m ceiling; the distances go back when another drone is chosen, unless set by hand.
  With it the trip from the take-off spot is not checked, because indoors it is flown by hand; Export says the drone files are no use there.
- **Carrying**: `pickUp` notes who and what is in a room before it changes, `setDown` works out every place afresh from that note, so a long drag
  does not drift. It covers moving, turning, scaling, snapping (`snapRoom`, 10 cm between two rooms) and joining (`joinAt`).
- **Edits** (`reshape.js`) are kept on the thing as `shapes`, in the place's own meters. A moved shape remembers where it was filmed (`src`), and
  its picture still comes from there. Wiped patches are kept as spots, not as pixels, and filled by the same `fill` as unfilmed parts. `skin` keeps
  each face's pressed picture, so one change does not redo the room.
- **The flight check believes the edits** (`editsOf`): deleted, moved away, or cut open is free; added or moved to is solid. That is a choice: the person
  knows the room, the video may be wrong about it. The panel says so.
- **Before the long wait** `footage` judges speed, light, and sharpness from the quick first look. The limits lie between the test video and copies of it
  that were darkened, blurred, and sped up; no other real video has been tried. It only asks, it never refuses.

### Whole flats, tape marks, and doorways (2026-12-26, overnight)

- **Doorways come from the video** (`simpleShapes`): a stretch of wall 0.55 to 2.2 m wide, empty from knee to head, with floor seen on both sides,
  becomes a doorway marked `seen`. Before this, walking from room to room in one take drew a solid wall across every doorway. Tried on made-up flats
  with up to 6% noise: a true 0.9 m doorway came out 0.86 to 0.90 m, a 0.8 m one 0.68 to 0.70 m. The flight check goes on using the filmed map there
  until someone changes that doorway by hand.
- **The map shows the pictures from above** (`fromAbove`), so marks on the floor can be found and clicked. The office video happens to have two squares
  of tape on its floor, 3.05 m apart by the camera's true path; the map had them 2.83 m apart, and both can be clicked.
- **Several distances** (`bestSize`): the best size for all of them together, and how far they disagree. That number is also the honest measure of how
  bent a map is. In that office the distance between the squares and the camera's whole path disagree by about 6%.
- **How good is the 1.5 m guess?** On copies of one office with a known camera path, whole clips came out between 0.5% and 19% wrong, short parts of
  it up to about 18%, once more than double (a desk taken for the floor). So the screen says "can be a fifth out" and asks for a distance.
- **A doorway found in both videos is a check on size**: joining says so when its two widths differ by more than a fifth.
- **A joined doorway stays put** (`sharedDoor`, `around`) when either room is resized or turned.
- **Moves fit the space round the person** (`widthAt`), not the whole mapped flat: the clear width all round for an orbit, the longest clear line for
  the rest. The person must also be in sight. An orbit is now sized about ten times faster, by trying points of the circle first.
- **Fly through a doorway** (`throughDoor`, the `pass` tool): click an opening, and the shot runs straight through its middle from your side.
- **`settings.wallDistance`** (absent = 0.4 m, `WALLS`) is how close the drone may come to walls and furniture in a mapped place. At 0.4 m no ordinary
  doorway passes the flight check, on purpose: the map is only good to about 20 cm. 🔧 leaves a doorway shot alone rather than bend it away.
- **The shot sheet** measures indoors to a decimal, from the floor and the person or the room, and sends nobody to a take-off spot outside.
- **"How to film it"** (`filmGuide`) is reached from New, before there is a video; the advice used to come only after choosing one.
- **A trap worth knowing:** `body.dataset.tool` exists as soon as a tool has been used, so `closest('[data-tool]')` matched every click on the page and
  the flight check's 🔧 buttons went dead. Look for `button[data-…]`.

**Limits.** One unbroken take. Glass, mirrors, bare walls, and moving things confuse the network. What was not filmed is open, and unknown to the
flight check. The size is as good as the height or distance the person gives. The model is kept by the browser and saved inside the film file.
`serve.ps1` sends two headers (COOP, COEP) so the processor route may use several cores; without them it works, slower.

## Everything on the list (2026-12-28)

### Scenes in different places

`scene.location` (absent: the film's own) and `settings.spots[place]` = the drone, limits, and take-off spot there. Nothing asks which place it is in:
`atPlace(project, sceneId)` in `model.js` gives the film as it looks from that scene, and every check, export, and drawing gets that. A film in one place
is handed back as the very same object, so old films behave exactly as before. `withPlace` in `terrain.js` also puts the right ground under the math and
puts the old one back. `stage.js` keeps the last four landscapes built, so a cut between two of them only switches which one is shown.

### Real places from a map

- **Sources.** Heights: Mapzen/AWS terrain tiles (PNG, colors are numbers). The rest: Overture Maps' PMTiles, one huge file per theme of which only a few
  pieces are fetched. Both are free, need no key, and allow requests from a web page. `maptiles.js` reads PMTiles 3 and vector tiles in about 130 lines,
  which was less than a library and nothing to download. Overture removes old releases, so the newest is looked up each time. **It calls these tiles a way
  to look at its data, not a service**: if they move or change shape, `gatherPlace` in `realmap.js` is the one function to mend.
- **Packed into the film.** Heights every 8 m within 504 m and every 50 m out to 1700 m; outlines in decimeters. 60 to 175 KB (Manhattan is the largest
  tried: 2200 buildings). Nothing is fetched again. `placeWorld` turns it into the same shape as an invented landscape, so the rest of the app
  does not know the difference, apart from `scenery(id).real`.
- **Honesty.** A building without a height gets one from its number of floors, or its kind and size, and is marked as a guess all the way into the flight
  check's wording. Trees that are on the map stand where they are; woods are filled with made-up ones. Wires are checked generously: 8 m to the side and up
  to 5 m over an assumed 35 m (12 m for small lines). Missing wires cannot be warned about, so the dialog always says to go and look.
- **Drawing** (`landdraw.js`): one ground mesh with a painted picture for the middle, all walls in one mesh and all roofs in another. Roofs are flat.
- `metresPerDegree` (WGS 84) replaces the two different round numbers used before; at 500 m they were up to 3 m apart.

### Slanted and curved walls

`bends.js`, before the straight walls are looked for. Curved: pairs of surface bits whose directions cross at the same distance propose a circle, which is
then fitted. It counts only if the surface looks at the middle all along; three flat walls in a row also lie near a circle but look past it to alternate
sides. Slanted: planes are taken greedily by area, and those within 11° of x or z are left to the old code. They live in `shapes.bends` as a `line` seen from
above. Tried on made-up rooms with up to 1.5 cm of roughness (right every time), at 3 cm (one of five read a slanted wall and its neighbor as one curve), and
on two rooms put through the whole pipeline of `space.js`: a 2.26 m slanted wall came out 2.26 m. The real office gives exactly the shapes it gave before.
**No real slanted or curved wall has been filmed.** Doorways and joining still need a straight wall.

### Flight logs

`asTable` in `flightlog.js` turns GPX, KML, GeoJSON, JSON, SRT subtitles and "name: number" text into the table the old reader knows, so its care for gaps
and bad rows applies to all of them. Numbers without names are refused, not guessed. A Ruko's log was looked for: some of its models can export one, but no
description or sample of the format was found, so nothing is claimed about it.

## AI agents

An agent plans with the same functions the app uses, so there is one list of tools (`web/js/agent.js`) and three places it runs: in Node on a file, in the
open app, and in the tests.

- **`runTool` is pure.** It checks the input against the tool's schema, works on a copy, and puts the ground under the math back afterward, because the app
  is drawing with it. A tool that fails throws one plain sentence and the film stays as it was.
- **`tools/mcp.mjs` has no dependencies.** MCP over standard input and output is one JSON message a line; writing it out kept the promise of no packages.
- **The app is reached through the browser's own door.** A page cannot be called from outside, so it listens to the server (`/agent/jobs`, an event stream) and
  posts answers back (`/agent/done`). Only a page opened with the secret in its address is listened to, only this computer may ask, and the `Host` and
  `Origin` of each request are checked, so another website open in the same browser cannot get in.
- **Every change goes through `commit`**, so Undo, autosave, and Your films treat an agent like a person. The bar with Stop is always in sight while it works.
- **The agent can see.** `look` returns the drone's picture, or the set from any point with the path drawn. Numbers alone make dull shots.
- **Not agent tools:** importing videos, clips, models, music, and logs, the room tools, flying, and making the video. They need a person's files or eyes.
- **It cannot fly anything.** `export_plan` always says that no plan has been flown on a real drone, and names the shots that fail the check.

## Phones

The desktop layout keeps three things side by side. A phone has room for two, so the picture always stays on screen and one panel at a time
opens under it (beside it when the phone is on its side). It is a panel, not a sheet laid over the picture: a slider for the light or a person's
coat is useless if it hides what it changes. The bar at the bottom names what "Edit" would change, and counts what the flight check found.

- The markup is the desktop's. A few buttons are wrapped in `#menu`, which has `display: contents` on a desktop and so changes nothing there.
- A film plays with nothing else on the screen. iPhones cannot put this page in full screen, so the full-screen buttons are hidden there.
- Flying needs two thumbs: two sticks and four buttons, which mean what a controller's do in the layout chosen in the settings.
- A finger is wide: a tap within 22 pixels of a keyframe's dot counts, and a pinch is never taken for a tap.
- On a phone the set opens near whoever the shot is about; the wide opening view shows mostly empty ground in a narrow picture.
