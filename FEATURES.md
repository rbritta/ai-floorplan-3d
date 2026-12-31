# Features

Each feature has a fixed number. A new feature goes at the end of its group with the next free number; numbers are never reused.

✅ done · 🔶 partial · 📋 planned

## F1 Plan

| # | Feature | Where | State |
|---|---|---|---|
| F1.1 | Rooms as rectangles (centre, size, rotation) | `add`, `set`, editor | ✅ |
| F1.2 | Computed walls: wherever rooms touch, or a room meets the outside, from a grid of 2.5 cm cells | `core.build` | ✅ |
| F1.3 | L-shaped room: the smaller room cuts the larger one (an outdoor area never cuts a room) | automatic | ✅ |
| F1.4 | No wall between two rooms (open plan) | `open`, `close` | ✅ |
| F1.5 | Doors: swing, sliding, pivot, doorway | `add door`, editor | ✅ |
| F1.6 | Windows attached to a room's wall, with sill and top; the open side of a porch | `add window`, "+ Window" in the editor | ✅ |
| F1.7 | Outdoor areas (garage, yard, pool, lawn) | `add outdoor` | ✅ |
| F1.8 | Object as a box with height and colour (furniture placeholder) | `add object` | ✅ |
| F1.9 | Items kept off the plan | `onPlan=false`, editor list | ✅ |
| F1.10 | Aerial photo or scanned plan as background, to scale; placed from two known spots | `base`, `base --points` | ✅ |
| F1.11 | Reference outlines (roof seen from above, area on the deed) | `references` | ✅ |
| F1.12 | Levels: rooms on several floors, each with its own walls | `level`, level selector, `--level` | ✅ |
| F1.13 | Wall thickness and parapet height for the house or a scenario; a parapet per room, for the taller volumes of a house | `defaults.wallThickness`, `defaults.parapet`, `room.parapet` | ✅ |
| F1.14 | Doors and windows follow the room side they are on when it moves | `edge`, `set`, `align`, editor | ✅ |
| F1.15 | A door added without `rot` takes it from the nearest wall (and says when no wall is near) | `add door` | ✅ |
| F1.16 | Straight walls: a side shared with another room keeps its wall on the line for its whole length, and so does the outer side of the next room on the same line; the inside measure of each room | `core.build`, `summary`, `edge --inside` | ✅ |
| F1.17 | A room from its edges, as `summary` gives them: `x0`, `x1`, `y0`, `y1` instead of centre and size | `add`, `set` | ✅ |
| F1.18 | Which room a door opens into, and where its hinge is; a door added between a room and the outside opens into the room; a door added where two storeys meet asks for its level | `summary`, `add door` | ✅ |
| F1.19 | Groups of objects that move and turn as one (a bar and its stools, a bed and its nightstands): dragging one drags the group, Alt drags only it | `group`, `ungroup`, `move <group>`, `turn`, editor | ✅ |
| F1.20 | Turn an object or a group a quarter turn: places, fronts and targets turn about the group's centre | `turn`, editor (R, *Turn group 90°*) | ✅ |
| F1.21 | A lot whose corner is not the plan's 0, 0 (a plan started from the house, with the lot line before it) | `lot.x`, `lot.y` | ✅ |
| F1.22 | Drawn walls: from one point to another at any angle, straight or curved, each with its thickness, height (sloping too), a finish on each side and a skirting; corners meet at any angle. They live beside the worked out ones | `add wall`, `walls-around`, "+ Wall" in the editor (ends, curve and corners by dragging) | ✅ |
| F1.23 | Rooms, outdoor areas and objects with an outline of any shape | `add <type> outline=`, `points`, editor (drag a corner) | ✅ |
| F1.24 | Doors and windows on a wall at any angle, with an opening of any shape (an arch, a circle) | `add door`, `add window x= y=`, `cut` | ✅ |
| F1.25 | A house from a Sweet Home 3D file (`.sh3d`): walls, rooms, doors, windows, furniture with its models, colours and textures, levels, texts, compass and the scan under the plan; the kind of each room and piece worked out from its name, rooms traced from the walls when none is drawn, and a list of what was guessed or left out | `import-sh3d` | ✅ |

