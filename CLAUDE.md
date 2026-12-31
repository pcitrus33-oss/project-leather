# CLAUDE.md

"Photography by William": the **view-only static site** on the `gh-pages` branch, published by GitHub Pages from `docs/`.
The editable app is on `main`, in another folder (this one is a git worktree of it). See README.md for the update steps.

## Rules

- Site code lives on this branch only. Never change `main` from here, and never merge this branch into it.
- `main`'s `data/` holds the user's real photos and database. `scripts/export.mjs` opens it read-only; keep it that way.
- Never publish originals, the database or photo EXIF. Pushing makes everything in `docs/` public, so push only when the user says so.
- No GitHub releases or release tags.

## How it works

- `npm run update` = `scripts/export.mjs` (library → `client/public/site.json` and `photos/`, both git-ignored) + the Vite build into
  `docs/` (committed) + `scripts/finish.mjs` (`404.html` copy, so deep links work).
- `client/src/lib/api.ts` loads `site.json` once; there is no server. Pages derive what they need from it.
- The site is served from `/<repository name>/`. `vite.config.ts` reads the name from the git remote. Every address must go through
  `import.meta.env.BASE_URL`; the router has it as its `basename`.
- Type-check with `npx tsc -p client`. There are no automated tests.
- The globe code (`components/Globe.tsx`, `lib/`) is the same as `main`'s, minus unlocking; `main`'s CLAUDE.md explains it in depth,
  as well as how the generated data and pictures were made (`main`'s `scripts/`).
- Flags must stay small pictures (`client/public/flags`): SVG flags crashed the user's graphics.
