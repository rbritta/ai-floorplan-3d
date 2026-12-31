# Design

Why ai-floorplan-3d is built the way it is. For what it does, see [README.md](README.md); for the fields, [FORMAT.md](FORMAT.md).

## Rooms are the data, walls are worked out

A person describing a house says "the kitchen is 4 by 5 and the bathroom is next to it", not "there is a 15 cm wall from (5, 8) to (7.5, 8)". So the file holds rooms as rectangles, and the walls come from where the rooms are. Moving a room moves its walls; there is no wall to forget.

`core.build` turns the rooms of one level into walls on a grid of 2.5 cm cells:

1. Each room fills its cells. Where two rooms overlap, the smaller one wins: that is how an L-shaped room is drawn, with a smaller room cutting a larger one.
2. Two rooms that touch get one wall centred on the line between them, half its thickness into each, unless they are open to each other (`openTo`). A side that touches another room anywhere keeps its wall on that line for its whole length, also past the end of the other room, so the wall comes out straight, as it is built, instead of stepping out by half a wall where the neighbour stops. A room's inside measure is therefore its rectangle less half a wall on each such side; `summary` shows it and `edge --inside` takes it.
3. Empty cells within a wall's thickness of a room become wall. If they lie between two rooms closer than two thicknesses, they are an inner wall (or floor, for rooms open to each other); otherwise an outer wall, which rises a parapet above the ceiling.
4. Each door and window carves the run of wall cells nearest to its line.
5. Floor and wall cells are merged into as few rectangles as possible, which the 3D view and the plan draw and the areas count.

A grid is simple to reason about and never leaves a gap or a double wall where two rooms are drawn a little apart, which is exactly what happens when someone traces a house over an aerial photo. The cell is about 2.5 cm and always divides half a wall exactly (2.5 cm for a 15 cm wall, 3 cm for 12 cm), so a shared wall comes out as thick as asked. The cost is a cap on the size: past three million cells the cell grows, still dividing half a wall while it can, and `validate` says so, because the areas get less exact. A house is a few hundred thousand cells and builds in about 40 ms.

The measures a person reads come from the rectangles themselves and are exact: `summary` and the labels of the SVG and the DXF give the inside of a room, wall face to wall face (`max.` where it has no single inside measure), and the plan editor labels a room with its rectangle, which is what one drags there (the middle of a wall it shares with another room, so up to a wall's thickness more than the inside). The wall faces that are drawn (the 3D, the lines of the SVG and the DXF) lie on the grid: for a room whose sides are not multiples of the cell, a face can be up to one cell (2.5 cm) from the measure written beside it. Measure from the labels, not by snapping to the drawn faces.

What the grid does poorly: a room turned by an angle other than 0° or 90° gets walls made of 2.5 cm steps. Good enough to look at, not to measure from; `validate` and `align` leave such rooms alone.

## Drawn walls, for what a rectangle cannot say

Some houses have a slanted wall, a curved front, walls of two thicknesses, or were drawn wall by wall in another program. For those a wall can be an item: a centre line from one point to another, with a thickness. `src/walls.js` turns them into exact geometry, not into cells: at each corner the faces of the walls that meet are cut where they cross, so a joint has no gap and no overlap at any angle; each wall is split at the sides of its doors and windows, and what is left above and below each opening is kept, whatever the shape of the hole. The 3D view draws those faces, the plan and the exports the outlines.

The areas, the rooms on each side of a door and the way in from outside still come from the grid, with the drawn walls and the outlines painted on it: one set of checks for both kinds of wall. A room whose outline is drawn gives its area from the outline itself.

The two kinds do not turn into each other by themselves. A room with drawn walls does not move them, which is the price of being exact, and why they are not the default. Where a drawn wall stands in a room whose own walls are worked out (the thicker wall of the room beside it), that room has no inside measure: `summary` gives none, the exported plan marks its size as the box it fits in (`max.`), and `edge --inside` refuses, since the tape would read less than the worked-out walls say.

## Importing instead of linking

`import-sh3d` makes a house of ours from the file and forgets it. Keeping the two in step would mean writing the other program's format, and a house changed on both sides would have no right answer. What the format does not say (that a piece is a bed, that a room is a bathroom) is worked out from names, in several languages, and every guess that matters is printed, so it can be put right with one `set`.

Models come in as `.glb` at import, whatever they were, so the pages need one loader. The readers for the older formats are small and our own: no runtime dependency, and a file that is broken or too big is refused with a reason instead of taking the process down.

## A CLI for agents, not a server

An agent works best with short commands that print short answers. `summary --plan` gives the rooms, doors and windows of the example house in 62 lines, and `summary --room kitchen` the kitchen with its furniture in 19; `set kitchen floor=wood` is a few tokens. The same functions run the server for the browser, so the pages and the CLI never disagree. A protocol server for agents could wrap the CLI later; the CLI is what every agent can already run.

Every write goes through one function, `change()`: it takes a lock on the file, checks the version, writes atomically and keeps the previous version in the history. A lock file says who holds it (process, host, a random token): a lock whose process is gone on this machine is taken over at once, and any lock after two minutes (a write takes milliseconds, Windows gives a dead process's number to new ones, and a process on another machine cannot be asked); a process removes only a lock with its own token. A writer that waits 20 seconds without getting the lock stops with "busy" (exit code 5, HTTP 423). The CLI waits for a lock blocking, which is fine for one command; the server waits with timers (`changeAsync`), so one write stuck behind a lock does not stop the other requests, and a write whose page went away while it waited is dropped. A file that Windows holds for a moment (an antivirus, a backup) is retried for about a second at most, blocking, so it stays short. That is why two agents, a CLI and a browser can work on the same house at the same time. A browser save sends the item as it was when the page read it, so the server merges field by field and reports a conflict only when the same field changed on both sides. The page sends what one gesture changed in one request (`POST api/scenarios/<id>/items`: a room and the doors that moved with it), written all or nothing, so a failed save never leaves a door behind its wall. Undo follows the same rule: it puts back only the fields its step changed, so it never takes away what someone else wrote to that item in the meantime.

## No bundler, no runtime dependencies

The pages are plain ES modules served as they are, and the core (`core.js` and the files it gathers) is the same code in Node and in the browser. Three.js r147 is the last release with the classic `examples/js` scripts, so it loads with a `<script>` tag and needs no build step; it is vendored in `app/vendor`. Anyone can open a file, change it and reload.

Rendering images uses `playwright-core` with the installed Chrome, and photos use `ffmpeg`. Both are optional and found at run time, so `npm install` brings nothing and the core works anywhere Node 22 runs.

## Where it runs

- **Local server** (`serve`): several houses, live updates over server-sent events, behind a reverse proxy if wanted. Process managers such as pm2 run `bin/cli.js serve` directly.
- **Static copy** (`export --static`): the same pages read a `static.json`; read-only, with an editable copy in the visitor's browser.
- **Artifact or a single page**: `app/data.js` falls back to the artifact's storage or the browser's `localStorage` when there is no server.

The data layer (`app/data.js`) is the only part that knows which one it is in.
