# Contributing

Thanks for looking. Issues and pull requests are welcome.

## Setup

Node 22 or newer. There is nothing to install for the core and the tests:

```
npm test                 # every test, on a temporary copy of tests/fixtures/small-house
npm run check:public     # the publication guard
```

`render`, `sheet` and `compare` also need `playwright-core` and Chrome; `import` and `frames` need `ffmpeg`. Their tests skip when those are missing.

## Rules

- Read [AGENTS.md](AGENTS.md) first: the code map, the rules and how to add a command. They apply to people too.
- A new feature gets a number in [FEATURES.md](FEATURES.md). Numbers never change.
- A new field is documented in [FORMAT.md](FORMAT.md) in the same pull request.
- Geometry goes in the core (`src/core.js` gathers it; the code is in the file of its subject, listed in AGENTS.md) as a pure function with a test. Commands only call it.
- Tests never touch a real house: use the temporary copy the test files already make.
- Everything committed is in English, except the `pt-BR` strings in `app/strings.js`, and holds no personal data: no real addresses, names, photos or drive paths. `npm run check:public` checks it, and so does CI. Put the names of your own houses in `.local/private-words.txt` (ignored by git) and the guard will fail if one slips in.
- No runtime dependencies. Three.js is vendored in `app/vendor/` with its license.

## The publication guard

`npm run check:public` (and CI) fails on Portuguese text, drive paths, email addresses and the words in your own private list (`.local/private-words.txt`, ignored by git), such as the names of your houses. It cannot catch everything: look at what you commit. A house folder lives outside the repository; `houses/` and `config.local.json` are ignored for that reason.

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).
