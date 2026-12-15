# Data format (format 1)

Each house is a folder. `config.local.json` in the repository says where it is; that file is local and stays out of git.

```
<house folder>/
  house.json             what does not change between scenarios: lot, surroundings, fences, materials, aerial photo, references
  scenarios/<id>.json    one plan: the items (rooms, outdoor areas, objects, doors, windows)
  photos/photos.json     photo catalog (source, description, tags)
  photos/<id>.jpg        the photo; photos/thumbs/<id>.jpg is its thumbnail
  base/                  aerial photo or scanned plan used as the editor background
  history/<scenario>/    earlier versions of each scenario (the CLI and the server save here before every change)
```

**Units:** metres. The origin is the corner of the lot at the front street, on the left side. **x** grows to the right, along the front. **y** grows towards the back.

## Scenario (`scenarios/<id>.json`)

```json
{ "name": "As it is", "version": 12, "updated": "2026-12-15T01:00:00Z", "origin": "cli", "base": null, "house": { ... }, "items": [ ... ] }
```

`version` goes up on every write. `base` is the scenario it was copied from. `origin` says who wrote last: `cli`, `browser` or `restore`.

`house` (optional) holds settings of this scenario only, merged over `house.json`: a renovation with another floor material, a thicker wall or a new fence. Objects merge key by key; a `null` removes the key. The CLI writes it with `--in-scenario` on `house-set`, `material`, `fence-add` and `fence-remove`.

### Fields of every item

| field | type | meaning |
|---|---|---|
| `id` | text | unique in the scenario; letters, digits, `-` and `_` |
| `name` | text | what the pages show |
| `type` | text | `living`, `private`, `bathroom`, `service`, `circulation` (rooms, with walls); `garage`, `outdoor` (no walls); `object`; `door`; `window` |
| `onPlan` | bool | `false` = kept in the list, off the drawing |
| `photos` | list | catalog ids of photos that show this item |
| `notes` | text | free note: where a measurement came from, who said it, doubts |
| `order` | number | order in the lists |
| `level` | number | elevation of the floor in metres: 0 (or absent) is the ground floor, 3 a floor 3 m up. A window takes its room's level |

### Rooms, outdoor areas and objects

| field | meaning |
|---|---|
| `x`, `y` | centre |
| `w`, `h` | width and length, before rotation |
| `rot` | rotation in degrees. Only 0 and 90 give straight walls. At 90, w lies along y |
| `floor` | key in `materials`. Without it, the default for the type (`defaults.floors`) |
| `ceilingHeight` | in metres (rooms). Without it, `defaults.ceilingHeight`, or `defaults.wetCeilingHeight` for bathrooms and service rooms |
| `ceilingFinish` | material of a lining under the ceiling (e.g. wood) |
| `openTo` | list of ids: no wall between this room and those (both ways; the CLI writes both sides) |
| `label` | `false` hides the name in 3D |
| `height`, `color` | `object` only: a box with this height and colour. Planned: `model` (glTF) |

**L-shaped room:** two overlapping items on the same level. The one with the smaller area cuts the larger.

**Walls** are worked out from the rooms of each level: where two rooms touch, one wall of `defaults.wallThickness` centred on the shared line; where a room meets the outside, a wall that thickness outside its edge. Two rooms closer than two wall thicknesses get one wall filling the gap. An outdoor area drawn up to the outer face of the wall (a wall's thickness beyond the room's edge) meets it without a gap.

### Door

| field | meaning |
|---|---|
| `x`, `y` | centre of the opening, on the wall line |
| `w` | width of the opening |
| `rot` | 0 = wall along x; 90 = wall along y |
| `opens` | `swing`, `slide`, `pivot` or `none` (a doorway without a door) |
| `side` | 1 or -1: which way the leaf opens |
| `flip` | `true` moves the hinge (or the sliding direction) to the other end |
| `height` | height of the opening. Default 2.1; pivot 2.4 |
| `level` | the level of the wall it is in |

A door has no `h`: the wall gives the depth of the opening. An older file with `h` on a door still opens, and the next write drops it.

### Window

| field | meaning |
|---|---|
| `room` | id of the room |
| `wall` | `x-`, `x+`, `y-` or `y+`: which side of the room |
| `w` | width |
| `center` | coordinate of its middle along the wall (y for `x±`, x for `y±`). Without it, the window is centred |
| `sill`, `top` | heights in metres. A negative `top` counts down from the ceiling (`-0.3` = 30 cm below it) |
| `full` | `true` = the whole wall |
| `open` | `true` = no glass below; a wooden beam and glass above `top` (the open side of a porch) |

## House (`house.json`)

| field | meaning |
|---|---|
| `format` | 1 |
| `id`, `name` | the id matches the config |
| `locale` | language of the pages: `en` or `pt-BR` |
| `defaultScenario` | usually `current` |
| `lot` | `{ width, depth, notes }` |
| `defaults` | `{ ceilingHeight, wetCeilingHeight, wallThickness, parapet, wall, ceiling, beam, floors: { <type>: <material> } }`. `wallThickness` is in metres, 0.05 to 0.6 (0.15 if absent); `parapet` is how far an outer wall rises above the ceiling (0.5 if absent). `wall`, `ceiling` and `beam` are material keys |
| `materials` | `{ key: { color: "#rrggbb", name, source: "photos it came from", glossy: true, pattern: "relief" } }`. `pattern: "relief"` is the drawn 3D cladding |
| `surroundings` | rectangles on the ground: `{ name, x0, x1, y0, y1, level, color, material }` (ground, streets, sidewalks, lawn) |
| `fences` | segments: `{ name, from: [x,y], to: [x,y], type, height, thickness, material, color, notes }` |
| `baseImage` | `{ file, x, y, width, height, opacity, angle, notes }`: the editor background, in metres, turned by `angle` degrees around its centre. `base <image>` copies the file into `base/` and fills this in |
| `references` | `areas: { source, usable, built }` and `outlines: [{ name, points: [[x,y]...] }` or `{ name, rect: [x0,y0,x1,y1], thin }]` |
| `labels` | texts on the editor: `{ text, x, y, angle, style: "street" }` |
| `north` | `{ x, y, angle }` |

Fence types:

| type | meaning |
|---|---|
| `wall` | 2.6 m masonry |
| `railing` | bars on a low base |
| `gate` | a 2.3 m sheet (`gateColor`) with wall above it up to `wallHeight` |
| `feature` | `height` and `material` of your choice, drawn even where the house touches it |

A fence disappears by itself where the house touches its line, because the house wall does the job.

## Photo catalog (`photos/photos.json`)

```json
{ "format": 1, "photos": { "f-14": { "file": "f-14.jpg", "source": "listing", "description": "Closet: onyx counter...", "tags": [] } } }
```

`source` says where the photo came from. For a video frame it is `video <file> mm:ss`. `description` is what the photo shows, in one sentence, written by whoever looked at it.
