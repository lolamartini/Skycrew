<p align="center"><img src="web/logo-wordmark.svg" alt="Skycrew: your camera crew in the sky" width="440"></p>

# Skycrew

**Your camera crew in the sky.** Skycrew is a free, open-source tool for designing drone camera moves for films,
without needing to be technical. Lay out your set, pick a move (orbit, reveal, dolly zoom…), see exactly what
the drone's camera will see, fly it yourself with a game controller if you like, and export a flight plan a drone can follow.

> **Status: early (version 0.4).** The planner, the camera preview, the flight simulator and the file exports work.
> Skycrew has **not yet been flown on a real drone**. Treat exported files as something to try in a simulator first.

## What you can do

- **Choose a location and a light**: an alpine valley with a lake and snowy peaks, a red desert canyon, or an island
  coast, each under a real sky with clouds. Slide the time of day from dawn through golden hour to dusk and the
  sun, shadows and colours follow.
- **Start from a story**: Skycrew opens with a 75-second example film, "Home before dark": four scenes and twelve
  shots about getting home before the light goes, told only with the camera. Take it apart to see how it is made.
  (New → "Home before dark" brings it back.) New also has "The Shade Tree": thirty seconds, sixty years, and one camera
  move that never breaks, though every cut jumps years ahead. And "The Getaway": a 42-second car chase across the desert,
  cut fast from every angle, with a good reason behind it.
- **Work in scenes**: a film is a row of scene tabs. Each scene is a bundle of shots with its own name and its own
  light, so one scene can be golden hour and the next blue hour.
- **See the whole film**: the Film tab is a board with every scene and a small picture of every shot. Drag shots to
  reorder them or move them between scenes, reorder scenes, and click the chip between two shots to choose the
  transition: cut, dissolve, dip to black or dip to white, and how long it takes. A scene can show its name as a
  title card.
- **Build your set**: people, trees, log cabins, cars, birds and bumblebees you drag around a meadow in the middle
  of the landscape. Give each person one of nine hairstyles (messy bun, long waves, plaits, space buns, curls…), a
  hair colour, skin tone, glasses (rose gold or big black frames) and an outfit (collar and buttons, a scarf, a
  pinafore, a smart coat with pearls); they face the way they walk and swing their arms and legs. The cabin has
  climbing roses and a porch, and its windows, lantern and fairy lights glow as the light goes.
- **Bring your own 3D models**: import a `.glb` file exported from Unreal Engine, Blender or another 3D tool as a
  prop or a whole backdrop. Scale it, turn it, and choose whether the flight check keeps the drone out of it. The
  check follows the model's outline, so the drone can pass under an arch. Models are saved inside the film file.
- **Wind**: switch on "Wind in the trees" and the forest sways. It is off to start with, because it makes Skycrew
  redraw all the time.
- **Plan movement**: give a person, car, bird, bumblebee or imported model a route of points. Set the pace, a
  different speed towards any point, a pause at a point, a delay before setting off, a smooth curve that eases in and
  out of stops, and whether it stops, goes round again or turns back. Things that fly have a height at every point.
  The editor lists when each point is reached.
- **Living things move by themselves**: people bounce and lean as they walk or jog, shift their weight and
  breathe when they stand, turn their heads to whoever is near, and take each other's hands when they stop face
  to face. The bumblebee bobs, beats her wings and has a face; the bird flaps and glides.
- **Keep a story going across shots**: every shot has a story clock, the moment in everyone's movement at which
  it starts. Set it by hand or press "Carry on from the shot before", and a run begun in one shot continues in
  the next.
- **Pick a camera move**: Orbit, Reveal, Follow, Push in, Crane up, Side slide, Bird's eye, Dolly zoom. Each is a starting
  point you can reshape.
- **See what the drone sees**: a live drone-camera view with the right field of view for the lens, your frame shape
  (cinema 2.39:1, 16:9, vertical 9:16…) and a rule-of-thirds grid. Swap it with the director's view any time.
- **Shape the move with keyframes**: a keyframe is "be here, looking like this, at this moment". Drag them in 3D,
  slide them along the timeline, change height and zoom. Skycrew draws the smooth flight between them.
- **Keep the camera on someone**: choose a person and the camera stays on them for the whole shot. "Place them" puts
  them in the middle or on any of the thirds lines, with headroom.
- **Moves that keep up**: a shot made from a camera move (Follow, Orbit, Push in…) works itself out again when the
  person's route changes, and its numbers stay adjustable. Moving a keyframe by hand ends that; one button brings it back.
