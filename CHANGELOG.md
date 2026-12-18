# Changelog

## [Unreleased]

- L-shaped sofas: kind `corner-sofa` (preset `sofa-l`), with `corner` for the end where it turns forward.
- `basins` on a sink or a vanity: how many basins it has.
- Shaggy rugs: kind `shag-rug`, a deep, fuzzy pile in 3D.
- 3D page: one *View* selector instead of four buttons, the renovation picked in the scenario selector, *Night* a button in the top bar; the side panel in sections that fold (Layers, Videos, and *Where each thing comes from* at its foot); *Labels* is a layer like the others.
- 3D page: picking a view by hand (Front, No roof, Low walls) leaves the camera where it is; From above looks straight down on the spot the camera was looking at.
- Record in a format: the whole view, landscape 16:9, portrait 9:16 or square; what stays out is darkened while you frame it, and the video is that part only (1920 pixels on its long side).
- Railings with `curb` (the low base; 0 leaves it out, for a gate of bars), rattan chairs (`wicker-chair`, leaning back from 0.95 m deep) and gas cylinders (`gas-bottle`, presets `gas-p13`, `gas-p45`).
- Kitchen appliances: `dishwasher` (built in: the cabinets' sides and the worktop around a stainless door; with `open: true` it is drawn open, the door lying in front with the lower rack and plates), `oven` (built in under a counter), `microwave`, `oven-tower` (tall cabinet with a built-in oven and a microwave) and `water-filter`.
- `buffet`: a sideboard whose doors sit between two full-height side panels in the accent color.
- `model-add`: the files a .gltf points to must be next to it (or below), or http(s) beside its address; a model from elsewhere cannot pull another file of the machine into the house.
- Recording stops by itself at 15 minutes, the longest take the server takes (it used to refuse the take, and the recording was lost).
- `place` puts a microwave, a water filter, a sink and a cooktop at the counter height (0.9) and a built-in oven at 0.15 by default; every kind has a name on the pages in both languages.
- Videos can be deleted: a red trash next to *Download* asks first, and a video being made stops; `video-remove <id>` from the command line.
- States of a piece (`open` for a dishwasher), switched with a checkbox in the 3D panel and the plan editor; a recording captions and replays the switch.
- Cabinet doors are 1 cm apart with a dark groove between them, so each door reads in 3D.
- Wine racks (`wine-rack`: cubbies with bottles) and side-by-side fridges (a `fridge` from 0.85 m wide; preset `fridge-side-by-side`).
- *Record* on the 3D page: the camera and the actions are recorded, and the server makes the video afterwards (30 fps, 1920 wide, H.264), with captions of the actions only and the changed pieces flashing. Videos are listed in the side panel and kept 7 days. `videos` lists them; `video take.json` makes one from a camera path written by hand.
- The 3D page keeps the layers in its side panel; a *Labels* switch (and `?labels=0`) hides the names over rooms and pieces on both pages.
- Objects drawn as furniture (`kind`, `facing`, `z`, `accent`): seating, beds, tables, cabinets, kitchen, bathroom, TV, curtains, plants and trees, cars, steps, and devices (cameras, lights, sensors, sockets, switches, panels, access points, air conditioners), in 3D and on the plan.
- `furniture` lists the kinds and the presets; `place` puts a piece against a wall of a room at its usual size and says what it overlaps.
- Layers (`layer`, house `layers`), shown or hidden on both pages and in `render --hide/--only`; `items --layer`.
- Cameras and floodlights turn to a `target` and show what they cover; a night mode turns the lights on (`render --night`).
- Groups of objects (`group`): they move and turn as one, on the plan and with `move` and `turn`.
- glTF models (`model`): `model-add` brings a .glb or .gltf in, normalised and with its licence; `models` and `model-remove`; `place` puts one at its real size; the 3D view, the glTF export and the static site carry them. The example house has a CC0 car.
- Overlay scenarios (`copy --overlay`): a renovation kept as changes on top of the house as it is, which follows the fixes to it; a button on both pages turns it on and off, and the plan marks what it adds, changes and takes away.
- Kinds `cooktop` (for islands), `wall` (a stub or half wall, with a slatted finish in its accent; up to the ceiling) and `guitar`; a sink from 0.8 m wide has two basins; a `structure` layer.
- Folding doors (`opens: fold`), and sliding doors in several panels (`leaves`), with glass panes (`glass`): balcony doors.
- In 3D, objects stand on the top of the floor, so a rug shows.
- The plan on the Earth (house.json `geo`): `geo <x> <y>` gives latitude, longitude and links to the map and to Street View from there; a *Street View from here* button in 3D. Left out of the static copy.
- Streets and sidewalks (`surroundings` with an `id`) take photos with `link`; a tap on them in 3D shows the views from outside, and the static copy carries them.
- An open side can be closed with glass below its beam (window `glass` with `open`).
- Wardrobes with sliding doors (`opens: slide`) and a door count (`leaves`, also on cabinets); pieces turned off the grid (`rot: 45`), drawn turned in 3D and on the plan; `office-chair` and `shower` kinds; `place` takes the centre along the wall as `x=` or `y=`, and says which window of that wall a piece stands in front of.
- The example house is furnished with drawn kinds.
- Open pages reload themselves when the server serves newer page code.

## [0.1.0] - 2026-12-15

First version: the house format, walls worked out from the rooms, the plan editor and the 3D view in the browser, the CLI for AI agents (summary, validate, align, scenarios with versions, history and restore, the photo catalog, renders for checking), exports (SVG, DXF, glTF, a static site) and a local server with live updates. [FEATURES.md](FEATURES.md) lists everything, with the command for each.
