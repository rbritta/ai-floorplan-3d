# ai-floorplan-3d

A toolkit that lets an AI agent shape a house in 3D and keep it right: build the plan from photos and an aerial view, change it, try a renovation on a copy, and check measurements and window positions against the photos. The result is a plan and a 3D view anyone can open, on your own machine or on any web host. There is no AI model inside: the agent you already use (Claude Code, Codex, Cursor or a script) does the looking, and the CLI gives it what the JSON does not say outright: the inside measurements of each room, which door connects which rooms, and what would look wrong on site.

The house is plain JSON, with a plan editor and a 3D view in the browser. Every change is a new version that can be restored.

[![CI](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-floorplan-3d)](LICENSE)

**Live demo:** the example house [in 3D](https://rbritta.github.io/ai-floorplan-3d/3d.html) and [on the plan](https://rbritta.github.io/ai-floorplan-3d/plan.html), a read-only copy made by `export --static` and served as plain files (`?edit=1` edits a copy kept in your browser).

![The example house in 3D with the roof off: a single-storey house on a corner lot with an office, three bedrooms, living room, kitchen, covered terrace, garage and pool, with the legend of floor materials on the side](docs/example-3d.jpg)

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
Example house · scenario As it is v1 · lot 15 × 25 m · walls 15 cm
areas: rooms 231.91 m², usable 219.97, built 242.37, rooms + garage 276.14 (reference: built 240.0)
rooms:
  office "Office" living: x 8.5–13.4, y 2.05–6.4 (4.9 × 4.35 m), L-shaped: cut by powder, net 20.08 m² (usable 19.36) floor tile ceiling 5.4
  powder "Powder room" bathroom: x 7–8.95, y 2.05–4.8 (1.95 × 2.75 m), 5.36 m² (usable 4.82, inside 1.8 × 2.68) floor tile ceiling 2.6
  living "Living room" living: x 1.75–7, y 6.4–11.3 (5.25 × 4.9 m), 25.73 m² (usable 24.58, inside 5.18 × 4.75) open to hall floor wood ceiling 2.8
  kitchen "Kitchen and dining" living: x 1.75–7, y 11.3–15.4 (5.25 × 4.1 m), 21.53 m² (usable 20.15, inside 5.1 × 3.95) floor tile ceiling 2.8
  pantry "Pantry" service: x 0.2–3.65, y 22.1–24.85 (3.45 × 2.75 m), 9.49 m² (usable 9.03, inside 3.38 × 2.68) floor tile ceiling 2.6
  hall "Hall" circulation: x 7–8.5, y 4.8–11.3 (1.5 × 6.5 m), 9.75 m² (usable 8.57, inside 1.35 × 6.35) floor wood ceiling 2.8
  main-bedroom "Main bedroom" private: x 3.2–7, y 2.05–6.4 (3.8 × 4.35 m), 16.53 m² (usable 15.6, inside 3.65 × 4.28) floor wood ceiling 2.8
  main-bath "Main bathroom" bathroom: x 0.2–3.2, y 2.05–3.95 (3.0 × 1.9 m), 5.7 m² (usable 5.34, inside 2.93 × 1.83) floor bathroom ceiling 2.6
  bedroom-2 "Bedroom 2" private: x 8.5–13, y 6.4–10.75 (4.5 × 4.35 m), 19.58 m² (usable 18.59, inside 4.43 × 4.2) floor wood ceiling 2.8
  bathroom "Bathroom" bathroom: x 8.5–12.55, y 10.75–12.7 (4.05 × 1.95 m), 7.9 m² (usable 7.16, inside 3.98 × 1.8) floor bathroom ceiling 2.6
  bedroom-3 "Bedroom 3" private: x 7–12.55, y 11.3–15.4 (5.55 × 4.1 m), L-shaped: cut by bathroom, net 17.09 m² (usable 15.86) floor wood ceiling 2.8
  terrace "Covered terrace" living: x 0.2–7.45, y 15.4–23.2 (7.25 × 7.8 m), L-shaped: cut by pantry, net 52.76 m² (usable 51.59) floor tileGrey ceiling 3.3
  laundry "Laundry" service: x 0.2–1.75, y 11–15.4 (1.55 × 4.4 m), 6.82 m² (usable 6.38, inside 1.48 × 4.33) floor tile ceiling 2.6
  utility-bath "Utility bathroom" bathroom: x 3.65–7.45, y 23.2–24.85 (3.8 × 1.65 m), 6.27 m² (usable 5.87, inside 3.73 × 1.58) floor bathroom ceiling 2.6
  closet "Walk-in closet" private: x 0.2–3.2, y 3.95–6.4 (3.0 × 2.45 m), 7.35 m² (usable 6.73, inside 2.93 × 2.3) floor wood ceiling 2.8
outdoor:
  garage "Garage" garage: x 7.6–14.85, y 15.4–21.5 (7.25 × 6.1 m), 44.23 m² floor pavers
  pool-deck "Deck" outdoor: x 7.6–14.85, y 21.5–24.85 (7.25 × 3.35 m), L-shaped: cut by pool, pool-lawn, net 5.96 m² floor stone
  front-garden "Front garden" outdoor: x 13.4–14.85, y 1.5–5.3 (1.45 × 3.8 m), 5.51 m² floor grass
  drying-yard "Drying yard" outdoor: x 0.2–1.75, y 6.4–11 (1.55 × 4.6 m), 7.13 m² floor stone
  side-garden "Side garden" outdoor: x 12.55–14.85, y 5.5–15.4 (2.3 × 9.9 m), L-shaped: cut by office, bedroom-2, net 20.05 m² floor grass
  pool "Pool" outdoor: x 8.1–12.2, y 21.9–24.45 (4.1 × 2.55 m), 10.46 m² floor water
  pool-lawn "Lawn" outdoor: x 12.5–14.85, y 21.5–24.85 (2.35 × 3.35 m), 7.87 m² floor grass
objects:
  pool-pump "Pool pump" object: x 13.95–14.65, y 23.95–24.6 (0.7 × 0.65 m), 0.46 m² height 0.8
  sofa "Sofa" object: x 2.8–5.2, y 9.1–10 (2.4 × 0.9 m), 2.16 m² height 0.8
  tv-unit "TV unit" object: x 3–5, y 6.52–6.9 (2.0 × 0.38 m), 0.76 m² height 0.5
  coffee-table "Coffee table" object: x 3.5–4.5, y 7.9–8.5 (1.0 × 0.6 m), 0.6 m² height 0.4
  counter "Kitchen counter" object: x 1.82–2.42, y 11.7–14.9 (0.6 × 3.2 m), 1.92 m² height 0.9
  dining-table "Dining table" object: x 3.6–5.4, y 12.9–13.8 (1.8 × 0.9 m), 1.62 m² height 0.75
  bed-main "Bed" object: x 4.9–6.9, y 2.7–4.3 (2.0 × 1.6 m), 3.2 m² height 0.55
  wardrobe "Wardrobe" object: x 0.28–0.88, y 4.1–6.3 (0.6 × 2.2 m), 1.32 m² height 2.2
  desk "Desk" object: x 10.2–11.8, y 5.6–6.28 (1.6 × 0.68 m), 1.09 m² height 0.75
  bed-2 "Bed" object: x 10.4–11.8, y 6.5–8.4 (1.4 × 1.9 m), 2.66 m² height 0.5
  bed-3 "Bed" object: x 9.2–10.6, y 13.4–15.3 (1.4 × 1.9 m), 2.66 m² height 0.5
  terrace-table "Terrace table" object: x 2.5–5, y 17.9–18.9 (2.5 × 1.0 m), 2.5 m² height 0.75
  grill "Grill counter" object: x 0.3–0.9, y 16.9–20.9 (0.6 × 4.0 m), 2.4 m² height 0.9
  car "Car" object: x 9.6–13.8, y 16.75–18.5 (4.2 × 1.75 m), 7.35 m² height 0.75
  car-cabin "Car cabin" object: x 10.2–12.5, y 16.85–18.4 (2.3 × 1.55 m), 3.57 m² height 1.4
  lounger-1 "Lounger" object: x 12.8–13.45, y 21.9–23.8 (0.65 × 1.9 m), 1.24 m² height 0.35
  lounger-2 "Lounger" object: x 13.7–14.35, y 21.9–23.8 (0.65 × 1.9 m), 1.24 m² height 0.35
doors:
  d-entry "Front door" pivot 1.0 m on line x=13.4 from 4.2 to 5.2 between office and outside, opens into office (pivot at y=4.45)
  d-terrace "Kitchen ↔ terrace" swing 1.2 m on line y=15.4 from 5.15 to 6.35 between kitchen and terrace, opens into kitchen (hinge at x=5.15)
  d-bedroom-3 "Hall ↔ bedroom 3" swing 0.8 m on line y=11.3 from 7.45 to 8.25 between hall and bedroom-3, opens into hall (hinge at x=7.45)
  d-bedroom-2 "Hall ↔ bedroom 2" swing 0.8 m on line x=8.5 from 6.9 to 7.7 between hall and bedroom-2, opens into bedroom-2 (hinge at y=6.9)
  d-office "Hall ↔ office" swing 0.8 m on line x=8.5 from 5.1 to 5.9 between hall and office, opens into hall (hinge at y=5.9)
  d-main-bedroom "Hall ↔ main bedroom" swing 0.9 m on line x=7 from 5.25 to 6.15 between main-bedroom and hall, opens into hall (hinge at y=5.25)
  d-bath-2 "Bedroom 2 ↔ bathroom" slide 0.8 m on line y=10.75 from 9.4 to 10.2 between bedroom-2 and bathroom
  d-bath-3 "Bathroom ↔ bedroom 3" swing 0.8 m on line y=12.7 from 9.4 to 10.2 between bathroom and bedroom-3, opens into bathroom (hinge at x=9.4)
  d-laundry "Laundry ↔ terrace" swing 0.8 m on line y=15.4 from 0.55 to 1.35 between laundry and terrace, opens into laundry (hinge at x=0.55)
  d-utility-bath "Utility bathroom" swing 0.8 m on line y=23.2 from 4.05 to 4.85 between terrace and utility-bath, opens into terrace (hinge at x=4.05)
  d-pantry "Pantry" swing 0.8 m on line x=3.65 from 22.3 to 23.1 between pantry and terrace, opens into pantry (hinge at y=23.1)
  d-drying "Laundry ↔ drying yard" swing 0.8 m on line y=11 from 0.55 to 1.35 between outside and laundry, opens into drying-yard (hinge at x=0.55)
  d-main-bath "Closet ↔ main bathroom" swing 0.8 m on line y=3.95 from 2.1 to 2.9 between main-bath and closet, opens into main-bath (hinge at x=2.1)
  d-closet "Main bedroom ↔ closet" swing 1.0 m on line x=3.2 from 4.7 to 5.7 between closet and main-bedroom, opens into closet (hinge at y=5.7)
  d-powder "Office ↔ powder room" swing 0.8 m on line x=8.95 from 2.7 to 3.5 between powder and office, opens into office (hinge at y=2.7)
  d-living-kitchen "Living ↔ kitchen (opening)" none 1.5 m on line y=11.3 from 5 to 6.5 between living and kitchen
windows:
  w-office "Office glass front" in office wall x+ 2.0 m center y=3.15 sill 0 top -0.3
  w-terrace "Open side of the terrace" in terrace wall x+ full sill 0 top 2.6 (no glass below)
  w-main-bedroom "Main bedroom window" in main-bedroom wall y- 1.6 m center x=5.1 sill 0.4 top 2.3
  w-bedroom-2 "Bedroom 2 window" in bedroom-2 wall x+ 1.6 m center y=8.575 sill 0.9 top 2.2
  w-bedroom-3 "Bedroom 3 window" in bedroom-3 wall x+ 1.4 m center y=13.35 sill 1 top 2.2
  w-living "Living room window" in living wall x- 2.4 m center y=8.85 sill 0.3 top 2.4
```

*rooms* is the room rectangles; *usable*, their floor without the walls; *built*, floor and walls; *rooms + garage* adds the garages. *inside* is what a tape measure reads from wall face to wall face ([how walls are placed](FORMAT.md#rooms-outdoor-areas-and-objects); `edge <room> <side> <metres> --inside` takes a tape measure as it is). `validate` finds what a person would see on site: walls drawn twice a few centimetres apart, a door off its wall or wider than it, a room with no way in from outside, an outer wall past the lot line. A wall typed 10 cm off is the kind of thing it catches:

```
$ node bin/cli.js validate
no problems
$ node bin/cli.js edge utility-bath y- 23.3
edge y- of utility-bath at 23.3 (carried d-utility-bath) · version 2
$ node bin/cli.js validate
warning terrace            10 cm between its y+ (23.2) and the y- of utility-bath (23.3): touch them (one shared wall) or leave a wall's thickness (15 cm) between them (align fixes it)
$ node bin/cli.js align --apply
line 23.2: utility-bath y- 23.3
aligned · version 3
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

![The plan editor with the example house: rooms in colour on a metre grid with their walls, doors with their swing, furniture as boxes, and the list of rooms with their areas and usable floor](docs/example-plan.jpg)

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

House data (photos, plans, aerial photos) lives in each house's own folder, outside the repository, listed in `config.local.json`, which git ignores. The repository holds only code, an example house with no photos and a small house for the tests. `export --static` leaves out notes and photo sources, and photos not shown on any item, unless you ask for them. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) has the guard that keeps private data out of commits.

## License

MIT. Three.js is MIT too; its license is in `app/vendor/LICENSE-three.txt`.
