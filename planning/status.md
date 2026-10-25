# Backlog status

Where each backlog item's work stands. `backlog.md` and `decisions.md` here are verbatim copies of the playtest files kept in `~/Projects/carnegie-feedback/`; replace them whole when those change, and keep progress in this file only.

States: **in progress** (branch being worked) · **on next** (merged into `next`, playable at next.carnegiegame.com) · **shipped YYYY-MM-DD** (on carnegiegame.com).

| ID | Branch | State | Notes |
|---|---|---|---|
| C-01a | `steel-mission` | shipped 2026-10-23 | Standalone Steel mission (`?mission=steel`, start menu): seed 17, Small map, Jan 1884, 300 t of steel by end of May on $400,000, no borrowing. Campaign maps unchanged until it tests well. Includes C-10 and C-12 for this mission. Open: locks after the goal ends, passenger tools, saved best stars, passenger year targets after the mission. |
| C-01b | `campaign-spike` | survey only | `design/campaign.md` on that branch: code-grounded survey of today's campaign and tester quotes. Its 8-map proposal predates the 2026-10-20 scope decision (re-theme existing maps); not merged. |
| C-01b/C-01c | `campaign` | shipped 2026-10-24 | Six maps, one lesson each, building to the steel mission: First line (passengers), Full trains (riders goal: many stops, cars), Across the water (bridges, borrowing), Building materials (freight to towns), Sharing the line (passing loops; signals don't help, so Signal stays locked), Coal and ore (feed the works). Tools unlock map by map (`Level.features`, freight lockable). Maps 2–6 get the goal panel with per-map tips; map 1 keeps the checklist. Includes C-10 for the campaign. |
| C-01b/C-01c | `signals` | shipped 2026-10-25 | Map 7, Every half hour (signals), the step before the steel mission: three towns on a ring, and a counted goal of riders who get a train within 30 minutes (`prompt`). Without signals the ring holds two trains and misses; signals let four to six run. Signal unlocks there. With it, a fix: a train may follow one whose head has left a signalled stretch, so a ring with a train at every station no longer jams for good. |
| C-02 | `steel-buyers` | shipped 2026-10-23 | Works and yard panels list metal buyers with reach badges; selecting highlights them on the map. |
| C-03 | `funds-warning` | shipped 2026-10-23 | Low-funds toast (under 2 days of bills) and an In the red card, each naming the biggest cost. |
| C-04 | `status-icons` | shipped 2026-10-23 | Map badges for towns, stations and industry with a one-line cause; rider tooltips. |
| C-05 | `trains-list` | shipped 2026-10-23 | Toolbar Trains list; buying is an explicit Buy a train action. |
| C-06 | `restart-map` | shipped 2026-10-23 | Try this map again, Restart this map, Next map in the checklist and Game menu. |
| C-07 | `bulldoze-fixes` | shipped 2026-10-23 | Bulldozing is undoable, in order. |
| C-08 | `bulldoze-fixes` | shipped 2026-10-23 | A station's platform track goes with it unless the line runs through. |
| C-09 | `route-objective` | shipped 2026-10-23 | Bug: editing a timetable sent a running train back to its first stop, so the run in progress never counted. |
| C-10 | `steel-mission` | shipped 2026-10-23 | Per-map list of what's offered (`offers`, tools and borrowing); the steel mission locks Signal, Business, Land and Borrow. Sandbox and campaign maps unchanged. |
| C-12 | `steel-mission` | shipped 2026-10-23 | Mission panel: goal sentence, steel bar, money, time left, stars; three one-time tips. Campaign checklists unchanged; C-14 wording for them still open. |
| C-20 | `industry-chain` | shipped 2026-10-23 | Cargo icons; factory panel leads with a recipe row (inputs → output, what the yards hold, missing inputs in red, rate, made today); works markers show coal/ore icons; station panel says what Load and Unload do there; each timetable row says it too, and a freight train at a stop says why nothing loads. |
| C-31 | `main-line` | shipped 2026-10-24 | Main line drawn on dark cinder ballast edged in the railway train's grey, with darker sleepers; the player's piece at a crossing keeps the player's look. Grey on the overview map. |
| C-38 | `costs` | shipped 2026-10-24 | Price tag beside the cursor for every build tool (track names its bridge or tunnel part; upkeep or running cost on a second line), a running total during a Land drag, and prices in the toolbar tooltips. |
| C-50 | `jams` | shipped 2026-10-25 | Each platform is a section of single track of its own, so a train waits off a platform another stands on even if it only runs through. Before entering single track a train looks along its whole way (to its stop and on to the next) and waits for a train coming straight back along it, unless a junction on a ring of track lies between them. A held train only takes a way round that is barely longer and clear. Jams are any ring of trains each waiting for the next, with queues behind them; Back up moves the queue behind too, never into another train, clear of the waiting train's whole way. Reports 4 and 5 run ten days from a clean start with no jam; their saves need one or two Back ups, then keep running. |
