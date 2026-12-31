# Changelog

## [Unreleased]

- The example house has a third scenario, *Option 2 (mezzanine office)*, kept as what it changes in the renovation: an office on a mezzanine over the entry, with its stair, guardrail and cabinets as models made for it, a winter garden by the living room, and the pantry and the laundry in each other's place. The demo and the picture of the README open on it, and the README shows the other two scenarios from the same place. The house as it is has a few doors corrected.

## [0.6.0] - 2026-12-31

- `render --guides depth,lines` also writes, from the camera of the picture, the two pictures an image model takes as a guide (a ControlNet, or a service that asks for a depth or structure image), so that it draws a realistic view with the walls, the openings and the furniture where the house has them. Depth is near in white and far in black, relative to what is seen; lines are the edges of what is seen, white on black. They are PNG files named after the picture (`-depth.png`, `-lines.png`), and the picture is then of the scene alone, without the names of the rooms: the three have one size and show the same. Glass is left out of the guides, which show what is behind a window; walls cut low and models are in them as in the picture. The tool calls no model. RECIPES.md, "A realistic picture from an image model".

## [0.5.1] - 2026-12-31

- The 3D view no longer burns pale surfaces out. By day the sky and the sun added up to 1.28 on a floor, and in a room walked into the lamp took that to 1.7: a tile floor, the walls and a white bed came out as one white area, in the page, in `render`, in `compare` and in a recorded video. Now the lights add up to 1 where they are strongest (sky 0.62, sun 0.59, the lamp of the room 0.45), so each surface shows the colour it was given; the night view is as it was, but for the lamp of a room walked into. A view by day is a little darker than before.
- The picture under the plan is called a base image by the editor's slider and by the answers of `base` and `house`: it is a scanned plan as often as an aerial photo.
- README: how an agent works with the tool comes before the quick start; a short "Show it to someone" (a static copy and `npx serve` for a phone on the same Wi-Fi); when to script a BIM tool instead, and that there is no IFC export. It said there were no stairs: there is the `steps` piece.
- Windows: a process killed while its browser was open (a test stopped half-way, a server restarted in the middle of a video) left the temporary profile of that browser behind, ten megabytes or more each time, in a folder Windows does not clear. A profile now names the process that made it, and the next start of a browser removes those whose process is gone.
- The picture of the example apartment in the README was taken again at the same angle, in the new light.

## [0.5.0] - 2026-12-31

A shorter way into a house for an agent, and a round of review over what a house folder can do to the tool: `summary` by plan or by room, `guide` for the documents of the package, a recipe from a floor plan, a static copy that is made whole or not at all, and checks that know a cellar, a slope and a staircase.

### New

- `summary --plan` leaves the objects out and counts them by room, and `summary --room <id>` gives one room or outdoor area with the objects in it, the doors that lead to it and its windows: a furnished house is mostly furniture (the example house is 184 lines whole, 63 with `--plan`). In `summary --json` each object says the `room` it stands in. With walls drawn one by one (an imported plan), `--plan` counts them too instead of listing each, and `--room` lists the room's: its drawn walls, the doors that open onto an outdoor area (`between kitchen and outside (yard)`, `onto` in the JSON) and the windows put on a drawn wall by their place (`rooms`).
- `guide` prints the documents that come with the package (`guide agents`, `guide recipes`, `guide format`, `guide features`, `guide design`, `guide changelog`), wherever it was installed: an agent that starts in the folder of a house had no way to find them. The last lines of `help` and the Quick start name it.
- Recipes: "From a floor plan" (a scanned plan under the editor from two ends of a printed dimension, the rooms from its inside measures). The mezzanine recipe puts its desk on the slab (it stood 40 cm past the edge) and gives the `render --camera` that shows what is on it.
- `validate` warns of a door taller than the ceiling of a room it leads to (`door-top`), of a piece of furniture whose top is above the ceiling of its room (`object-above-ceiling`: a wrong `z` or `height`; stairs, a piece of wall, what stands on the slab above and a plain box that goes well through the ceiling, a chimney or a duct, are meant to), and of rooms on more than one level with no stairs between them (`no-stairs`: stairs are a room named as a way up or an object of kind `steps`, or one named stairs, ladder or lift, about as tall as the rise).
- `add door` says the room the door opens into, and a door between a room and the outside opens into the room unless `side=` says otherwise (with `side` 1 for all, the front door of a house opened into the street on two of its four sides). A wrong `side` is answered with what 1 and -1 mean. On a drawn wall of any thickness too.
- SVG and DXF: a room with no single inside measure (an L, an outline, drawn walls) has its size marked `max.` and its real floor beside it, where the box it fits in looked like a clear width (`Office 3.93 × 3.58` is now `Office max. 3.93 × 3.58 (12.62 m²)`).
- `--version` prints the version of the package (`--version --json` as data).

