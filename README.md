# SimTrain

Isometric railway and city-growth sim. TypeScript + PixiJS, runs in the browser. Inspired by Artdink's *A-Train* series; not affiliated with it.

```bash
pnpm install
pnpm dev        # http://localhost:5173  (?seed=N picks a different map)
pnpm test
pnpm typecheck
```

## Controls

| Input | Action |
|---|---|
| `Q` Select | Click a train or station to open its panel |
| `T` Track | Drag to lay track (goes along x first, then y). Woods are cleared; water is refused |
| `S` Station | Click to build a 3-tile platform; `R` turns it |
| `B` Bulldoze | Click or drag. Removes a station first (its track stays), then track |
| `N` Train | Click a station to place a train (1–3 cars) |
| Right/middle drag, arrow keys | Pan |
| Wheel, `+`/`-` | Zoom |
| `Space` | Pause; speed buttons run at 1×–8× (1× = 2 game minutes per second) |

## How trains behave

- A timetable is a looping list of stops. At each stop the train waits at least its *dwell*, then leaves at the next listed departure time (`HH:MM`, comma separated), or immediately if none are listed.
- Trains stop with the head at the far end of the platform. They reverse only when standing still: at a platform end or a buffer stop. The router plans those reversals itself.
- A train cannot enter a tile another train is on. Two trains meeting head-on on single track wait forever, as in A-Train. The panel reports it as a deadlock. Fix it with a passing loop or by changing a timetable.

## Layout

```
src/sim/     pure simulation, no rendering: world, track, routing, trains, time
src/render/  PixiJS isometric renderer
src/ui/      input controller and HTML HUD
test/        vitest, simulation only
```

## Roadmap

1. Map, track, stations, trains on timetables ← done
2. Materials: factories produce, freight trains carry, stations stockpile
3. City growth that uses up stockpiles; passengers from population
4. Money: fares, running costs, loans, yearly close, bankruptcy
5. Subsidiaries, day/night timetables, save/load
