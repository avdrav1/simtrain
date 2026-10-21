# Carnegie: working notes for coding agents

Read `README.md` for the game rules, controls and code layout. This file covers how changes get released. `planning/` holds the playtest backlog: what to work on next.

## Releasing: every commit, push and deploy

Players read **https://carnegiegame.com/notes/**, built from `notes/index.html`. Whenever a change is committed, pushed or deployed, check whether a player would notice it. If so, the release notes must say so in the same commit:

1. Entries are grouped by day. The newest day is a `<section class="day latest">` headed `<h2><time datetime="YYYY-MM-DD">4 October 2026</time></h2>`, shown open; every earlier day is a folded `<details class="day">` whose `<summary>` holds the `<time>`, a one-line `<span class="day-sum">` saying what that day brought (in player terms, not a list of every title), a `<span class="day-count">N updates</span>`, and, if any update that day reset saves, `<span class="saves reset">Saved games reset</span>`.
   - **Same day as the newest group:** add an `<article>` at the top of that section.
   - **A new day:** turn the current `latest` section into a folded `<details class="day">` (write its summary line and count), then start a new `latest` section above it.
2. Each `<article>` is **one deploy**, in the existing format:
   - an `<h3>` title in plain language (what the player gets, not what the code does);
   - bullets on what changed in the game, written for someone playing it: no file names, functions, or internal terms;
   - the saves tag: `<span class="saves kept">Your saved game carries over</span>`, or, if `SAVE_VERSION` in `src/sim/save.ts` went up, `<span class="saves reset">Saved games from before this update can't be continued; you'll start a new map</span>`.
   Several changes shipped in one deploy (including several branches merged at once) share one article. A fix for something already in the notes gets its own short article saying what now works.
3. Update the "Next up" footer if the roadmap in `README.md` moved on.
4. Purely internal changes (refactors, tests, tooling) need no entry.

**A push to `master` is a deploy.** The `Deploy` GitHub Actions workflow (`.github/workflows/deploy.yml`) typechecks, tests, builds and uploads `dist/` to Cloudflare Pages as production. (`pnpm deploy:pages` still deploys by hand from a machine logged in to wrangler.) So:

### While working

Commit to a feature branch, never to `master`, and push the branch so nothing is lost: `git checkout -b <short-name>`, then `git add -A && git commit -m "…" && git push -u origin <short-name>`. Run `pnpm typecheck && pnpm test` before each commit. Show the user what changed (screenshots for anything visible) and ask before shipping. Mention a `SAVE_VERSION` bump or any change to how the game plays, since players get it the moment it ships.

### "Ship it"

When the user says to ship (ship it, push it, deploy it), do all of this without asking again:

1. **Commit** anything outstanding on the branch, notes entry included (see above), and push the branch.
2. **Merge** into `master`: `git checkout master && git pull origin master && git merge --ff-only <branch>`. If it can't fast-forward, merge `master` into the branch first, resolve, re-run the checks, and push the branch.
3. **Check:** `pnpm typecheck && pnpm test`.
4. **Push and deploy:** `git push origin master`. This starts the `Deploy` workflow.
5. **Watch the deploy** to the end (GitHub Actions run for the pushed commit). If it fails, the site still serves the previous build: read the job log, fix on the branch, and ship again.
6. **Verify** https://carnegiegame.com and https://carnegiegame.com/notes/ serve the new build: the script bundle name matches `dist/assets/main-*.js` from the deploy's build log, and the newest notes entry is there. The production alias can lag the deployment by up to half a minute. If the site can't be fetched from where you are, say so and ask the user to check.
7. **Clean up** branches merged into `master`. The `Deploy` workflow's `cleanup` job deletes them on GitHub after every successful deploy (a cloud session's git proxy refuses branch deletes, so don't rely on doing it from there); check its run removed them. Locally: `git fetch --prune origin && git branch -d <branch>` for each branch in `git branch --merged master` other than `master`. Never delete a branch that isn't fully merged; list those for the user instead.
8. **Report** in a few lines: what shipped, the deploy run, whether the live site was confirmed, and which branches were deleted.

## Saves

`src/sim/save.ts` refuses any save whose `version` differs from `SAVE_VERSION`. Bump the version whenever the saved shape changes, say so in the release notes entry, and mention it to the user before deploying, since live players lose their game.

## Backlog

`planning/backlog.md` is the playtest backlog (items `C-NN`, tiered Now / Next / Later / Parked) and `planning/decisions.md` the triage rules, vision filter and dated decisions. Both are verbatim copies of the files the user keeps in `~/Projects/carnegie-feedback/`: when those change, copy them over whole and never edit the copies. Progress lives in `planning/status.md`: one row per item with its branch and state (in progress, on next, shipped with the date); update it whenever an item's branch is created, merged into `next`, or shipped.

The backlog's *Now* tier is the next build. Work each item on its own branch named for it, merge finished ones into `next` for testing, and ship from there. Before changing anything, check the vision filter in `decisions.md` and the backlog's "What testers liked" list. Borderline calls go to the user; don't re-tier items or decide what decisions.md leaves open.
