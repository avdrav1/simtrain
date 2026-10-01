# SimTrain

Isometric railway and city-growth sim. TypeScript + PixiJS, runs in the browser. Inspired by Artdink's *A-Train* series; not affiliated with it.

```bash
pnpm install
pnpm dev        # http://localhost:5173  (?seed=N starts a new game on map N)
pnpm test
pnpm typecheck
```

Live at **https://simtrain.pages.dev** (Cloudflare Pages, direct upload). To release:

```bash
pnpm exec wrangler login --scopes account:read user:read pages:write --use-keyring   # once per machine
pnpm deploy:pages   # tests, builds, uploads dist/ as the production deployment
```

Pushing to GitHub does not deploy; run `pnpm deploy:pages` after merging.

## The goal: connect the towns

Every new game places five towns on the map. Link them all by rail before the end of Day 5.

- A town counts as **connected** once one of your trains runs between it and another town: it arrives at that town's station having last called at a different town.
- A station **serves** a town when any platform tile is within 4 tiles of the town centre. The Station tool outlines that area, and the station takes the town's name.
- Houses block track and stations.
- **Money:** there is no income yet, so the starting funds are all you get. Track costs $5,000 per new tile-to-tile connection, plus $2,000 for each wooded tile cleared. A station is $50,000. A train is $60,000 + $40,000 per car. Selling a train refunds half its price; demolition is free and refunds nothing. Anything you can't afford is refused.
- **Losing:** the only way to lose is the deadline. Running out of money means you can't finish, so the game ends at the deadline.
- **Every map can be won.** The generator builds a simple reference network (one station per town, one line, one train) on a scratch copy, checks that it wins in time, and sets the funds to 1.5× its cost.
- After you win or lose you can keep playing the same map without a goal.

## Saving

The game saves to the browser every 30 seconds, when the tab is hidden or closed, and when you press **Save**. Reloading the page resumes it.

- **Export** downloads the game as a JSON file and **Import** loads one back.
- Files are validated before anything is replaced. A damaged file, or one from an incompatible version, is refused with a reason.
- If the browser save can't be read, it is kept under `simtrain.save.unreadable` and a new game starts.
- **New game** starts on a fresh random map.

## Controls

| Input | Action |
|---|---|
| `Q` Select | Click a train or station to open its panel |
| `T` Track | Drag to lay track (goes along x first, then y). The cost shows while dragging |
| `S` Station | Click to build a 3-tile platform; `R` turns it |
| `B` Bulldoze | Click or drag. Removes a station first (its track stays), then track |
| `N` Train | Click a station to place a train (1–3 cars) |
| Right/middle drag, arrow keys | Pan |
| Wheel, `+`/`-` | Zoom |
| `Space` | Pause; speed buttons run at 1×–8× (1× = 2 game minutes per second, so a game day is 12 real minutes) |

You can build while the game is paused.

## How trains behave

- A timetable is a looping list of stops. At each stop the train waits at least its *dwell*, then leaves at the next listed departure time (`HH:MM`, comma separated), or immediately if none are listed.
- Trains stop with the head at the far end of the platform. They reverse only when standing still: at a platform end or a buffer stop. The router plans those reversals itself.
- A train cannot enter a tile another train is on. Two trains meeting head-on on single track wait forever, as in A-Train. The panel reports it as a deadlock. Fix it with a passing loop or by changing a timetable.

## Layout

```
src/sim/     pure simulation, no rendering: world, track, routing, trains, time, scenario, save format
src/render/  PixiJS isometric renderer
src/ui/      input controller, HTML HUD, browser save storage
test/        vitest, simulation only
```

## Roadmap

1. Map, track, stations, trains on timetables ← done
2. Goal: connect the towns on a budget ← done
3. Save/load ← done
4. Materials: factories produce, freight trains carry, stations stockpile
5. City growth that uses up stockpiles; passengers from population
6. Income: fares, running costs, loans, yearly close, bankruptcy
7. Subsidiaries, day/night timetables
