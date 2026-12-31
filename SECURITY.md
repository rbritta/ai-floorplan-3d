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

## Videos

*Record* on the 3D page sends a take (the camera path and the actions, JSON of at most 8 MB) with `POST api/videos`, and the server then makes the video itself: it runs a headless Chrome on its own 3D page and pipes the frames into ffmpeg, one video at a time, for at most 15 minutes of take. Whoever may write to a house may therefore make the machine work; a read-only user cannot (`POST` and `DELETE` are refused, like every other write, and a `DELETE` also checks its `Origin`). A take is checked field by field and kept with the fields the replay reads and no other, and the replay page only moves the camera and switches what the take names: it runs nothing from it. The videos are served from `videos/` in the house folder by their id only, and the list a page gets holds no path of the machine, not even inside the error of a video that failed.

## What files carry besides their content

- **The aerial photo.** A photo from a drone or a phone says where it was taken (EXIF GPS), when and with what. `base` keeps the image without its metadata, and `export --static` takes it off again on the way out (also from an image put in `base/` by hand); an image whose metadata cannot be taken off is left out of the static copy.
- **Photos.** `import` and `frames` make new JPEGs with ffmpeg, which carry no metadata of the original. A photo put in `photos/` by hand keeps what it had; `export --static` takes the metadata off every photo and thumbnail on the way out, and leaves out one it cannot clean (not a JPEG, PNG or WebP), saying which.
- **The static copy and the files of the house.** A house folder may come from someone else. In the copy, a model is only a `.glb` in `models/`, whatever the catalog names, and no file of the house (a photo, a model, a finish, the aerial photo) lands on a file of the copy itself (a page, a script, a catalog), also under a name the disk takes for it (another case, `plan.html::$DATA` on Windows). The copy is made in a folder of its own and put in place when it is whole; into a folder that holds an earlier copy it replaces that copy's listed files and stops, touching nothing, at a file it did not put there.
- **The place on the Earth.** `geo` and the notes stay out of the static copy unless `--with-notes` asks for them.
- **3D models.** `model-add` reads the file or fetches the address you give it, from this machine. The other files of a `.gltf` are read only from its own folder (or below), or from its own site without redirects: a model brought from elsewhere cannot pull another file of the machine into the house, nor make the machine fetch an address only it can reach (a service on localhost, a router) and pack the answer into the model. A `.glb` that names a picture by address gets it packed in under the same rule, so no model in a house makes a visitor's browser ask another site for it. An address that sends nothing for 30 seconds is given up, and one that sends more than 60 MB is cut there. `model-remove` deletes only a `.glb` inside `models/`.
- **The pages of a static copy** carry the policy the server sends in a header (`Content-Security-Policy`): they load and run only files of their own site.

## Reporting a problem

Please use GitHub's private vulnerability reporting (the **Security** tab, then **Report a vulnerability**) rather than a public issue. Expect an answer within a week.
