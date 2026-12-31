## What changed

<!-- One or two sentences. Link the issue it closes, if any. -->

## Why

<!-- The problem it solves, or what it makes possible. -->

## How it was tested

<!-- The tests added or changed, and what you checked by hand (OS, Node version, browser, a `render` you looked at). -->

## Checklist

- [ ] Tests cover the change; a bug fix comes with a test that fails without it
- [ ] `npm test`, `npm run lint` and `npm run format:check` pass
- [ ] `CHANGELOG.md` has a line under `Unreleased`
- [ ] A new feature has its number in `FEATURES.md`, a new field is in `FORMAT.md`, and `AGENTS.md` or `RECIPES.md` describe a new command or rule
- [ ] Every new visible word is in `app/strings.js`, in English and in `pt-BR`
- [ ] No new runtime dependency, and only made-up houses in examples and tests
- [ ] `npm run check:public` passes (English only, no personal data)
