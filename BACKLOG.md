# Carnegie Backlog

Last updated: 2026-10-20. Testers so far: 1 (Connor Thorpe, pro designer, paid). 43 items; C-38 to C-43 came from the video only.

## How to read this

- **Tier.** Now = next build. Next = after Now ships. Later = agreed, not scheduled. Parked = see triggers in Decisions.
- **Sev.** Blocker (stops play or hides core content), Major (confuses or misleads), Minor (polish).
- **Fit.** Does it serve the game Carnegie is trying to be? See "Vision filter" in Decisions.
- **Effort.** S (hours), M (days), L (week+), XL (design spike first).
- **Ev.** Evidence count: how many testers raised it. Tester initials in brackets.
- Items describe the problem. Connor's suggested fix appears as a candidate, not a commitment.
- **Status.** Once work starts, the item's Notes begin with its branch and where it is: `[branch: on next]`, then `[shipped YYYY-MM-DD]` when it reaches carnegiegame.com. Shipped items move to *Shipped* at the end.

## Now

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-01 | **Campaign redesign spike.** Each map introduces one mechanic, teaches it, then challenges the player to use it. Decide scope before building anything else large. | Blocker | XL | 1 [CT] | Connor's #1. Root cause of "not fun yet": the deeper systems (freight, steel, businesses, signals) never surface in the campaign. Output of this spike: a map-by-map outline, what unlocks where, and which Next items it absorbs (C-10, C-11, C-12, C-13). |
| C-02 | **Steel has no visible destination.** Player produced steel, could not find where it goes or how to sell it. | Blocker | M | 1 [CT] | Breaks the chain the tester called the most fun part. Candidate: steelworks panel names its buyer(s) and highlights them on the map. |
| C-03 | **Bankruptcy arrives without warning.** No low-funds alert, no indicator of what is costing money. | Major | S-M | 1 [CT] | Candidate: threshold warning plus a one-line "biggest cost: upkeep" hint. |
| C-04 | **Status indicators say "something is wrong," not what.** Orange dot on towns, no cue at stations or industry. | Major | M | 1 [CT] | Candidate: specific icons (missing stop, needs coal, needs ore). Blocks self-diagnosis. |
| C-05 | **"Train" button buys a train; player expected a train list.** Existing trains only reachable by clicking a moving train. | Major | M | 1 [CT] | Tester bought a train by accident. Split buy vs. manage; add a trains list reachable from anywhere. |
| C-06 | **No restart-level option after failing.** Only path is Game > New Game. | Major | S | 1 [CT] | |
| C-07 | **Bug: undo after bulldoze reverts the previous track, not the bulldoze.** | Major | S | 1 [CT] | Undo stack ordering. |
| C-08 | **Bug: bulldozed station still renders; only the label disappears.** | Minor | S | 1 [CT] | |
| C-09 | **Bug: route did not count as complete though the train ran it.** | Major | ? | 1 [CT] | Video 00:47:52. Train had gone back and forth once before the objective appeared; his guess is that a trip already in progress does not count. Likely the C-14 rule, not a bug. Verify. |

