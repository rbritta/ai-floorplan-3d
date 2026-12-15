# Changelog

## 0.1.0 (unreleased)

First version.

- House format: `house.json` (lot, materials, fences, surroundings, aerial photo, defaults) and scenarios of items (rooms, doors, windows, objects) on one or more levels, every field in [FORMAT.md](FORMAT.md).
- Walls worked out from the rooms on a grid of 2.5 cm cells, with a wall thickness you set; areas of rooms, usable floor and built area.
- Plan editor and 3D view in the browser, in English and Brazilian Portuguese, read-only mode for a reverse proxy, a walls layer on the plan and a level selector on both pages.
- CLI for AI agents: read, change, align walls (doors and windows come along), validate, scenarios with history and restore, house settings, photo catalog, video frames, contact sheets and rendered images for checking. Typed options with "did you mean", exit codes and JSON errors.
- Exports: SVG and DXF of the plan, glTF of the 3D model, and a static copy of the pages.
- Local server with several houses, live updates across tabs and the CLI, a lock on every write, a three-way merge of browser saves, and a host allowlist.
- An invented example house and tests that only touch temporary copies of it.
- `validate` also checks the house settings, that every room has a way in from outside, doors on their wall line and no wider than it, openings drawn over each other, window tops above the ceiling and outer walls past the lot line.
- `align` works in one pass: edges already on a line move with it, a door moves once, a chain of steps is left alone, `--keep` says which room's edge wins.
- Versions carry a note (`--note`) and can be named by number (`restore v12`); `--if-version`; `scenario-rename` and `scenario-remove`; `summary --json`; `render --inside --from` and `compare` from two corners.
- `import` skips an image already in the catalog and reports a file it cannot read instead of stopping.
- Which house a command uses is never a guess: `--house`, the config's `default` (set by `new-house`), or the only house.
