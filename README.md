# ai-floorplan-3d

A toolkit that lets an AI agent shape a house in 3D and keep it right: build the plan from photos and an aerial view, change it, try a renovation on a copy, and check measurements and window positions against the photos. The result is a plan and a 3D view anyone can open, on your own machine or on any web host. There is no AI model inside: the agent you already use (Claude Code, Codex, Cursor or a script) does the looking, and the CLI gives it what the JSON does not say outright: the inside measurements of each room, which door connects which rooms, and what would look wrong on site.

The house is plain JSON, with a plan editor and a 3D view in the browser. Every change is a new version that can be restored.

[![CI](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-floorplan-3d)](LICENSE)

**Live demo:** the example house [in 3D](https://rbritta.github.io/ai-floorplan-3d/3d.html) and [on the plan](https://rbritta.github.io/ai-floorplan-3d/plan.html), a read-only copy made by `export --static` and served as plain files (`?edit=1` edits a copy kept in your browser).

![The example house in 3D with the roof off: living room, kitchen, bedroom, bathroom, hall, garage and yard, with the legend of floor materials on the side](docs/example-3d.jpg)

[Quick start](#quick-start) · [What an agent does with it](#what-an-agent-does-with-it) · [When to use it](#when-to-use-it) · [Behind a proxy](#behind-a-proxy) · [For AI agents](AGENTS.md) · [Recipes](RECIPES.md) · [Features](FEATURES.md) · [Format](FORMAT.md) · [Design](DESIGN.md)

## What is in it

- **A house format.** `house.json` holds the lot, materials, fences, surroundings and an aerial photo to trace over. A scenario holds the items: rooms, doors, windows and objects, each a rectangle in metres, on one or more levels. Walls are not drawn: they come from where rooms meet, with the thickness you set, so moving a room moves its walls. Every field is in [FORMAT.md](FORMAT.md).
- **A plan editor** (`plan.html`): drag rooms, doors and windows over the aerial photo, with a grid, snapping, the walls as the 3D view builds them, and the areas as you go: rooms, usable floor and built area.
- **A 3D view** (`3d.html`): walls with their door and window openings, floors, ceilings, fences and the street around. Tap a room to walk in and see its photos beside it.
- **A CLI** with everything the pages do, plus what an agent needs: validation, wall alignment, scenarios with history, a photo catalog, frames from a video and rendered images to look at.
- **Exports:** the plan as SVG or DXF, the 3D model as glTF, and the pages as a static site for any web host, read-only.
- **A local server** for several houses, with live updates: a change from the CLI shows up in every open tab, and two people changing the same thing get told instead of one losing their work (only with the server: a static site keeps its edits in each visitor's browser).

Node 22 or newer, no runtime dependencies. Three.js r147 is bundled in `app/vendor`. The pages are in English and Brazilian Portuguese.

## Quick start

```
git clone https://github.com/rbritta/ai-floorplan-3d && cd ai-floorplan-3d
node bin/cli.js new-house example houses/example --example   # a copy of the example house to play with
node bin/cli.js summary
node bin/cli.js serve                                        # http://127.0.0.1:3127/h/example/
npm test
```

`new-house` writes `config.local.json` (it says where the houses are) and puts the copy in `houses/`, which git ignores, so the example in the repository stays as it is. Without `--example` it makes an empty lot, 10 × 25 m unless you say (`--width 12 --depth 30`). The new house becomes the one used without `--house` (`--keep-default` leaves that as it was; `houses --default <id>` changes it).

`summary` gives the plan as text, short enough to paste into a prompt (`summary --json` gives the same as data):

```
Example house · scenario As it is v1 · lot 10 × 20 m · walls 15 cm
areas: rooms 86.15 m², usable 83.25, built 92.07, rooms + garage 94.55 (reference: built 90.0)
rooms:
  living "Living room" living: x 0.2–5, y 3–8 (4.8 × 5.0 m), 24.0 m² (usable 23.64, inside 4.8 × 4.93) open to kitchen floor wood ceiling 2.8
  kitchen "Kitchen" living: x 5–9.8, y 3–8 (4.8 × 5.0 m), 24.0 m² (usable 23.64, inside 4.8 × 4.93) floor tile ceiling 2.8
  bedroom "Bedroom" private: x 0.2–5, y 8–12 (4.8 × 4.0 m), 19.2 m² (usable 18.55, inside 4.72 × 3.93) floor wood ceiling 2.8
  bathroom "Bathroom" bathroom: x 5–7.5, y 8.1–10.5 (2.5 × 2.4 m), 6.0 m² (usable 5.46, inside 2.35 × 2.33) floor bathroom ceiling 2.6
  laundry "Laundry" service: x 7.5–9.8, y 8–10.5 (2.3 × 2.5 m), 5.75 m² (usable 5.23, inside 2.23 × 2.35) floor tile ceiling 2.6
  hall "Hall" circulation: x 5–9.8, y 10.5–12 (4.8 × 1.5 m), 7.2 m² (usable 6.73, inside 4.72 × 1.43) floor wood ceiling 2.8
outdoor:
  garage "Garage" garage: x 7–10, y 0–2.8 (3.0 × 2.8 m), 8.4 m² floor concrete
  yard "Yard" outdoor: x 0.2–9.8, y 12.15–19.8 (9.6 × 7.65 m), 73.44 m² floor grass
objects:
  table "Table" object: x 6.5–8, y 6.4–7.4 (1.5 × 1.0 m), 1.5 m² height 0.75
doors:
  d-bedroom "Living ↔ bedroom" swing 0.8 m on line y=8 from 1.6 to 2.4 between living and bedroom, opens into bedroom (hinge at x=1.6)
  d-bathroom "Hall ↔ bathroom" swing 0.7 m on line y=10.5 from 5.85 to 6.55 between bathroom and hall, opens into bathroom (hinge at x=5.85)
  d-laundry "Hall ↔ laundry" swing 0.8 m on line y=10.5 from 8.25 to 9.05 between laundry and hall, opens into laundry (hinge at x=8.25)
  d-back "Back door" swing 0.9 m on line y=12 from 8.15 to 9.05 between hall and outside, opens into hall (hinge at x=8.15)
  d-entry "Entry" pivot 1.0 m on line y=3 from 2 to 3 between outside and living, opens into living (pivot at x=2.25)
windows:
  w-living "Living room window" in living wall y- 1.5 m center x=1.2 sill 0.9 top 2.2
```

*rooms* is the room rectangles; *usable*, their floor without the walls; *built*, floor and walls; *rooms + garage* adds the garages. *inside* is what a tape measure reads from wall face to wall face ([how walls are placed](FORMAT.md#rooms-outdoor-areas-and-objects); `edge <room> <side> <metres> --inside` takes a tape measure as it is). `validate` finds what a person would see on site: walls drawn twice a few centimetres apart, a door off its wall or wider than it, a room with no way in from outside, an outer wall past the lot line. The example house has a mistake on purpose:

```
$ node bin/cli.js validate
warning kitchen            10 cm between its y+ (8) and the y- of bathroom (8.1): touch them (one shared wall) or leave a wall's thickness (15 cm) between them (align fixes it)
warning bedroom            edge y- (8) is 10 cm from edge y- of bathroom (8.1): on site this is probably one wall line (align fixes it)
warning bathroom           edge y- (8.1) is 10 cm from edge y- of laundry (8): on site this is probably one wall line (align fixes it)
$ node bin/cli.js align --apply
line 8: bathroom y- 8.1
aligned · version 2
$ node bin/cli.js validate
no problems
```

Every change is saved as a new version; `history` lists them with the note of each change (`--note "why"`) and `restore v1` restores one. A history keeps 400 versions: the first and the newest 399. The plan editor saves on every drag, so it keeps at most one version every 2 minutes.

| Exit code | Meaning |
|---|---|
| 0 | done |
| 1 | error (wrong arguments, an invalid value) |
| 2 | `validate` found errors, or a change introduced one (it is saved, and the error is named) |
| 3 | not found |
| 4 | conflict: someone wrote after the version you read (`--if-version`), or the id exists |
| 5 | busy: another process held the file for too long; try again |

With `--json`, an error comes out as JSON too.

![The plan editor with the example house: rooms in colour on a metre grid with their walls, doors with their swing, and the list of rooms with their areas and usable floor](docs/example-plan.jpg)

### Optional tools

`render`, `sheet`, `compare` and `export --gltf` use the installed Chrome through `playwright-core` (`npm i --no-save playwright-core@1.63.0` in this folder: the version the CI tests). `import` and `frames` use `ffmpeg`. Each is found through its variable, then `config.local.json`, then the usual lookup (`node_modules`, `PATH`):

| variable | in the config | what it says |
|---|---|---|
| `FLOORPLAN3D_PLAYWRIGHT` | `playwright` | folder of `playwright-core` |
| `FLOORPLAN3D_FFMPEG` | `ffmpeg` | the `ffmpeg` executable |
| `FLOORPLAN3D_CHROME` | `chrome` | a Chrome or Chromium executable, when the installed Chrome (or Edge) is not the one to use |
| `FLOORPLAN3D_CONFIG` | | another `config.local.json` |
| `FLOORPLAN3D_HOUSE` | `default` | the house to use when `--house` is not given (with one house in the config, that one) |
| `FLOORPLAN3D_LOCK_WAIT` | | seconds a write waits for another process before it stops with "busy" (exit code 5); 20 when not set |

## What an agent does with it

The loop that built the first real house with this tool:

1. `new-house` from the template with the lot size; `base <image>` puts the aerial photo under the plan (`--points` places it from two spots you know on the lot).
2. `import` the listing photos and `frames` from a walk-through video, then `sheet --unassigned` to look at many photos in one image.
3. `describe` each photo once and `link` it to its room. The next agent reads the descriptions instead of opening the images again.
4. `add` and `edge` the rooms, `validate`, `align`.
5. `compare <room>`: the 3D view from inside the room next to its photos, in one image. Fix what differs and repeat.
6. `copy` the scenario to try a renovation; `open` and `close` take walls out and put them back.
7. `export --svg`, `--dxf` or `--gltf` to take the plan or the model to other tools, or `export --static` to share the pages.

[RECIPES.md](RECIPES.md) has these flows step by step, and [AGENTS.md](AGENTS.md) the rules and how to add a command.

## When to use it

Use it when an AI agent should build or change the plan of a real house from photos and measurements, and keep the record of what came from where: a purchase, a renovation, a talk with an architect. A house is a few rooms in a JSON file, every change is a version, and the agent checks its own work with images.

To capture a house in minutes with a phone, a LiDAR scanner app such as [magicplan](https://www.magicplan.app) or Apple's RoomPlan measures better than photos do; this tool is for the record an agent keeps and checks afterwards, and for houses you can only see in photos.

Use something else to design: [Sweet Home 3D](https://www.sweethome3d.com) for furnishing and interior views by hand, SketchUp or Blender for modelling shapes freely, a BIM tool (Revit, ArchiCAD, FreeCAD) for construction documents. Here walls come from rectangles at 0° or 90°, every wall has one thickness (outer and inner alike), there is no roof or stairs yet, and the DXF and glTF exports are for taking the plan to those tools, not for building from it.

## Behind a proxy

The server listens on `127.0.0.1` and has no sign-in. Everything of a house lives under `/h/<house>/` with relative URLs, so a reverse proxy with its own sign-in can mount it under any path. The proxy sends `x-floorplan-readonly: 1` for users who may only look (any value but `0` counts), and the name the users type goes in `allowedHosts` in the config (`"allowedHosts": ["plans.example.org"]`): any other `Host` gets a 421. See [SECURITY.md](SECURITY.md) before you open it to anyone.

## Your houses stay yours

House data (photos, plans, aerial photos) lives in each house's own folder, outside the repository, listed in `config.local.json`, which git ignores. The repository holds only code and an invented example house. `export --static` leaves out notes and photo sources, and photos not shown on any item, unless you ask for them. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) has the guard that keeps private data out of commits.

## License

MIT. Three.js is MIT too; its license is in `app/vendor/LICENSE-three.txt`.