## Next

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-10 | Lock untaught tools in campaign; keep sandbox open. | Major | M | 1 [CT] | Part of C-01. Also delivers a sense of progression. |
| C-11 | Campaign progress overview: which map you are on, how many remain, what unlocked. | Major | M | 1 [CT] | Part of C-01. |
| C-12 | Objectives read as a checklist. Give a goal and let the player work out how. Bonus objectives should only use taught mechanics (freight bonus appeared before freight was taught). | Major | M | 1 [CT] | Part of C-01. |
| C-13 | Tutorial pop-ups continue too long and repeat on map 2. "Build it for me" option lets players skip learning. | Major | M | 1 [CT] | Candidate: objective panel as quest log; "skip tutorial" toggle. Pair with C-01, since what gets taught changes. |
| C-14 | Town counts as connected only after a train arrives. Felt like an error when the line was built and the objective did not tick. | Major | S | 1 [CT] | Either change the rule or say it plainly in the objective. Copy fix may be enough. |
| C-15 | Starting money too high ($500k) so income feels irrelevant until it suddenly runs out. | Major | M (tuning) | 1 [CT] | Do after C-01, since the campaign shape sets the economy. Risky to tune on one tester. |
| C-16 | In-game date barely moves; deadlines create no urgency. | Major | M | 1 [CT] | Candidate: months-remaining countdown; review time scale. |
| C-17 | Star criteria wording ("no loan and a quarter of starting money") is confusing. | Minor | S | 1 [CT] | Candidate: "finish with $X profit" or net-worth check. |
| C-18 | Bonus objectives weighted the same as the main objective; vanish once done. | Minor | S-M | 1 [CT] | Candidate: show as star criteria under the main goal with a completed dropdown. |
| C-19 | Train purchase info (price, running cost, seats) buried in a tooltip paragraph. | Major | M | 1 [CT] | Proper purchase panel with key stats per model. |
| C-20 | Industry panel is wordy; building itself shows no needs. | Major | M | 1 [CT] | Candidate: input/output icons, missing-input markers, rate per hour. Overlaps C-04. Video 01:32: set a freight train to load at the works before it had output and could not tell why nothing loaded; "dwell" copy did not help. |
| C-21 | Overview screen shows everything at once. | Minor | M | 1 [CT] | Candidate: tabs for finances, reliability, upkeep, timetable. |
| C-22 | Text-heavy UI across the game. | Major | L (ongoing) | 1 [CT] | Treat as a standing principle: prefer icon + short label. Apply as other UI items ship rather than as one big pass. |
| C-23 | Player-facing copy pass: describes internal rules, reads generated, tooltips repeat labels. | Major | M | 1 [CT] | Do after C-01 settles what the campaign says. |
| C-24 | Stop auto-fill is inconsistent. Should run every time, suggest stations not yet on the route, prefer stations already reachable by track. | Minor | S-M | 1 [CT] | Tester praised it when it worked. Video 00:47:19: when it auto-fills, the route overlay vanishes at once so he could not see where the stop went. Keep the overlay up a beat. |
| C-25 | Bulldoze sits among build tools. | Minor | S | 1 [CT] | Move it apart from constructive tools. |
| C-26 | Sell an accidentally bought train at full value within a short window. | Minor | S | 1 [CT] | Less needed once C-05 ships. Reassess then. |
| C-27 | Train movement hitches back and forth. | Minor | ? | 1 [CT] | Video 00:10:21, first train run. "Really jarring on my eyes." Could be interpolation or tick rate. |
| C-28 | Dropdown contrast fails WCAG. | Minor | S | 1 [CT] | |
| C-29 | No confirmation needed when advancing to the next map. Reserve confirmations for destructive actions. | Minor | S | 1 [CT] | |
| C-30 | Purchase sound reads as negative. | Minor | S | 1 [CT] | |
| C-31 | Main line should be visually distinct from player track. | Minor | S | 1 [CT] | |
| C-32 | Town hover highlights tiles and buildings, reads as a clickable menu. Outline alone is enough. | Minor | S | 1 [CT] | |
| C-38 | Building across water costs far more, but this is only mentioned inside a long description. | Major | S | 1 [CT] | Video only, 00:46:32. "Huge impact on the player, but not taught." Candidate: show cost delta on the drag preview. |
| C-39 | "People" counter has no visible link to income or anything the player does. | Minor | S-M | 1 [CT] | Video only, 01:13:17. Either explain it or hide it until it matters. |
| C-40 | Level-complete screen buries the result ($385k, stars) in plain text. | Minor | S | 1 [CT] | Video only, 00:18:12. Treat earnings and stars as a score and show them as one. Pair with C-17/C-18. |
| C-41 | Stop list entries truncate ("Stonebridge Iron Mine" cut off); type of place is the key fact. | Minor | S | 1 [CT] | Video only, 01:28:55. Icon for station type, or wider labels. |
| C-42 | Rail-type dropdown sits between the objective panel and the build bar and goes unnoticed. | Minor | S | 1 [CT] | Video only, 01:42:49. Related to C-33: he never knew there were rail types. |

## Later

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-33 | Era mechanics (inventions, models on/off sale, January prices, rail wear) went unnoticed. Teach them if they are core; otherwise accept them as background flavor. | Major | M-L | 1 [CT] | Decision needed: are these core? If yes, fold into C-01 as scripted beats. Tester warned against making rail wear tedious. |
| C-34 | Eras feel identical visually and in play. | Major | L-XL | 1 [CT] | Gameplay half is covered by C-01. Visual half (textures, seasons, weather) is parked; see Decisions. |
| C-35 | World overview: what earns most and least, production per hour. | Minor | M | 1 [CT] | Nice once the economy matters (C-15). |
| C-36 | Mini-map on by default. | Minor | S | 1 [CT] | Cheap, but one tester's preference. Do it when touching that UI. |
| C-37 | Train driver names need context to matter. | Minor | M | 1 [CT] | Flavor. Revisit if a theme emerges. |
| C-43 | Small achievement pop-ups ("earned $500k in a month"). | Minor | M | 1 [CT] | Video only, 01:46:52. Cheap dopamine once the economy matters. After C-15. |

## Parked or declined

See `decisions.md` (kept with the playtest material, not yet in this repo). Items there carry a trigger for revisiting.

## What testers liked (protect these)

- Freight and industry chain: most satisfying moment, "made me think for myself."
- Core concept of laying track and watching trains move through towns.
- Undo on track placement.
- Mini-map and quick jump to towns.
- Per-line overview showing upkeep as the biggest cost.
- Stop auto-fill when it works.
- "Waiting for coal and ore" message and the stuck-train tooltip.
- End-of-campaign targets were more fun than the main missions.
- Going bankrupt and being able to work out why.
- Businesses (shops, hotels, offices) exist; tester wished the campaign used them.

## Shipped

| ID | Item | Shipped |
|---|---|---|
