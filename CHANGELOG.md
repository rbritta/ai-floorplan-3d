# Changelog

## [Unreleased]

- Plan editor: undo pressed while the removal of a room was still being saved did not bring the room back whole; the late answer of that save no longer takes away what the undo restored.
- 3D page, lighter: a frame is drawn only when something in the picture changed (the camera, the house, what is picked), so a page left open costs next to nothing; at night the sun's shadows, too weak to see, are left out, lamps that stand close together shine as one, and a lamp out of reach of a point is skipped there. A *Quality* selector in the header, kept in the browser, says how many points a frame has: high (the default) draws every point of the screen, medium fewer, and auto fewer only while the camera moves on a machine that takes long over a frame, with the whole picture back when it stops. The picture by day is the same, and by night all but the same.
- The house says how its 3D opens: `view3d` in `house.json` names the scenario, the view, the camera (`from` and `to`, each `[x, y, height]`), the lights on and the names hidden. The address still wins, and `render` does not follow it. `house` shows it, and `floorplan3d.view3d` in the browser console gives the page as it is now, ready for `house-set view3d='...'`. The example house opens from the angle of the README picture, after the renovation, with the cameras and the air conditioning hidden.
- Pages: the browser keeps what was chosen in it a piece at a time (the layers hidden, the lights, the names), and a piece nobody chose follows the house. What an older page kept, all three at once, is left aside.
- 3D page: where nothing can be recorded (a static copy such as the demo, which has no server to make the video, or a page that may only look) *Record* stays in its place, dimmed, and pressing it says why. It used to be missing without a word.
- Fixed, 3D page: the list of videos is drawn again only when something in it changed. While a video waited it was made anew every 2 seconds, which folded the section back and could take the trash from under a click.
- The example house is furnished room by room (drawn furniture, lights, cameras, a car as a glTF model, groups and layers) and has a second scenario, *After renovation*, kept as an overlay on the first: the demo and `new-house --example` show both.
- Fixed, videos: `serve` no longer stops when ffmpeg is missing or fails early (the video ends as failed, with why); the server's queue leaves a video the `video` command is making, and takes again one left half made by a process that is gone; a take deleted while it is made stops; the same take is never made twice at once; a video watched and left half way lets go of its file.
- A take that does not reach the server is kept: the page offers to send it again, to save it as `take.json` or to let it go. A take keeps at most 30 camera positions a second, and ends at 15 minutes however late the page stops.
- Fixed, plan editor: a field typed and left by a click on another item was saved to that other item (and undo then made it a copy of the first); undo puts back only what its step changed, so it no longer takes away what someone else wrote meanwhile; a room deleted comes back with its windows; Delete asks again for each item; an object made a room is saved; an id deleted on the page is not given to a new item.
- Fixed, 3D page: *See from outside* leaves the room again; a street or sidewalk stays picked when the scene is drawn again; a replay shows the labels in a tall or square video, keeps a piece in the state it had at each moment across a change of scenario, and runs an action that comes with a camera in the same event.
- The aerial photo is kept without its metadata (EXIF: where and when it was taken, the camera), by `base` and again by `export --static`; imported photos are written without it too. `base --width` or `--height` alone keeps the photo's proportions; another image starts its placement over.
- `model-add` from an address reads the other files of a `.gltf` only from its own site and follows no redirect for them; `model-remove` deletes only a `.glb` inside `models/`.
- Overlays: what an overlay says about an item its base lost waits in the file for the item to come back, instead of going with the next write; an overlay that was removed is restored only onto its base.
- `place`: in an L-shaped room it uses the part of the wall, and the middle, the room still has; placed again, a piece keeps its size, height and `z`, and takes the level of the room it goes to; `rot=` without a wall; it refuses what it would not use (`at=` without `wall=`, the coordinate the wall already gives, `room=` naming an object) and says which door the piece is in the way of. `furniture <kind>` lists the states of a piece.
- `turn`: an L sofa keeps the end it turns at, and a piece off the grid turns once, by its angle.
- `edge --inside` moves a door on the wall once (it could end 7 cm off its wall), and a room open to that side comes along. `set` with `rot` and edges together gives the box asked for.
- `new-house` refuses a folder that still holds the scenarios of a house; `houses --add` and `new-house --keep-default` keep the house every command was using, also when it was the only one and had no `default`.
- CLI: `--help` alone lists the commands and `<command> --help --json` answers in JSON; an empty `--scenario`, `--house` or `--folder` is refused instead of meaning the default; `set id=`, `add ... type=<another>`, edges on a door or a window, a door at an angle other than 0 or 90 and a count that is not a whole number are refused with what to give instead; `fence-add` run again adds nothing, and refuses a second fence on the same line; `render --hide/--only` refuses a layer that does not exist; names such as `constructor` find nothing instead of breaking the command.
- `validate`: a door in a wall that fills a gap of 20 to 33 cm between two rooms is no longer "a wall running into it"; it runs on a file edited by hand with an entry that is no item.
- `import`: a `%` in a file or folder name is part of the name (ffmpeg read `photo%d.jpg` as a numbered sequence); a video named to it is left out, like one in a folder; the same picture given twice goes in once; an import that fails leaves no picture behind. `move-photo` knows streets and sidewalks.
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
