# Swoopera: notes for Claude

Swoopera is Lola's open-source drone film planner (MIT OR Apache-2.0). Read `README.md` (what it does) and
`DESIGN.md` (architecture, speed rules, roadmap) before changing anything big.

Lola is a researcher who has worked as a software developer for years. She hasn't made films yet: Swoopera is how
she plans to start. Technical detail is welcome, but the app itself is for creatives who aren't technical, so its
wording stays plain. Test changes yourself and say plainly what you couldn't test. Lola uses she/her.

## How it fits together

- `web/` is the whole app: plain JavaScript modules, no build step, no Node. `web/vendor/` holds three.js 0.188
  (`three.module.js` + `three.core.js`, OrbitControls, TransformControls, Sky), loaded through the import map in `index.html`.
- `model.js`, `path.js`, `terrain.js`, `presets.js`, `film.js`, `demo.js`, `exporters.js`, `flightlog.js`, `examples.js`, `gait.js`, `outline.js`, `clip.js`, `music.js`, `sheet.js`, `fixes.js`, `practice.js`, `mp4.js`, `space.js`, `simple.js`, `rooms.js`, `reshape.js`, `bends.js`, `maptiles.js`, `realmap.js`, `agent.js` are pure (no DOM, no three.js) and covered by `web/tests.html`.
  Keep them pure; add a test line for anything new.
- `stage.js` does all the drawing; `trees.js`, `hair.js` and `landdraw.js` make shapes for it and are the only other files that use three.js. For `stage.js`: Its speed rules are at the top of the file: draw only when
  `dirty`, one canvas for both views, shared geometry and materials, shadows redrawn only when the set changes.
  Lola asked for the engine to be fast: don't add per-frame work or allocations.
- `clipui.js` is the three screens of "Import a movie clip" (DOM only; the first has playback and the segment picker); `app.js` hands it the dialog and gets a finished move back in `addClipShot`.
- `agent.js` is what an AI agent can do with a film (`TOOLS`, `runTool`); `tools/mcp.mjs` offers it over MCP, and `agentlink.js` with `agentDoes` in
  `app.js` carries it out in the open app. A new tool goes in `TOOLS` and `RUN`. Guide: `docs/AGENTS.md`.
- `index.html` at the root is the front page for GitHub Pages (**not launched**: Pages is off until Lola says so); its pictures are in `docs/pictures`.
- `mapui.js` is the dialog of "A real place, from a map".
- `roomtools.js` is the four tools for mapped rooms (tape measure, join, change shapes, wipe).
- `spaceui.js` is the three screens of "A real place, from a video"; `spacework.js` is its worker.
- `app.js` is the interface. `light()` is the cheap update used while dragging; `commit()` records undo, saves to
  localStorage (`swoopera-project`) and redraws everything.