### Plans and imports

- `validate`: the ground floor is the lowest level that is not below ground (from 0.5 m under 0 up; a house wholly below 0 has its highest level for ground). With a basement the lowest level was taken for the ground, so the front door "led outside where there is nothing to step on" and the rooms of the ground floor had "no way in". A basement is now reached like an upper floor, and so is the street level of a house on a slope, whose door to the outside is the one on its lower floor.
- A room that a drawn wall stands in (the thicker wall of the room beside it, drawn by hand) has no inside measure: `summary` gave one that the walls did not leave, and `edge --inside` set the room by it. `edge --inside` refuses there and says why. This holds whatever the size of the room and the thickness of the wall (a long room with a thin drawn wall on its short side kept its measure).
- `import-sh3d`: the walls of a hidden level come in off the plan, like its rooms and furniture, and a wall is "drawn over another" only on its own level. Two levels at the same height (a layout as it is, a hidden one as it could be) were merged into one house, and the walls of the shown one could be the ones left out. The answer says when two levels share a height. What is worked out from the walls stays within the hidden level too: the rooms its walls close when none are drawn, the ceiling of a room, whether a terrace is closed.
- `model-add` measures a model whose positions are whole numbers standing for -1 to 1 (quantized) in metres, where it said 65,534 m. A `.glb` that names a picture by address gets it packed in, from its own folder or site only, and one that keeps its data in another file is refused with what to give instead. A `.glb` with no list of meshes is said to have no mesh.
- `model-add <address>` gives up on a site that sends nothing for 30 seconds (`FLOORPLAN3D_FETCH_WAIT`), and stops at 60 MB as the bytes come, where an answer that did not say its size was read whole first.
- `base` and `material --image` measure a photo taken with the phone on its side as it is shown (EXIF orientations 5 to 8), where the aerial photo came out squashed.
- Reading a `.sh3d` or a `.dae`: a very long tag, or a great many `<!...>` declarations, no longer take seconds (each is read in one pass), and `&constructor;` stays as written.
- The answer of `move`, `resize` and `edge` names the right rooms in "a now cuts b" when an id has a `>` in it (a file edited by hand).

### The copy to share (`export --static`)

- `export --static` takes the EXIF off every photo and thumbnail, as it did off the aerial photo: a photo put in `photos/` by hand went out with where it was taken. A photo that is not a JPEG, PNG or WebP is left out and named.
- `export --static`: a model is only a `.glb` in `models/`, whatever a catalog edited by hand names (it could put a file of the house over a page of the copy), and no file of the house lands on a file of the copy. Layers and materials called `note`, `notes`, `source`, `origin` or `geo` are no longer dropped. `models/models.json` is written also when empty (the pages asked for it and got a 404).
- `export --static` into a folder that holds an earlier copy replaces that copy's own files (listed in its `static.json`) and touches nothing else there, where it refused. A folder that is not such a copy is still refused, and the message says to export to a new one; so is a copy that would land on a file somebody put in the folder, which it names. The copy is made whole in a folder of its own and only then put in place: one that cannot be made (a photo that cannot be read, a full disk) leaves the folder, and the earlier copy in it, as they were.
- The pages of a static copy carry the server's `Content-Security-Policy` themselves: they load and run only files of their own site.
- An overlay whose base scenario is gone shows as unreadable in `scenarios`, and no longer stops `export --static`, `material-remove` and `model-remove` for the whole house. Those two refuse while a scenario cannot be read (it may use the finish or the model) and take `--force`. A scenario left out of the copy is named in the answer, and the copy opens on a scenario it has when the default one is among them.
- `material-remove` also looks at the finishes a scenario names in its own settings (defaults, fences, roofs, surroundings), and `validate` warns of a fence, roof or piece of ground whose material is not in `materials`. It looks only where the finish of the house is worn: a scenario with a finish of its own under that key keeps it, and `--in-scenario` looks at that scenario alone.

