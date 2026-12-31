# Data format (format 1)

Each house is a folder. `config.local.json` says where it is: at the top of the repository, kept out of git, or in `.ai-floorplan-3d/` in your user folder when the tool was installed from npm.

```json
{ "port": 3127, "default": "my-house", "houses": [{ "id": "my-house", "folder": "../houses/my-house" }],
  "allowedHosts": ["plans.example.org"], "playwright": "./node_modules/playwright-core", "ffmpeg": "ffmpeg", "chrome": null }
```

`houses` lists each house's id and folder (a relative folder or tool path is relative to the config file); `default` is the one used without `--house`; `allowedHosts` the names the server answers besides `127.0.0.1` (see [SECURITY.md](SECURITY.md)); `playwright`, `ffmpeg` and `chrome` where those tools are, when not in the usual places. `new-house` and `houses --add | --default | --remove` write it, so it rarely needs editing by hand.

```
<house folder>/
  house.json             what does not change between scenarios: lot, surroundings, fences, materials, aerial photo, references
  scenarios/<id>.json    one plan: the items (rooms, outdoor areas, objects, doors, windows)
  photos/photos.json     photo catalog (source, description, tags)
  photos/<id>.jpg        the photo; photos/thumbs/<id>.jpg is its thumbnail
  base/                  aerial photo or scanned plan used as the editor background
  renders/               images from render, sheet and compare (unless --out says otherwise)
  videos/                takes recorded on the 3D page and their videos (<id>.json, <id>.mp4), kept 7 days
  history/<scenario>/    earlier versions of each scenario (the CLI and the server save here before every change),
                         named by when they were put there, in UTC: 20261215-054930323-v29-cli.json
  history/_house/        earlier versions of house.json
  history/_photos/       earlier versions of the photo catalog
```

A history file is `<date>-<time>[-v<version>][-<origin>].json`: the version and who wrote it (`cli`, `browser`, `restore`, `copy`). Each history keeps up to 400 files and always the oldest one; versions from the plan editor are kept at most one every 2 minutes, because a drag saves on every gesture.

**Units:** metres. The origin is the corner of the lot at the front street that is on the left of the plan, which is drawn seen from above with the street at the top. **x** grows to the right of the plan, along the front; **y** grows towards the back. Standing on the street and facing the lot, x=0 is on your right.

## Scenario (`scenarios/<id>.json`)

```json
{ "name": "As it is", "version": 12, "updated": "2026-12-15T01:00:00Z", "origin": "cli", "note": "kitchen wall measured", "base": null, "house": { ... }, "items": [ ... ] }
```

`version` goes up on every write. `base` is the scenario it was copied from. `origin` says who wrote last: `cli`, `browser`, `restore` or `copy` (a copy also has `copiedAt`, when it was made). `note` is what that write was, from `--note` (absent when none was given); `history` shows it for each version.

