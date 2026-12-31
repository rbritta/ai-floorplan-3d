# ai-floorplan-3d: instructions for AI agents

Floor plan and 3D model of a house from JSON. You, the agent, change the house **through the CLI**, not by opening and rewriting the JSON files. The CLI answers with what the files do not say (the inside measure of a room, which door joins which rooms, what is wrong) and writes the right way: every write is atomic, every change becomes a new version, and the previous one goes to the history.

```
node bin/cli.js                  # list of commands
node bin/cli.js summary --plan   # rooms, sizes, doors and windows as short text: start here
node bin/cli.js summary --room kitchen   # one room with the furniture in it
```

Installed from npm, the command is `ai-floorplan-3d` in place of `node bin/cli.js`, and the documents this one names are printed by `ai-floorplan-3d guide recipes`, `guide format`, `guide features` and `guide design` (`guide agents` is this one).

## Before anything else

1. `summary --plan` prints rooms, sizes, doors and windows as short text, with the furniture only counted by room (and the walls drawn one by one, in an imported plan, only counted); `summary --room <id>` lists what is in one room, with its drawn walls, doors and windows, and plain `summary` everything (a line per piece: the furnished example house is 63 lines with `--plan` and 184 without). Do not read `scenarios/*.json` to understand the house.
2. `validate` points out nearly aligned walls, doors off any wall (or off its line, or wider than it), windows above the ceiling, rooms with no way in from outside, walls past the lot line, and furniture drawn into a wall, into another piece or in the way of a door. `--json` gives each a `code` ([FORMAT.md](FORMAT.md#what-validate-reports)); `--strict` makes warnings fail too.
3. To look at photos, make a single image with `sheet --room X`, `sheet --unassigned` or `compare X`. Opening photos one by one costs far more tokens.
4. `photos` lists the description of each photo. If a description exists, read the text and do not open the image.

Step-by-step recipes are in [RECIPES.md](RECIPES.md): checking against photos, sorting photos, pulling frames from video, recording a walkthrough, trying a renovation, adjusting a measurement, a new house, starting from a scanned floor plan, a mezzanine.

## Rules

- **Coordinates:** metres. On the plan (seen from above, street at the top) x runs from the left side of the lot to the right; y runs from the front street to the back. Standing on the street facing the lot, x=0 is on your right. An item stores its centre (x, y), width (w), length (h) and rotation (rot). At 90°, w and h swap axes: use `edge` and `box()`, which handle that. `add` and `set` also take the edges as `summary` prints them (`x0= x1= y0= y1=`), so a range read from the summary goes back in as it is.
- **Walls** are worked out, not drawn, unless a room says otherwise (next line). They appear where two rooms touch (centred on the shared line, straight along the whole side and along the outer side of the next room on that line), or where a room meets the outside (outside its edge), with the thickness in `defaults.wallThickness` (15 cm if absent). An outer wall rises `defaults.parapet` above the ceiling, or the room's own `parapet` (a taller volume of the house, drawn with the roof on). A measure taken on site with a tape is the *inside* (`summary` shows it): give it with `edge <room> <side> <metres> --inside`. On a side shared with another room (or open to it), the line between them moves and the room beyond it follows, so they still share it (the answer says which rooms moved along). Neighbouring rooms share the same edge (the same coordinate): use `align` (without `--apply` it only shows) or `edge`. After measuring one side, `align --keep <room>` makes the others meet it; otherwise each line goes to its longest edge.
- **Drawn walls:** a room with `walls: drawn` or an outline of its own (`points`), and every room of a house from `import-sh3d`, has items of type `wall` around it (`from`, `to`, `thickness`, `height`, `arc`, `left`, `right`). They stay where they are when the room changes: move the wall too. `edge`, `open` and `align` are for worked out walls. To open two such rooms to each other, remove the wall between them.
- **Outdoor areas** (garage, yard, pool) start at the outer face of the wall, one wall thickness beyond the room's edge.
- **Levels:** `level` is the floor's elevation in metres (`set loft level=3`). Each level gets its own walls; a window takes its room's level. The plan (`render --page plan --level 3`, its level selector) shows one level; the 3D view (`render --level 3`, its selector) shows the levels up to that one, with those above hidden.
- **Mezzanine:** a floor part-way up a tall room is not a level and not a room: it is an object of kind `mezzanine`, a slab from its `z` up (`add object loft kind=mezzanine x0=1 x1=4 y0=1 y1=3 z=2.5`), and a piece on it is an object with `z` at the top of the slab (2.65). The *Mezzanine* button of both pages, `?mezzanine=0` and `render --no-mezzanine` hide it with every object over it from that height up (`summary` marks them `on <id>`), to show what is under it; nothing has to be marked. The plan shows one of the two floors at a time.
- **L-shaped room:** overlap a smaller room; the smaller one takes the overlap and a wall runs along its edge. That is on purpose, not an error. Only rooms cut rooms: an outdoor area over a room takes nothing from it.
- **No wall between two rooms:** `open a b`. A doorway without a door in a wall: a door with `opens=none`.
- **Window:** belongs to a room (`room`) and one side of it (`wall`: x-, x+, y- or y+). `center` is the coordinate along the wall. A negative `top` counts down from the ceiling.
- **Photos:** the photo ↔ room link lives on the item (`photos: [...]`); use `link`, `unlink` and `move-photo`. What a photo shows lives in the catalog; use `describe`. **Always describe a photo you looked at**, so the next agent does not have to open it again.
- **Scenarios:** to try a renovation, `copy` first and then work with `--scenario <id>`. Never experiment on the default scenario.
- **Roofs** are a list in `house.json` (`roofs`), each a rectangle with a `height`, a `slope` in percent and the side it `falls` to; the walls under one go up to it. `house-set roofs+='{...}'` adds one (FORMAT.md, "Roofs"). `render --view front` shows them; `render --camera "x,y,h x,y,h"` looks from where a photo of the house was taken.
- **House settings** (lot, defaults, materials, fences, roofs, surroundings, labels, aerial photo, how the 3D opens) change with `house-set`, `material`, `fence-add`, `fence-remove` and `base`, never by editing `house.json`. In `house-set`, `surroundings.2.color=...` changes one entry of a list and `labels+={...}` adds one. A value that would make the settings invalid is refused. They keep their own history (`history house`, `restore house <file>`). `--in-scenario` keeps the change in the scenario only.
- **Retrying is safe:** the same `add` again answers "already there as given" and changes nothing; an `add` of another item under an existing id is a conflict (exit code 4). A change saved with a new problem exits with 2 and names it: fix it with the next command, do not repeat the change.
- **Versions:** scenarios, `house.json` and the photo catalog each have a version. `--note "why"` on any change goes into `history` (without it, the command line is noted); `--if-version N` refuses the change if someone wrote after you read version N (exit code 4); `restore v12` brings version 12 back, keeping the photo links of now (it says on how many items; `--with-photos` brings back those of then). Read commands refuse both options. `scenario-rename` and `scenario-remove` (its history stays; `restore` brings it back) tidy the scenarios.
- **Exit codes:** 0 done, 1 error, 2 `validate` found errors, or a change brought one (it is saved; the answer names it: fix it or undo), 3 not found, 4 conflict (someone changed the same thing meanwhile, or the id you add already exists: read it again and redo), 5 busy (another process held the file: wait and run it again). A size that makes a room bigger than the lot is refused: sizes are metres. With `--json`, errors come out as `{ "ok": false, "error", "status" }`.
- **Before you say you are done:** run `validate` and a `render`, and look at the image.
- **Data:** each house's data lives in its own folder (`config.local.json` says where) and never goes into git. The repository holds only code, the example house and the example apartment (`examples/sweet-home-3d`, a Sweet Home 3D file), which have generic names and no photos, notes or address.
- **Language:** code, comments, commands and docs are in English. House content (room names, notes, descriptions) is in whatever language the owner uses; the pages show their own words in the house's `locale` (`app/strings.js`).
- **Tests** use a temporary copy of `tests/fixtures/small-house` and never touch a real house (`npm test`). `examples/example-house` is the house the README, the demo and `new-house --example` show; a test checks that the README outputs are what the CLI prints for it. The demo of the apartment is imported again from its `.sh3d` on every publication; a model or texture that goes into that file needs a license that lets it be passed on, and a line in its credits.
- **Public repository**: everything committed is in English (the `pt-BR` strings in `app/strings.js` aside) and holds no personal data. `npm run check:public` checks files, paths and commit messages; CI runs it too.

## Where things are

| File | What it does |
|---|---|
| `src/models.js`, `src/model-files.js` | 3D models: takes a file of any of the known kinds (or a .zip with one), normalises it (metres, y up, front +z) into a .glb and keeps `models/models.json`. Disk and network, Node only. |
| `src/glb.js`, `src/mesh.js`, `src/mesh-obj.js`, `src/mesh-3ds.js`, `src/mesh-dae.js` | Reading and writing .glb; the readers of .obj, .3ds and .dae, all into one plain mesh that `mesh.js` writes as glTF. |
| `src/pixels.js`, `src/jpeg.js`, `src/zip.js`, `src/xml.js`, `src/svg-path.js`, `src/textures.js` | The formats underneath: pictures (PNG, BMP, TGA, GIF, JPEG), zip, XML, SVG paths; the pictures of the finishes, kept once in `textures/`. |
| `src/walls.js` | Drawn walls: centre line, joints, openings and the faces the 3D draws. No disk and no DOM; served to the pages like `core.js`. |
| `src/wall-rooms.js` | The rooms that the walls of a drawing close, for a file with no rooms. |
| `src/sh3d-read.js`, `src/sh3d-house.js`, `src/sh3d-models.js`, `src/sh3d-words.js` | `import-sh3d`: reads the Sweet Home 3D file, makes the items and settings of the house, its models and pictures, and tells what a piece or a room is by its name. Written from the documented format, with none of that program's code. |
| `src/new-house.js` | Makes the folder of a new house and adds it to the config. |
| `src/furniture.js` | Furniture kinds, presets and layers, and `furnitureParts`: the parts a piece is drawn with, inside its box. No disk and no DOM: the pages and the tests use it. |
| `src/fit.js` | How the furniture fits, for `validate` and `place`: pieces drawn into each other or into a wall, in the way of a door, over a window. No disk and no DOM. |
| `src/drawing.js` | What the plan editor and the SVG export draw alike: furniture from above, how a door opens, where the names go. No disk and no DOM; served to the pages like `core.js`. |
| `src/core.js` | Geometry and rules, no disk and no DOM; runs in the browser and in Node. It only gathers the files of the next line, so everything is imported from `core.js`. |
| `src/items.js`, `src/fields.js`, `src/house-settings.js`, `src/shapes.js`, `src/wall-grid.js`, `src/roofs.js`, `src/edges.js`, `src/validate.js`, `src/summary.js`, `src/geo.js` | The core by subject, each one importing only the ones before it: item types and levels; item fields and their checks (`checkItem`); house settings and theirs (`checkHouse`); box, L shapes and areas; the walls worked out from the rooms (`build`); roofs; nearly aligned edges (`proposeAlignment`, `carryOpenings`); `validate`; `summaryData` and `summary`; the plan on the Earth. A file added here goes into `SHARED_FILES` of `src/export.js`, or the pages cannot load it (two tests follow every import). |
| `src/house.js` | Disk: the config and which house a command uses (`pickHouse`), scenarios, `change()` (lock, version, history, note), copy, rename, remove, restore, house settings. Item operations, including the three-way merge of a browser save. |
| `src/photos.js` | Photo catalog (with its own history), import (ffmpeg → JPEG + thumbnail), video frames. |
| `src/image.js` | `withoutMetadata`: a JPEG, PNG or WebP without EXIF, XMP and text blocks (the aerial photo, on its way into `base/` and into a static copy). |
| `src/render.js` | Images: `render` (3D/plan through Chrome, and with `--guides` the depth and lines an image model draws from), `sheet` (many photos in one image), the glTF export. |
| `src/videos.js` | Videos of the 3D view: takes (camera path and actions) kept in `videos/`, played back frame by frame in Chrome into ffmpeg, the server's queue, 7 days kept. |
| `src/export.js` | SVG and DXF of the plan, the static copy of the pages, and `SHARED_FILES`: the files of `src/` the pages load too. |
| `src/server.js` | Local HTTP (127.0.0.1 and `allowedHosts`): pages, scenario API and live updates (SSE). |
| `src/commands/*.js` | The CLI commands, one file per subject. |
| `app/` | Pages: `plan.html/js` (2D editor), `3d.html/js` (Three.js r147 in `vendor/`), `data.js` (server, artifact or local), `layers.js` (the layers of both pages: a menu on the plan, a section of the 3D side panel), `record.js` (Record and its replay, the videos list), `guides.js` (depth and lines worked out from how far each point of a picture is: no DOM, tested without a browser), `strings.js` (every visible word, en and pt-BR). |
| `FORMAT.md` | Every field of `house.json`, the scenarios and the photo catalog. |
| `FEATURES.md` | What exists, with the command or screen for each feature, and what is planned. |
| `DESIGN.md` | Why it is built this way: walls from a cell grid, a CLI instead of a server for agents, no bundler. |

## Adding a command

Put the command in the subject's file in `src/commands/`, or create a new file for a new subject. The CLI finds it:

```js
// src/commands/example.js
import { fail } from '../house.js';
import { isRoom } from '../core.js';
export default [
  {
    name: 'ceiling',
    group: 'Change',
    writes: true, // it changes the scenario, so it takes --if-version and --note
    usage: 'ceiling <value> [--type private]',
    help: 'sets the ceiling height of several rooms',
    args: [1, 1],
    options: { type: 'text' },
    run: ({ args, opts, change, done }) => {
      const v = Number(args[0]);
      if (!(v > 2)) throw fail('ceiling height in metres, above 2');
      const r = change(c => {
        for (const item of c.items) if (isRoom(item) && (!opts.type || item.type === opts.type)) item.ceilingHeight = v;
      });
      done(`ceiling ${v}`, r);
    },
  },
];
```

`args` is `[least, most]` positional arguments; `options` declares each `--option` as `text`, `number` or `bool`. The CLI refuses anything else with a "did you mean" and the usage, so `run` gets only what it declared.

What `run` receives:

| Field | What it is |
|---|---|
| `args` | positional arguments |
| `opts` | the options, already typed |
| `house()` | the open house (src/house.js) |
| `scenarioId()` | the scenario id |
| `change(fn)` | changes the scenario under a lock and saves a version and the history, with `--if-version` and `--note` applied |
| `out(text, obj)` | prints the text, or `obj` with `--json` |
| `done(msg, r, extra)` | confirms a change with its version number |
| `exitCode` | set it for a result that is not a failure but should stop a script (as `validate` does with 2) |

A failure is a `throw fail(message, status)`: 404 becomes exit code 3, 409 exit code 4, the rest 1.

When adding a command:

- A geometry rule goes in the core (the file of its subject, exported through `core.js`), as a pure function with a test in `tests/core.test.js`. The command only calls it.
- A new feature goes in `FEATURES.md`. A new recipe goes in `RECIPES.md`.
- The command's test goes in `tests/cli.test.js`, on the temporary copy.
- Run `npm test`, `npm run lint` and `npm run format:check` (Prettier, 120 columns) before you commit.
- A new visible word in the pages goes in `app/strings.js`, in every locale.
