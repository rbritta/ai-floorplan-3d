# Recipes

Ready-made flows for the tasks that come up again and again. Every command is `node bin/cli.js <command>`. Use `--house <id>` when there is more than one house and no default (`new-house` makes the new house the default; `houses --default <id>` picks another), and `--scenario <id>` to work outside the default scenario. `--note "why"` on a change shows up in `history`.

## Check the model against the photos

1. `photos --room <id>` lists the descriptions. Often the text is enough.
2. `compare <id>` makes one image with the 3D view from inside from two opposite corners (between them every wall shows), the 3D view from above with the room highlighted, and the room's photos. `render --inside <id> --from x+y-` looks from any one corner.
3. Look at that image. Check:
   - where the doors and windows are;
   - what is inside the room and what is outside it (sink, wardrobe, shower);
   - whether the proportions match.
4. Fix it with `set`, `edge`, `add window ...` or `move-photo` (for a photo linked to the wrong room).
5. Run `validate`, then `render --highlight <id> --scene-only`.
6. Describe the photos you looked at that had no description yet (`describe`).

## Furnish a room from its photos

1. `photos --room <id>` and `sheet <photo ids> --large`: look at the pieces, where each stands and against which wall.
2. `furniture` lists the kinds and the presets with their usual size (across × deep × height). Pick the closest: a double bed is `bed-double`, a 65" TV `tv-65`, a tall pine `pine-big`.
3. Size it from what is around it in the photo: a door is about 0.8 m wide and 2.1 m high, a counter 0.9 m high, a socket 0.3 m above the floor, a floor tile often 0.6 m or 0.9 m. Change it with `across=`, `deep=`, `height=`.
4. `place <id> <kind or preset> room=<room> wall=<the wall its back is against> at=<start, end, center, or metres from the corner at the lower x or y>` (or `x=` / `y=`, its centre along the wall; `gap=` brings it away from the wall). It faces into the room. Without `wall=` it stands at `x= y=`, or in the middle of the room. In an L-shaped room the wall is the part the room still has, and the middle is the middle of its biggest plain rectangle. Add `name=`, `color=` and `accent=` taken from the photo (`#rrggbb`).
5. Read the answer: it says what the piece overlaps, where it sticks out of the room, which window it covers and which door it is in the way of. Fix with `place` again or `set`. Placed again, the same id moves and keeps the size, the height and the `z` it had; another kind under that id starts from that kind's own.
6. A piece on the wall (TV, cabinet, mirror) takes `z=`, its bottom above the floor. Lights hang under the ceiling by themselves; switches, sockets and cameras go to their usual height.
   A piece standing across a corner (an armchair, a plant stand) takes `rot=45` (with `place ... x= y= rot=45`, without a wall, or with `set`): it turns around its centre, `facing` being its front before turning. Sliding wardrobe doors are `opens=slide leaves=2`.
7. `validate` goes over the whole plan again: pieces drawn into each other or into a wall, a door that hits one or has no way past it, a window behind a wardrobe (pieces moved with `set` or `move` say nothing by themselves).
8. Check with `compare <room>` against the photos, then `describe` the photos you used (`--tags furniture`).

## Move a set of furniture as one

`group <name> <id> ...` puts pieces that go together in one group (a bar and its stools, a bed with its nightstands and lamps). Then `move <name> dx dy` and `turn <name> 90` act on all of them, and on the plan dragging one drags the group (Alt drags only that one). `group` lists the groups with the box around each; `ungroup <name>` undoes it.

## Bring in a 3D model

A drawn kind is a sketch; a glTF model looks like the real thing. Use one for what matters in a picture: the car, the sofa, a tree.

