# ai-floorplan-3d: instructions for AI agents

Floor plan and 3D model of a house from JSON. You, the agent, change the house **through the CLI**, not by opening and rewriting the JSON files. The CLI saves tokens and writes the right way: every write is atomic, every change becomes a new version, and the previous one goes to the history.

```
node bin/cli.js                  # list of commands
node bin/cli.js summary          # the whole house in ~40 lines: start here
```

## Before anything else

1. `summary` prints rooms, sizes, doors and windows as short text. Do not read `scenarios/*.json` to understand the house.
2. `validate` points out nearly aligned walls, doors off any wall and rooms outside the lot.
3. To look at photos, make a single image with `sheet --room X`, `sheet --unassigned` or `compare X`. Opening photos one by one costs far more tokens.
4. `photos` lists the description of each photo. If a description exists, read the text and do not open the image.

Step-by-step recipes are in [RECIPES.md](RECIPES.md): checking against photos, sorting photos, pulling frames from video, trying a renovation, adjusting a measurement, a new house.

## Rules

- **Coordinates:** metres. x runs from the left side of the lot to the right; y runs from the front street to the back. An item stores its centre (x, y), width (w), length (h) and rotation (rot). At 90°, w and h swap axes: use `edge` and `box()`, which handle that.
- **Walls** are not drawn. They appear where two rooms touch, or where a room meets the outside. Neighbouring rooms share the same edge (the same coordinate): use `align` (without `--apply` it only shows) or `edge`.
- **Outdoor areas** (garage, yard, pool) start at the outer face of the wall, 15 cm beyond the room's edge.
- **L-shaped room:** overlap a smaller room; the smaller one cuts the larger one. That is on purpose, not an error.
- **No wall between two rooms:** `open a b`. A doorway without a door in a wall: a door with `opens=none`.
- **Window:** belongs to a room (`room`) and one side of it (`wall`: x-, x+, y- or y+). `center` is the coordinate along the wall. A negative `top` counts down from the ceiling.
- **Photos:** the photo ↔ room link lives on the item (`photos: [...]`); use `link`, `unlink` and `move-photo`. What a photo shows lives in the catalog; use `describe`. **Always describe a photo you looked at**, so the next agent does not have to open it again.
- **Scenarios:** to try a renovation, `copy` first and then work with `--scenario <id>`. Never experiment on the default scenario.
- **Before you say you are done:** run `validate` and a `render`, and look at the image.
- **Data:** each house's data lives in its own folder (`config.local.json` says where) and never goes into git. The repository holds only code and the example house, which is made up.
- **Language:** code, comments, commands and docs are in English. House content (room names, notes, descriptions) is in whatever language the owner uses; the pages show their own words in the house's `locale` (`app/strings.js`).
- **Tests** use a temporary copy of `examples/example-house` and never touch a real house (`npm test`).
- **Public repository**: everything committed is in English (the `pt-BR` strings in `app/strings.js` aside) and holds no personal data. `npm run check:public` checks files, paths and commit messages; CI runs it too.

## Where things are

| File | What it does |
|---|---|
| `src/core.js` | Geometry and rules, no disk and no DOM: box, walls, L shapes, areas, `validate`, `proposeAlignment`, `summary`. Runs in the browser and in Node. |
| `src/house.js` | Disk: open a house, scenarios, `change()` (version + history), copy, restore. Item operations. |
| `src/photos.js` | Photo catalog, import (ffmpeg → JPEG + thumbnail), video frames. |
| `src/render.js` | Images: `render` (3D/plan through Chrome), `sheet` (many photos in one image). |
| `src/server.js` | Local HTTP (127.0.0.1): pages, scenario API and live updates (SSE). |
| `src/commands/*.js` | The CLI commands, one file per subject. |
| `app/` | Pages: `plan.html/js` (2D editor), `3d.html/js` (Three.js r147 in `vendor/`), `data.js` (server, artifact or local), `strings.js` (every visible word, en and pt-BR). |
| `FORMAT.md` | Every field of `house.json`, the scenarios and the photo catalog. |
| `FEATURES.md` | What exists, with the command or screen for each feature, and what is planned. |

## Adding a command

Put the command in the subject's file in `src/commands/`, or create a new file for a new subject. The CLI finds it:

```js
// src/commands/example.js
import { fail } from '../house.js';
export default [
  { name: 'ceiling', group: 'Change', usage: 'ceiling <value> [--type private]', help: 'sets the ceiling height of several rooms',
    run: ({ a, o, change, done }) => {
      const v = Number(a[0]); if (!(v > 2)) throw fail('ceiling height in metres, above 2');
      done(`ceiling ${v}`, change(c => { for (const r of c.items) if (!o.type || r.type === o.type) if (r.ceilingHeight) r.ceilingHeight = v; }));
    } },
];
```

What `run` receives:

| Field | What it is |
|---|---|
| `a` | positional arguments |
| `o` | `--x` options |
| `H()` | the open house (src/house.js) |
| `sid()` | the scenario id |
| `change(fn)` | changes the scenario and saves a version and the history |
| `out(text, obj)` | prints the text, or `obj` with `--json` |
| `done(msg, r)` | confirms a change with its version number |

When adding a command:

- A geometry rule goes in `core.js`, as a pure function with a test in `tests/core.test.js`. The command only calls it.
- A new feature goes in `FEATURES.md`. A new recipe goes in `RECIPES.md`.
- The command's test goes in `tests/cli.test.js`, on the temporary copy.
- A new visible word in the pages goes in `app/strings.js`, in every locale.
