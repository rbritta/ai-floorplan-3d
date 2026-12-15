# Features

Each feature has a fixed number. A new feature goes at the end of its group with the next free number; numbers are never reused.

✅ done · 🔶 partial · 📋 planned

## F1 Plan

| # | Feature | Where | State |
|---|---|---|---|
| F1.1 | Rooms as rectangles (centre, size, rotation) | `add`, `set`, editor | ✅ |
| F1.2 | Computed walls: wherever rooms touch, or a room meets the outside | `core.build` | ✅ |
| F1.3 | L-shaped room: the smaller one cuts the larger one | automatic | ✅ |
| F1.4 | No wall between two rooms (open plan) | `open`, `close` | ✅ |
| F1.5 | Doors: swing, sliding, pivot, doorway | `add door`, editor | ✅ |
| F1.6 | Windows attached to a room's wall, with sill and top; the open side of a porch | `add window`, "+ Window" in the editor | ✅ |
| F1.7 | Outdoor areas (garage, yard, pool, lawn) | `add outdoor` | ✅ |
| F1.8 | Object as a box with height and colour (furniture placeholder) | `add object` | ✅ |
| F1.9 | Items kept off the plan | `onPlan=false`, editor list | ✅ |
| F1.10 | Aerial photo or scanned plan as background, to scale | `baseImage` | ✅ |
| F1.11 | Reference outlines (roof seen from above, area on the deed) | `references` | ✅ |

## F2 Measuring and checking

| # | Feature | Where | State |
|---|---|---|---|
| F2.1 | Areas: rooms, with garage, compared with the reference | `area` | ✅ |
| F2.2 | Validation: duplicate id, type and fields, nearly aligned edges, door off any wall, window without a room, room outside the lot | `validate` | ✅ |
| F2.3 | Proposed and applied alignment (doors follow their wall) | `align [--apply]` | ✅ |
| F2.4 | Move one wall without touching the opposite one | `edge` | ✅ |
| F2.5 | Short text summary to put in a prompt | `summary` | ✅ |

## F3 3D

| # | Feature | Where | State |
|---|---|---|---|
| F3.1 | Walls, floors, ceilings, ceiling finishes, ceiling height per room | 3d.html | ✅ |
| F3.2 | Named materials with colours taken from the photos | `materials` in house.json | ✅ |
| F3.3 | Surroundings: ground, streets, sidewalks | `surroundings` in house.json | ✅ |
| F3.4 | Walls, railings, gates and feature walls around the lot; hidden where the house touches them | `fences` in house.json | ✅ |
| F3.5 | Sun and shadows sized to the lot | automatic | ✅ |
| F3.6 | Views (no roof, from above, front) and walking into a room | 3d.html, `?view=` | ✅ |
| F3.7 | Roof | — | 📋 |
| F3.8 | Furniture as glTF models (sofa, bed, table), with position and rotation | `object.model` | 📋 |
| F3.9 | Furniture from the photos: the agent identifies the piece, picks a model and sizes it from the room | recipe + F3.8 | 📋 |
| F3.10 | First-person walk | — | 📋 |

## F4 Scenarios

| # | Feature | Where | State |
|---|---|---|---|
| F4.1 | Several scenarios per house ("as it is", "without the kitchen wall") | `scenarios`, `copy`, selector on both pages | ✅ |
| F4.2 | History of each scenario and restore | `history`, `restore` | ✅ |
| F4.3 | Compare two scenarios: what changed, area before and after, side-by-side image | — | 📋 |
| F4.4 | Renovation cost estimate (m² of wall removed, new floor) | — | 📋 |

## F5 Photos

| # | Feature | Where | State |
|---|---|---|---|
| F5.1 | Catalog with source, description and tags | `photos`, `describe` | ✅ |
| F5.2 | Photo linked to a room, door or window | `link`, `unlink`, `move-photo` | ✅ |
| F5.3 | Import images (JPEG up to 1920 px, with thumbnail) | `import` | ✅ |
| F5.4 | Frames from video, on scene changes or every N seconds | `frames` | ✅ |
| F5.5 | Contact sheet: many photos in one image, with id and room | `sheet` | ✅ |
| F5.6 | The room's photos in the editor | plan.html | ✅ |
| F5.7 | Drop near-duplicate frames by similarity | — | 📋 |

## F6 Visual checks

| # | Feature | Where | State |
|---|---|---|---|
| F6.1 | JPEG render of the 3D view or the plan, without opening a browser | `render` | ✅ |
| F6.2 | 3D from inside and from above next to the room's photos | `compare` | ✅ |
| F6.3 | Render at phone size | `render --phone` | ✅ |

## F7 Use

| # | Feature | Where | State |
|---|---|---|---|
| F7.1 | Local server with several houses, live updates across tabs | `serve` | ✅ |
| F7.2 | Read-only mode | header `x-floorplan-readonly` | ✅ |
| F7.3 | Works behind a reverse proxy under any path prefix | relative URLs under `/h/<house>/` | ✅ |
| F7.4 | New house from the template | `new-house` | ✅ |
| F7.5 | Pages also run as a claude.ai artifact or on their own in the browser | `app/data.js` | 🔶 the pages need `core.js` copied next to them (the server serves it from `src/`), and a fresh browser starts with no items: there is no export command yet |
| F7.6 | Pages in English and Brazilian Portuguese | `app/strings.js`, `locale` | ✅ |

## F8 For AI agents

| # | Feature | Where | State |
|---|---|---|---|
| F8.1 | Instructions and code map | `AGENTS.md` | ✅ |
| F8.2 | Recipes for recurring flows | `RECIPES.md` | ✅ |
| F8.3 | New command: one file in `src/commands/`, found by the CLI | `AGENTS.md` | ✅ |
| F8.4 | JSON output for any command | `--json` | ✅ |
| F8.5 | Tests that never touch a real house | `npm test` | ✅ |
