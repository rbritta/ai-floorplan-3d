# ai-floorplan-3d

A house as plain JSON, a plan editor and a 3D view in the browser, and a CLI made for AI agents. An agent can model a real house from its photos and aerial view, check the model against those photos, try a renovation on a copy and go back to any earlier version, all in short commands that cost few tokens.

There is no AI model inside: the CLI is for the agent you already use (Claude Code, Codex, Cursor or a script), and everything works without one.

[![CI](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-floorplan-3d)](LICENSE)

![The example house in 3D with the roof off: living room, kitchen, bedroom, bathroom, hall, garage and yard, with the legend of floor materials on the side](docs/example-3d.jpg)

[Run it](#run-it) · [What an agent does with it](#what-an-agent-does-with-it) · [When to use it](#when-to-use-it) · [Behind a proxy](#behind-a-proxy) · [For AI agents](AGENTS.md) · [Recipes](RECIPES.md) · [Features](FEATURES.md) · [Format](FORMAT.md) · [Design](DESIGN.md)

## What is in it

- **A house format.** `house.json` holds the lot, materials, fences, surroundings and an aerial photo to trace over. A scenario holds the items: rooms, doors, windows and objects, each a rectangle in metres, on one or more levels. Walls are not drawn: they come from where rooms meet, with the thickness you set, so moving a room moves its walls. Every field is in [FORMAT.md](FORMAT.md).
- **A plan editor** (`plan.html`): drag rooms, doors and windows over the aerial photo, with a grid, snapping, the walls as the 3D view builds them, and the areas as you go: rooms, usable floor and built area.
- **A 3D view** (`3d.html`): walls with their door and window openings, floors, ceilings, fences and the street around. Tap a room to walk in and see its photos beside it.
- **A CLI** with everything the pages do, plus what an agent needs: validation, wall alignment, scenarios with history, a photo catalog, frames from a video and rendered images to look at.
- **Exports:** the plan as SVG or DXF, the 3D model as glTF, and the pages as a static site for any web host, read-only.
- **A local server** for several houses, with live updates: a change from the CLI shows up in every open tab, and two people changing the same thing get told instead of one losing their work.

Node 22 or newer, no runtime dependencies. Three.js r147 is bundled in `app/vendor`. The pages are in English and Brazilian Portuguese.

## Run it

```
git clone https://github.com/rbritta/ai-floorplan-3d && cd ai-floorplan-3d
node bin/cli.js new-house example houses/example --example   # a copy of the example house to play with
node bin/cli.js summary
node bin/cli.js serve                                        # http://127.0.0.1:3127/h/example/
npm test
```

`new-house` writes `config.local.json` (it says where the houses are) and puts the copy in `houses/`, which git ignores, so the example in the repository stays as it is. Without `--example` it makes an empty lot (`--width 12 --depth 30`). The newest house is the one used without `--house`.

`summary` gives the plan as text, short enough to paste into a prompt (`summary --json` gives the same as data):

```
Example house · scenario As it is v1 · lot 10 × 20 m · walls 15 cm
areas: rooms 80.4 m², usable 78.73, built 87.01, rooms + garage 88.8 (reference: built 80.0)
rooms:
  living "Living room" living: x 0.2–5, y 3–8 (4.8 × 5.0 m), 24.0 m² (usable 23.64) open to kitchen floor wood ceiling 2.8
  bathroom "Bathroom" bathroom: x 5–7.5, y 8.1–10.5 (2.5 × 2.4 m), 6.0 m² (usable 5.64) floor bathroom ceiling 2.6
  ... 3 more
doors:
  d-bedroom "Living ↔ bedroom" swing 0.8 m on line y=8 from 1.6 to 2.4 between living and bedroom
  d-entry "Entry" pivot 1.0 m on line y=3 from 2 to 3 between outside and living
  ... 2 more
windows:
  w-living "Living room window" in living wall y- 1.5 m center x=1.2 sill 0.9 top 2.2
```

*rooms* is the room rectangles; *usable*, their floor without the walls; *built*, floor and walls; *rooms + garage* adds the garages. `validate` finds what a person would see on site: walls drawn twice a few centimetres apart, a door off its wall or wider than it, a room with no way in from outside, an outer wall past the lot line. The example house has a mistake on purpose:

```
$ node bin/cli.js validate
warning kitchen            10 cm between its y+ (8) and the y- of bathroom (8.1): touch them (one shared wall) or leave a wall's thickness (15 cm) between them (align fixes it)
warning bedroom            edge y- (8) is 10 cm from edge y- of bathroom (8.1): on site this is probably one wall line (align fixes it)
$ node bin/cli.js align --apply
line 8: bathroom y- 8.1
aligned · version 2
$ node bin/cli.js validate
no problems
```

Every change is saved as a new version; `history` lists them with the note of each change (`--note "why"`) and `restore v1` brings one back. Each history keeps the last 400 versions and always the first one; the plan editor saves on every drag, so its versions are kept at most one every 2 minutes. Exit codes: 0 done, 1 error, 2 `validate` found errors, 3 not found, 4 conflict; with `--json`, an error comes out as JSON too.

![The plan editor with the example house: rooms in colour on a metre grid with their walls, doors with their swing, and the list of rooms with their areas and usable floor](docs/example-plan.jpg)

### Optional tools

`render`, `sheet` and `compare` take pictures with the installed Chrome through `playwright-core`. `import` and `frames` use `ffmpeg`. Each is found through its variable, then `config.local.json`, then the usual lookup (`node_modules`, `PATH`):

| variable | in the config | what it says |
|---|---|---|
| `FLOORPLAN3D_PLAYWRIGHT` | `playwright` | folder of `playwright-core` |
| `FLOORPLAN3D_FFMPEG` | `ffmpeg` | the `ffmpeg` executable |
| `FLOORPLAN3D_CONFIG` | | another `config.local.json` |
| `FLOORPLAN3D_HOUSE` | `default` | the house to use when `--house` is not given (with one house in the config, that one) |

## What an agent does with it

The loop that built the first real house with this tool:

1. `new-house` from the template with the lot size; put the aerial photo in `base/` and point `baseImage` at it.
2. `import` the listing photos and `frames` from a walk-through video, then `sheet --unassigned` to look at many photos in one image.
3. `describe` each photo once and `link` it to its room. The next agent reads the descriptions instead of opening the images again.
4. `add` and `edge` the rooms, `validate`, `align`.
5. `compare <room>`: the 3D view from inside the room next to its photos, in one image. Fix what differs and repeat.
6. `copy` the scenario to try a renovation; `open` and `close` take walls out and put them back.
7. `export --svg`, `--dxf` or `--gltf` to take the plan or the model to other tools, or `export --static` to share the pages.

[RECIPES.md](RECIPES.md) has these flows step by step, and [AGENTS.md](AGENTS.md) the rules and how to add a command.

## When to use it

Use it when an AI agent should build or change the plan of a real house from photos and measurements, and keep the record of what came from where: a purchase, a renovation, a talk with an architect. A house is a few rooms in a JSON file, every change is a version, and the agent checks its own work with images.

Use something else to design: [Sweet Home 3D](https://www.sweethome3d.com) for furnishing and interior views by hand, SketchUp or Blender for modelling shapes freely, a BIM tool (Revit, ArchiCAD, FreeCAD) for construction documents. Here walls come from rectangles at 0° or 90°, there is no roof or stairs yet, and the DXF and glTF exports are for taking the plan to those tools, not for building from it.

## Behind a proxy

The server listens on `127.0.0.1` and has no sign-in. Everything of a house lives under `/h/<house>/` with relative URLs, so a reverse proxy with its own sign-in can mount it under any path. The proxy sends `x-floorplan-readonly: 1` for users who may only look (any value but `0` counts), and the name the users type goes in `allowedHosts` in the config (`"allowedHosts": ["plans.example.org"]`): any other `Host` gets a 421. See [SECURITY.md](SECURITY.md) before you open it to anyone.

## Your houses stay yours

House data (photos, plans, aerial photos) lives in each house's own folder, outside the repository, listed in `config.local.json`, which git ignores. The repository holds only code and an invented example house. If you contribute, `npm run check:public` (and CI) fails on Portuguese text, drive paths, email addresses and the words in your own private list, such as the names of your houses; it cannot catch everything, so look at what you commit. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. Three.js is MIT too; its license is in `app/vendor/LICENSE-three.txt`.
