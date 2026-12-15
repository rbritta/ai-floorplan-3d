# Security

## The model

`ai-floorplan-3d serve` is a local tool. It listens on `127.0.0.1` and has no accounts or passwords: anyone who can reach the port can read and change every house in the config.

It answers only requests whose `Host` is `localhost`, `127.0.0.1`, `::1` or a name in `allowedHosts` in the config; any other gets a 421. That stops a web page from reaching the server through DNS rebinding.

To open it to other people, put it behind a reverse proxy that does the sign-in, and:

- **set `x-floorplan-readonly: 1` yourself** for users who may only look, and remove any `x-floorplan-readonly` header the browser sent. The server trusts this header, so a proxy that passes it through lets a user decide their own permissions;
- forward the original `Host` header and put that name in `allowedHosts`. Writes (`PUT`, `POST`, `DELETE`) are refused when their `Origin` does not match it;
- mount it under any path you like: everything of a house lives under `/h/<house>/` with relative URLs.

The server only serves the app's own files and, from each house folder, images and models in `photos/`, `base/` and `models/`. Paths with `..`, backslashes or control characters, and paths that resolve outside the house folder, are refused.

## Reporting a problem

Please use GitHub's private vulnerability reporting (the **Security** tab, then **Report a vulnerability**) rather than a public issue. Expect an answer within a week.
