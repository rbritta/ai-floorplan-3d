# ai-floorplan-3d

A house as plain JSON, a plan editor and a 3D view in the browser, and a CLI made for AI agents. An agent can model a real house from its photos and aerial view, check the model against those photos, try a renovation on a copy and keep every version, all in short commands that cost few tokens.

[![CI](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/rbritta/ai-floorplan-3d/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/rbritta/ai-floorplan-3d)](LICENSE)

![The example house in 3D with the roof off: living room, kitchen, bedroom, bathroom, hall, garage and yard, with the legend of floor materials on the side](docs/example-3d.jpg)

[Run it](#run-it) · [What an agent does with it](#what-an-agent-does-with-it) · [Behind a proxy](#behind-a-proxy) · [For AI agents](AGENTS.md) · [Recipes](RECIPES.md) · [Features](FEATURES.md) · [Format](FORMAT.md)

## What is in it

- **A house format.** `house.json` holds the lot, materials, fences, surroundings and an aerial photo to trace over. A scenario holds the items: rooms, doors, windows and objects, each a rectangle in metres. Walls are not drawn: they come from where rooms meet, so moving a room moves its walls. Every field is in [FORMAT.md](FORMAT.md).
- **A plan editor** (`plan.html`): drag rooms, doors and windows over the aerial photo, with a grid, snapping and the areas as you go.
- **A 3D view** (`3d.html`): walls with their door and window openings, floors, ceilings, fences and the street around. Tap a room to walk in and see its photos beside it.
- **A CLI** with everything the pages do, plus what an agent needs: validation, wall alignment, scenarios with history, a photo catalog, frames from a video and rendered images to look at.
- **A local server** for several houses, with live updates: a change from the CLI shows up in every open tab.

Node 22 or newer, no runtime dependencies. Three.js r147 is bundled in `app/vendor`. The pages are in English and Brazilian Portuguese.

## Run it

```
git clone https://github.com/rbritta/ai-floorplan-3d && cd ai-floorplan-3d
cp examples/config.example.json config.local.json   # says where the houses are
node bin/cli.js summary --house example
node bin/cli.js serve                               # http://127.0.0.1:3127/h/example/
npm test
```

`summary` gives the plan as text, short enough to paste into a prompt:

```
Example house · scenario As it is · lot 10 × 20 m
room area 80.4 m², with garage 88.8 m² (reference: built 80.0)
rooms:
  living "Living room" living: x 0.2–5, y 3–8 (4.8 × 5.0 m) open to kitchen floor wood ceiling 2.8
  bathroom "Bathroom" bathroom: x 5–7.5, y 8.1–10.5 (2.5 × 2.4 m) floor bathroom ceiling 2.6
  ...
doors:
  d-bedroom "Living ↔ bedroom" swing 0.8 m on line y=8 from 1.6 to 2.4
```

`validate` finds what a person would see on site. The example house has a mistake on purpose:

```
$ node bin/cli.js validate --house example
warning living             edge y+ (8) is 10 cm from edge y- of bathroom (8.1): on site this is the same wall
...
$ node bin/cli.js align --house example --apply
line 8: bathroom y- 8.1
```

Every change is saved as a new version, and `history` and `restore` bring any of them back.

![The plan editor with the example house: rooms in colour on a metre grid, doors with their swing, and the list of rooms with their areas](docs/example-plan.jpg)

### Optional tools

`render`, `sheet` and `compare` take pictures with the installed Chrome through `playwright-core`. `import` and `frames` use `ffmpeg`. Each is found through its variable, then `config.local.json`, then the usual lookup (`node_modules`, `PATH`):

| variable | in the config | what it says |
|---|---|---|
| `FLOORPLAN3D_PLAYWRIGHT` | `playwright` | folder of `playwright-core` |
| `FLOORPLAN3D_FFMPEG` | `ffmpeg` | the `ffmpeg` executable |
| `FLOORPLAN3D_CONFIG` | | another `config.local.json` |

## What an agent does with it

The loop that built the first real house with this tool:

1. `new-house` from the template with the lot size; put the aerial photo in `base/` and point `baseImage` at it.
2. `import` the listing photos and `frames` from a walk-through video, then `sheet --unassigned` to look at many photos in one image.
3. `describe` each photo once and `link` it to its room. The next agent reads the descriptions instead of opening the images again.
4. `add` and `edge` the rooms, `validate`, `align`.
5. `compare <room>`: the 3D view from inside the room next to its photos, in one image. Fix what differs and repeat.
6. `copy` the scenario to try a renovation; `open` and `close` take walls out and put them back.

[RECIPES.md](RECIPES.md) has these flows step by step, and [AGENTS.md](AGENTS.md) the rules and how to add a command.

## Behind a proxy

The server listens on `127.0.0.1` and has no sign-in. Everything of a house lives under `/h/<house>/` with relative URLs, so a reverse proxy with its own sign-in can mount it under any path. The proxy sends `x-floorplan-readonly: 1` for users who may only look. See [SECURITY.md](SECURITY.md) before you open it to anyone.

## Your houses stay yours

House data (photos, plans, aerial photos) lives in each house's own folder, outside the repository, listed in `config.local.json`, which git ignores. The repository holds only code and an invented example house. If you contribute, `npm run check:public` and CI fail on personal data; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. Three.js is MIT too; its license is in `app/vendor/LICENSE-three.txt`.
