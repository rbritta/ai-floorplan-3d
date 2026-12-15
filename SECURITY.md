# Security

## The model

`ai-floorplan-3d serve` is a local tool. It listens on `127.0.0.1` and has no accounts or passwords: anyone who can reach the port can read and change every house in the config.

It answers only requests whose `Host` is `localhost`, `127.0.0.1`, `::1` or a name in `allowedHosts` in the config; any other gets a 421. That stops a web page from reaching the server through DNS rebinding.

To open it to other people, put it behind a reverse proxy that does the sign-in, and:

- **set `x-floorplan-readonly: 1` yourself** for users who may only look, and remove any `x-floorplan-readonly` header the browser sent. The server trusts this header, so a proxy that passes it through lets a user decide their own permissions. Any value but `0` makes the house read-only (`true`, or `0, 1` from a header sent twice), so a mistake closes writing rather than opening it;
- forward the original `Host` header and put that name in `allowedHosts`. Writes (`PUT`, `POST`, `DELETE`) are refused when their `Origin` does not match it;
- mount it under any path you like: everything of a house lives under `/h/<house>/` with relative URLs.

The server only serves the app's own files and, from each house folder, images and models in `photos/`, `base/` and `models/`. Paths with `..`, backslashes or control characters, paths that resolve outside the house folder, and links (symlinks, junctions) that lead out of it are refused. `export --static` likewise reads only inside the house folder and writes only inside the folder it makes: a `baseImage.file` or a photo `file` that points elsewhere is left out. The static copy also leaves out notes, photo sources and photos not shown on any item, unless `--with-notes` and `--all-photos` ask for them: it is meant to be shared.

A page changes or removes an item only by saying which version of it it saw (`base`): a `PUT`, a `DELETE` or a change in a `POST` of several without that is refused, so a stale page cannot overwrite or remove what someone else just added or changed.

## Reporting a problem

Please use GitHub's private vulnerability reporting (the **Security** tab, then **Report a vulnerability**) rather than a public issue. Expect an answer within a week.
