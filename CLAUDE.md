# SimTrain: working notes for coding agents

Read `README.md` for the game rules, controls and code layout. This file covers how changes get released.

## Releasing: every commit, push and deploy

Players read **https://simtrain.pages.dev/notes**, built from `notes/index.html`. Whenever a change is committed, pushed or deployed, check whether a player would notice it. If so, the release notes must say so in the same commit:

1. Add an `<article>` at the **top** of `notes/index.html`, above the previous newest entry, in the existing format:
   - a short plain-language title (what the player gets, not what the code does);
   - `<time datetime="YYYY-MM-DD">` with the release date;
   - bullets on what changed in the game, written for someone playing it: no file names, functions, or internal terms;
   - the saves tag: `<span class="saves kept">Your saved game carries over</span>`, or, if `SAVE_VERSION` in `src/sim/save.ts` went up, `<span class="saves reset">Saved games from before this update can't be continued; you'll start a new map</span>`.
2. Several changes shipped in one deploy share one entry. A fix for something already in the notes gets its own short entry saying what now works.
3. Update the "Next up" footer if the roadmap in `README.md` moved on.
4. Purely internal changes (refactors, tests, tooling) need no entry.

Then, in order:

```bash
pnpm typecheck && pnpm test   # the deploy re-runs them, but catch failures before committing
git add -A && git commit -m "…" && git push
```

**A push to `master` is a deploy.** The `Deploy` GitHub Actions workflow (`.github/workflows/deploy.yml`) typechecks, tests, builds and uploads `dist/` to Cloudflare Pages as production. So only push to `master` what is ready for players, notes entry included; work in progress goes on another branch. Watch the workflow run to the end; if it fails, the site still serves the previous build, so fix and push again. (`pnpm deploy:pages` still deploys by hand from a machine logged in to wrangler.)

After the workflow finishes, confirm https://simtrain.pages.dev and https://simtrain.pages.dev/notes serve the new build (the script bundle name matches `dist/assets/main-*.js`, and the newest notes entry is there). The production alias can lag the deployment by up to half a minute.

## Saves

`src/sim/save.ts` refuses any save whose `version` differs from `SAVE_VERSION`. Bump the version whenever the saved shape changes, say so in the release notes entry, and mention it to the user before deploying, since live players lose their game.