**Overlay** (`"overlay": true`, made by `copy <id> --overlay`): a scenario that keeps only what it changes in its `base`, which it reads as it is at each moment, so a fix to the house as it is shows up in the renovation too. Its `items` take three forms: `{ "id": "sofa", "change": { "y": 7.75, "facing": "y-" } }` changes fields of the base's item (`null` takes a field away), `{ "id": "stove", "removed": true }` takes it away, and a whole item is one the overlay adds. Every command reads and writes an overlay as a whole scenario and works the difference out on the way to the file. What the overlay says about an item its base no longer has (a change, or that it takes it away) does nothing while the item is gone and stays in the file, so it counts again if the base gets the item back; it goes only when the overlay adds an item of its own under that id. Reading one through the server also gives `overlayItems` (the file's items), `removedItems` (the base's items it takes away) and `baseVersion`. Its base cannot be removed while it stands on it.

`house` (optional) holds settings of this scenario only, merged over `house.json`: a renovation with another floor material, a thicker wall or a new fence. Objects merge key by key; a `null` removes the key. The CLI writes it with `--in-scenario` on `house-set`, `material`, `fence-add` and `fence-remove`.

### Fields of every item

| field | type | meaning |
|---|---|---|
| `id` | text | unique in the scenario; letters, digits, `-` and `_` |
| `name` | text | what the pages show |
| `type` | text | `living`, `private`, `bathroom`, `service`, `circulation` (rooms, with walls); `garage`, `outdoor` (no walls); `object`; `door`; `window`; `wall` (one drawn on its own) |
| `onPlan` | bool | `false` = kept in the list, off the drawing |
| `photos` | list | catalog ids of photos that show this item |
| `notes` | text | free note: where a measurement came from, who said it, doubts |
| `order` | number | order in the lists |
| `level` | number | rooms, outdoor areas, objects, doors and drawn walls: elevation of the floor in metres, 0 (or absent) the ground floor, 3 a floor 3 m up. A window of a room takes its room's; one placed by `x` and `y` has its own |

### Rooms, outdoor areas and objects

| field | meaning |
|---|---|
| `x`, `y` | centre |
| `w`, `h` | width and length, before rotation; at most 500 (a bigger number is millimetres or centimetres) |
| `rot` | rotation in degrees. Only 0 and 90 give straight walls. At 90, w lies along y |
| `points` | the outline, for a shape other than a rectangle: its corners in order, each `[x, y]` in metres from the centre (`x`, `y`), before the turn; at least 3. `w` and `h` are then the box around it, and a change of them stretches it. The CLI takes them as places on the plan: `outline="0,0 4,0 4,3 0,3"` |
| `walls` | rooms: `drawn` = its walls are items of their own (below), and none are worked out from its rectangle. A room with `points` is always so |
| `floor` | key in `materials`. Without it, the default for the type (`defaults.floors`) |
| `ceilingHeight` | in metres (rooms). Without it, `defaults.ceilingHeight`, or `defaults.wetCeilingHeight` for bathrooms and service rooms |
| `ceilingFinish` | material of a lining under the ceiling (e.g. wood) |
| `parapet` | how far this room's outer walls rise above its ceiling, in metres (0 to 10). Without it, `defaults.parapet`. A taller volume of the house (a box over the entrance, the walls around the water tanks) is a room with a higher parapet; the wall between two rooms that end at different heights goes up to the higher one. The 3D view shows it with the roof on (Front, or inside a room); with the roof off a wall ends at `defaults.parapet` at most, so the rooms stay in sight |
| `vaulted` | `true`: no flat ceiling of its own. The roof over it (`roofs` in house.json) is its ceiling: a porch or a living room open to the rafters |
| `openTo` | list of ids: no wall between this room and those (both ways; the CLI writes both sides) |
| `label` | `false` hides the name in 3D |
| `height`, `color` | `object` only: its height and colour. Without `kind` or `model`, a box |

**Objects drawn as furniture.** An object with `kind` is drawn as that piece, built from simple parts sized to its box, in 3D and from above on the plan. `furniture` lists the kinds with their usual size, and the presets (a kind with a size: `bed-queen`, `tv-65`, `pine-big`, `car-sedan`...); `place` puts one against a wall of a room at that size.

| field | meaning |
|---|---|
| `kind` | `sofa`, `bed`, `wardrobe`, `counter`, `tree`, `pine`, `palm`, `car`, `camera`, `floodlight`, `pendant`... (`furniture` lists them all) |
| `facing` | `x-`, `x+`, `y-` or `y+`: the side of the box the front of the piece looks to (the seat of a sofa, the foot of a bed, the doors of a cabinet, the screen of a TV). Without it, `y+` |
| `z` | how far above its floor the piece starts, in metres: a TV or a cabinet on a wall, a camera, a pendant lamp |
| `accent` | the second colour: frame, legs, top, headboard, pot |
| `layer` | the layer it belongs to, when not its kind's: `furniture`, `garden`, `cameras`, `security`, `lights`, `electrical`, `automation`, `network`, `plumbing`, `climate`, `structure`, `fences` (a part of a fence of the lot: it goes with them), or a key of your own (lowercase letters, digits and hyphens) |
| `target` | `[x, y]`: where a camera looks or a floodlight points. The piece turns to it, and a fan shows what it covers |
| `group` | a name (lowercase letters, digits and hyphens) shared by objects that move and turn as one: `group`, `move <group>`, `turn <group>`, and dragging one on the plan (Alt drags only that one) |
| `model` | a key of `models/models.json`: in 3D the piece is that glTF model, scaled to fit its box (keeping its proportions), turned to `facing` and raised by `z`. The plan, and the 3D view while the file loads, draw its `kind`. `validate` warns about a key that is not there |
| `stretch`, `mirror` | with `model`: `stretch: true` fills the box on every side instead of keeping the proportions; `mirror: true` swaps its left and right |
| `opens`, `leaves` | the doors of a `wardrobe` (`opens: slide` = sliding doors on two tracks) and how many (`leaves`, also for a `cabinet` or a `counter`). Without them, one door per ~0.5 m (0.6 m on a cabinet or a counter) |
| `undercut` | metres left open under the doors of a `counter`, down to the floor (0.14 for a robot vacuum to drive in and out of its dock). The cabinet is hollow there, so the pieces placed in it show below the doors |
| `basins` | how many basins a `sink` or a `vanity` has. Without it, two from 0.8 m wide (a sink) or 1.3 m (a vanity) |
| `open` | a state of the piece, for the kinds that have it (`furniture` lists them as *states: open*): `true` draws a dishwasher open, its door lying in front of the box, and a `counter` with its doors open and nothing inside, so the pieces placed in it show. The 3D panel and the plan editor switch it |
| `corner` | `x-`, `x+`, `y-` or `y+`: the end of a `corner-sofa` (an L) where the return comes forward, as a side of the plan (a sofa facing `y+` turns at its `x-` or `x+` end). Without it, the x+ or y+ end. On a `grill`: the end where the firebox is open too, besides its front (without it, only the front) |
| `rot` | turning a piece by a multiple of 90° is `facing`; any other angle (45 for an armchair across a corner) turns it around its centre, clockwise on the plan, with `facing` its front before turning. Its box on the plan is then the box around it |
| `fov`, `range` | the fan of a camera or floodlight: its angle in degrees (1 to 360) and its reach in metres. Without them, 90° and 12 m for a camera, 60° and 10 m for a floodlight |
| `brightness` | how strong a light shines in the night view, as a factor of its kind's light (0.05 to 5): 0.3 for each of many small spots in one ceiling, 2 for a strong lamp. Without it, 1 |

**Layers.** Every object is in one layer: its `layer`, else its kind's (`camera` is in `cameras`, `pendant` in `lights`, `tree` in `garden`), else `furniture`. Both pages show or hide each one (a *Layers* menu on the plan, a *Layers* section in the 3D side panel, where *Labels* hides the names too), and the 3D page has a *Night* button that dims the sun and turns the lights on. The address can set them: `?hide=furniture,garden`, `?only=cameras`, `?night=1` (`render --hide`, `--only`, `--night`). The fences of the lot (`fences` of house.json) are not objects, so no layer holds them: while the house has some, the 3D page lists *Fences* with the layers, and switching it off takes every wall, railing and gate of the lot out, to see the house from the street with nothing in front of it (`?fences=0`, `render --no-fences`). An object that is part of a fence (a gate post, the electric fence on top of a wall) goes with them once its `layer` is `fences`.

**Mezzanine.** A floor part-way up a tall room (a mezzanine, a loft, a platform) is an object of kind `mezzanine`, not a level: a slab from its `z` (the underside) up by its `height` (0.15 if absent), in its `color` or with a `floor` finish. A piece that stands on it is an object with `z` at the top of the slab (2.65 on a slab with `z` 2.5). What goes with a mezzanine is worked out from where each object is, with no mark on it and whatever its layer: its middle over the slab and its base at the slab's underside or higher (the furniture and the railing on it, the lamp and the air conditioner above it). What starts on the floor and goes up past the slab stays out of it: the stairs, a curtain two storeys high. `summary` marks those pieces `on <id>`. Both pages have a *Mezzanine* button, there only when the house has one: released, the mezzanine and what goes with it are hidden, in every view, so that what is under it shows; walls, roofs and the other levels stay as they are. The plan is seen from above, so there each press shows one of the two floors: with the mezzanine, what stands under it is left out. The address can set it too: `?mezzanine=0` (`render --no-mezzanine`). Two slabs side by side make a floor of another shape.

**L-shaped room**, of rooms with worked out walls: two overlapping rooms on the same level. The one with the smaller area takes the overlap, and a wall runs along its edge unless the two are open to each other. Only a room cuts a room: an outdoor area drawn over a room (a porch roof, a pergola) never takes floor from it, while a room cuts the outdoor area it stands on.

**Areas** (`area`, `summary`, the plan header): *rooms* is the room rectangles, an overlap counted once; *usable* is their floor without the walls (per room in `summary`); *built* is floor plus walls; *rooms + garage* adds the garages to *rooms*.

**Walls** are worked out from the rooms of each level: where two rooms touch, one wall of `defaults.wallThickness` centred on the shared line; where a room meets the outside, a wall that thickness outside its edge. A side that touches another room anywhere along it is a shared side, and its wall stays on the line for the whole side, also where the other room stops: a straight wall, as built, not one with a half-wall step. The wall goes on straight past the corner too: an outer side on the same line as a shared side of the room next to it (the same side at the same coordinate) keeps its wall centred on that line. So a room's *inside* (wall face to wall face, what a tape measures; `summary` shows it) is its rectangle less half a wall on each shared side. Two rooms closer than two wall thicknesses get one wall filling the gap. An outdoor area drawn up to the outer face of the wall (a wall's thickness beyond the room's edge) meets it without a gap.

### Drawn wall

Most houses need none: the walls worked out from the rooms are less to keep. A wall of its own (`type: "wall"`) is for what a rectangle cannot say: a slanted or curved wall, one of another thickness, a half-height one, a side with its own finish. `walls-around <room>` makes those of a room, and `import-sh3d` brings the ones of a file.

| field | meaning |
|---|---|
| `from`, `to` | `[x, y]`: the ends of its centre line. Walls whose ends are at the same point (5 mm) meet in a corner, whatever the angle |
| `thickness` | in metres. Without it, `defaults.wallThickness` |
| `height` | in metres. Without it, `defaults.ceilingHeight` |
| `heightTo` | its height at `to`, when it slopes: `height` is then the one at `from` |
| `arc` | a curved wall: how many degrees it turns from one end to the other (-350 to 350), clockwise on the plan when above 0. 180 is half a circle |
| `left`, `right` | the finish (a key of `materials`) of each side, for someone walking from `from` to `to`. Without them, `defaults.wall` |
| `topFinish` | the finish of its top |
| `skirtingLeft`, `skirtingRight` | the skirting of a side, `{ height, thickness, material }` in metres; in the CLI also `0.07x0.01:white`. It stops at the doors |

The room beside a drawn wall reaches its face: draw the outline of the room along the inside, and the walls outside it. Doors and windows go on it by their `x`, `y` and `rot`, like a door on any wall; `add door` takes the turn from the wall. Both kinds of wall live on one plan: a house with worked out walls can have one slanted wall.

### Door

| field | meaning |
|---|---|
| `x`, `y` | centre of the opening, on the wall line |
| `w` | width of the opening |
| `rot` | 0 = wall along x; 90 = wall along y |
| `opens` | `swing`, `slide`, `pivot`, `fold` (folding, in `leaves` panels) or `none` (a doorway without a door) |
| `leaves`, `glass` | a folding or sliding door: how many panels (a folding door 3 if absent, a sliding one 1; a sliding door's run on tracks one behind the other) and `glass: true` for glass panes in a frame of `color` (a balcony door) |
| `side` | 1 or -1: which way the leaf opens. At `rot` 0, 1 opens towards -y (towards the street) and -1 towards +y; at 90, 1 opens towards +x and -1 towards -x. `summary` and the answer of `add door` say it in words: "opens into bedroom". `add door` without `side=` gives a door between a room and the outside the side that opens into the room |
| `flip` | `false`: the hinge is at the low end of the door's line (the smaller x, or y at 90); `true` moves it, the sliding direction or the end a folding door stacks at, to the other end. `summary` gives the hinge's coordinate |
| `height` | height of the opening. Default 2.1; pivot 2.4 |
| `color` | colour of the leaf, like `#8a5a35` |
| `level` | the level of the wall it is in |
| `depth` | how deep the door is, in metres: the space its model fills, and how far from its centre it goes through walls. Without it, the wall's thickness |
| `cut` | the shape of the opening when it is not a rectangle, as points `[across, up]` from 0 to 1 (0,0 is the bottom corner at the low end of its line, like the hinge of an unflipped door): an arch, a round window |
| `model`, `mirror` | a key of `models/models.json`: the 3D view draws it in the opening, filling it, instead of the leaf |

A door has no `h`: the wall gives the depth of the opening. An older file with `h` on a door still opens, and `h` is dropped when that door is next saved.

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
| `glass` | with `open`: glass below the beam too, closing that side (a porch turned into a glazed room) |
| `x`, `y`, `rot`, `level` | instead of `room`, `wall` and `center`: a window placed on the plan like a door, on a drawn wall at any angle or on a worked out one |
| `depth`, `cut`, `model`, `mirror`, `color` | as on a door |

## House (`house.json`)

| field | meaning |
|---|---|
| `format` | 1 |
| `version`, `updated`, `origin`, `note` | written by the tool on every change, as in a scenario (`house-set` refuses them); a file without `version` is version 0 |
| `id`, `name` | the id matches the config |
| `locale` | language of the pages: `en` or `pt-BR` |
| `defaultScenario` | usually `current` |
| `lot` | `{ width, depth, x, y, notes }`, in metres (up to 1000). The lot's corner is the plan's 0, 0; `x` and `y` say where it is when the plan was started somewhere else (`y: -1.4`: the lot line is 1.4 m before the plan's 0). The lot drawn on the plan, the checks against the lot line and the views follow them |
| `defaults` | `{ ceilingHeight, wetCeilingHeight, wallThickness, parapet, wall, ceiling, beam, floors: { <type>: <material> } }`. `wallThickness` is in metres, 0.05 to 0.6 (0.15 if absent); `parapet` is how far an outer wall rises above the ceiling, 0 to 5 (0.5 if absent); ceiling heights go from 1.5 to 20. `wall`, `ceiling` and `beam` are material keys |
| `materials` | `{ key: { color: "#rrggbb", name, source: "photos it came from", glossy: true, pattern: "relief" } }`. `pattern: "relief"` is the drawn 3D cladding. A finish with a picture (a tile, wood, fabric) also has `image` (`textures/<name>.jpg`, inside the house folder), `size` (`[width, height]` of one picture in metres; it is repeated from there), `angle` (degrees, clockwise seen from in front) and `offset` (`[right, up]` in metres, where it starts). `material <key> --image <file> --size 0.6x0.6` copies the picture and fills these in; `color` is what shows until it loads, and what the plan uses |
| `surroundings` | pieces of ground: `{ id, name, x0, x1, y0, y1, level, color, material, photos, notes }` (ground, streets, sidewalks, lawn), rectangles, or with `points: [[x,y]...]` instead of the four sides, any other shape: the sidewalk past a chamfered corner, with a `level` of 0.05 and 1 cm past the lot line, so it covers the lawn of the lot (outdoor areas are 2 to 6 cm high). One with an `id` takes photos (`link <id> <photo>`, the views from outside) and in 3D a tap on it shows them |
| `fences` | segments in any direction: `{ name, from: [x,y], to: [x,y], type, height, thickness, curb, material, color, notes }` |
| `roofs` | rectangles over the house, drawn in the 3D view with the roof on: `{ name, x0, x1, y0, y1, height, slope, falls, thickness, open, material, color, lining, notes }` (below) |
| `baseImage` | `{ file, x, y, width, height, opacity, angle, notes }`: the editor background, in metres, turned by `angle` degrees around its centre; `file` is a path inside the house folder and `opacity` goes from 0 to 1. `base <image>` copies the file into `base/` and fills this in |
| `references` | `areas: { source, usable, built }` and `outlines: [{ name, points: [[x,y]...] }` or `{ name, rect: [x0,y0,x1,y1], thin }]` |
| `labels` | texts on the editor: `{ text, x, y, angle, style: "street" }` |
| `north` | `{ x, y, angle }`: the north arrow on the plan, at x, y, turned by `angle` degrees. It does not turn the sun in the 3D view, whose light is fixed and only illustrative |
| `geo` | `{ lat, lon, x, y }`: where one point of the plan is on the Earth (x and y are 0 when left out). With the north arrow it places every point: `geo <x> <y>` gives its latitude and longitude and links to Google Maps, OpenStreetMap and Street View from there, and in 3D a tap on a street, a sidewalk or an outdoor area shows a *Street View from here* button. Links only: nothing is downloaded. Private like the notes: the static copy leaves it out unless `--with-notes` |
| `layers` | `{ key: { name, color, hidden } }`: the name and colour a layer shows in the *Layers* menu, and `hidden: true` to start hidden. Optional: the known layers have a name and colour of their own |
| `view3d` | `{ scenario, view, night, labels, camera: { from: [x, y, height], to: [x, y, height] } }`: how the 3D page opens when its address does not say, each part optional. `scenario` is the one it opens on (the plan and the commands keep `defaultScenario`); `view` is `front`, `open`, `low` or `top`; `night: true` turns the lights on; `labels: false` hides the names; the camera stands at `from` and looks at `to`, in metres. What someone switches on the page stays chosen in that browser, and `render` does not follow `view3d`: a picture shows what its own options ask. A `scenario` the house no longer has is a warning of `validate`, and the page opens on the default one |

Fence types:

| type | meaning |
|---|---|
| `wall` | 2.6 m masonry |
| `railing` | bars up to `height` (1.92 m if absent) on a low base `curb` m high (0.25 if absent); `curb: 0` leaves the base out, for a gate of bars |
| `gate` | a 2.3 m sheet (`gateColor`) with wall above it up to `wallHeight` |
| `feature` | `height` and `material` of your choice, drawn even where the house touches it |

A fence disappears by itself where the house touches its line, because the house wall does the job.

**Roofs.** Each entry of `roofs` is a rectangle of the plan, eaves included, with the `height` of its underside at the low edge:

| field | meaning |
|---|---|
| `x0`, `x1`, `y0`, `y1` | the rectangle it covers, in metres |
| `height` | the underside at its lowest edge (everywhere, when it has no slope), in metres above the ground floor |
| `slope`, `falls` | the slope in percent (35 = 35 cm up per metre) and the side the water runs to: `x-`, `x+`, `y-` or `y+` for one pitch, low on that side; `x` or `y` for two pitches along that axis, from a ridge in the middle down to both sides. Without them the roof is level: a slab, a canopy over a door |
| `thickness` | of the roof itself, above `height` (0.12 if absent). A thick level one is a fascia or a beam |
| `open` | `true`: the walls under it stay as they are (a canopy, the brim around a volume). Without it, every wall under the roof goes up to meet it, so a gable or the high wall of a single pitch needs no drawing; above an open side of a room (a window with `open`) what goes up is glass |
| `material`, `color` | a key of `materials`, or a colour (a tile red if neither) |
| `lining` | a material for the underside (a wooden lining), seen from inside a `vaulted` room |

`house-set roofs+='{"name":"Main roof","x0":0,"x1":9,"y0":2,"y1":12,"height":2.9,"slope":30,"falls":"x"}'` adds one, `house-set roofs.0.slope=35` changes it and `house-set roofs.0=` takes it away. The views without the roof (*No roof*, *Low walls*, *From above*) leave the roofs out, and so does a view of only some of the levels.

The CLI changes these with `house-set`, `material`, `fence-add`, `fence-remove` and `base`, and refuses a result with a new error (`validate` lists the ones already there): an unknown key in `lot`, `defaults` or `baseImage`, a value out of its range, a roof with a slope and no `falls`. In `house-set`, a number in the path is a position in a list (`surroundings.2.color=#777777`), `path+=value` adds to a list and `surroundings.2=` removes that entry.

## 3D models (`models/`)

glTF models the objects of the house use (`model`): one `models/<key>.glb` each, listed in `models/models.json`:

```json
{ "format": 1, "models": { "car-sedan": { "name": "Sedan (Quaternius)", "kind": "car", "size": [1.807, 4.221, 1.177], "file": "models/car-sedan.glb", "bytes": 164884, "source": "https://poly.pizza/m/Cz6yDaUcM9", "license": "CC0 1.0", "author": "Quaternius", "added": "2026-12-18" } } }
```

`size` is across × deep × height in metres, front to front. `model-add` writes both, from a `.glb`, `.gltf`, `.obj`, `.3ds`, `.dae` or a `.zip` with one of them: the model comes in as a `.glb`, normalised (metres, y up, its front towards +z, the middle of its base at the origin, through one root node it adds), so a page only has to scale it and turn it. `kind` is the piece the plan draws for it. A model under a licence that asks for credit (CC-BY) keeps its `author` here; `model-remove` refuses a model an object still uses. Draco, meshopt and KTX2 files are refused, because the 3D page has no decoder for them.

## Photo catalog (`photos/photos.json`)

```json
{ "format": 1, "version": 3, "photos": { "f-14": { "file": "f-14.jpg", "source": "listing", "description": "Closet: onyx counter...", "tags": [] } } }
```

`version`, `updated`, `origin` and `note` work as in a scenario: every change goes up one version and `history photos` lists the earlier ones.

`source` says where the photo came from. For a video frame it is `video <file> mm:ss`. `description` is what the photo shows, in one sentence, written by whoever looked at it. `sha1` is the hash of the original file, so importing it again does nothing. The tag `discard` keeps a photo in the catalog and out of the lists of photos still to sort (`photos --unassigned`, `--undescribed`, `sheet --unassigned`).

## What `validate` reports

Each problem has a level (`error`: broken; `warning`: probably wrong), the item and, with `--json`, a `code` and its numbers. Exit code 2 on errors, and on warnings too with `--strict`.

| code | level | what |
|---|---|---|
| `house` | error | a house setting is invalid (`path` says which) |
| `item`, `field`, `duplicate-id` | error | an item is invalid (`field` says which) |
| `material` | warning | a floor, wall, ceiling or beam names a material that is not in `materials` |
| `unknown-field` | warning | an item has a field the format does not know (a typo, usually; it says the field it meant) |
| `bigger-than-lot` | error | a room bigger than the lot: sizes are metres |
| `door-not-on-wall` | error | a door with no wall under at least half of it |
| `window-not-on-wall` | error | a window whose center is past the ends of its wall |
| `outside-lot`, `past-lot` | warning | an item, or an outer wall, past the lot line |
| `gap`, `step`, `overlap`, `strip` | warning | edges a few cm apart, rooms drawn over each other, a sliver between them (`dist`); `align` fixes most |
| `door-off-line`, `door-wider`, `door-across-wall` | warning | a door off its wall line (`dist`), wider than the wall (`cover`), or with a wall running into it (`at`) |
| `door-top` | warning | a door taller than the ceiling of a room it leads to (`other`) |
| `door-corner` | warning | a door that reaches the end of its wall: it needs 5 cm of wall beside it for the frame |
| `door-to-nothing` | warning | a door on an upper floor that opens to the outside with no balcony or outdoor area on that level; it does not count as a way in |
| `window-room`, `window-off-wall`, `window-no-wall`, `window-wider`, `window-top` | warning | a window without its room, running past the end of its wall, without a wall, wider than the wall it is on (`cover`), or above the ceiling |
| `rotated` | warning | a room turned by an angle other than 0, 90, 180 or 270: its walls come out in steps, and the checks between rooms leave it out |
| `outline-crosses` | warning | the outline of a room or an area (`points`) crosses itself |
| `openings-overlap` | warning | two openings over each other |
| `no-way-in` | warning | a room of the ground floor that no chain of doors or open walls reaches from outside. The ground floor is the lowest level that is not below ground: from 0.5 m under 0 up (a floor drawn at -0.1 is it), the lowest level of a house drawn wholly above 0, the highest of one wholly below; when no room of it has a door to the outside and a lower level has (a house on a slope, the street downhill), that lower level; a room of a basement or an upper floor with no door and no open wall at all |
| `no-stairs` | warning | rooms on more than one level and no stairs: no room named as a way up (a stairwell drawn as a room), no object of kind `steps`, nor one named for what it is (stairs, ladder, lift, ramp, in English, Portuguese, Spanish, French, German or Italian) that is as tall as a way up: 1.5 m, or 60 % of the smallest rise when that is less (the two steps at the front door are not stairs). Levels up to 20 cm apart are one floor (a sunken living room) |
| `open-to` | warning | `openTo` names a room that does not touch |
| `level-cut`, `level-step`, `floating` | warning | a floor inside the height of a room below (a mezzanine is an object of kind `mezzanine`, not a room on a level), a step inside one storey, or nothing under most of an upper room (`share`) |
| `reference-area` | warning | the usable or built area is more than 10% away from `references.areas` (`area`, `value`, `reference`) |
| `coarse-grid`, `base-image` | warning | the grid is coarse for a far room; the aerial photo is missing |
| `no-model` | warning | an object names a `model` that is not in `models/`: it is drawn as its kind |
| `no-picture` | warning | a material names a picture that is not in the house folder: it is drawn in its colour (`path`) |
| `object-overlap` | warning | two pieces of furniture drawn into each other (`other`, and `dist`, how deep), told on the smaller one. The parts they are drawn with are compared, so a chair under a table is fine; rugs, curtains and pieces of one `group` are left out |
| `object-in-wall` | warning | a piece drawn into a wall (`dist`) |
| `object-above-ceiling` | warning | a piece whose top is above the ceiling of the room it stands in (`other`, and `dist`, by how much, past 2 cm): a wrong `z` or `height`. A room open to the roof (`vaulted`) has no such ceiling. What is meant to go past it is left alone: stairs and what is named as a way up, a piece of wall (`kind: wall`), a piece that starts at the ceiling or above it (it stands on the slab: a water tank), and a plain box from the floor that goes 0.5 m or more through the ceiling (a chimney, a duct, a column) |
| `door-hits-object` | warning | a door that opens less than 75° before it hits a piece (`angle`, `other`) |
| `door-blocked` | warning | pieces in front of a door that leave less than 50 cm to walk through (`free`, `others`) |
| `window-covered` | warning | a tall piece in front of half a window or more (`share`, `other`) |
