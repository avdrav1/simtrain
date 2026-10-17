# Playtest bots

Headless bots that play Carnegie the way different kinds of players would, over many seeds, and write a report of what happened. They answer the questions a tester can't answer alone: does this happen on most maps or one, and did a change make the game easier or harder?

```bash
pnpm playtest                                    # all bots, seeds 1–20, normal scenario + heat-0 run + the six campaign maps
PLAYTEST_SEEDS=1-50 PLAYTEST_BOTS=greedy,builder pnpm playtest
PLAYTEST_MODES=scenario/large,run/2 pnpm playtest
```

The report lands in `playtest/reports/latest.md` (the raw games in `latest.json`, not committed). `PLAYTEST_OUT=playtest/reports/2026-10-17` writes elsewhere. 20 seeds take a few minutes.

`pnpm test` doesn't run them: games are long, and the numbers are for reading, not pass/fail.

## What they do

Bots use only what a player can: place stations, drag track with the Track tool's own route planner (`World.planTrack`, and two drags when one won't reach), buy trains, set timetables, take loans, and press the in-game helpers (Build my first line, the checklist's cheapest-link pointer). Each acts once a game hour. Cards in a run are picked at random from the offer, seeded by the map.

| Bot | Plays like |
|---|---|
| `idle` | Builds nothing. Every game should end cleanly at the deadline. |
| `first-line` | Presses Build my first line and stops: the stuck beginner. |
| `reference` | The generator's own plan. Every map promises a win this way; a loss is a red flag. |
| `greedy` | Follows the checklist pointer town by town, one train stretched over the whole line. |
| `builder` | Greedy, then grows: freight lines from factories, a separate shuttle for any town rated below Fair, loans up to $1M. |
| `builder-copy` | Like builder, but adds passenger trains with Copy train on the one line. |
| `builder-opposite` | Like builder-copy, but every other copy runs the other way. |

## What the report shows

- **Red flags:** crashes, the reference plan losing (the generator's promise broken), an idle bot winning.
- **Outcomes** by mode and bot: goal won, win day, bankruptcies, runs won and years lasted, cash, stuck trains.
- **How runs end** and which yearly targets were missed.
- **Cards:** how long runs lasted holding each card.
- **Where the money went** and whether each kind of train earns more than it costs to run.
- **Bad news** the game showed, **stuck trains** (blocked or no route for 6+ game hours), and the bots' own notes on what got in their way.

The bots are not good players. When a bot fails, ask whether a person would fail the same way, then check with a tester before changing the game.

## Adding a bot

Add an entry to `BOTS` in `bots.ts`: a name, a one-line description, and an `act(world, memory)` called at the start and every game hour. Keep to player actions; reaching into the world's internals tests the code, not the game.
