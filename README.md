# ai-floorplan-3d

A toolkit that lets an AI agent build a 3D model of a house and keep it accurate: build the plan from photos and an aerial view, change it, try a renovation on a copy, and check measurements and window positions against the photos. The house is plain JSON, with a plan editor and a 3D view in the browser, and every change is a new version that can be restored.

It has no AI model of its own: the agent you already use (Claude Code, Codex, Cursor or a script) does the looking, and the CLI gives it what the JSON does not say outright: the inside measurements of each room, which door connects which rooms, and what would look wrong on site.

[![CI](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/rbritta/ai-floorplan-3d)](https://github.com/rbritta/ai-floorplan-3d/releases) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-floorplan-3d)](LICENSE)

[![The example house in 3D in its second option, at night with the lights on and the roof off: a house on a corner lot with an office on a mezzanine over the entry, three bedrooms, a living room with a winter garden, a kitchen with an island, covered terrace, garage and pool, furnished room by room, with the layers panel on the side](docs/example-3d.jpg)](https://rbritta.github.io/ai-floorplan-3d/3d.html)

One house in three scenarios: as it is, after a renovation, and a second option on top of the renovation, with the office on a mezzanine (above). The last two keep only what they change. The first two, from the same place:

| As it is | After renovation |
| --- | --- |
| [![The example house as it is, from the same place: the wall between the living room and the kitchen stands, and the office is one tall room](docs/example-3d-current.jpg)](https://rbritta.github.io/ai-floorplan-3d/3d.html?scenario=current) | [![The example house after the renovation, from the same place: the wall between the living room and the kitchen is gone, and the kitchen has an island with stools](docs/example-3d-renovation.jpg)](https://rbritta.github.io/ai-floorplan-3d/3d.html?scenario=renovation) |

**Live demos**, read-only copies made by `export --static` and served as plain files (`?edit=1` edits a copy kept in your browser):

- **A house** drawn here from the lot up, in the three scenarios above: [in 3D](https://rbritta.github.io/ai-floorplan-3d/3d.html), [on the plan](https://rbritta.github.io/ai-floorplan-3d/plan.html).
- **An apartment imported from [Sweet Home 3D](https://www.sweethome3d.com)**, with its furniture and textures: [in 3D](https://rbritta.github.io/ai-floorplan-3d/apartment/3d.html), [on the plan](https://rbritta.github.io/ai-floorplan-3d/apartment/plan.html). The [file it comes from](examples/sweet-home-3d) is in the repository, and `import-sh3d` turns it into what you see.

[![The example apartment in 3D, as it comes in from Sweet Home 3D, seen from above with the walls cut low and no roof: an enclosed terrace with a curved glass front and a brick barbecue, the kitchen, a dining table for six, the living room with sofa and curtains, and the bedrooms behind, in their wooden floors and textures](docs/example-apartment.jpg)](https://rbritta.github.io/ai-floorplan-3d/apartment/3d.html)

[What an agent does with it](#what-an-agent-does-with-it) · [Quick start](#quick-start) · [Show it to someone](#show-it-to-someone) · [When to use it](#when-to-use-it) · [Behind a proxy](#behind-a-proxy) · [For AI agents](AGENTS.md) · [Recipes](RECIPES.md) · [Features](FEATURES.md) · [Format](FORMAT.md) · [Design](DESIGN.md)

## What is in it

- **A house format.** `house.json` holds the lot, materials, fences, roofs, surroundings and an aerial photo to trace over. A scenario holds the items: rooms, doors, windows and objects, each a rectangle in metres or an outline of any shape, on one or more levels. Walls need no drawing: they come from where rooms meet, with the thickness you set, so moving a room moves its walls. A slanted, curved or half-height wall can be drawn on its own. Every field is in [FORMAT.md](FORMAT.md).
- **A plan editor** (`plan.html`): drag rooms, doors and windows over the aerial photo, with a grid, snapping, the walls as the 3D view builds them, and the areas as you go: rooms, usable floor and built area.
- **A 3D view** (`3d.html`): walls with their door and window openings, floors, ceilings, roofs, fences and the street around. Tap a room to walk in and see its photos beside it.
- **A CLI** with everything the pages do, plus what an agent needs: validation, wall alignment, scenarios with history, a photo catalog, frames from a video and rendered images to look at, with the depth and line guides an image model draws a realistic picture from.
- **Exports:** the plan as SVG or DXF, the 3D model as glTF, and the pages as a static site for any web host, read-only.
- **An import from Sweet Home 3D:** `import-sh3d home.sh3d` makes a house from the file: walls, rooms, doors, windows and the furniture with its 3D models, colours and textures. `model-add` takes `.glb`, `.gltf`, `.obj`, `.3ds` and `.dae` models.
- **A local server** for several houses, with live updates: a change from the CLI shows up in every open tab, and two people changing the same thing get a conflict message instead of one silently losing their work (only with the server: a static site keeps its edits in each visitor's browser).

Node 22 or newer, no runtime dependencies. Three.js r147 is bundled in `app/vendor`. The pages are in English and Brazilian Portuguese.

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

## Quick start

```
npm install -g ai-floorplan-3d
ai-floorplan-3d new-house example houses/example --example   # a copy of the example house to play with
ai-floorplan-3d summary
ai-floorplan-3d serve                                        # http://127.0.0.1:3127/h/example/
ai-floorplan-3d guide agents                                 # what an AI agent reads before it changes a house
```

Or from the repository, where the documents write every command as `node bin/cli.js <command>`:

```
git clone https://github.com/rbritta/ai-floorplan-3d && cd ai-floorplan-3d
node bin/cli.js new-house example houses/example --example
npm test
```

`new-house` puts the copy in the folder you name and writes in `config.local.json` where the houses are. In a clone that file is at its top, and git ignores it and `houses/`; installed from npm it is `.ai-floorplan-3d/config.local.json` in your user folder, so an update does not touch it. Without `--example` it makes an empty lot, 10 × 25 m unless you say (`--width 12 --depth 30`). The new house becomes the one used without `--house` (`--keep-default` leaves that as it was; `houses --default <id>` changes it).

An agent that works in the folder of your house does not see the documents of the package. Say so in its instructions (`CLAUDE.md`, `AGENTS.md`): "This house is modelled with ai-floorplan-3d: run `ai-floorplan-3d guide agents` before you change it." `guide recipes` and `guide format` print the other two it will ask for.

`summary` gives the plan as text, to paste into a prompt (`summary --plan` leaves the furniture out, `summary --room <id>` gives one room, `summary --json` gives the same as data); here it is cut to the first items of each part:

```
Example house · scenario As it is v1 · lot 15 × 25 m · walls 15 cm
areas: rooms 193.52 m², usable 181.81, built 202.58, rooms + garage 233.61 (reference: usable 180.0, built 203.0)
rooms:
  office "Office" living: x 7.925–11.85, y 3.15–6.725 (3.93 × 3.58 m), L-shaped: cut by powder, net 13.2 m² (usable 12.62) floor tile ceiling 5
  powder "Powder room" bathroom: x 6.675–8.325, y 3.15–5.225 (1.65 × 2.08 m), 3.42 m² (usable 3.0, inside 1.5 × 2.0) floor tile ceiling 3
  … 14 more
outdoor:
  garage "Garage" garage: x 6.75–14.85, y 15.85–20.8 (8.1 × 4.95 m), L-shaped: cut by pool-lawn, net 37.94 m² floor concrete
  … 8 more
objects:
  pool-pump "Pool pump" object: x 13.95–14.65, y 23.95–24.6 (0.7 × 0.65 m), 0.46 m² height 0.8
  … 120 more
doors:
  d-entry "Front door" pivot 1.5 m on line x=11.85 from 5.1 to 6.6 between office and outside, opens into office (pivot at y=6.225)
  … 16 more
windows:
  w-office "Office glass front" in office wall x+ 1.35 m center y=3.825 sill 0 top 2.5
  … 12 more
```

*rooms* is the room rectangles; *usable*, their floor without the walls; *built*, floor and walls; *rooms + garage* adds the garages. *inside* is what a tape measure reads from wall face to wall face ([how walls are placed](FORMAT.md#rooms-outdoor-areas-and-objects); `edge <room> <side> <metres> --inside` takes a tape measure as it is). `validate` finds what a person would see on site: walls drawn twice a few centimetres apart, a door off its wall or wider than it, a room with no way in from outside, an outer wall past the lot line. A wall typed 10 cm off is the kind of thing it catches:

```
$ node bin/cli.js validate
no problems
$ node bin/cli.js edge bathroom y- 10.475
edge y- of bathroom at 10.475 (carried d-bath-2) · version 2
$ node bin/cli.js validate
warning bedroom-2          10 cm between its y+ (10.375) and the y- of bathroom (10.475): touch them (one shared wall) or leave a wall's thickness (15 cm) between them (align fixes it)
warning bathroom           edge y- (10.475) is 10 cm from edge y- of bathroom-wc (10.375): on site this is probably one wall line (align fixes it)
$ node bin/cli.js align --apply
line 10.375: bathroom y- 10.475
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

![The plan editor with the example house: rooms in colour on a metre grid with their walls, doors with their swing, furniture drawn from above, and the list of rooms with their areas and usable floor](docs/example-plan.jpg)

### Optional tools

`render`, `sheet`, `compare` and `export --gltf` use the installed Chrome through `playwright-core` (`npm i playwright-core@1.63.0` in the project that has `ai-floorplan-3d`, with `-g` beside a global install and `--no-save` in a clone: the version the CI tests). `import` and `frames` use `ffmpeg`. Each is found through its variable, then `config.local.json`, then the usual lookup (`node_modules`, `PATH`):

| variable | in the config | what it says |
|---|---|---|
| `FLOORPLAN3D_PLAYWRIGHT` | `playwright` | folder of `playwright-core` |
| `FLOORPLAN3D_FFMPEG` | `ffmpeg` | the `ffmpeg` executable |
| `FLOORPLAN3D_CHROME` | `chrome` | a Chrome or Chromium executable, when the installed Chrome (or Edge) is not the one to use |
| `FLOORPLAN3D_CONFIG` | | another `config.local.json` |
| `FLOORPLAN3D_HOUSE` | `default` | the house to use when `--house` is not given (with one house in the config, that one) |
| `FLOORPLAN3D_LOCK_WAIT` | | seconds a write waits for another process before it stops with "busy" (exit code 5); 20 when not set |
| `FLOORPLAN3D_FETCH_WAIT` | | seconds `model-add` waits for an address that sends nothing before it gives up; 30 when not set |

## When to use it

Use it when an AI agent should build or change the plan of a real house from photos and measurements, and keep the record of what came from where: a purchase, a renovation, a talk with an architect. A house is a few rooms in a JSON file, every change is a version, and the agent checks its own work with images.

To capture a house in minutes with a phone, a LiDAR scanner app such as [magicplan](https://www.magicplan.app) or Apple's RoomPlan measures better than photos do; this tool is for the record an agent keeps and checks afterwards, and for houses you can only see in photos.

Use something else to design: [Sweet Home 3D](https://www.sweethome3d.com) for furnishing and interior views by hand (its files come in here with `import-sh3d`), SketchUp or Blender for modelling shapes freely, a BIM tool (Revit, ArchiCAD, FreeCAD) for construction documents. Here a roof is a rectangle of one or two pitches (no hips or valleys), stairs are a piece drawn as steps and not a flight worked out between two floors, and the DXF and glTF exports are for taking the plan to those tools, not for building from it.

An agent can also script a BIM tool itself (IfcOpenShell and Bonsai, or FreeCAD, in Python), and that is the way when the result has to be IFC. There is no IFC export here. What this gives in exchange is a house small enough to read whole in a prompt: rooms as rectangles in one JSON file, walls that follow from where the rooms meet, a version for every change and the photos beside the model.

## Show it to someone

The server answers only the machine it runs on. For a phone on the same Wi-Fi, or a link to send, make a copy of the pages and the house as plain files:

```
ai-floorplan-3d export --static site
npx serve site
```

`serve` prints a Network address: open it on the phone, with `/3d.html` at its end for the 3D view (the copy opens on the plan). The same folder goes on any static host, GitHub Pages for one, as the demos above do. The copy is read-only, and [what it leaves out](#your-houses-stay-yours) is the private part of a house.

## Behind a proxy

The server listens on `127.0.0.1` and has no sign-in. Everything of a house lives under `/h/<house>/` with relative URLs, so a reverse proxy with its own sign-in can mount it under any path. The proxy sends `x-floorplan-readonly: 1` for users who may only look (any value but `0` counts), and the name the users type goes in `allowedHosts` in the config (`"allowedHosts": ["plans.example.org"]`): any other `Host` gets a 421. See [SECURITY.md](SECURITY.md) before you open it to anyone.

## Your houses stay yours

House data (photos, plans, aerial photos) lives in each house's own folder, outside the repository, listed in `config.local.json`, which git ignores. The repository holds only code, an example house with no photos, an example apartment as a Sweet Home 3D file and a small house for the tests. `export --static` leaves out notes and photo sources, and photos not shown on any item, unless you ask for them. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) has the guard that keeps private data out of commits.

## Background

ai-floorplan-3d was made to keep the plan of a real house: traced over an aerial photo of the lot and checked room by room against 54 photos, with the loop in [What an agent does with it](#what-an-agent-does-with-it). That house's photos, notes and address stay private: the example here has none of them.

## License

MIT. Three.js is MIT too; its license is in `app/vendor/LICENSE-three.txt`. The furniture and the textures inside the example apartment, in its file and in its picture above, are the work of others, under the licenses named in [its page](examples/sweet-home-3d/README.md#credits).
