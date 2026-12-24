# Skycrew: notes for Claude

Skycrew is Lola's open-source drone film planner (MIT OR Apache-2.0). Read `README.md` (what it does) and
`DESIGN.md` (architecture, speed rules, roadmap) before changing anything big.

Lola is a researcher and film-maker, not a programmer. Explain in plain language, test changes yourself, and say
plainly what you couldn't test. Lola uses she/her.

## How it fits together

- `web/` is the whole app: plain JavaScript modules, no build step, no Node. `web/vendor/` holds three.js 0.188
  (`three.module.js` + `three.core.js`, OrbitControls, TransformControls, Sky), loaded through the import map in `index.html`.
- `model.js`, `path.js`, `terrain.js`, `presets.js`, `film.js`, `demo.js`, `exporters.js` are pure (no DOM, no three.js) and covered by `web/tests.html`.
  Keep them pure; add a test line for anything new.
- `stage.js` is the only file that touches three.js. Its speed rules are at the top of the file: draw only when
  `dirty`, one canvas for both views, shared geometry and materials, shadows redrawn only when the set changes.
  Lola asked for the engine to be fast: don't add per-frame work or allocations.
- `app.js` is the interface. `light()` is the cheap update used while dragging; `commit()` records undo, saves to
  localStorage (`skycrew-project`) and redraws everything.
- `serve.ps1` is a static server on localhost (default port 8780, tries the next nine if busy).

## Testing

- Start a test server on another port: `powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 -Port 8790 -NoBrowser`,
  open `/tests.html` (every line `ok`), then the app. Stop only the server you started.
- `window.skycrew` exposes `S`, `stage` and `derived` for checks from the console.
- The in-app test browser throttles animation frames when its pane is hidden, so playback and flying look slow
  there. Recording was tested by filling `S.rec.samples` by hand.
- Check new UI at about 800 px wide as well as full width.

## Rules

- Ask before downloads, commits, pushes and anything that changes GitHub.
- No private details (Lola's email, unpublished research) in commits, files or outside services.
- Drone-maker names and specs: the profiles are generic on purpose. Don't present numbers as a real product's spec
  unless checked against the maker's documentation.
- Be honest in the app and docs about what has not been flown on real hardware.

## Status (2026-12-24, version 0.4)

Lola asked for a cinematic default film that tells a story, scene tabs, and a film dashboard with scene bundles
and transitions; then, mid-task, for props, a motion editor ("even a bumblebee could have planned motion") and a
lead character who is a woman with a messy bun and glasses. All built and seen working in a headless browser
(86 maths checks pass; software rendering, so no speed readings).

- `film.js` (pure): `project.scenes` = `[{ id, name, time, title }]`; every shot has `scene`; `project.shots` is
  kept in film order by `tidyFilm` (called in `commit` and on load; older films become one scene). `shot.into` =
  `{ kind: 'dissolve' | 'fade' | 'white', time }` (absent = cut); `settings.ending` is the film's fade out.
  `overlayAt` gives the black/white/ghost/title levels for a moment of playback. The light is per scene
  (`scene.time`); `settings.time` is only the default for old films.
- `demo.js` (pure): `demoFilm()` builds "Home before dark" (4 scenes, 12 shots; Mira, Sam, a bumblebee, a bird).
  A test checks every shot passes the flight check; rerun it after touching routes or the cabin. An untouched 0.3
  starter film found in storage is replaced by it, with a copy kept in localStorage `skycrew-project-before-0.4`.
- Motion (`path.js`): `thing.walk` points may have `y` (height above ground), `wait`, `pace`; the thing may have
  `y`, `delay`, `smooth`, `repeat` ('once' | 'loop' | 'ping'). `routeOf(th)` gives legs and arrival times and is
  cached per thing; `thingAt` returns `{ x, z, y, heading }`. `shot.clock` is the story clock: pass
  `t + shot.clock` wherever a time goes to `thingAt`/`aimAt`/`stage.setPose`/`stage.sync` (samples carry it as `w`).
- New kinds in `KINDS`: `car`, `bird`, `bee` (`air`: has heights; `soft`: flight check ignores it). People have
  `look { hair: 'short' | 'bun' | 'long' | 'none', hairColor, skin, glasses }`. Movers face their heading; things
  face north at `turn` 0. `stage.js` rebuilds a thing's mesh when `sigOf(th)` changes.
- App: `S.sceneId` is the scene tab, `S.board` the Film board, `S.playAll` is `'film'`, `'scene'` or false.
  `stage.snapshot(canvas)` copies the drone picture (thumbnails, dissolves); it draws a frame, so never call it
  every frame. Thumbnails are made one per frame from `thumbQueue` only while the board is open.
- Not tested: on Lola's computer or any real GPU (speed with the new people and props is unknown), dragging shots
  with a real mouse (done with the test driver's drag), dragging a flying point's height arrow, wind with the new
  props, 9:16 frames on the board, a real controller.
- Known limits, also in DESIGN.md: dissolves melt from a still; people glide (no limb animation); a scene cannot
  change location; the bee is drawn about fifteen times life size on purpose.

## Earlier status (2026-12-23, version 0.3, later the same day)

Added on Lola's requests, all seen working in the in-app browser (60 maths checks pass):
- Boulders (`rockGeometry`, `rockMaterial` in `trees.js`): noise plus flat cuts, smooth normals, 3 variants.
- Wind (`wind`, `sways` in `trees.js`; `stage.setWind`): a vertex-shader sway. It makes the stage redraw every
  frame, so Lola asked for it **off by default**; the switch is in the Scene panel, stored per computer in
  localStorage `skycrew-wind`. Checked by comparing frames (pixels change with wind, not without); the motion itself
  was not watched, because the test browser pauses animation.
- `flightlog.js` (pure): `parseFlightLog` (CSV; loose column names; lat/lon or east/north; feet, milliseconds),
  `splitAt`, `smoothTolerance`. In the app: New shot → "Import a flight log…", "✂ Cut into two shots here", and
  "Shape the flight" on shots with a `source` (Smoothness refits `simplify` to the source; it overwrites hand edits).
- `key.bend` (0 to 2, default 1) scales the curve's tangent at a knot (`curve` in `path.js`).
- 3D models: `thing.kind === 'model'` with `model` (storage id), `file`, `dims {h, r}`, `turn`, `solid`. Files live
  in IndexedDB (`skycrew` / `models`), not in the film. `stage.addModel` lazy-loads `vendor/loaders/GLTFLoader.js`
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
choices are per computer in localStorage `skycrew-pad`, not in the project. Tested by stepping `fly.read`/`fly.step`
with a made-up gamepad (14 cases, both layouts); not yet tried by Lola on the real DualSense.

Lola's drone is a Ruko (model not confirmed). She wants it to be the first real test; nothing about its app or
log format has been checked yet. Her controller is a DualSense.

## Earlier status (version 0.1)

Tested in the browser: maths tests (34 pass), loading, playback, keyframe select and 3D drag, timeline, view swap,
frame shapes, preset gallery, dolly zoom, Fly mode with keyboard, recording to keyframes, set add/remove/resize,
camera lock and unlock, undo, export dialog and take-off point.

Not tested: a real game controller, actual file downloads and Open, the MAVLink file in a ground station or
simulator, anything on a real drone, browsers other than the in-app one, `Start Skycrew.bat` by double-click.

Planned next (see DESIGN.md roadmap): moving subjects, whole-film playback, real terrain, cinematic light
(sun and sky by time of day, film lights from IES files; `C:\Users\Lola\Documents\polartrace` has IES/LDT parsers
and CIE colour code worth porting, but its tracer is for lens design, not scene rendering).