### Videos, server and pages

- Videos: a file in `videos/` that is not a video's record (an empty object, no date) no longer stops `serve`: it shows in the list as a video that failed, to be deleted there. A take that cannot be made gets one turn and ends as failed, where two of them kept the queue busy for ever. A video's id is the name of its file, whatever the file says. So does a record with a date out of the calendar, which stopped the list. A turn of the queue that breaks (a `videos` that cannot be listed) no longer leaves the takes of the other houses waiting.
- Videos: stopping a video (a delete, the server closing) ends an ffmpeg that does not end by itself after 3 seconds, where the delete never answered and no later video was made (also when the stop comes with the last frame, or while ffmpeg takes no more frames). A file left half made by a killed render (`.mp4.part.mp4`) goes after 7 days like the rest. A take is kept with the fields the replay reads and no other, and `start.view`, `inside`, `sel` and `level` are checked like the rest. A stop that comes after the last frame, while ffmpeg writes the end of the file, is a stop too.
- Server: a page keeps getting live updates after the `scenarios/` folder of its house is deleted and put back (a checkout, a backup restored) and after the house moves to another folder in the config; before, both stopped them until a restart.
- Server: a body over the size limit always gets its 413 (it could get a cut connection, which a page takes for a bad network), `GET //` is a 400 instead of a server error, and an error sent to a page no longer leaves part of a folder name when the path has a space in it (a user folder named `Jane Doe`). A folder whose name begins with the name of a known one (`beach old` beside `beach`) is no longer cut in the middle.
- 3D page: with no room picked, the panel speaks of photos only in a house that has some (the example house has none, and the demo promised them). A photo an item names and the house does not have (a copy made without its photos) is not one.

### Files

- Writing a model, a finish's picture or a video's record tries again while Windows holds the old file, like every other write, and leaves no `.tmp` behind.
- A folder that refuses the write (no permission, a read-only disk) is said so after 2 seconds, with the system's error, where it was "busy: another process holds the lock" after the whole 20 seconds.
- A JSON file saved with a byte order mark (an editor on Windows) reads like any other: the house, a scenario, `models/models.json`, a `.gltf`, a take given to `video`.
- `move-photo --if-version` between a room and a street refuses a stale version before it writes anything; it wrote `house.json` and then said the scenario had changed.

### Tools and releases

- Windows: starting Chrome (for a picture, the glTF export, a video, and in the tests) no longer counts as a failed logon. Chrome 153 and later ask Windows, each time they start on a new profile, whether the account's password is blank; Windows counts the question as a wrong password, and locks the account after ten of them (the default of Windows 11). Ten pictures in a row were enough. The browser now starts on a temporary profile that already holds the answer, removed when it closes.
- The error for a missing `playwright-core` names the version the CI tests (1.63.0) and the install beside a project's own `ai-floorplan-3d`.
- Releases: a tag publishes only when the CI of its commit passed and no CI run of that commit failed, and the release's own test run has the browser, so no page test is skipped. 0.3.1 and 0.3.2 went out with the CI of their commit cancelled or red; 0.3.0 with its CI green on `main` and red on the tag, the same commit run twice. CI now runs for branches only: the release workflow is what tests a tag.
- For contributors: issue forms, a pull request template and a code of conduct. `src/core.js` is now ten files by subject (items, fields, house settings, shapes, wall grid, roofs, edges, validate, summary, geo) that it gathers: what it exports is the same.

## [0.4.0] - 2026-12-30

A floor part-way up a room, and the house seen with nothing in front of it: a mezzanine that one button hides with all that stands on it, the fences of the lot switched off in 3D, and more kinds of furniture.