- `tools/` is for developers: `clip-truth.mjs` (the clip solver) and `mission-export.mjs` + `mission-fly.py` (the drone file in ArduPilot's simulator).
- `serve.ps1` is a static server on localhost (default port 8780, tries the next nine if busy).

## Testing

- Quickest: `node tools/test.mjs` runs every check of `tests.html` without a browser, in about 35 s (Node is at
  `%APPDATA%\fnm\node-versions\v26.15.1\installation\node.exe`; it is not on the PATH of the tools' shells). The pure modules import
  straight into Node, so a throwaway script that feeds them made-up input is the fastest way to hunt for bugs.
- `web/tests2.js` holds the property checks (made-up input from a fixed seed). A new pure function gets a line in `tests.html`; a new
  kind of input from outside (a file, a number box) gets its awkward cases in `tests2.js`.
- Start a test server on another port: `powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 -Port 8790 -NoBrowser`,
  open `/tests.html` (every line `ok`), then the app. Stop only the server you started.
- `window.swoopera` exposes `S`, `stage` and `derived` for checks from the console.
- The in-app test browser throttles animation frames when its pane is hidden, so playback and flying look slow
  there. Recording was tested by filling `S.rec.samples` by hand.
- Check new UI at about 800 px wide as well as full width.

## Rules

- Ask before downloads, commits, pushes and anything that changes GitHub.
- No private details (Lola's email, unpublished research) in commits, files or outside services.
- Drone-maker names and specs: the profiles are generic on purpose. Don't present numbers as a real product's spec
  unless checked against the maker's documentation.
- Be honest in the app and docs about what has not been flown on real hardware.

## Status (2026-12-30, latest: a layout for phones)

Lola asked for the app to work on a phone without changing the desktop view. How and why: DESIGN.md, "Phones".

- The phone layout is the last part of `styles.css`; `PHONE` in `app.js` asks the same media query, so change both together. `TOUCH` is any coarse pointer
  (tablets too): it brings the sticks in Fly, bigger handles and touch wording. New desktop rules go above that part, or they win over it.
- `#panels` is the bar at the bottom, `body[data-panel]` the open panel (`openPanel`), `#menu` holds the file buttons (`display: contents` on a desktop).
- `fly.touch` is the on-screen sticks; `sticks()` in `fly.js` gives them and a controller the same meaning in both layouts.
- Checked by script: every element of five desktop screens (Plan, Fly, Film board, Export, a film) sits where it did, at 1440 and 800 px.
- **Not tested: any real phone (speed above all, and Safari on an iPhone), saving a video on a phone, importing a clip or a place on a phone, tablets, the room tools by touch.**

## Earlier (2026-12-30: The Getaway first, AI agents over MCP, the front page)

Lola likes "The Getaway" best and asked for it to be the default, for pictures of the camera path to choose from, for full agent support, and for the
GitHub page to be prepared but not launched. How and why: DESIGN.md, "AI agents".

- The default film is `EXAMPLES[0]`, now The Getaway. A film already saved in a browser is still what opens there.
- The flight path is `ribbon()` in `stage.js`: strips that keep one width on the screen (it was a one-pixel line). Written only when the path changes.
  The box of what the camera sees (`frustum`) is a thinner one. Lola wants that box clearly visible in pictures: show it from the side, not head-on.
- README rewritten shorter, with pictures. The version is 0.5 in the README and in `tools/mcp.mjs`: keep them the same.
- The program was called Skycrew until 2026-12-30 (a drone filming company and a drone show app have that name). The repository is
  `lolamartini/swoopera`, lower case like Lola's others; Pages addresses care about the case. The old name stays only in
  `formerly.js` (and `spacework.js` for its cache), which moves what an earlier version stored in the browser to the new names, in opening films
  and backups saved as `.skycrew.json`, which are saved as Swoopera's from then on, and in `Start Skycrew.bat`, for older desktop shortcuts.
- The tagline is "Your whole film, in one fell swoop." (Lola's choice). The wordmark is outlines, not text, so it looks the same everywhere.
- The front page's "Turn a room into a set" waits for a picture: a frame of Lola's own room video beside the room in plain colours (the look with the
  video's pictures is too smeared for advertising).
- Pictures with a mapped place need the credit line beside them. Do not publish pictures of the test office: its video is from a research set.
- **Not tested: the MCP server on Windows (starting it, opening the browser), any client but Claude Code's connection check and a home-made one, the page on
  GitHub Pages itself (served from a folder here), `Start Swoopera.bat` while the MCP server holds port 8780, the wider path line on a real graphics card.**

## Earlier (2026-12-28: scenes in different places, real maps, slanted walls, more flight logs)

Lola asked for everything on the "could build later" list. How and why: DESIGN.md, "Everything on the list". 374 lines pass.

- **Places:** a scene has its own `location`; its drone, limits and take-off are in `settings.spots`. Never read `project.drone` or `project.settings` for a
  shot: use `atPlace`, `rigOf`, `droneOf`, `placeOf` (`model.js`) and `withPlace` (`terrain.js`). A one-place film is returned as the same object.
- **Maps:** `project.maps[id]`, made by `gatherPlace` and turned into a landscape by `placeWorld` (`realmap.js`). Call `knowMaps(project)` after anything that
  replaces the whole project (load, undo). Credit the makers wherever the data is shown (`CREDIT`).
- **Walls:** `shapes.bends` = `[{ id, line, h, color }]`; `kindOf(shape)` says wall, block or bend. Older films have no `bends`.
- **Logs:** a new format goes into `asTable` (`flightlog.js`) as a table with named columns.
- **Not tested: Lola's computer (speed of a big town above all), fetching a map straight from her browser (here it went through a stand-in for the network,
  with real answers from the real servers), a real slanted or curved wall on video, a log from any real drone, a flight at a real mapped place.**

## Earlier (2026-12-28: hardening and 61 more checks)

Lola asked for the current features to be polished and for many more test cases. 308 lines pass (247 before), in the browser and in Node.

- New: `tools/test.mjs` and `web/tests2.js` (see Testing). Run against the code as it was, 17 of the new lines fail.
- `upgrade` now calls `mend` (`model.js`): a film file with numbers that are not numbers, keyframes out of order or at one moment, empty
  shots, unknown things, bad scenes or settings opens anyway, and `openFilm` says what was left out. A good film is not changed by it
  (a test compares every example). Anything new that is stored in a film and would crash if it were nonsense gets a line in `mend`.
- `parseFlightLog`: empty boxes are "not known" and take the row before (they were read as 0), decimal commas with `;` or tabs, times in
  thousandths of a second found by their step, clocks like `00:01:12.5`, the date line, rows far from all the others left out.
- `angDiff` is right for any size of angle (it returned -280 for -1000); `poseAt` takes a time that is not a number as 0; `retime` keeps
  keyframes at different moments and ignores a length that is not a number; `splitAt` always gives two keyframes a part; `removeScene`
  takes whoever was on set only in that scene; `ago(NaN)` is ''.
- Looked at in the browser: the app at 1024 and 800 px, every top-bar dialog, the three examples shot by shot, every move from New shot,
  cut, copy, delete, a new scene, then undo and redo all the way; every number box with empty, negative, huge and text input; a messy log
  and three damaged films through the real Open and Import. No errors.
- **Not tested: Lola's computer, a real drone's log (the made-up ones copy the shapes real tools write), a real controller, the newer
  features that need a video or a phone (clip import, places from a video), motion at real speed.**

## Earlier (2026-12-26: overnight polish for mapping a whole apartment)

Lola asked for improvements until morning, with her mom's apartment as the first real use. How and why: DESIGN.md, "Whole flats, tape marks and
doorways". 247 lines pass.

- New: doorways found in the video (`doors[].seen`), pictures from above on the result map (`fromAbove`, `out.above`), several measured distances
  (`bestSize`, `job.known`), "Fly through a doorway" (`throughDoor`, tool `pass`, `doorShot`, `shot.door`), `settings.wallDistance`, `widthAt`,
  `sharedDoor`/`around`, `copyShape`, and Delete / Ctrl+D / Ctrl+arrows on the chosen wall or box (`tools.key`).
- Fixed: Delete with a box chosen removed the whole room; the flight check's 🔧 buttons went dead after any room tool was used; a video the
  browser cannot play now gets a page that stays, not a passing message; 🔧 no longer shrinks a shot to nothing.
- Everything in the app that listens for `[data-tool]`, `[data-video]` and so on: `body` carries some of these marks too, so say `button[data-…]`.
- **Not tested: Lola's computer, a real phone's file (HEVC above all), a real walk through several rooms (only made-up flats), a drone through a
  doorway.**

## Earlier (2026-12-26: rooms you can shoot in)

Lola asked what would make the video-to-place feature soar, then for all 11 tasks on the list. How and why: DESIGN.md, "Rooms". 237 lines pass.

- New: `rooms.js` (pure: moves that fit a room, `pullIn`, `pickUp`/`setDown` carrying, `beside`, `snapRoom`, `joinAt`), `reshape.js` (pure: edits of
  the simple shapes, kept on `thing.shapes`; `editsOf` is what the flight check believes), `roomtools.js` (the four tools: tape, join, shapes, wipe),
  drone profile `indoor` (`pickDrone` in `model.js`), flight check kind `left`, `footage` in `space.js`.
- A room is moved, turned and resized only through `carry(room)` … `setDown(S.project, CARGO)`; `commit` lets go of the cargo.
- Change `thing.shapes` only through `reshape.js`: every edit sets a new `rev`, and drawing and the flight check are cached by it.
- `spaceui.js`: a finished map stays on a shelf (`last-map` in IndexedDB) until it is in a film; `begin()` is the way in, not the file box.
- **Not tested: Lola's computer, two different real rooms joined (only the test office with itself), a phone video, the footage warnings on more than
  one real video and spoiled copies of it, the chime and keeping the screen on, a real drone indoors.**

## Earlier (2026-12-26: a real place from a video)

Lola asked for a video of a space to become a map and a set, with an existing free package if possible. How and why: DESIGN.md, "A real place from a
video". New: `space.js` (pure), `spacework.js` (worker), `spaceui.js` (screens), `web/vendor/onnx` (ONNX Runtime Web 1.31.1, MIT), location `plain`,
`addSpace` in `app.js`, `isPlace`/`shape.vox` in `outline.js`. 215 lines pass.

- The network (Depth Anything 3 small, Apache 2.0) is 105 MB, fetched from huggingface.co only on the button, checked by SHA-256, kept in Cache Storage.
  Do not swap in the large size: its makers call it non-commercial.
- A test server needs the two headers in `serve.ps1` for speed, and `.mjs` as JavaScript.
- Lola ran it on her computer with the test video: it works, start file included. She asked for simple shapes, and for them to keep the video's pictures:
  `simple.js`, `thing.look` ('dressed' for new places, 'simple', or as filmed).
- **Not tested: which engine her computer used and how fast, a phone video, outdoors, Careful on a long video, a real drone.**

## Earlier (2026-12-25: eleven more polishing tasks)

Lola asked for a second list "following the same guidelines", then "do all of them". The how is at the end of DESIGN.md ("Second round",
"The drone file in a simulator"). 193 lines pass.

- New: Practise shot (Fly; G, D-pad up; `practice.js`), 🔧 for the way there and back and for picture notes, ✥ Move the whole shot, East/North/Up
  boxes and Ctrl+arrows, ✎ Draw a route, music fades, own title words and end credits, one scene as a video, copy a scene, Back up all.
- The MAVLink export was wrong in ways only flying showed (camera swinging at every waypoint, twice the time). Rewritten and flown in ArduPilot's
  simulator: 27 of 27 shots. It is now two adapters, `mavlink` (ArduPilot) and `px4`; look them up by id, not by place in the list.
- `rate` of `wholeFlight` matters: the run-up is rounded to whole steps, so a 1 s plan and a 0.1 s plan start in slightly different places.
- **Not tested: Lola's computer, a real DualSense (D-pad up), practising at real speed with real hands, a real drone, PX4, wind, Mission
  Planner or QGroundControl themselves.** The Ruko's exact model is still not known; it probably cannot read these files.

## Earlier (2026-12-25: thirteen polishing tasks)

Lola asked for gaps in what Swoopera already does, a list first, then "do them all". The how is at the end of DESIGN.md
("Polishing"). 173 lines pass.

- Your films (`films.js`, the Open button), steady video (`mp4.js`, `steadyVideo`), a lens button on fixed-lens drones, CSV with
  run-up and a `part` column, even speed (`shot.flow`), "Fix it" (`fixes.js`, `repair`), turning speed in the Drone panel,
  rehearse / countdown / try again / warnings in Fly (`FLY`, `lookOut`; T, Backspace, □, ○), `dupThing` (Ctrl+D),
  controls for `grow` and `face`, Esc lets go, no text under 11 px, bigger framing grid.
- `poseAt(shot, at, …)`: `at` is the shot's time; with `flow`, `t` inside is a place on the path. Anything on the story clock
  must use `at`.
- **Not tested: Lola's computer, a real DualSense (rumble for warnings, □ and ○), AAC sound (the headless browser only had
  Opus), a whole-length steady video, a real drone.**

## Earlier (2026-12-25: looser Plan triggers, shots on the move, the example gallery)

Lola found L2/R2 stiff and limited in Plan, and asked for example films, starting with one new cinematic 30 s film.

- Plan triggers: no resistance (`feelFor` is for Fly only), even response, and `stage.roam` carries the point along
  within 9 m instead of stopping at 3 m.
- `shot.roll = { in, out }` and `wholeFlight` (`path.js`): see the end of DESIGN.md. Use `wholeFlight`, not
  `sampleShot`, for anything a real drone will fly. `splitAt` keeps the drone moving through the cut.
- `examples.js` (pure): `EXAMPLES` (the gallery in New: Open and Watch) and `shadeTree()`. Change `FLIGHT` or the cast,
  then rerun the tests: they check every shot of every example, and the joins.
- Set trees have `style` ('round' is Leafy) and `variant`; the sky's reflections are kept for eight hours of the day
  (`envs` in `stage.js`), so a second pass through a film's cuts does not rebuild them.
- Lola then asked for "Home before dark" to be updated and a third example. The first is recut from 118 to 75 s: every
  shot trimmed, most with `roll` so nothing stops at a cut; "The last steps" moved so Sam no longer hides Mira; the Lone
  pine is smaller (the wipe must stay under 0.4 s or the view check complains). The film saved in her browser is the old
  cut until she opens it again from New.
- "The Getaway" (`getaway()` in `examples.js`): desert, two cars, a cat. New car shape (`carShapes` in `stage.js`), with
  `thing.open` / `rider` / `cat`, and dust in the desert (`dust`, `PUFFS`).
- Lola recorded "The Shade Tree" and found it "not as smooth as you described it" (she loves the chase, and the couples
  holding hands in every example: keep both). Now: `thing.grow`/`sizeAt`, `scene.until`/`hourAt`, live dissolves (`melt`,
  `stage.echo`, `joined`), a calmer orbit, people who keep their places. See the end of DESIGN.md. Controls: "The light
  moves during the scene" in the Scene panel; `grow` has no control yet.
- She could not find MP4 export or the examples: video is now first in Export, on the Film board and under the picture
  ("Save as video"); an Examples button in the top bar (hidden under 1000 px, where New has them).
- Second round (two recordings from her computer): blends fell from ~30 to ~20 pictures a second, and "Mira looks really
  silly while running" (stiff legs, slow steps). Now `stage.fuse` (one drawing in a blend), `quickCut`, `warm`, and
  `gait.js` with knees, elbows and ankles (`rig.shins`, `fores`, `feet`). three.js ignores `blendAlpha` 0: keep it above 0.
- Third round (Lola: "Overall loving it!", four bugs): the Director's view can be moved during a film, big (V, `swapFilm`)
  or small (drag and scroll on `#pip`, `stage.turnBy`/`scroll`; the controller too). `filmFrom` brings the view from before
  the film back however it is left; Plan, Fly, "✎ Edit" and Esc all leave it. Letters walk the view only when it is the big
  one (`roam(dt, padOnly)`). `G.wide` in `gait.js` holds the arms clear of the dress (a test measures it). `push` in
  `stage.js` replaces OrbitControls' wheel zoom: no wall at the turning point, and near the ground it skims along.
- 160 lines pass. Looked at as stills, and blend frames timed in the headless browser only. **Not tested: motion at real speed, the triggers in Plan on her DualSense,
  a real drone, drawing speed with the dust, the hitch at each cut on her computer the first time the film plays.**

## Earlier: everything from the audit, and the controller settings (2026-12-25)

Lola asked for an audit, then for all of its suggestions, plus controller sensitivity and better use of the DualSense
triggers, with a free hand on design. 145 lines on `tests.html` pass.

- Architecture is in DESIGN.md ("Moves that stay live…"). New files: `dualsense.js` (WebHID and rumble), `music.js` and
  `sheet.js` (both pure). `path.js` has module state `setPicture(aspect)` beside `setWorld`: call both before sampling.
- `app.js`: `deepCheck`/`deepOf` (trip and view notes, cached by signature, run on commit), `toFix`, `dot`, `byHand(sh)`
  (call it before any hand edit of keyframes), `liveBox`, `droneHere`, `storyNow()` (use it, not `S.t + clockOf`),
  `autosave`/`OTHER` (two windows), `makeSheet`, `TUNE` and the music functions, `padDialog`, `PV` (New shot preview).
- Layout changes: `#checks` has its own fixed place at the foot of the right panel (it used to scroll out of sight);
  "On set" is above "Scene"; the shot and set lists scroll by themselves; "Invert look" moved into controller settings.
- Fixed: take-off beside the actor; MAVLink crossing the set at shot height and landing by return-to-launch; emptied
  number boxes becoming zero; the clock of recorded takes; viewpoint buttons staying lit; two windows overwriting each
  other; selecting a walker moving the playhead (dragging one mid-route now moves the whole route).
- Tested headless at 1440 and 800 px, with real mouse drags of the H and of a walker, a made-up click track, a video
  with sound, and a made-up controller.
- **Not tested: a real drone; the MAVLink file in a simulator or ground station; real music; printing on paper; whether
  picture and sound stay together in a video on a normal computer; speed on Lola's computer.**

- Then Lola tried it on her computer: triggers and rumble work on her real DualSense in Fly mode ("so extra. I love it").
  Fixed: leaving Fly kept the drone's view big, so the sticks seemed dead in Plan (`viewBefore`; a push of a stick or
  key now also brings the Director's view up). Rumble was too strong: `PAD.rumbleLevel`, a slider, 50% by default.

## Earlier: Near the hero (2026-12-24)

Lola found the Director's view "very zoomed out" while the film plays and asked for a way to snap near the hero.

- `stage.stayNear(x, y, z, dist)`: moves the orbit target and the director's camera together, so the angle and zoom
  chosen with the mouse are kept; with `dist` it first comes in to that distance. No allocations.
- `app.js`: `NEAR` (localStorage `swoopera-near`, off by default), `heroOf(shot)` (the thing the shot's camera is
  kept on, else the first person), `nearHero(snap)` called from the frame loop only when the pose changed,
  `toggleNear()`. Button `#near` under the view label, ◎ on the film bar, key N in both.
- Seen in the headless browser at 1280 px: planning view and the film's small Director's view both come in close
  and follow. Not tested: 800 px wide, Lola's computer, how it feels in motion (stills only), Fly mode.

Then (Lola: "do the things we can"; the drone waits until after Christmas, so simulations only for now):

- Preview video keeps the film's look: `startVideo` records from a composed 2D canvas (`v.out`), not the stage.
  `videoFrame(v, drew)` copies the stage picture when it has just drawn (`v.base`), then lays over it the dissolve
  ghost (`v.ghost`, the outgoing shot's last picture), dips to black or white, and the title card (`videoTitle`,
  drawn to match `#title-card`). Only the whole film gets these; a single shot is the plain picture. The stage's
  own `grab` is not used while recording (its sizes assume the window, not the video).
- Clip import, result screen: "▶ Check it by eye" (`eye()` in `clipui.js`) plays the chosen part at half speed with
  the solved points drawn through the solved cameras. Dots that slide mean a bad solve; dots that stick mean the
  camera fits the picture (a wrong move can still fit: that is what the second opinion is for).
- The clip beside its shot: `CLIPS` (shot id → object URL), `keepClip`, `syncClip` in `app.js`; `#clipside` is a
  small player at the top right of the picture, in step with `S.t`, shown in Plan mode for a shot imported this
  session. ✕ takes it away. Nothing is stored: it is gone after a reload.
- Tested headless: a 24 s three-shot film recorded to MP4 and looked at as frames (fade in, opening title,
  dissolve, dip to black, chapter line, fade out all present); both clip tools on the real clip at 1280 and 800 px;
  "Near the hero" at 800 px; 116 lines pass. The headless browser draws about one video frame every three seconds,
  so the recording there is a slideshow: **smoothness of the recorded video, and whether the title type matches
  the screen's on Windows fonts, are untested.**
- Could not do without Lola's computer or drone: the speed measurement, a real flight, a clip with a known path.

## UI audit (2026-12-25)

Lola asked for a usability audit, then for the Director's view to be movable by keyboard or controller without
Fly mode, and for ideas of my own.

- Roaming: `fly.roam(dt)` (`fly.js`; returns null while nothing is pressed, so nothing is redrawn) and
  `stage.roam(v, dt, groundAt)` (moves the orbit target and the director's camera together, follows the ground).
  Called from the frame loop in `app.js` only in Plan mode with the Director's view big, no film, board, video or
  dialog. W A S D move, Q E turn, R C up and down, Shift faster; controller: left stick moves, right stick looks,
  R1/L1 up and down, R2/L2 closer and further. Space and the arrows are left to playback. Moving lets go of
  "Near the hero". `#roam-hint` says so on the picture.
- "?" button (`#keys`, key ?) opens `keysDialog()`: every key and the controller in one list. Keep it in step.
- Fixed: "New" was hidden under 1100 px; the film bar's last buttons fell outside a narrow picture; colour
  swatches ran off the panel; a greyed-out Download now says why; the top bar fits at 800 px ("Export" short form).
- Tested headless at 1440 and 800 px with held keys. **Not tested: a real controller for roaming (no gamepad
  in the headless browser), how the movement speed feels, Lola's computer.**
- Then Lola asked for all five of my ideas (`app.js` unless said):
  - Click to select in the picture was already there (`onPick`); new is double-click (picture or "On set" list)
    and "⌖ Frame this" (`#frame-it`, key G): `frameThing`, `frameSelection`, hook `onFrame` in `stage.js`.
  - Saved viewpoints: `settings.views` (four of `{ p, t }` or null, kept with the film), `viewSpot(i, save)`,
    `renderSpots`, `stage.viewpoint()` / `stage.goTo(v)`. Keys 1 to 4 go, Shift saves; an empty one saves on click.
  - Walk round: `TOUR`, `tour(i)`, `#tour`; shown once (localStorage `swoopera-tour`), again from the ? dialog,
    never under an automated browser (`navigator.webdriver`). It blocks nothing. Keep `TOUR` in step with the UI.
  - `KEPT` / `markFile`: a dot on Save when the film differs from the last file saved or opened. `beforeunload`
    asks only when something would be lost: autosave failed, a model could not be stored (`loose`), or a clip is
    shown beside a shot (`CLIPS`). Models normally live in IndexedDB, so they are not a reason to ask.
  - Tested headless at 1440 and 800 px. Not tested: the leave-page prompt itself (needs a real person's click
    first in most browsers), real mouse double-click feel, Lola's computer.
- Audit findings not acted on are in the reply to Lola of that day (small hit targets on shot rows, 10 px text,
  no first-run guidance, ✕ deletes with only undo as the net, left panel needs scrolling to reach "On set").

## Earlier the same day (2026-12-24: the first real clip, and a picker for the part to import)

Lola sent a real clip (a 48 s phone-filmed street montage, 1080p H.264, sixteen short shots) and asked for it to
be tested, and for playback and an easy way to choose which segment to import.

- Picker (`clipui.js`, first screen): Play/Pause under the picture, a strip of small pictures (`#clip-time`,
  `job.strip`) with the chosen part framed in orange (drag the ends), a white line for the playhead (`job.now`),
  "Start here" / "End here" / "This whole shot", double-click a shot, keys Space, I, O, ←/→ (Shift 1 s). `scan()`
  plays the clip at 8× in a hidden second `<video>` (`requestVideoFrameCallback`; seeks if that is missing), finds
  the cuts (`pictureGap`, `findCuts` in `clip.js`, pure and tested) and settles each to the frame by bisection.
  Until `job.touched`, the first whole shot is chosen. The Start/End sliders are gone; `clipImport.choose(t0, t1)`
  sets the part from tests or the console. Boxes are drawn only on the first frame of the chosen part.
- Second opinion (`solveClip` wraps `solveWhole`): the details are split in two, each half solved with the lens
  found, the paths compared: `report.steady` (percent; `null` if a half shows no travel). Over 12% adds a note and
  sets `report.weak`. `opts.check: false` skips it. It adds roughly half again to the solve time.
- The real clip, through the real screens: all 17 cuts found; all 16 shots solve (13 paths, 2 turns on the spot,
  1 rough guess); halves agree within 7% on 12 of 13 paths; the tiled-wall shot (15.6 to 18.1 s) is the one that
  solved wrongly without a warning before the second opinion existed. No shot showed its lens or tilt (short slow
  moves), so all are "30 mm assumed, tilt guessed". Details and wording are in DESIGN.md ("One real clip").
- 116 lines on `tests.html` pass (about 28 s now). The earlier known-answer clips give the same errors as before.
- **Not tested:** accuracy on real footage (no true path exists for the clip), Lola's computer and browser, the
  picker with a real mouse or a touch screen, a clip of several minutes (the strip gets crowded; no zoom), clips
  from a phone as .mov / HEVC, playback while the tab is hidden, the Stop button mid-solve.
- The clip itself is not in the repository (it is someone's video).

## Earlier the same day (2026-12-24, after 0.4: camera moves from a movie clip)

Lola asked to import a movie clip and turn it into camera motion, and people's motion if possible, and left the
method open (from scratch, a trained network, or existing open-source tools). Built from scratch, inside the app:
no install, no download, nothing uploaded. The reasons and the method are in DESIGN.md ("Camera moves from a movie
clip"); read that before touching `clip.js`. The earlier Python/COLMAP helper design was dropped (it needed Python,
packages and ffmpeg on Lola's PC); learned solvers need an NVIDIA card and have non-commercial model licences.

- `clip.js` (pure): `createTracker(w, h)` (`push(gray)` per frame, `addBox`, `result(fps)`), `solveClip(clip, { focal35, zoom }, tick)`
  → `{ ok, mode: 'path' | 'turn', cams, points, report }`, `placeClip(sol, { travel | height | scale, by, tilt, heading, x, z, person })`
  → `{ samples, info, groundUnder }` (samples are flight-log shaped, y is height above the ground at the start),
  `boxRoute(clip, placed, box, clock)` → a thing's `{ x, z, walk, pace, delay }`. Camera convention inside the file:
  x right, y down, z forward. `report.lensSure` says whether the lens was measured or assumed (30 mm).
- `clipui.js`: New shot → "Import a movie clip…" (`#clipfile`). Reads frames by seeking a `<video>` at 12 a second
  (fewer over 40 s), 640 px on the long side. `window.swoopera.clipImport.job` is the import in progress.
- `app.js` `addClipShot`: the shot gets `source.kind = 'clip'` (the inspector's words come from `SOURCE_WORD`),
  starts at Smoothness 3, and followed people become things with `walk` routes (not `smooth`, to keep their timing).
- Fixed in passing: `stage.js` `vp` used the window's height while a video was being recorded, so a recording
  made in a window taller or shorter than the video was shifted up or down. It now uses the video's height.
- `tools/clip-truth.mjs` (developers only; Node and Playwright): films a known shot in Swoopera, solves it and
  prints the error against the true path. Rerun it after touching `clip.js`; the table in DESIGN.md came from it and
  from the same clips sent through the real screens as MP4 and WebM files (made with ffmpeg in the cloud session).
- Tested in headless Chromium (software rendering): 113 lines on `tests.html` pass (the clip lines take about 8 s);
  the import through the real file picker with a mouse-dragged box, at 1280 and 800 px wide, MP4 and WebM; a clip
  with a cut; a blurred, noisy, over-compressed copy; a turn on the spot; a blank clip (refused in plain words).
- **Not tested: any real film or drone footage** (only clips filmed inside Swoopera, which are kinder: no motion
  blur, rolling shutter, lens distortion or changing grain), Lola's computer and browser, clips from a phone
  (.mov / HEVC may not play in her browser), the Stop button mid-solve, a zoom through the screens (only in
  `tests.html`), cars and cats as followed things, more than one followed person, clips longer than 24 s.
- Known limits, also in DESIGN.md: a zoom must be ticked by hand; a camera that never turns cannot show its lens
  or its tilt (the screen says when these are guesses); people are followed from the start frame only and stand on
  flat ground; the clip is not shown beside the recreated shot.
- Ideas not built: show the clip next to the drone view to compare; follow people without a box (needs a detector
  model: a download, so ask Lola first); notice a zoom automatically; a "move the whole shot" tool for placing it.

## Earlier the same day (2026-12-24, version 0.4)

Lola asked for a cinematic default film that tells a story, scene tabs, and a film dashboard with scene bundles
and transitions; then, mid-task, for props, a motion editor ("even a bumblebee could have planned motion") and a
lead character who is a woman with a messy bun and glasses. It was built on a branch that lacked main's storyboard,
video, cabin, people and hair work; Lola then asked for main to be merged in. The merge keeps main's cabin, people
(`lookOf`) and hair, and both the storyboard strip and the Film board. Seen working together in a headless browser
(94 maths checks pass; software rendering, so no speed readings).

- `film.js` (pure): `project.scenes` = `[{ id, name, time, title }]`; every shot has `scene`; `project.shots` is
  kept in film order by `tidyFilm` (called in `commit` and on load; older films become one scene). `shot.into` =
  `{ kind: 'dissolve' | 'fade' | 'white', time }` (absent = cut); `settings.ending` is the film's fade out.
  `overlayAt` gives the black/white/ghost/title levels for a moment of playback. The light is per scene
  (`scene.time`); `settings.time` is only the default for old films.
- `demo.js` (pure): `demoFilm()` builds "Home before dark" (4 scenes, 12 shots; Mira, Sam, a bumblebee, a bird).
  A test checks every shot passes the flight check; rerun it after touching routes or the cabin. Lola asked for it to be the default: the first time this version runs in a browser (localStorage `swoopera-seen` is not `SEEN_NOW` in `app.js`) it opens, whatever was saved; a film of the user's own is copied to `swoopera-project-before-0.4` and offered under New as "Your earlier film". Storage is per port, so a server on another port shows another saved film. An untouched 0.3
  starter film found in storage is replaced by it, with a copy kept in localStorage `swoopera-project-before-0.4`.
- Motion (`path.js`): `thing.walk` points may have `y` (height above ground), `wait`, `pace`; the thing may have
  `y`, `delay`, `smooth`, `repeat` ('once' | 'loop' | 'ping'). `routeOf(th)` gives legs and arrival times and is
  cached per thing; `thingAt` returns `{ x, z, y, heading }`. `shot.clock` is the story clock: pass
  `t + shot.clock` wherever a time goes to `thingAt`/`aimAt`/`stage.setPose`/`stage.sync` (samples carry it as `w`).
- New kinds in `KINDS`: `car`, `bird`, `bee` (`air`: has heights; `soft`: flight check ignores it). People use
  main's `lookOf(thing)` fields (`figure`, `hair`, `hairColor`, `skin`, `glasses`); Mira has `hair: 'bun'` and
  glasses. Movers face their heading; things face north at `turn` 0, except the cabin, whose porch faces south at
  `turn` 0 (the example film's cabin has `turn: 270`, porch to the east). `stage.js` rebuilds a thing's mesh when
  `sigOf(th)` changes. `thingAt` also returns `moving` and `dist`; `placeThings` uses them for the walking stride,
  so people stand still while they wait. An outline is used by the flight check only for a model that stands still.
- App: `S.sceneId` is the scene tab, `S.board` the Film board, `S.playAll` is `'film'`, `'scene'` or false.
  Two picture-takers in `stage.js`: `snapshot(canvas, pose, aspect, t)` is main's queued one (storyboard strip);
  `grab(canvas)` copies the drone picture as it is now (Film board thumbnails, dissolves) and draws a frame, so
  never call it every frame. Two boards in `app.js`: `renderBoard` is the strip (`#board`, `body[data-board]`,
  shows the shots of the current scene, takes no pictures while a film plays or records); `renderFilm` is the Film
  board (`#filmboard`, `body[data-filmboard]`), with thumbnails made one per frame from `thumbQueue` while open.
- Preview video: at first the picture only; since later on 2026-12-24 the whole-film video has the transitions and title cards (see the latest status).
- Later the same day (Lola: a cuter bee with a face and smoother flight, Sam a woman, "she is a lesbian", the two
  walk into the cabin as the camera pulls out, "watch back the movie", things "feel stiff", wings should flap):
  - `path.js`: a `smooth` route has 24 cuts a leg, eases in and out of each run between pauses (`r0`/`r1` on legs),
    arrives at and leaves a pause in a straight line, turns gradually (`h1`), keeps its arrival heading while it
    waits and turns in the last 0.9 s. `thingAt` also returns `speed`.
  - `stage.js`: people are jointed (`userData.rig`: `fig`, `top`, `head`, `legs`, `arms`); `placeThings` works out
    every pose from the time alone: walk and jog (bounce, lean, arm swing), idle (breathing, weight shift), heads
    turn to the nearest person within 10 m or bee within 5 m, and two people standing face to face within 1.3 m
    hold hands. People have a smile and eye highlights. The bee has eyes, cheeks, a smile, antennae and feet;
    `userData.body` bobs and `userData.wings` beat. The bird's wing flaps by `scale.y`. Standing people now make
    the stage redraw whenever the time changes (playback, scrubbing), never when idle.
  - Film: Sam is a woman; they meet 0.95 m apart and hold hands; at story clock 104.5 (`HOME`) both
    walk up the porch and in through the door (the cabin's door is its own mesh on a hinge, `userData.door`; `placeThings` swings it open for any person within about 2.5 m of the doorway and shut behind them; a glowing panel behind it is the lit room). A change of `pace` on a smooth route ramps in over the first third of the leg. Smiles and cheeks are `geo.grin` / `geo.cheek` / `geo.cheekBig`, drawn on the surface of the head so they hold from every angle. Later (Lola: hands "don't touch right", the kitty should "do kitty things and follow them into the house", they "walk into a white wall", design the inside): the cabin has a room (`room` list in `cabin()`, `roomMat` is an unlit material with the lamp's shading painted into vertex colours; floor 0.21 m, 5.9 × 4.5 m: rug, fireplace under the chimney, armchair, bookshelf, bed with a quilt, table for two, cat cushion at local (0.75, -0.75)); the front logs leave a doorway; each cabin has ONE real `PointLight` (no shadows) so people indoors are lit — the only exception to "no real lights". New kind `cat` (soft; sitting and trotting poses in `userData.cat`; washes a paw, watches the nearest person); the cabin's built-in porch cat (`userData.porchCat`) hides when the film has a `cat` thing; doors open for cats too. `thing.face` (compass degrees): the heading it turns to once its route has ended (no field in the editor yet). Holding hands: each arm is aimed at the midpoint between the two people. Biscuit is the cat. Lola asked for no indoor scene in the film ("I like it as is"): the last shot is unchanged, the room is only glimpsed through the door. Indoor camera work is not supported by the flight check (the cabin is one solid box to it). Later still (Lola: the bee "looks confused", should look at Sam then wait for Mira, and flutter round the house at the end; hands "abruptly jump up"; they "walk through the kitty"; title cards only on parts 1 and 4 "weird"): `thingAt` also returns `still` and `until` (seconds since it stopped / before it moves again); hands rise and let go with them. A hovering bee turns to the nearest person within 8 m, or to anyone walking towards her within 30 m. Marigold's route: Mira, then Sam's side, the meeting, the window, then laps of the cabin to the end. Biscuit waits north of the path and goes round the pair indoors. Title cards: the film's first scene shows the film's name with the scene beneath (`#title-card.opening`); every other titled scene is a small chapter line bottom-left (`.chapter`); all four scenes of the example have titles. After that (Lola: legs clip the dress when running, Sam's head "pointed weird" then "snaps up", the door shut on the kitty): women's stride is capped by `rig.reach` (0.52 rad) and the dress hem is wider; a person's gaze blends between the nearest bee and the nearest person (the person takes over from 10 m to 7 m) instead of jumping; Biscuit sets off at `HOME + 7.5` so the door never closes between Mira and her (simulate the door's opening over time after touching those routes). Lola then sent a recording of the film made on her computer (MP4, 1280 × 536, 2:05): 3701 frames, a steady ~30 a second, two hitches over 0.1 s. That is the first evidence from her machine; the recorder caps at 30, so it is not a speed reading. Watching it as frames led to: "Home, too" ends before the bee reaches the eaves (8.5 s); "Before dark" is 24 s; the two stand 0.72 m apart so held hands hang lower, and swing a little; the Lone pine is smaller (a 0.9 s wipe in "Between the pines"); "How far it is" keeps Mira in frame about 3 s; "The last steps" is over Sam's shoulder; hair has a little emissive of its own colour; window glow is `0.7 + 1.3 * night`; water roughness 0.42 (the dusk glint was a hard white bar). Film is 1:58. A whole-film WebM was recorded to the end in the headless browser. Film controls (Lola: "janky", could not move about and keep her place): a film that is playing has its own bar over the picture (`#filmbar` inside `#stage`, so it is there in full screen; shown while paused or while the mouse moves). `filmPlan()` caches the shots in play and their start times; `filmSeek(T)` goes to a film time and keeps playing/paused as it was; `filmScene(±1)` jumps scenes; `seek()` no longer leaves film mode. ▶ Film starts from the open shot at the playhead (`playFilmHere`). Keys in a film: Space, ←/→ 5 s (Shift 1 s), Page Up/Down scenes, Home, F full screen, D the small Director's view (`swoopera-film-pip`, off by default: it costs a second draw each frame), Esc back to planning; a click on the picture pauses. Full screen only changes the size and never restarts or stops the film. Tried in the headless browser only. "Setting off" is now a low shot she runs past; "Home" is a
    two-shot from the south; "Home, too" shows the bee against the lit window; "Before dark" holds near, then
    pulls back (28 s; film 2:07). Watched as stills, five frames a shot; motion itself was not watched at speed.
  - Looks (Lola: the hero "a lighter skinned latina", some tan, dark brown fuller hair, cuter glasses with black
    frames, "really cute", outfits welcome): `lookOf` also gives `frames` ('rose' | 'black') and `outfit` ('dress' |
    'collar' | 'scarf' | 'pinafore' | 'coat', women only); `GLASSES` and `OUTFITS` in `model.js`; both in the inspector. The
    extra hair colour and skin tone are appended to their lists, and defaults still pick from the first six hair
    colours and five skin tones, so existing people keep their looks. The `bun` style is fuller (bigger bun, puffier
    scalp, a swept fringe, and corkscrew wisps from `tendril` in `hair.js`: Lola likes "twisty whispys"; `sweep` combs broad locks from the hairline up into the bun so the back of the head is sculpted, not bare; the wisps are a separate shape, `loose`, that `placeThings` swings with each step and `breeze` flutters when the wind is on; the bee is named Marigold) for everyone who wears it. Mira: `#3d261b` hair, `#e3b48c` skin, black frames, collar.
    Sam: afro curls (Lola asked for them back) and the smart coat with pearls ("classier"). Seen in close-up portraits.
- Not tested: on Lola's computer or any real GPU (speed with the new people and props is unknown), dragging shots
  with a real mouse (done with the test driver's drag), dragging a flying point's height arrow, wind with the new
  props, 9:16 frames on the board, a real controller, a real controller.
- Known limits, also in DESIGN.md: a scene cannot change location; the bee is drawn about fifteen times life size on purpose.

## Earlier status (2026-12-23, after 0.3; built in a cloud session, not on Lola's PC)

Tested there in headless Chromium with a software renderer (67 maths checks pass), using the real file pickers and
real downloads through Playwright. Nothing below has run on Lola's computer yet.
- Speed test: `stage.measure()` and "Measure drawing speed" in the Scene panel. Times 24 draws with a pixel read-back
  after each, so it does not depend on animation frames. Reports both views, each alone, and with shadows. The
  dialog has a line to copy. Lola has not run it yet: **the alpine valley's real number is still unknown**; if it is
  over 16 ms, the first idea is splitting the instanced forests into sectors so trees behind the camera are skipped.
- Storyboard: `#board` strip in the dock, `renderBoard` in `app.js`, `stage.snapshot(canvas, pose, aspect, t)`.
  Pictures are taken mid-shot, one per frame, only when their signature changes. Toggle stored in `swoopera-board`.
- Preview video: `videoDialog`/`startVideo`/`stopVideo` in `app.js`, `stage.setCapture({w, h})`. Real-time
  `MediaRecorder`; produced a valid H.264 MP4 here (checked with ffprobe). Pauses when the tab is hidden. Not tested:
  Lola's browser, WebM, 1920 size, opening the file in an editor.
- Models in the film: `saveFilm`/`openFilm` write and read `models` (base64) in `.swoopera.json`; autosave and undo
  never hold model data. Tested: save, open in a fresh profile, reload. Only with a 36-triangle archway.
- Outline: `outline.js` (`outlineBuilder`, `outlineHit`, `modelHit`, `outlineFill`); `stage.addModel` returns
  `shape`, stored on the thing; `checkShot` uses it when present, else the old box. A selected model shows the
  outline as a coral cage. Old films get `shape` filled in when their model loads.
- Log cabin (Lola: the box house was "lame"; then "cuter and more realistic, atmosphere and aura, feminine, vines
  with flowers"): `cabin()` in `stage.js` builds one shared cabin inside the same 8 × 8 × 6 m box the flight check
  uses: weathered logs with a grain texture, river-stone skirt, porch with posts and lantern, rose door with a
  wreath, cream frames, rose shutters, curtains, flower boxes, climbing roses on every wall (`vine`), lavender bed,
  fairy lights, mossy shingles, stone chimney. Four meshes. `cabinLight()` (called from `setTime`) raises the glow
  of windows and lights, a warm tint on the logs, and additive halos and ground light as daylight goes. No real
  lights were added, to keep the speed rules.
  A ginger cat sits on the porch (Lola invited Claude to add a flair of its own); it is part of the cabin's shape.
- People (Lola: "blobs", then "women by default", one with "a messy hair bun with cute glasses"): `lookOf(thing)`
  in `model.js` (pure, tested) gives figure (woman unless `figure: 'man'`), hair (`long`, `bun`, `pony`, `bob`,
  `crop`), `hairColor`, `skin`, `glasses`; anything not set is picked from the id. The inspector has all of them.
  The demo film's Hero has the bun and round glasses; a film already saved in a browser keeps its people, with
  looks picked from their ids. Walkers face their heading and swing arms and legs (`placeThings`, only when moving).
  Seen in screenshots at golden hour and dusk; the walk was seen as a still only. 68 maths checks pass.
- Hair (Lola: the first hair clipped into the head; she wants hair to have more detail than the rest of the
  figure, "a flair of excess", and a suite of styles): `web/js/hair.js` (uses three.js, like `trees.js`).
  `hairGeometry(style)` returns `{ hair, trim }`, built once per style and shared. Pieces: `scalp` (a shell always
  outside the 0.2 m head, ending in a hairline, with grooves and a shine band in vertex greys), `lock` (tapering
  ridged ribbons along a path), `bun`, `bow`, `flower`, `scrunchie`. Nine styles: `bun`, `long`, `pony`, `bob`,
  `braids`, `buns`, `curls`, `pixie`, `crop`. Hair colour is the material colour (`hairMat`); `trim` (ribbons,
  scrunchies, flowers, hair stick) takes the clothes colour. All nine seen from front and back in a line-up, with
  no hair cutting into a head. Hair does not move when people walk, and the ponytail and plaits are stiff.
- Movie-clip feature: designed in DESIGN.md ("Camera moves from a movie clip"), not built.
- Ruko: waiting for Lola to give the exact model.
- Still only Lola can check: DualSense, wind by eye, a real .glb, a real flight log, speed on her graphics card.

## Earlier status (2026-12-23, version 0.3)

Added on Lola's requests, all seen working in the in-app browser (60 maths checks pass):
- Boulders (`rockGeometry`, `rockMaterial` in `trees.js`): noise plus flat cuts, smooth normals, 3 variants.
- Wind (`wind`, `sways` in `trees.js`; `stage.setWind`): a vertex-shader sway. It makes the stage redraw every
  frame, so Lola asked for it **off by default**; the switch is in the Scene panel, stored per computer in
  localStorage `swoopera-wind`. Checked by comparing frames (pixels change with wind, not without); the motion itself
  was not watched, because the test browser pauses animation.
- `flightlog.js` (pure): `parseFlightLog` (CSV; loose column names; lat/lon or east/north; feet, milliseconds),
  `splitAt`, `smoothTolerance`. In the app: New shot → "Import a flight log…", "✂ Cut into two shots here", and
  "Shape the flight" on shots with a `source` (Smoothness refits `simplify` to the source; it overwrites hand edits).
- `key.bend` (0 to 2, default 1) scales the curve's tangent at a knot (`curve` in `path.js`).
- 3D models: `thing.kind === 'model'` with `model` (storage id), `file`, `dims {h, r}`, `turn`, `solid`. Files live
  in IndexedDB (`swoopera` / `models`), not in the film. `stage.addModel` lazy-loads `vendor/loaders/GLTFLoader.js`
  (plus `vendor/utils/`), taken from the same three 0.188 package. Use `dimsOf(thing)` for sizes, not `KINDS`.
- Dawn and dusk were nearly black; `setTime` now gives a blue-hour look with a glowing sky (seen at 5:36 and 19:18).
- Not tested: a real Unreal or Blender .glb (only a hand-made box), a real drone's log (only made-up CSV), the file
  pickers themselves (the functions were called directly), wind and trees at night, real controller with any of it.
- Speed readings in the hidden test browser were inconsistent (1 to 11 ms for the alpine valley); trust neither.
- Lola's dream feature, in the DESIGN.md roadmap and not built: recover camera motion and zoom from a movie clip
  (match-moving) and bring it in as a shot source.

## Earlier status (version 0.2)

0.2 added: `terrain.js` (three seeded locations; flat 60 m meadow; `scenery(id)` gives `ground`, `trees`, `rocks`,
`hit`), the three.js Sky with clouds and `stage.setTime` (light, fog, exposure by sun height; tuned by eye), walking
subjects (`thing.walk`, `thing.pace`, `thingAt`), the Follow preset, Play film, and `shot.source` (the raw recording
kept beside the keyframes; the planned entry point for real flight logs). `path.setWorld(scenery)` must be called
before sampling or checking; `app.js` does it in `recompute`. Tested in the browser: 49 maths checks, all three
locations, time slider, walk points add/remove/undo, Follow, film playback moving between shots. Speed: about 2 ms
for both views of the alpine valley (270k triangles) on Intel UHD. Not tested: dragging a walk point with the
mouse, "Back to the original recording", night-time looks.

Trees (2026-12-23, second version; Lola found the first, faceted one too "polygony" and wants wow factor):
`trees.js` grows them from a seed (no model files). Trunk and branches are smooth tubes with a generated bark
picture; foliage is hundreds of flat cards showing generated leaf-spray or pine-bough pictures with a cut-out mask
(`alphaTest` + `alphaToCoverage`), lit with normals that point outwards from the crown and painted darker inside.
`treeGeometry` has two material groups and `treeMaterials(style, fine)` returns `[bark, foliage]`. 4 detailed
variants within 190 m, 2 light ones beyond (lower `alphaTest` so they stay solid at a distance). Seen in all three
locations at golden hour. Speed with both views, Intel UHD: alpine about 11 ms a draw (870k triangles), coast
about 3 ms, desert under 1 ms; slower than the 2 ms before, still drawn only on change. Rocks are still faceted.
Lola's idea, not built: importing Unreal Engine scenes and props (via glTF; in the DESIGN.md roadmap).

Controllers (2026-12-23): Lola flew 0.1 with her DualSense and it worked, but found the drone-remote sticks
unintuitive. Added `LAYOUTS` in `fly.js`: `game` (default; left stick moves, right stick looks, R1/L1 up/down) and
`drone` (the original mode 2), an "Invert look" switch, and a controls picture (`padOverlay`, `H` toggles). The
choices are per computer in localStorage `swoopera-pad`, not in the project. Tested by stepping `fly.read`/`fly.step`
with a made-up gamepad (14 cases, both layouts); not yet tried by Lola on the real DualSense.

Lola's drone is a Ruko (model not confirmed). She wants it to be the first real test; nothing about its app or
log format has been checked yet. Her controller is a DualSense.

## Earlier status (version 0.1)

Tested in the browser: maths tests (34 pass), loading, playback, keyframe select and 3D drag, timeline, view swap,
frame shapes, preset gallery, dolly zoom, Fly mode with keyboard, recording to keyframes, set add/remove/resize,
camera lock and unlock, undo, export dialog and take-off point.

Not tested: a real game controller, actual file downloads and Open, the MAVLink file in a ground station or
simulator, anything on a real drone, browsers other than the in-app one, `Start Swoopera.bat` by double-click.

Planned next (see DESIGN.md roadmap): moving subjects, whole-film playback, real terrain, cinematic light
(sun and sky by time of day, film lights from IES files; `C:\Users\Lola\Documents\polartrace` has IES/LDT parsers
and CIE colour code worth porting, but its tracer is for lens design, not scene rendering).
