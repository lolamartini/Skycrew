# Swoopera flight plan format (version 1)

A `.flightplan.json` file is what Swoopera hands to a drone. It is plain JSON, meant to be easy to read from any
language, on a flight controller's companion computer or a ground station.

It holds every shot of a film as a **timed path**: where the drone should be, which way it faces, how the camera is
tilted and zoomed, ten times a second. A player's job is to follow that path against a clock.

## Frame of reference

- Positions are **east, north, up in meters** (`e`, `n`, `u`) from the take-off spot (the H on the set), heights
  measured from the ground there.
- `heading`: compass degrees, 0 = true north, 90 = east, clockwise.
- `gimbalPitch`: degrees, 0 = level, −90 = straight down, positive = up.
- `focal35`: lens focal length in millimeters, 35 mm equivalent.
- `look`: the camera direction as a unit vector `[east, north, up]`, for players that prefer it to angles.
- Times are seconds from the start of the shot.

## Example

```json
{
  "format": "swoopera-flightplan",
  "version": 1,
  "film": "My first film",
  "frame": "ENU meters from the take-off point; heading in compass degrees; gimbalPitch 0 = level, -90 = straight down",
  "home": { "lat": 40.4168, "lon": -3.7038 },
  "aspect": 2.39,
  "drone": { "profile": "cine", "name": "Camera drone (zoom lens)", "maxSpeed": 15, "maxClimb": 5,
             "maxDescent": 3, "maxYawRate": 100, "focalMin": 24, "focalMax": 70 },
  "limits": { "ceiling": 120, "floor": 1, "safeDistance": 3 },
  "shots": [
    {
      "name": "Orbit · Hero",
      "duration": 24,
      "sampleRate": 10,
      "lookAt": { "name": "Hero", "e": 0, "n": 0, "u": 1.5 },
      "keyframes": [ { "t": 0, "e": 0, "n": -12, "u": 5, "focal35": 24 } ],
      "samples": [
        { "t": 0, "e": 0, "n": -12, "u": 5, "heading": 0, "gimbalPitch": -16.3, "focal35": 24,
          "speed": 0.22, "look": [0, 0.96, -0.28] }
      ]
    }
  ]
}
```

## Fields

| Field | Meaning |
|---|---|
| `format`, `version` | Always `"swoopera-flightplan"` and `1`. Refuse files with a higher version than you understand. |
| `home` | Latitude and longitude of the take-off point, or `null` if the film-maker hasn't set one. A player may use its own position at arming instead. |
| `aspect` | Picture width divided by height. |
| `drone` | The limits the plan was checked against (m/s, degrees per second, mm). |
| `limits` | The film-maker's own ceiling, minimum height, and distance to keep from people, in meters. |
| `shots[].scene` | The name of the scene the shot belongs to in the film, or `null`. Informational: shots are listed in film order. Transitions between shots are an editing matter and are not in the plan. |
| `shots[].place`, `.home`, `.drone`, `.limits` | Only in a film whose scenes are in different places: where this shot is, and that place's own take-off point, drone, and limits. They replace the ones at the top. |
| `shots[].duration` | Length in seconds. |
| `shots[].travelHeight` | A height in meters above take-off that is clear of the set for flying to the first sample and back from the last one. |
| `shots[].sampleRate` | Samples per second (10). The last sample is always exactly at `duration`. |
| `shots[].lookAt` | The point the camera is locked onto for the whole shot, or `null`. Already baked into every sample's `heading` and `gimbalPitch`; given so a player can track it live instead. `moving: true` means the subject walks during the shot and this is only where they start, so follow the samples. `centred: false` means the film-maker wants them off-center, so pointing straight at them would lose the framing. |
| `shots[].keyframes` | The film-maker's original keyframes, for editors. Players should fly `samples`. |
| `shots[].samples[]` | The path. `speed` is in m/s and is informational. |

## Advice for players

- Interpolate linearly between samples; at 10 Hz the error is millimeters at film speeds.
- Fly to the first sample and hover before starting the clock. The samples start and end at rest.
- A shot marked as already moving at its start or end has a `film` field, `{ "from", "to" }` in seconds: the part meant
  for the film. The samples before it are a straight run-up, and those after it a straight run-out. `duration` and the
  keyframe times count from the start of the run-up. Without `film`, the whole flight is the shot.
- Refuse a plan that breaks your own limits, whatever `drone` says.
- Each shot is independent. Getting from the end of one shot to the start of the next is the player's (or pilot's) job; `travelHeight` is there to help.
