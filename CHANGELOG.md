# Changelog

## [Unreleased]

- Objects drawn as furniture (`kind`, `facing`, `z`, `accent`): seating, beds, tables, cabinets, kitchen, bathroom, TV, curtains, plants and trees, cars, steps, and devices (cameras, lights, sensors, sockets, switches, panels, access points, air conditioners), in 3D and on the plan.
- `furniture` lists the kinds and the presets; `place` puts a piece against a wall of a room at its usual size and says what it overlaps.
- Layers (`layer`, house `layers`), shown or hidden on both pages and in `render --hide/--only`; `items --layer`.
- Cameras and floodlights turn to a `target` and show what they cover; a night mode turns the lights on (`render --night`).
- Groups of objects (`group`): they move and turn as one, on the plan and with `move` and `turn`.
- glTF models (`model`): `model-add` brings a .glb or .gltf in, normalised and with its licence; `models` and `model-remove`; `place` puts one at its real size; the 3D view, the glTF export and the static site carry them. The example house has a CC0 car.
- Overlay scenarios (`copy --overlay`): a renovation kept as changes on top of the house as it is, which follows the fixes to it; a button on both pages turns it on and off, and the plan marks what it adds, changes and takes away.
- `cooktop`, a kind for islands.
- The example house is furnished with drawn kinds.
- Open pages reload themselves when the server serves newer page code.

## [0.1.0] - 2026-12-15

First version: the house format, walls worked out from the rooms, the plan editor and the 3D view in the browser, the CLI for AI agents (summary, validate, align, scenarios with versions, history and restore, the photo catalog, renders for checking), exports (SVG, DXF, glTF, a static site) and a local server with live updates. [FEATURES.md](FEATURES.md) lists everything, with the command for each.