- `mezzanine`: a floor part-way up a tall room (a mezzanine, a loft, a platform) is an object of that kind, a slab from its `z` up. A *Mezzanine* button on the 3D page and on the plan hides it with everything that stands on it (furniture, the railing, the lamp and the air conditioner above it), to show what is under it; walls and roofs stay as they are. What goes with it is worked out from where each piece is (its middle over the slab, its base at the slab or higher), not from a layer given to each one, and the stairs, which start on the floor, stay. On the plan each press shows one of the two floors. `?mezzanine=0` and `render --no-mezzanine` do the same, a video records the switch, and `summary` says which pieces are on which mezzanine.
- *Fences* in the layers of the 3D page: switched off, the walls, railings and gates of the lot (`fences` of house.json) are not drawn, so the house shows from the street with nothing in front of it. The line is there while the house has fences; the browser keeps the choice and a video records it, like a layer. `?fences=0` and `render --no-fences` do the same. An object in the new layer `fences` (a gate post, the electric fence on a wall) goes with them.
- Example house: the two posts of the front gate are in the layer `fences`, so they go with the fences of the lot.
- `brightness` on a light: how strong it shines in the night view, as a factor of its kind's light (0.05 to 5; 1 if absent). Many small spots in one ceiling take a share each (0.3), so the room is not washed out.
- A `counter` opens too: `open: true` draws its doors open and the inside empty, so what stands in it (gas cylinders) shows. Switched in the 3D panel and the plan editor like a dishwasher. `leaves` sets how many doors it has, and `undercut` leaves the bottom open under them, for a robot vacuum to drive in and out.
- `washer`: a front-loading washing machine or washer-dryer. `import-sh3d` recognises it by name.
- `bamboo`: a potted bamboo, with thin canes and narrow leaves.
- A `grill` with `corner` has its firebox open at that end too, so the grate slides out over a counter beside it.
- `robot-vacuum`: a robot vacuum at its dock. `import-sh3d` recognises it by name.
- `3d-printer` (enclosed, with its spool unit on top from 0.6 m high) and `monitor` (a computer screen on its stand). `import-sh3d` recognises them by name.
- `bathtub`: a hollow tub with its rim, drain and filler. `import-sh3d` recognises it by name.
- Security, behind a proxy that keeps copies (a CDN or a tunnel, such as Cloudflare): photos, models and textures of the house went out with `max-age` alone, so the proxy could keep one and hand it to someone who had not signed in. Everything of the house is now `private`. Copies already kept last up to a day, or until the proxy's cache is purged.
- Fixed: a page opened on a scenario that had been removed (its address still in a tab or a bookmark) showed the lot with its fences and nothing else, with no way to pick another scenario. It now opens the scenario the house usually opens on.
- Fixed: `house-set layers.<key>= --in-scenario` (or any key under a setting the house itself does not have) was refused with "is an object". It now takes the key out of that scenario, as it does for the others.
- Fixed: behind such a proxy a browser could go on with the pages' old code for hours, and drew a new kind of furniture as a box. The scripts now carry the version of the code in their address.

## [0.3.2] - 2026-12-23

