# Skycrew: notes for Claude

Skycrew is Lola's open-source drone film planner (MIT OR Apache-2.0). Read `README.md` (what it does) and
`DESIGN.md` (architecture, speed rules, roadmap) before changing anything big.

Lola is a researcher and film-maker, not a programmer. Explain in plain language, test changes yourself, and say
plainly what you couldn't test. Lola uses she/her.

## How it fits together

- `web/` is the whole app: plain JavaScript modules, no build step, no Node. `web/vendor/` holds three.js 0.188
  (`three.module.js` + `three.core.js`, OrbitControls, TransformControls, Sky), loaded through the import map in `index.html`.
- `model.js`, `path.js`, `terrain.js`, `presets.js`, `exporters.js` are pure (no DOM, no three.js) and covered by `web/tests.html`.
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

## Status (2026-12-23, version 0.2)

0.2 added: `terrain.js` (three seeded locations; flat 60 m meadow; `scenery(id)` gives `ground`, `trees`, `rocks`,
`hit`), the three.js Sky with clouds and `stage.setTime` (light, fog, exposure by sun height; tuned by eye), walking
subjects (`thing.walk`, `thing.pace`, `thingAt`), the Follow preset, Play film, and `shot.source` (the raw recording
kept beside the keyframes; the planned entry point for real flight logs). `path.setWorld(scenery)` must be called
before sampling or checking; `app.js` does it in `recompute`. Tested in the browser: 49 maths checks, all three
locations, time slider, walk points add/remove/undo, Follow, film playback moving between shots. Speed: about 2 ms
for both views of the alpine valley (270k triangles) on Intel UHD. Not tested: dragging a walk point with the
mouse, "Back to the original recording", night-time looks.

Trees (2026-12-23): `trees.js` grows them from a seed (no model files): 4 detailed variants per style near the set,
2 simple ones far away, colour painted per corner, one generated 128 px foliage texture. Shapes are cached.
Seen in the browser in the alpine and coast locations; the desert shrubs were not looked at.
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