## F2 Measuring and checking

| # | Feature | Where | State |
|---|---|---|---|
| F2.1 | Areas: rooms, usable floor (without walls), built (with walls), rooms + garage, compared with the reference; usable floor per room | `area`, `summary`, plan header and list | ✅ |
| F2.2 | Validation: duplicate id, type and fields, house settings, nearly aligned edges, door off any wall, window without a room, room outside the lot | `validate` | ✅ |
| F2.3 | Proposed and applied alignment in one pass (doors go to the new line; a chain of steps is left alone) | `align [--keep ID] [--apply]` | ✅ |
| F2.4 | Move one wall without touching the opposite one | `edge` | ✅ |
| F2.5 | Short text summary to put in a prompt: the whole plan, the plan without the furniture and the drawn walls (counted), or one room with what is in it, its drawn walls, doors and windows | `summary`, `summary --plan`, `summary --room` | ✅ |
| F2.6 | Unknown fields and wrong values refused with "did you mean" | `set`, `add`, `validate` | ✅ |
| F2.7 | Plan walls layer: the walls the 3D view builds, drawn on the plan | `plan.html`, "Walls" | ✅ |
| F2.8 | Every room has a way in from outside; a door on its wall line, no wider than the wall; openings not drawn over each other; window top under the ceiling; outer walls inside the lot | `validate` | ✅ |
| F2.9 | The plan as data; each object says the room it stands in | `summary --json` | ✅ |
| F2.10 | Each problem with a code and its numbers; warnings that fail a script | `validate --json`, `validate --strict` | ✅ |
| F2.11 | Storeys: a floor inside the room below, a step inside one storey, an upper room over nothing | `validate` | ✅ |
| F2.12 | A dragged room snaps to the edges of the rooms beside it | `plan.html` | ✅ |
| F2.13 | Who cuts whom: a change that makes or ends an L shape says so | `set`, `move`, `edge` | ✅ |
| F2.14 | A change that brings a new `validate` error is saved and named (exit code 2 in the CLI, `problems` in the server's answer); one that makes a room bigger than the lot is refused. House settings too: a lot the rooms no longer fit is refused | every change, from the CLI or the browser | ✅ |
| F2.15 | Doors at a corner, upper-floor doors to nothing, turned rooms, windows past the end of their wall or off it | `validate` | ✅ |
| F2.17 | Areas more than 10% away from the reference (the deed, the listing) | `validate` (`reference-area`) | ✅ |
| F2.18 | Furniture that does not fit: two pieces drawn into each other, a piece in a wall, a door that hits one or has no way past it, a window behind a tall piece | `validate` | ✅ |
| F2.19 | Names on the plan that never cover each other: rooms first, a piece when its name fits on it (more of them as one zooms in), any other on hover | `plan.html` | ✅ |
| F2.16 | Moving a shared wall by its inside measure moves the rooms on the other side of it too | `edge --inside` | ✅ |

## F3 3D

| # | Feature | Where | State |
|---|---|---|---|
| F3.1 | Walls, floors, ceilings, ceiling finishes, ceiling height per room | 3d.html | ✅ |
| F3.2 | Named materials with colours taken from the photos | `materials` in house.json | ✅ |
| F3.3 | Surroundings: ground, streets, sidewalks; rectangles or any other shape | `surroundings` in house.json | ✅ |
| F3.4 | Walls, railings, gates and feature walls around the lot, in any direction (a chamfered corner, a slanted wall); hidden where the house touches them | `fences` in house.json | ✅ |
| F3.5 | Light and shadows sized to the lot (a fixed light, not the sun of the place: `north` does not move it) | automatic | ✅ |
| F3.6 | Views (no roof, low walls, from above, front) and walking into a room; a view picked by hand keeps the camera where it is (from above looks down on the same spot) | 3d.html (*View*), `?view=` | ✅ |
| F3.7 | Roofs: rectangles with a height, a slope in percent and the side they fall to (one pitch, two from a ridge, or level: a slab, a canopy); the walls under one go up to meet it, with glass above an open side; a room open to the roof (`vaulted`) and a lining under it. Hips and valleys are not drawn | `roofs` in house.json, `room.vaulted` | ✅ |
| F3.8 | Furniture as glTF models: `model-add` brings a .glb, .gltf, .obj, .3ds, .dae or a .zip with one (file or address) in, normalised to metres and front +z, with its licence; `place` uses its real size; the 3D view fits it into the object's box | `models`, `model-add`, `model-remove`, `object.model` | ✅ |
| F3.9 | Furniture from the photos: the agent identifies the piece, picks a kind or preset and sizes it from the room. Drawn kinds (F3.12) or glTF models (F3.8); a model of the very piece from its photos is not done yet | RECIPES.md, `place` | 🔶 |
| F3.10 | First-person walk | — | 📋 |
| F3.11 | Sun from the place, the date and `north` | — | 📋 |
| F3.12 | Objects drawn as furniture from simple parts sized to their box: seating, beds, tables, cabinets, kitchen, bathroom, TV, curtains, plants, trees (round, pine, palm), cars, steps; on the plan from above too | `object.kind`, `facing`, `z`, `accent`; `src/furniture.js` | ✅ |
| F3.13 | Catalog of kinds and presets (a kind with a usual size: bed-queen, tv-65, pine-big, car-sedan) for an agent to pick from | `furniture [--layer]` | ✅ |
| F3.14 | Place a piece against a wall of a room by its usual size, facing into the room, and say what it overlaps, where it sticks out, which window it covers and which door it is in the way of; in an L-shaped room, on the part of the wall the room still has | `place` | ✅ |
| F3.15 | Layers (furniture, garden, cameras, security, lights, electrical, automation, network, plumbing, climate, structure, or your own) shown or hidden on both pages | `object.layer`, house `layers`, `?hide=`, `?only=`, `render --hide/--only`, `items --layer` | ✅ |
| F3.16 | Cameras and floodlights that turn to a target and show what they cover (fan in 3D and on the plan) | `target`, `fov`, `range` | ✅ |
| F3.17 | Night: dimmed sun and the lights of the house on (lamps close together shine as one) | *Night* button, `?night=1`, `render --night` | ✅ |
| F3.18 | Video of the 3D view: the camera and the actions are recorded on the page and the server makes the video afterwards (30 fps, 1920 wide), captions of the actions only, the changed pieces flashing; listed in the side panel, kept 7 days; in a format (whole view, 16:9, 9:16, square) with what stays out darkened; a camera path written by hand makes one too; the red trash deletes one (a video being made stops); where nothing can be recorded (a static copy, a page that only looks) the button stays, dimmed, and says why | Record, `videos`, `video take.json`, `video-remove` | ✅ |
| F3.19 | States of a piece (a dishwasher or a counter with its doors open), switched with a checkbox in the 3D panel and the plan editor; a video records the switch | `open`, `furniture` (*states*) | ✅ |
| F3.20 | Streets and sidewalks with photos of their own, shown when tapped in 3D | `surroundings[].id`, `link` | ✅ |
| F3.21 | Where the house is on the Earth: latitude and longitude of any plan point, map and Street View links (a button on a tapped street or sidewalk); private like the notes | `geo`, house.json `geo` | ✅ |
| F3.22 | The house says how its 3D opens: the scenario, the view, where the camera stands and what it looks at, the lights on, the names hidden. The address still wins, and so does what someone switches on the page, which the browser keeps a piece at a time | house.json `view3d`, `house-set view3d.…`, `floorplan3d.view3d` | ✅ |
| F3.23 | Picture quality, chosen on the page and kept in the browser: high (every point of the screen, the default), medium (fewer points, lighter) or auto (fewer only while the camera moves, on a machine that takes long over a frame) | *Quality* selector | ✅ |
| F3.24 | Finishes with a picture (a tile, wood, brick, fabric) at its real size on floors and walls | `material --image --size --angle --offset` | ✅ |
| F3.25 | Doors and windows drawn with a 3D model that fills their opening | `door.model`, `window.model` | ✅ |
| F3.26 | Mezzanine: a floor part-way up a tall room, and one button that hides it with all that stands on it (worked out from where each piece is, not from a mark on it), to show what is under it in every view; the stairs stay; on the plan each press shows one of the two floors; a video records the switch | `kind: mezzanine`, *Mezzanine* button, `?mezzanine=0`, `render --no-mezzanine`, `summary` (*on*) | ✅ |
| F3.27 | The fences of the lot (walls, railings, gates) switched off in 3D, to see the house from the street as from its door; kept in the browser and recorded in a video like a layer | *Fences* in *Layers*, `?fences=0`, `render --no-fences`, `layer: fences` | ✅ |
| F3.28 | A light's own strength in the night view: many small spots in one ceiling take a share each, and the room is lit as by one good lamp instead of washed out | `brightness` | ✅ |

## F4 Scenarios

| # | Feature | Where | State |
|---|---|---|---|
| F4.1 | Several scenarios per house ("as it is", "without the kitchen wall") | `scenarios`, `copy`, selector on both pages | ✅ |
| F4.12 | A renovation as an overlay: only its changes are kept, on top of the house as it is now (fixes to the house reach it); picked in the scenario selector on both pages, and the plan marks what it adds (solid orange), changes (dashed orange) and takes away (dashed red) | `copy --overlay`, `scenario.overlay` | ✅ |
| F4.2 | History of each scenario and restore | `history`, `restore` | ✅ |
| F4.4 | Renovation cost estimate (m² of wall removed, new floor) | — | 📋 |
| F4.5 | History of `house.json` and of the photo catalog, and restore | `history house`, `history photos`, `restore` | ✅ |
| F4.6 | Settings of one scenario only (a renovation with other materials or fences) | `--in-scenario`, `scenario.house` | ✅ |
| F4.7 | Two people changing the same item: the second is told, nobody loses work silently | three-way merge, exit code 4, the page reloads | ✅ |
| F4.8 | A note on each change, shown in the history; a version by its number | `--note`, `history`, `restore v12` | ✅ |
| F4.9 | Rename and remove a scenario (its history stays, and it comes back) | `scenario-rename`, `scenario-remove`, `restore` | ✅ |
| F4.10 | Refuse a change when the scenario, `house.json` or the photo catalog moved on since it was read | `--if-version` | ✅ |
| F4.11 | Removed scenarios: listed, with their history, and an id used again goes on after its last version | `scenarios --removed`, `history` | ✅ |

## F5 Photos

| # | Feature | Where | State |
|---|---|---|---|
| F5.1 | Catalog with source, description and tags | `photos`, `describe` | ✅ |
| F5.2 | Photo linked to a room, door or window | `link`, `unlink`, `move-photo` | ✅ |
| F5.3 | Import images (JPEG up to 1920 px, with thumbnail) | `import` | ✅ |
| F5.4 | Frames from video, on scene changes or every N seconds | `frames` | ✅ |
| F5.5 | Contact sheet: many photos in one image, with id and room | `sheet` | ✅ |
| F5.6 | The room's photos in the editor | plan.html | ✅ |
| F5.7 | Drop near-duplicate frames by similarity | — | 📋 |
| F5.8 | An image already imported (same bytes) is skipped; a file that fails is reported, the rest go in | `import`, `frames` | ✅ |
| F5.9 | A photo set aside: kept, out of the to-do lists | tag `discard` | ✅ |

## F6 Visual checks

| # | Feature | Where | State |
|---|---|---|---|
| F6.1 | JPEG render of the 3D view or the plan, without opening a browser; from any point looking at any other, to stand where a photo was taken | `render`, `render --camera` | ✅ |
| F6.2 | 3D from inside (from two opposite corners) and from above next to the room's photos | `compare`, `render --inside --from` | ✅ |
| F6.3 | Render at phone size | `render --phone` | ✅ |
| F6.4 | Contact sheets in pages, small enough for a model to read | `sheet --page`, `--per-page` | ✅ |
| F6.5 | Guides for an image model, from the same camera as the picture: depth (near in white, far in black) and the lines of what is seen (white on black), as PNG | `render --guides depth,lines` | ✅ |

## F7 Use

| # | Feature | Where | State |
|---|---|---|---|
| F7.1 | Local server with several houses, live updates across tabs | `serve` | ✅ |
| F7.2 | Read-only mode | header `x-floorplan-readonly` | ✅ |
| F7.3 | Works behind a reverse proxy under any path prefix | relative URLs under `/h/<house>/` | ✅ |
| F7.4 | New house from the template | `new-house` | ✅ |
| F7.5 | Pages also run as a static site or on their own in the browser; as a claude.ai artifact, the data layer reads one scenario from the artifact's database, but no command publishes one yet. Only the server tells two people apart when they change the same thing: the artifact mode writes over | `app/data.js`, `export --static` | 🔶 |
| F7.6 | Pages in English and Brazilian Portuguese | `app/strings.js`, `locale` | ✅ |
| F7.7 | Only known host names are answered (DNS rebinding) | `allowedHosts` | ✅ |
| F7.8 | House settings from the CLI: lot, defaults, materials, fences, surroundings, labels, aerial photo, checked on every change | `house-set` (with list positions and `+=`), `material`, `fence-add`, `base` | ✅ |
| F7.9 | Which house a command uses: `--house`, the config's `default`, or the only one; never a guess between several | `pickHouse`, `new-house`, `houses --default` | ✅ |
| F7.10 | Take a house out of the config (its folder stays) | `houses --remove` | ✅ |
| F7.11 | A save that does not reach the server stays on the page and is sent again when the server is back | `plan.html` | ✅ |
| F7.12 | A drag that moves a room and the doors on its sides is one save, all or nothing | `plan.html`, `POST api/scenarios/<id>/items` | ✅ |
| F7.13 | Two processes writing the same file: the second waits its turn, up to 20 seconds, then stops with exit code 5 (busy) | every change | ✅ |
| F7.14 | Put an existing house folder back in the config (a new clone, another machine) | `houses --add` | ✅ |
| F7.15 | A change to the house settings from the CLI reaches the open pages too | `serve` | ✅ |
| F7.16 | An open page reloads itself when the server serves newer page code | `serve` (code stamp on the live stream) | ✅ |

## F8 For AI agents

| # | Feature | Where | State |
|---|---|---|---|
| F8.1 | Instructions and code map | `AGENTS.md` | ✅ |
| F8.2 | Recipes for recurring flows | `RECIPES.md` | ✅ |
| F8.3 | New command: one file in `src/commands/`, found by the CLI | `AGENTS.md` | ✅ |
| F8.4 | JSON output for any command | `--json` | ✅ |
| F8.5 | Tests that never touch a real house | `npm test` | ✅ |
| F8.6 | The version of the package, for a bug report or a script that needs a feature | `--version` | ✅ |
| F8.7 | The documents of the package printed from wherever it was installed, for an agent that starts in the folder of a house | `guide`, `guide agents` | ✅ |

## F9 Export

| # | Feature | Where | State |
|---|---|---|---|
| F9.1 | Plan as SVG: furniture drawn from above, every kind of door, each room labelled with its inside measure and usable floor | `export --svg` | ✅ |
| F9.2 | Plan as DXF (R12, metres with `$INSUNITS`, one layer per kind, one level above the other, accents as `\U+XXXX`) | `export --dxf` | ✅ |
| F9.3 | 3D model as glTF (.glb), with named nodes | `export --gltf` | ✅ |
| F9.4 | Static site of the pages, read-only, with an editable copy in the visitor's browser; notes and photos not on show left out unless asked; made whole before the folder changes, and over an earlier copy only that copy's own files | `export --static [--with-notes] [--all-photos]` | ✅ |