- Fixed, on the plan: when something changed elsewhere (another tab, the CLI, the page's own previous save coming back) while a wall's corner or a group of objects was being dragged, the pieces that go along could stay behind: a corner came apart, a stool did not follow its table. Now all that is being dragged is held until it is let go, and what changed meanwhile is read right after.

## [0.3.1] - 2026-12-23

On npm: `npm install -g ai-floorplan-3d`.

- Installed from npm, the list of houses (`config.local.json`) lives in `.ai-floorplan-3d/` in your user folder. It was written inside `node_modules`, where an update would have taken it away. In a clone it stays where it was.

## [0.3.0] - 2026-12-23

Houses drawn in Sweet Home 3D come in whole, with their furniture and textures: walls at any angle or curved, rooms of any shape, openings of any shape, finishes with a picture and 3D models from more kinds of file.

- `import-sh3d` makes a house from a Sweet Home 3D file: walls (slanted, curved, sloping, with the finish of each side and the skirting), rooms of any shape, doors and windows with the shape of their opening, furniture with its own 3D model, colours and textures, levels, texts, the compass and the scan under the plan. What the file does not say is worked out from names (the kind of a room or a piece), rooms are traced from the walls when none is drawn, and the answer lists what was guessed, changed or left out.
- An example apartment in `examples/sweet-home-3d`: a Sweet Home 3D file anyone can open and import, with the credits of its models and textures. The live demo shows it beside the example house, imported from that file on every publication.
- `model-add` reads `.obj`, `.3ds` and `.dae` too, and a `.zip` with a model and its pictures; `--up +z` for a model made z-up, `--scale` for one in centimetres.
- Doors and windows may have a 3D model (`model`), drawn to fill their opening, and an opening of any shape (`cut`).
- `set <room> type=...` leaves behind the fields the new type does not have and says which, as the plan editor does; it used to refuse the change.
- Drawn walls: a `wall` runs from one point to another at any angle, straight or curved (`arc`), with its own thickness, height (sloping with `heightTo`), a finish on each side and a skirting. Rooms, outdoor areas and objects take an outline of any shape (`points`), and doors and windows stand on those walls at whatever angle they have. The plan editor draws and drags them (*+ Wall*, the corners, the bend), the 3D page and the exports show them.
- Finishes with a picture: a material with `image` and `size` covers floors, walls and pieces at its real scale.
- Fixed: with many processes writing the same house at once, a write could be lost. A process that found the lock of one that had just finished could take it from the next one for a moment.
- Fixed: a `.glb` with pictures inside was drawn white on the pages: their security policy did not let them read the pictures.
- Fixed, inside views: a bright band along the top of the walls, where the sun got past the ceiling. On a small lot the outside views start closer to the house.

## [0.2.0] - 2026-12-22

A furnished house: objects drawn as furniture and glTF models, layers, lights and a night view, roofs and taller volumes, renovations kept as overlays on the house as it is, videos recorded on the 3D page, a plan with names that can be read, and a `validate` that checks the furniture too.

- `validate` checks the furniture too, by the parts each piece is drawn with: two pieces drawn into each other (`object-overlap`), a piece in a wall (`object-in-wall`), a door that hits one before it is open (`door-hits-object`) or has less than 50 cm left to walk through (`door-blocked`), a window behind a tall piece (`window-covered`). All warnings; pieces of one group are taken as put together on purpose. `place` tells an overlap by the same rule.
- Plan editor: names no longer pile up over each other. A room is named in the part of it that is free, a piece of furniture when its name fits on it (more of them as one zooms in); the selected item always is, and the others say their name on hover. The zoom buttons stay together when the toolbar takes two lines.
- SVG export: furniture is drawn from above as on the editor instead of as plain boxes, sliding, folding and pivot doors are drawn as what they are, the names do not cover each other, and lamps and cameras are left out. Fixed: a hinged door on a wall along y was drawn opening to the wrong side.
- 3D page, walking into a room: the eye no longer stops behind, or inside, a column, a wardrobe or an open door; it stands where most of the room is in sight. The check it had for that never saw anything, since it ran before the pieces were in their places.
- 3D page: room names no longer cover each other: one that would goes down a little. The number on *Layers* counts the names too, like the list does.
- `surroundings`: a piece of ground may have `points` instead of the four sides, for a shape other than a rectangle. The example house has its corner sidewalk, where the lawn used to go past the chamfered railing.
- Fixed: under two roofs that cover only part of a wall, or cross over it, each stretch of the wall goes up to the lowest roof above it (it went through one of them). DXF: the name of a level stands over the corner of the lot also when that is not 0, 0.
- Roofs: `roofs` in `house.json`, each a rectangle with the height of its underside at the low edge, a `slope` in percent and the side it `falls` to (`x-`, `x+`, `y-`, `y+`, or `x` and `y` for two pitches from a ridge); without a slope it is a level slab (a canopy, the lid of a box). The 3D view draws them with the roof on (*Front*, inside a room, the glTF), and the walls under a roof go up to meet it, so a gable closes by itself; `open: true` leaves the walls as they are, and `lining` gives the underside another finish. A room with `vaulted: true` has no ceiling of its own: the roof over it is what one sees from inside. `house` lists the roofs.
- A parapet per room (`parapet`): the taller volumes of a house (a box over the entrance, the walls around the water tanks) are rooms whose outer walls end higher, and the wall between two rooms that end at different heights goes up to the higher one. With the roof off, no wall ends above `defaults.parapet`, so the rooms stay in sight.
- Walls go on straight past a corner: where a room's outer side continues the line two other rooms share, its wall stays centred on that line instead of stepping out by half a thickness. Usable and built areas of a plan with such a corner change a little (the example house: 204.05 to 202.58 m² built, with its walls corrected).
- Fences in any direction (a chamfered corner, a wall across the yard), and `height` on a railing.
- The lot's corner need not be the plan's 0, 0: `lot.x` and `lot.y` say where it is, for a plan drawn from the house with the lot line a little before it. The grid, the lot outline, the checks against the lot line, the exports and `geo` follow them.
- `render --camera "x,y,h x,y,h"`: a picture from one point looking at another, in metres: where a photo of the house was taken from and what it shows.
- The example house follows the building plans of the house it was made after (room sizes, doors, windows, ceiling heights), and has its roofs, its taller volumes, the chamfered corner railing and the canopies.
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