- **Put the drone here** (or P): the drone goes where the Director's view is, looking the same way.
- **People and props by scene**: choose which scenes someone or something is on set in.
- **Music and marks**: add a sound file to the film, let Skycrew mark its beat (steady tempos only) or tap M as it
  plays. Keyframes snap to the marks. The music plays with the film, is saved inside the film file, and goes into the
  whole-film video.
- **Shot sheet**: a page to print for flying by hand, with pictures, a plan from above, and where the drone is every few
  seconds for each shot.
- **Fly it yourself**: Fly mode is a small flight simulator. Use a game controller or the keyboard, press Record,
  and your flight becomes a shot with tidy keyframes you can edit. The original recording is kept beside it, so you
  can duplicate the shot, try variations, and go back to what you really flew.
- **Import a real flight**: New shot → "Import a flight log" reads a CSV log (latitude, longitude, height, heading)
  and turns the flight into a shot you can edit.
- **Borrow a camera move from a movie clip**: New shot → "Import a movie clip" opens a video file (MP4 or WebM),
  watches how the picture shifts, and works out how the camera flew: its path, where it pointed, and the lens.
  Play the clip in the importer and pick the part you want: Skycrew marks the cuts on a strip of small pictures, so
  one shot out of a longer film is a double-click, and the orange ends trim it (Space plays, I and O set the start
  and end). The move comes in as a shot you can reshape like any other. Drag a box round a person in the clip and they come
  too, walking on your set as they did on screen. You tell Skycrew the size (how far the camera travelled), because
  a clip has no metres in it. Everything happens on your computer; the clip is not uploaded or copied into the film.
  It needs a camera that really travels past things with detail on them; see the honest limits in
  [DESIGN.md](DESIGN.md#camera-moves-from-a-movie-clip). Its accuracy has been measured only on clips filmed inside
  Skycrew itself, where the true camera path is known. On one real clip (a phone-filmed street montage) every shot
  went through and the answers held up when solved a second way, but nobody knows the true path of a real clip, so
  that is a sanity check, not a measurement. Every result is solved twice from different details, and the screen
  says so when the two disagree.
- **Turn a video of a real place into a set**: New → "A real place, from a video" (or "＋ Place from a video…" on the set) builds a room or a
  garden in 3D from an ordinary walk-through video. You get a coloured 3D set, a map from above, and your own walk as a first shot
  beside the video. People, shots and practice flights work inside it, and the flight check knows its walls and furniture to about 20 cm,
  and which parts the camera never saw. Film slowly, in one take, moving sideways as well as turning, and finish where you began.
  It has three looks: simple shapes wearing the pictures from the video, simple shapes in plain colours, or everything as filmed.
  A video holds no metres: give the camera's height, or, much better, click two points on the map and type the real distance. Bright tape
  marks on the floor, 2 m or more apart, are easy to find on the map; measure a second distance to see whether the map is bent. Doorways you
  walk through while filming stay open. The first time,
  Skycrew fetches the mapping tool (105 MB, once, from huggingface.co); your video never leaves your computer. Honest limits: it is a
  sketch, not a survey. Mirrors, glass, bare walls and moving people confuse it, the light is the light of the video, and it has not
  been used to fly a real drone. Under a roof there is no satellite positioning, so the drone files are for outdoors only.
- **Shoot inside a mapped room**: camera moves shrink to fit the room and the space round the person, the flight check says when a shot
  leaves the part that was filmed, and 🔧 brings it back in. There is a small, slow indoor drone to plan with. A tape measure corrects the
  size of a room at any time. Rooms filmed separately snap together, or join at a doorway you click on both sides; whoever stands in a room,
  and the shots flown in it, go with it. The simple shapes can be moved, resized, painted, deleted or added to, doorways cut, and smears
  brushed out of the pictures. "Fly through a doorway" makes a shot straight through an opening you click. The flight check believes those changes, so only change what is true of the real room. A finished map is kept
  until you use it, and a video that is too fast, dark or blurred is mentioned before the long wait.
- **Check an imported clip by eye**: on the result screen, "Check it by eye" plays the clip with green dots where
  Skycrew thinks things are; dots that slide about mean the camera is wrong. After it is added, the clip plays in
  the corner of the picture in step with the new shot (until you close the page; the clip is not saved in the film).
- **Near the hero**: the ◎ button (or N) brings the Director's view in close to the person a shot is about and
  keeps it with them as they move, in planning and while the film plays. Drag and scroll still turn and zoom.
- **Frame this and saved viewpoints**: double-click a person or prop (or press G) and the Director's view goes to
  it. Keys 1 to 4 jump to four viewpoints you save with Shift+1 to 4; they are kept with the film.
- **A walk round the screen** the first time the app opens (and from the **?** button), and a dot on **Save** when
  the film has changed since the last file.
- **Move the Director's view with the keys**: while planning, W A S D carry the view across the set, Q E turn it,
  R and C go up and down, Shift is faster. A game controller does the same (not yet tried on a real one). The **?**
  button lists every key.
- **Shape a flight**: on a flown or imported shot, a Smoothness slider redraws the path through fewer or more knots,
  from faithful to flowing. Add knots, drag them, and set each knot's Bend from "stop and turn" to "wide sweep". The
  flight as it was really flown stays visible as a faint line.
- **Cut a flight into scenes**: put the playhead on a moment and press "Cut into two shots here".
- **Watch the film**: ▶ Film plays every scene through the drone camera with its transitions and title cards;
  ▶ Scene plays only the scene you are in. Esc stops.
- **Storyboard**: a strip of pictures above the timeline, one per shot of the scene you are in. Click a picture to
  open that shot.
- **Save as video**: Export → Save as video (also under the picture and on the Film board) makes an MP4 file to share
  or drop into an edit. Where the browser can (Chrome and Edge), Skycrew draws the film one picture at a time, 30 for
  every second, so a slow computer takes longer but the video does not stutter. Otherwise it records the film as it plays. The film, or one
  scene of it, keeps its fades, dissolves, titles, credits and music; a single shot is the plain picture.
- **Titles and credits**: your own words over any scene, and credits at the end (Film board → Titles). Music can fade in
  and out.
- **Practise a shot**: in Fly, press **Practise shot** and chase a pale drone that flies your plan. Afterwards Skycrew says
  how close you came. Meant for getting ready to fly a shot by hand.
- **Flight check**: always in sight at the foot of the right-hand panel. Plain-language warnings when a move is too
  fast, speeds up too hard, tilts the camera too far, is too high, too low, too close to a person, or goes through a
  tree, a hillside or the forest, with the moment marked in red on the timeline. It also checks the take-off spot (the
  **H** on the set, which you can drag), the way there and back, and the time in the air. Amber notes say when the
  person a shot is about leaves the picture or is hidden behind something. A 🔧 button beside most of these tries the
  smallest change that settles it, and Undo takes it back.
- **Export for a drone**: the open Skycrew flight plan (for your own drone software), a mission file for drones
  that run ArduPilot or PX4 (experimental: the ArduPilot file has been flown in ArduPilot's simulator, neither on a real
  drone), or a spreadsheet.

## Run it

**Windows:** double-click `Start Skycrew.bat`. A small window opens (keep it open) and Skycrew appears in your browser.
Nothing to install.

**Anything else:** serve the `web` folder with any static web server and open it, for example
`python -m http.server --directory web 8780`.

Your film is saved in the browser automatically. Use **Save** to keep a `.skycrew.json` file you can back up or share,
and **Open** to load one. **Open** also lists **Your films**: every film you change is kept in this browser, so
starting another never loses the last. Clearing the browser's data removes them, so save a file of anything you care about; **Back up all** puts every film in one file. A saved file includes any 3D models you imported, so it opens complete on another computer.

If Skycrew feels slow, **Measure drawing speed** in the Scene panel tells you how long your computer takes to draw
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
| While a film plays, watch from the Director's view and move about | `V`, then drag, scroll or `W A S D` | sticks and triggers |
| Step through time | `←` `→` (with `Shift`: 1 second) | |
| Delete the selected keyframe | `Delete` | |
| Nudge what is selected half a metre | `Ctrl` + arrows (with `Shift`: up and down) | |
| Practise the planned shot | | `G`, or D-pad up |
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

**⚙ Controller settings** in the same bar (in Plan mode too) has sensitivity for moving, looking and zooming (100% is the standard feel), "Invert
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

- [DESIGN.md](DESIGN.md): the whole design, architecture and roadmap.
- [docs/FLIGHT-PLAN-FORMAT.md](docs/FLIGHT-PLAN-FORMAT.md): the open file format drones read.
- [docs/ADAPTERS.md](docs/ADAPTERS.md): how to add support for another drone.
- Tests: open `/tests.html` while Skycrew is running; every line should say `ok`. With Node installed, `node tools/test.mjs` runs the same checks from a terminal in about half a minute (`--all` lists every line).

## Safety

You are the pilot. Skycrew's flight check is a helper, not a guarantee: it knows nothing about wind,
GPS error, how full your battery really is, power lines, or the trees you didn't draw. Follow the drone rules where you fly, keep the drone in sight,
and test new flight plans in a simulator or in an open field first.

## Licence

Copyright © 2026 [Lola Rosa Martinez](https://lola.art).

Dual-licensed under either of [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
Contributions are accepted under the same terms.