1. Find one under a free licence, best as `.glb`; a `.gltf`, `.obj`, `.3ds` or `.dae` comes in too, with the files it needs next to it or all of them in a `.zip`:
   - **Poly Pizza** (poly.pizza): CC0 and CC-BY low-poly models; each page has a direct `static.poly.pizza/<id>.glb` link. The Quaternius furniture and cars there are CC0 and close to real size.
   - **Poly Haven** (polyhaven.com, models): CC0, in metres, realistic; `api.polyhaven.com/files/<id>` gives the `.gltf` and its files.
   - **Kenney** (kenney.nl, Furniture Kit) and **KayKit**: CC0 packs to download; small, so give them `--length` or `--height`.
   - **Sketchfab**: many CC-BY models (credit the author), but a download needs an account: let the owner download it and give you the file.
2. `model-add <file or address> <key> --kind <kind> --license "CC0 1.0" --author "..." --source <page>`. Read the size it answers (across × deep × height): a car is about 1.8 × 4.5 × 1.5. A model made in centimetres comes out 100 times too big (`--scale 0.01`); one with no real size takes `--length` (its longest side across the floor) or `--height`. If its front looks the wrong way in 3D, add it again with `--front -z`, `+x` or `-x`.
3. `place <id> <key> room=<room> wall=<wall>` puts it at its real size, facing into the room, or `set <id> model=<key>` gives the model to a piece already there (it fits into that piece's box).
4. `render --inside <room>` to check it. `models` lists the models of the house; `model-remove <key>` takes one away once no object uses it.

## Import a Sweet Home 3D house

To see it work first: `import-sh3d examples/sweet-home-3d/example-apartment.sh3d apartment houses/apartment`, a furnished apartment that comes with the repository (not with the npm package).

1. `import-sh3d <file.sh3d> <id> "<folder>" --name "..."` makes a new house from the file, which is only read. It takes a few seconds, more with many models. A file saved by a version older than 5.3 is refused: open it in Sweet Home 3D and save it again.
2. Read the lines it answers: what it worked out, changed or left out. Rooms with no name are named by what is inside them; put the right ones with `set <id> name="..." type=...` (`summary` lists them with their sizes).
3. `validate` says what does not fit, usually as it was drawn: a cabinet into a wall, a door that hits a wardrobe.
4. `render --page plan`, `render --view top` and `render --inside <room>` to look at it beside the original.

The walls come as drawn walls (`type: "wall"`), so moving a room does not move them: on the plan, drag the wall, and its corners, doors and windows go along. The models come with the licence their catalogue gave them, when the file says it (`models`): check it before you publish the house.

## Draw a slanted or curved wall

1. A room of another shape: `add living studio outline="0,0 5,0 5,3 3,5 0,5"`, its corners in order along the inside, then `walls-around studio`, one wall per side.
2. One wall: `add wall w1 from=4,0 to=6,2`; `set w1 arc=60` bends it, `set w1 left=brick thickness=0.2 height=1.1` gives it its finish, thickness and height. Left and right are those of someone walking from `from` to `to`.
3. `add door d1 x=5 y=1` stands on it with its turn; `add window v1 x=.. y=.. w=1.2 sill=0.9 top=2.1` too.
4. A tile or wood from a photo: `material oak --image oak.jpg --size 1.2x0.8`, then `set studio floor=oak`.

On the plan editor: *+ Wall*, drag its ends or the round handle in the middle to bend it. A corner takes every wall that meets there; with Alt, only the one dragged.

## Record a walkthrough

*Record* on the 3D page keeps a take: where the camera is at each moment and what you switch (a scenario, a layer, the night, a room walked into). Nothing is filmed live, so the page stays smooth. When you stop, the server plays the take back in a headless browser, one frame at a time, and ffmpeg makes the video: 30 frames a second, at least 1920 pixels wide, however slow the machine was while recording. Only the actions are captioned ("View: Renovation", "Layer Cameras off"), and what they change flashes: green added, amber changed, red taken away. Next to *Record*, the format: the whole view, landscape 16:9, portrait 9:16 or square; the part of the view that stays out is darkened, so you frame before and while recording, and the video is that part only, 1920 pixels on its long side. The videos are listed in the side panel to watch or download while they are made, and kept 7 days in videos/ in the house folder; the red trash next to *Download* deletes one after asking, and stops it if it is being made (`video-remove <id>` from the command line). Reloading the page does not touch a video being made: the server makes it. A server restarted in the middle starts that video again from the beginning. A take that does not reach the server (it is down, the connection dropped) is not lost: the page offers to send it again, to save it as `take.json` (which `video take.json` makes into the video) or to let it go. Recording needs the server: on a static copy (`export --static`, the demo) and on a page that may only look, *Record* stays in its place, dimmed, and pressing it says why.

For an AI: `videos` lists them with their files. `video take.json` makes one from a take written by hand: a camera path with `glide: true` and the scenarios and layers switched on the way (`help video` has the format). It needs ffmpeg.

## Cameras, lights and other layers

Every object is in a layer: `camera` in `cameras`, `floodlight`, `pendant` and `sconce` in `lights`, `sensor` and `fence` in `security`, `outlet` and `switch` in `electrical`, `hub` in `automation`, trees in `garden`. `layer=` moves one to another or to a layer of your own.

1. A camera or floodlight: `place cam-gate camera room=<area> wall=<wall>` (or `add object ... kind=camera z=2.6`), then `set cam-gate target=<x>,<y>` where it looks. `fov=` and `range=` size the fan that shows what it covers.
2. `items --layer cameras` lists them; `render --only cameras,lights --view top` shows only those; `render --night` turns the lights on.
3. On the pages, the layers show or hide each layer (a menu on the plan, a list in the 3D side panel), *Labels* hides the names over rooms and pieces, and *Night* turns the lights on. In the address: `?hide=garden`, `?only=cameras`, `?labels=0`, `?night=1`.

## Choose how the 3D opens

The house may say what its 3D page shows first to whoever opens it with no address of their own: a static copy sent to someone, the demo.

1. `house-set view3d.scenario=renovation view3d.view=open view3d.night=true view3d.labels=false`: the scenario, the view (`front`, `open`, `low` or `top`), the lights on and the names hidden. Each one is optional.
2. The camera: `house-set 'view3d.camera={"from":[22,-9,20],"to":[7.5,12,0]}'`, where it stands and what it looks at, each `[x, y, height]` in metres on the plan. To take it from the page instead, arrange the page as you want it and run `JSON.stringify(floorplan3d.view3d)` in the browser console: it gives the scenario, the view, the lights, the names and the camera as they are now, ready for `house-set view3d='...'`.
3. A layer that starts hidden is `house-set layers.cameras.hidden=true`, on the plan too.

`house` shows it in a line (*3D opens: ...*) and `house-set view3d=` takes it away. The address still wins (`?view=top`, `?scenario=current`, `?night=0`, `?labels=1`), and so does what someone switches on the page: the browser keeps it, a piece at a time. `render` does not follow `view3d`, so a picture shows what its own options ask.

## Look at the street around the house

1. Put the plan on the Earth once: the latitude and longitude of the corner x=0 y=0 of the lot (from the city cadastre, or a map) with `house-set geo.lat=... geo.lon=...`, and the north arrow (`north.angle`). `geo` then lists the corners of the lot: check them against the map.
2. `geo <x> <y>` for a point on the street or the sidewalk gives a Street View link from there, looking at the lot (`--toward x,y` to look elsewhere). In 3D, tap the street and use *Street View from here*.
3. Street View images are for looking: Google's terms do not let them be kept. To keep a view, photograph the place or `import` your own pictures, then `link` them to the street or sidewalk (give it an `id` in `surroundings`) so a tap on it shows them.

## Sort the photos by room

1. `sheet --unassigned` puts the photos without a room into one image, with the id on each.
2. For each photo, `link <room> <photo>...`. When unsure, compare with `sheet --room <candidate>`.
3. `describe <photo> "what it shows"`. Write what identifies the place: floor, counter, window, a distinctive piece of furniture.
4. A photo that shows nothing useful (blurred, repeated, the neighbour's house): `describe <photo> --tags discard`. It stays in the catalog and out of `photos --unassigned`, `photos --undescribed` and `sheet --unassigned`.
5. To check, `photos --unassigned` should come back empty, and so should `photos --undescribed`.

## Pull photos from a video

1. `frames <video.mp4> --scenes 0.3` takes one frame per scene change. For a video that just walks through the house, use `--every 2`.
2. `sheet <new ids>` shows the frames in one image. The ids are in the output of the previous command.
3. Follow "Sort the photos by room".
4. A frame identical to a photo already in the catalog is left out by itself. A blurred or nearly repeated one: `describe <photo> --tags discard` (see above). Do not delete files.

## Import loose photos

`import <folder or files> --prefix f --source "agent's WhatsApp, 15 Dec"`. The photos become JPEGs with thumbnails and enter the catalog. A file already imported (the same bytes), the same picture given twice, one that is not an image and a video (in the folder or named) are left out and listed, each with why (a video goes through `frames`), and the rest go in. Then follow "Sort the photos by room".

## Try a renovation

1. `copy renovation-1 "Renovation 1: open kitchen" --overlay`. An overlay keeps only what the renovation changes and reads the rest from the house as it is, so measurements fixed later reach it too; without `--overlay` the copy is a scenario of its own.
2. Change only the copy, with `--scenario renovation-1`:
   - `open living kitchen` removes the wall;
   - `edge`, `add` and `remove` change the rest.
3. `area --scenario renovation-1` and `validate --scenario renovation-1`.
4. `render --scenario renovation-1 --view open` and `render --scenario renovation-1 --page plan`.
5. In the browser, the scenario selector shows it (on the plan, a button with the renovation's name also turns it on and off). On the plan, what it adds has a solid orange outline, what it changes a dashed one, and what it takes away a dashed red one.

## Adjust a measurement the owner sent

1. `show <id>` prints the item as it is; `summary` shows the neighbours.
2. A measurement of one side ("the kitchen is 4.10 deep") is a wall that moves. A tape measures from wall face to wall face: `edge kitchen y+ 4.10 --inside` moves the y+ side until the inside is 4.10 and keeps the opposite side (a side shared with another room has half the wall inside the rectangle, and `--inside` counts it; that wall moves, and the room on the other side moves its edge with it, as does a room it is open to on that side). `edge <id> <side> <value>` without `--inside` moves the side to that coordinate. Doors on the moved side come along. `set <id> w=.. h=..` changes the size around the centre, which moves both sides: use it only when the measurement was taken around the middle.
3. Run `align --keep <id>`: if the neighbouring rooms are now a few centimetres off, it shows how they would meet the side you just measured (without `--keep`, every line goes to its longest edge, which may undo the measurement). Save it with `align --keep <id> --apply` when it makes sense.
4. `validate`, then `render`.

## Add an upper floor

1. `add private loft x=.. y=.. w=.. h=.. level=3`: the level is the floor's height in metres.
2. Doors and the rooms of that floor take the same `level`; windows follow their room.
3. `summary` and `area` count every level; `render --page plan --level 3` shows that floor alone; `render --level 3` shows the 3D up to that floor, with the ones above it hidden, to look inside.

## A mezzanine

A floor half way up a tall room, with something else under it. It is an object, not a level: the room keeps its walls and its one ceiling.

1. The room is tall enough for two: `set office ceilingHeight=5`.
2. The slab: `add object loft kind=mezzanine x0=8.1 x1=11.8 y0=4.6 y1=6.7 z=2.5 name="Mezzanine"` (`z` is its underside, 2.5 m of room under it; 15 cm thick unless `height=` says). `floor=<material>` gives it a finish. A floor of another shape is two slabs side by side.
3. What stands on it has `z` at the top of the slab, and stands over the slab: `place desk-up desk room=office wall=y+ z=2.65` puts a desk against the wall the slab runs along (`at=` slides it along that wall). The lamp and the air conditioner above it keep their own `z` and layer. The stairs start on the floor (`kind=steps`, `height=2.65`) and a railing is one more object with `z=2.65`.
4. `summary --room office` marks each piece the mezzanine takes with it (`on loft`): its middle is over the slab and its base at the slab or higher. A piece without that mark is past the slab's edge, in the air: move it. `validate` says when one goes through the ceiling.
5. `render --inside office` looks from the floor, so it shows the slab from below, and `render --inside office --no-mezzanine` what is under it. To see what is on the slab, look from someone standing on it (the top of the slab plus 1.6 m), towards the piece: `render --camera "8.2,5.4,4.3 10.4,6.5,2.9"`. On the pages the *Mezzanine* button hides it (`?mezzanine=0` in the address).

## Take the house to other tools

- `export --svg plan.svg` and `export --dxf plan.dxf` (one level above the other in the DXF) for drawing programs.
- `export --gltf house.glb` for Blender or any 3D viewer.
- `export --static site/` makes a folder for a static web host (GitHub Pages, or `npx serve site/` on your machine; opened from disk it does not load). It opens read-only, and `?edit=1` lets a visitor change their own copy, kept in their browser. `--no-photos` leaves the photos out.
- The DXF is R12 in metres (`$INSUNITS` 6); letters outside ASCII are written as `\U+XXXX`, which CAD programs show as the letter.

## A realistic picture from an image model

The 3D view is flat colours: enough to check a plan, plain as a picture to show. An image model that draws from a guide (a ControlNet for depth or for lines, or a service that asks for a "depth" or "structure" image) makes the realistic one and keeps the walls, the openings and the furniture where the house has them.

- `render --inside living --guides depth,lines --out living.jpg` writes `living.jpg`, `living-depth.png` and `living-lines.png`: one camera, one size, no names of rooms over the picture. Any camera does (`--camera`, `--view`, `--from`).
- Depth is near in white and far in black, relative to what the picture shows, as a depth model gives it for a photo. Lines are the edges of what is seen, white on black, as an edge or line-art guide takes them. Glass is left out of both: they show what is behind a window.
- Give the model one guide or both, and the picture itself as the reference for colours where it takes one. Say the finishes in the prompt: `summary --room living` lists them.
- The tool calls no model: which one, and what it costs, is yours. Put the result next to the render before showing it: a model can still add a window or move a door.

## A new house

Starting from a scanned plan with its measures: "From a floor plan", below.

1. `new-house <id> "<folder>" --name "..." --width 12 --depth 30 --locale en` creates the folder, adds the house to the config and makes it the default.
2. The aerial photo: `base <image>` copies it into `base/` and, until you place it, starts with its corner 4 m left of and 4 m above the lot's corner, as wide as the lot plus 8 m (its height follows the image). The quickest way to place it is from two spots you can find on the image and on the lot, such as two corners of the lot: `base --points "212,96=0,0;988,120=12,0"` (pixel x,y of each spot = where it is on the lot, in metres) works out the position, size and angle. By hand: `base --x -3.5 --y -4.2 --width 23 --angle 1.5`, until the lot lines sit on it (`--width` or `--height` alone keeps the photo's proportions; give both only to stretch it). The copy kept in `base/` has no metadata: a photo from a drone or a phone says where it was taken, and that stays out of the house folder and of a static copy. On the plan, x=0 is the left of the lot as seen from above with the street at the top (standing on the street facing the lot, x=0 is on your right).
3. Streets, fences and labels:
   - `fence-add side --from 0,0 --to 0,30 --type wall` (a gate: `--type gate`);
   - `house-set 'surroundings+={"name":"Street","x0":-30,"x1":42,"y0":-12,"y1":0,"level":-0.02,"color":"#55585c"}'` adds a rectangle on the ground (`"points":[[13,0],[15,0],[15,2]]` instead of the four sides, any other shape);
   - `house-set 'labels+={"text":"Main St","x":6,"y":-6,"style":"street"}'` writes on the plan (y=-6: in the street, in front of the lot);
   - `house-set surroundings.2.color=#606366` changes one entry; `house-set surroundings.2=` removes it.
   - `house-set 'roofs+={"name":"Main roof","x0":0,"x1":9,"y0":2,"y1":12,"height":2.9,"slope":30,"falls":"x"}'` puts a roof over that rectangle (eaves included): `height` is its underside at the low edge, `slope` is in percent and `falls` is the side the water runs to (`x` or `y`: two pitches from a ridge). The walls under it go up to it. A canopy or a slab is a roof without a slope, with `"open": true` so the walls stay as they are.
   - The JSON above needs its double quotes to reach the CLI. bash, zsh and PowerShell 7 (`pwsh`) keep them inside single quotes; Windows PowerShell 5.1 strips them, so there use `pwsh`, or escape each one (`'labels+={\"text\":\"Main St\"}'`).
4. Rooms: `add living living-room x0=.. x1=.. y0=.. y1=..` (or `x= y= w= h=`, the centre and size), or draw them in the browser (`serve`, then `/h/<id>/`). A room's rectangle is the inside face of its outer walls: the outer wall is drawn outside it. So when you trace the outline of the house on the aerial photo (the roof, the outer face of the walls), draw each room a wall's thickness (`defaults.wallThickness`, 15 cm unless set) inside that outline on every side that faces outside, or the house comes out 30 cm too wide and too long. Where two rooms meet, the edge is the middle of the wall between them. `validate` says when a room has no way in from outside, and when the areas are far from `references.areas` (the deed, the listing).
5. Photos: follow "Import loose photos" and "Pull photos from a video".

## From a floor plan

A plan that was scanned, photographed or saved from a PDF as an image (the builder's leaflet, the architect's sheet) goes under the editor, and the rooms are drawn over it from the measures printed on it.

1. `new-house <id> "<folder>" --name "..." --width 10 --depth 20`: the lot as the plan gives it. A plan with no lot: the house and the margin you want around it.
2. The wall thickness, when the plan says it, before any room: `house-set defaults.wallThickness=0.2` (15 cm unless set).
3. `base plan.jpg --points "100,100=0,0;500,100=10,0"` puts the image under the editor from two spots you can find on it: pixel x,y of each = where it is on the lot, in metres. The two ends of a printed dimension are the best pair (a 10.00 across the front: one end is x=0, the other x=10), the farther apart the better. Scale, position and turn come out of them, so a plan printed with the street at the bottom or to one side is fine: on the lot, y=0 is the street and x runs from left to right with the street at the top.
4. The rooms, roughly: draw them over the image in the browser (`serve`, then `/h/<id>/`), or `add living living x0=0.2 x1=5 y0=3 y1=8 name="Living room"` and `add service kitchen x0=5 x1=9.8 y0=3 y1=8` (`add` alone lists the types). Rooms that share a wall share an edge: the wall stands half in each.
5. Then each printed measure. A plan prints the inside of a room, wall face to wall face, which is what `--inside` takes: `edge living x+ 4.60 --inside` moves that side until the inside is 4.60 and keeps the opposite one; the room on the other side of the wall follows. Work from one corner of the house outwards, so each measure moves a side nothing was measured from yet.
6. Doors and windows where the plan draws them: `add door d-living x=2.5 y=3` (on the wall line; the answer says which rooms it joins and where it opens) and `add window w-living room=living wall=y+ w=1.5`.
7. `summary --plan` prints each room's `inside W × H` to read against the plan's numbers, and `validate` what does not close (a room with no door yet, a wall past the lot line). `render --page plan` gives the plan drawn over the image, to see what is off (the editor labels each room with its rectangle, to the middle of shared walls: the inside measures are the ones of `summary`); `base --opacity 0.5` shows less of the image.

From here on it is "Check the model against the photos" and "Furnish a room from its photos".

## Save tokens

- Start with `summary --plan`, not with the JSON; then `summary --room <id>` for the room you will work in. Plain `summary` lists every piece of furniture of the house.
- Use `--json` only when a program will read the output; to read it yourself, the text is shorter.
- Put images together: use `sheet` and `compare` instead of opening file after file.
- Describe what you looked at: next time the description is read for free.
- To see the effect of a command, use `validate` and `render`, not a re-read of the files.
