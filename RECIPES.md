# Recipes

Ready-made flows for the tasks that come up again and again. Every command is `node bin/cli.js <command>`. Use `--house <id>` when there is more than one house and `--scenario <id>` to work outside the default scenario.

## Check the model against the photos

1. `photos --room <id>` lists the descriptions. Often the text is enough.
2. `compare <id>` makes one image with the 3D view from inside, the 3D view from above with the room highlighted, and the room's photos.
3. Look at that image. Check:
   - where the doors and windows are;
   - what is inside the room and what is outside it (sink, wardrobe, shower);
   - whether the proportions match.
4. Fix it with `set`, `edge`, `add window ...` or `move-photo` (for a photo linked to the wrong room).
5. Run `validate`, then `render --highlight <id> --scene-only`.
6. Describe the photos you looked at that had no description yet (`describe`).

## Sort the photos by room

1. `sheet --unassigned` puts the photos without a room into one image, with the id on each.
2. For each photo, `link <room> <photo>...`. When unsure, compare with `sheet --room <candidate>`.
3. `describe <photo> "what it shows"`. Write what identifies the place: floor, counter, window, a distinctive piece of furniture.
4. To check, `photos --unassigned` should come back empty, and so should `photos --undescribed`.

## Pull photos from a video

1. `frames <video.mp4> --scenes 0.3` takes one frame per scene change. For a video that just walks through the house, use `--every 2`.
2. `sheet <new ids>` shows the frames in one image. The ids are in the output of the previous command.
3. Follow "Sort the photos by room".
4. A repeated or blurred frame: `unlink` it and leave it without a room. Do not delete files.

## Import loose photos

`import <folder or files> --prefix f --source "agent's WhatsApp, 15 Dec"`. The photos become JPEGs with thumbnails and enter the catalog. Then follow "Sort the photos by room".

## Try a renovation

1. `copy renovation-1 "Renovation 1: open kitchen"`.
2. Change only the copy, with `--scenario renovation-1`:
   - `open living kitchen` removes the wall;
   - `edge`, `add` and `remove` change the rest.
3. `area --scenario renovation-1` and `validate --scenario renovation-1`.
4. `render --scenario renovation-1 --view open` and `render --scenario renovation-1 --page plan`.
5. In the browser, the scenario selector switches between the current house and the renovation.

## Adjust a measurement the owner sent

1. `show <id>` prints the item as it is; `summary` shows the neighbours.
2. A measurement of one side ("the kitchen is 4.10 deep") is a wall that moves: `edge <id> <side> <value>` moves that side to the coordinate and keeps the opposite one. Doors on the moved side come along. `set <id> w=.. h=..` changes the size around the centre, which moves both sides: use it only when the measurement was taken around the middle.
3. Run `align`: if the neighbouring room is now a few centimetres off, it shows the proposal. Save it with `align --apply` when it makes sense.
4. `validate`, then `render`.

## Add an upper floor

1. `add private loft x=.. y=.. w=.. h=.. level=3`: the level is the floor's height in metres.
2. Doors and the rooms of that floor take the same `level`; windows follow their room.
3. `summary` and `area` count every level; `render --level 3` and `render --page plan --level 3` show that floor alone.

## Take the house to other tools

- `export --svg plan.svg` and `export --dxf plan.dxf` (one level above the other in the DXF) for drawing programs.
- `export --gltf house.glb` for Blender or any 3D viewer.
- `export --static site/` makes a folder that any static host serves; it opens read-only, and `?edit=1` lets a visitor change their own copy, kept in their browser. `--no-photos` leaves the photos out.

## A new house

1. `new-house <id> "<folder>" --name "..." --width 12 --depth 30 --locale en` creates the folder and adds the house to the config.
2. Aerial photo:
   - copy it to `<folder>/base/`;
   - fill `baseImage` in `house.json` (FORMAT.md).
3. Streets, fences and the gate go in `surroundings`, `fences` and `labels` in `house.json`.
4. Rooms: `add living living-room x=.. y=.. w=.. h=..`, or draw them in the browser (`serve`, then `/h/<id>/`).
5. Photos: follow "Import loose photos" and "Pull photos from a video".

## Save tokens

- Start with `summary`, not with the JSON.
- Use `--json` only when a program will read the output; to read it yourself, the text is shorter.
- Put images together: use `sheet` and `compare` instead of opening file after file.
- Describe what you looked at: next time the description is read for free.
- To see the effect of a command, use `validate` and `render`, not a re-read of the files.
