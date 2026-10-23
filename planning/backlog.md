# Carnegie Backlog

Last updated: 2026-10-23. Testers so far: 3, all on the 10-19 build: Connor Thorpe [CT] (pro designer, paid, 10-19), Ilia Poliatus [IP] (friend, sim player, 10-20) and Lorenzo "Exillius" [LE] (QA engineer, paid, 10-20). 56 items.

**Current focus:** the previous Now shipped on 2026-10-23 (C-01a, C-02 to C-10, C-12, C-20; see Shipped). No tester has played that build yet. Round 2 puts the steel mission (C-01a) in front of testers before C-01b starts. For this build: C-50 first (a jam that freezes the network; LE's saves still jam on the 10-23 build), then the cheap fixes and C-19.

## How to read this

- **Tier.** Now = next build. Next = after Now ships. Later = agreed, not scheduled. Parked = see triggers in Decisions. Shipped = on carnegiegame.com, kept until a tester has played it.
- **Sev.** Blocker (stops play or hides core content), Major (confuses or misleads), Minor (polish).
- **Fit.** Does it serve the game Carnegie is trying to be? See "Vision filter" in Decisions.
- **Effort.** S (hours), M (days), L (week+), XL (design spike first).
- **Ev.** Evidence count: how many testers raised it. Tester initials in brackets.
- Items describe the problem. Connor's suggested fix appears as a candidate, not a commitment.

## Now

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-01 | **Campaign re-theme.** Each existing map gets one mechanic as its main objective; tools unlock map by map. Scope decided 2026-10-20, see Decisions. | Blocker | L | 1 [CT] | Connor's #1. Root cause of "not fun yet." Split into: **C-01a** steelworks mission prototype (one map, teach then challenge: "produce N steel within budget"), shipped 2026-10-23; **C-01b** map-by-map outline after the prototype tests well; **C-01c** build remaining maps. Absorbs C-10 and C-12. LE asked for "a dedicated tutorial for freight stations and freight trains" (QA-04); the steel mission is that, and he never saw it. |
| C-50 | **Bug: trains jam and the whole network stops.** Several trains bound for one place get stuck waiting for each other; nothing moves again. | Blocker | M-L | 1 [LE] | Two in-game reports with saves (ids 4 and 5, 10-20, build 16f9499). Report 4: "too many trains heading to the same location... leaving all of them stuck." Report 5: a passenger train stuck with a freight train. On the 10-23 build both saves stay jammed for 48 game hours. In report 4, Back up on either stuck train jams again within a day, with 4 of 5 trains stuck. In report 5, Back up on one train clears the jam and on the other it does not. Today the game only spots two trains nose to nose; a queue behind them, or a ring of three or more, is never announced. The 10-23 platform turn-taking may stop some jams from forming; untested on these layouts. |
| C-51 | **Bug (likely): arrow keys change a timetable stop.** Tester pressed arrows to move the camera and the game "switched to another station." | Major | S | 1 [LE] | QA-10, 06:30. Arrows pan the camera except when a dropdown has focus. After picking a stop's station, focus stays on that dropdown, so the arrows step it to another station and rewrite the route without the player noticing. Repro on Windows Chrome. Not the WASD item (C-45). |
| C-52 | **The main line's role is unclear, and it looks like something the player should use.** Player track can only cross it; why, and what it does for you, isn't explained where you meet it. | Major | S-M | 1 [LE] | LE's top confusion and his answer to "what did you want to do that the game wouldn't let you?": "Use the Main Line." QA-03, QA-09 (08:00, a refused connection he couldn't explain). Today the refusal does say "the main line belongs to the railway", but when the route finder fails the reason shown comes from a straight fallback path and can name the wrong problem. What the main line does for you (its depot feeds freight stations within 6 tiles) is only in How to play and panels. Candidate: say it on the map at the depot and on the refusal, and make the refusal reason match. Whether player track may join the main line is Avniel's call (see Decisions). Related: C-31. |
| C-24 | Stop auto-fill is inconsistent and can add stations the player did not choose. Should run every time, suggest stations not yet on the route, prefer stations already reachable by track. | Major | S-M | 2 [CT, LE] | Tester praised it when it worked. Video 00:47:19: when it auto-fills, the route overlay vanishes at once so he could not see where the stop went. Keep the overlay up a beat. LE (QA-02, own video, not received): a new train placed at Pinehurst got Queensferry and Ashford from Add stop. A placed train starts with no stops, and Add stop takes stations in the order they were built, skipping only the previous stop. Candidate: the station a train is placed at becomes its first stop; Add stop suggests the nearest reachable station not on the route. Moved up from Next: two testers, and LE's case is a bug. |
| C-41 | Stop list entries truncate ("Stonebridge Iron Mine" cut off); type of place is the key fact. | Minor | S | 2 [CT, LE] | Video only, 01:28:55. Icon for station type, or wider labels. LE (QA-07): had to click each stop to check which station it was. The stop dropdown has a fixed narrow width. Moved up from Next: two testers, S. |
| C-19 | Train purchase and configuration are opaque: price, running cost and seats buried in a tooltip; no clear way to change model or add cars; model names use Whyte notation (4-4-0) with no explanation. | Major | M | 3 [CT, IP, LE] | Proper purchase panel with key stats per model, car count, and a plain-language name or tooltip for the wheel notation. IP 00:47:40, 00:51:07, 01:48:09. LE (QA-08): wanted a second car on a passenger train, "Only by placing a new train?" Car count is fixed at purchase today; the only way is to sell and buy again. Moved up from Next: most-raised open item. |

## Next

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-11 | Campaign progress overview: which map you are on, how many remain, what unlocked. | Major | M | 1 [CT] | Build with C-01b once the map order is fixed. |
| C-13 | Tutorial steps restart from "build a station" on every map, and the prompts run too long. "Build it for me" option lets players skip learning. | Major | M | 2 [CT, IP] | Candidate: objective panel as quest log; "skip tutorial" toggle. Redo with C-01b, since what gets taught changes. IP on map 3 (01:04:33): "Are you forcing me to make a station here? I can start anywhere else?" |
| C-14 | Town counts as connected only after a train arrives. Felt like an error when the line was built and the objective did not tick. | Major | S | 1 [CT] | Settle in C-12's objective wording for the prototype. IP read the rule aloud at 00:30:42 while trying to work out why map 1 was not completing. |
| C-15 | Starting money too high ($500k) so income feels irrelevant until it suddenly runs out. | Major | M (tuning) | 1 [CT] | Tune on the prototype map first (its budget is the challenge). Roll out to other maps in C-01c. Counter-evidence from IP: he went broke on map 1 and restarted, and later overspent on land (01:31:42), so money did bite for a less deliberate player. Map 3 starts at $1.65M. More counter-evidence from LE's telemetry: he won map 2 with $848 left of $1,050,000. |
| C-16 | In-game date barely moves; deadlines create no urgency. | Major | M | 1 [CT] | Same: set the time scale on the prototype map, then apply everywhere. Candidate: months-remaining countdown. Check what speed CT played at: IP ran at 8x and years passed, and still said "a lot of time I'm just waiting" (01:40:04). This may be partly a speed-control discoverability problem. LE: "At no point" bored or waiting; telemetry shows he found 2x to 8x on his own in three of his seven maps. |
| C-17 | Star criteria wording ("no loan and a quarter of starting money") is confusing. | Minor | S | 1 [CT] | Candidate: "finish with $X profit" or net-worth check. |
| C-18 | Bonus objectives weighted the same as the main objective; vanish once done. | Minor | S-M | 1 [CT] | Candidate: show as star criteria under the main goal with a completed dropdown. |
| C-21 | Overview screen shows everything at once. | Minor | M | 1 [CT] | Candidate: tabs for finances, reliability, upkeep, timetable. |
| C-22 | Text-heavy UI across the game. | Major | L (ongoing) | 1 [CT] | Treat as a standing principle: prefer icon + short label. Apply as other UI items ship rather than as one big pass. |
| C-23 | Player-facing copy pass: describes internal rules, reads generated, tooltips repeat labels. | Major | M | 1 [CT] | Do after C-01 settles what the campaign says. |
| C-25 | Bulldoze sits among build tools. | Minor | S | 1 [CT] | Move it apart from constructive tools. |
| C-26 | Sell an accidentally bought train at full value within a short window. | Minor | S | 1 [CT] | Less needed once C-05 ships. Reassess then. |
| C-27 | Train movement hitches back and forth. | Minor | ? | 1 [CT] | Video 00:10:21, first train run. "Really jarring on my eyes." Could be interpolation or tick rate. LE logged a "minor visual bug" while watching trains (QA-14, 04:30) with no description; ask for his recording before counting it here. |
| C-28 | Dropdown contrast fails WCAG. | Minor | S | 1 [CT] | |
| C-29 | Win screen: no confirmation needed when advancing (CT), but do not push the player to the next map either (IP 00:58:34: "I don't like you forcing me to go to the next level, I'm not ready yet"). | Minor | S | 2 [CT, IP] | Not a conflict. One screen with two equal choices, Keep building and Next map, and no second confirmation after either. Pairs with C-06. |
| C-30 | Purchase sound reads as negative. | Minor | S | 1 [CT] | |
| C-31 | Main line should be visually distinct from player track. | Minor | S | 1 [CT] | Do with C-52. |
| C-32 | Town hover highlights tiles and buildings, reads as a clickable menu. Outline alone is enough. | Minor | S | 1 [CT] | |
| C-38 | Big costs are not shown before committing: water crossings (CT), land purchase (IP). | Major | S | 2 [CT, IP] | CT 00:46:32 "huge impact on the player, but not taught." IP 01:31:42 "spent a lot of money buying land because I thought it's cheap"; 01:26:47 on bridges. Candidate: cost on the drag preview and on the land tool before purchase. |
| C-39 | Town growth is unexplained: what the people counter means, what makes a town grow, which goods matter. | Major | M | 2 [CT, IP] | CT 01:13:17 saw no link between people and money. IP 01:06:50 asked whether steel alone grows a town or other goods are needed. Growth was what kept IP playing for 50 minutes, so this is worth teaching. Candidate: town panel lists what it wants and what it got. See C-54. |
| C-40 | Level-complete screen buries the result ($385k, stars) in plain text. | Minor | S | 1 [CT] | Video only, 00:18:12. Treat earnings and stars as a score and show them as one. Pair with C-17/C-18. |
| C-42 | Rail-type dropdown sits between the objective panel and the build bar and goes unnoticed. | Minor | S | 1 [CT] | Video only, 01:42:49. Related to C-33: he never knew there were rail types. |
| C-44 | **Bug: input stops working under a non-Latin keyboard layout.** Right and middle click failed until he switched his OS layout. | Major | S-M | 1 [IP] | 00:49:19 to 00:49:43. Needs repro with a Cyrillic layout. Likely key-code vs key-char handling. Cheap to fix, blocks a whole region. |
| C-45 | Camera moves with arrow keys only; WASD expected. | Minor | S | 1 [IP] | 00:03:09, 00:12:22. Add WASD alongside arrows. S is the Station tool's key today. |
| C-46 | Timetable options are hard to discover: he set a stop to "every 30 minutes" by accident and could not find it again. | Minor | S-M | 1 [IP] | 01:23:58. Surface the departure options in the stop row rather than a hidden dropdown. Pairs with C-24. Possibly the same cause as C-51: arrow keys stepping a focused dropdown. |
| C-47 | Simulation seems to run faster while the camera is on a town. | Minor | ? | 1 [IP] | 01:44:11 "when I'm watching the city my money goes up faster." Probably perception, but check that sim tick is not tied to what is rendered. |
| C-53 | Station tool mistaken for the track tool: tester placed a station believing he was laying track. | Minor | S | 1 [LE] | QA-12, 02:30, campaign map 1. The Station tool lays its own platform track, on bare ground too, so a station going down can look like track. Candidate: the station preview shows the building and platform, unlike a track drag. |

## Later

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-33 | Era mechanics (inventions, models on/off sale, January prices, rail wear) went unnoticed. Teach them if they are core; otherwise accept them as background flavor. | Major | M-L | 1 [CT] | Decision needed: are these core? If yes, fold into C-01 as scripted beats. Tester warned against making rail wear tedious. |
| C-34 | Eras feel identical visually and in play. | Major | L-XL | 1 [CT] | Gameplay half is covered by C-01. Visual half (textures, seasons, weather) is parked; see Decisions. |
| C-35 | World overview: what earns most and least, production per hour. | Minor | M | 1 [CT] | Nice once the economy matters (C-15). |
| C-36 | Mini-map on by default. | Minor | S | 1 [CT] | Cheap, but one tester's preference. Do it when touching that UI. |
| C-37 | Train driver names need context to matter. | Minor | M | 1 [CT] | Flavor. Revisit if a theme emerges. |
| C-43 | Small achievement pop-ups ("earned $500k in a month"). | Minor | M | 1 [CT] | Video only, 01:46:52. Cheap dopamine once the economy matters. After C-15. |
| C-48 | Per-stop cargo filter (load only bricks at a station that offers several goods). | Minor | M | 1 [IP] | 01:32:57 to 01:34:00. Real sim-player request. Wait for a second ask. |
| C-49 | Interval timetables, including a night schedule with fewer departures. | Minor | M-L | 1 [IP] | 01:11:09. A depth feature for after the campaign work. |
| C-54 | Town growth around a station goes unnoticed while it happens. | Minor | S-M | 1 [LE] | QA-13: noticed only once the town "already had many people to serve." New buildings flash for two seconds; nothing ties growth to the station that caused it. Watching growth was IP's best hour, so making it visible protects something testers like. Do with C-39. |
| C-55 | Profit is shown for today and yesterday only; no week, month or year view to follow the network over time. | Minor | M | 1 [LE] | Lines and train panels show Today and Yesterday. Finances adds the current year, and Reports → History has up to 120 days of bars, so part of this is that the longer views aren't found. Pairs with C-21 and C-35. |
| C-56 | Trains are drawn as plain boxes; tester wanted real train models. | Minor | L | 1 [LE] | Named with music as what would add a point to his 7/10. Music shipped on 10-23, after his session. One tester's taste, so Later at most. Trigger to move up: a second tester asks. Ties to the visual half of C-34. |

## Shipped

On carnegiegame.com since 2026-10-23. Every tester so far played the 10-19 build, so their notes describe the old behavior. Keep these here until a round-2 tester has played them, then drop the rows.

| ID | Item | Sev | Effort | Ev | Notes |
|---|---|---|---|---|---|
| C-02 | **Steel has no visible destination.** Player produced steel, could not find where it goes or how to sell it. | Blocker | M | 1 [CT] | Prerequisite for C-01a. Candidate: steelworks panel names its buyer(s) and highlights them on the map. IP never reached steel but hit the same wall one step earlier (01:32:25, see C-20). |
| C-03 | **Bankruptcy arrives without warning.** No low-funds alert, no indicator of what is costing money. | Major | S-M | 1 [CT] | Candidate: threshold warning plus a one-line "biggest cost: upkeep" hint. |
| C-04 | **Status indicators say "something is wrong," not what.** Orange dot on towns, no cue at stations or industry. | Major | M | 2 [CT, IP] | Candidate: specific icons (missing stop, needs coal, needs ore). Blocks self-diagnosis. IP 00:13:50: saw a people indicator at a station and could not tell if it meant riders waiting. |
| C-05 | **"Train" button buys a train; player expected a train list.** Existing trains only reachable by clicking a moving train. | Major | M | 2 [CT, LE] | Tester bought a train by accident. Split buy vs. manage; add a trains list reachable from anywhere. LE QA-11 (03:20): clicked Train, "expected a train menu", nothing changed. LE QA-06 (end of map 2): "There could be a button for my trains and lines." The shipped Trains list covers trains; lines are still only in Reports → Lines. |
| C-06 | **No restart or next-map action in the game; only Game > New Game.** | Major | S | 2 [CT, IP] | CT wanted to restart after failing. IP restarted map 1 at 00:29 and later, after winning map 2 and choosing to keep building, could not find how to advance (01:03:21). One item: restart and next map belong in the objective panel and pause menu. |
| C-07 | **Bug: undo after bulldoze reverts the previous track, not the bulldoze.** | Major | S | 1 [CT] | Undo stack ordering. |
| C-08 | **Bug: bulldozed station still renders; only the label disappears.** | Minor | S | 1 [CT] | |
| C-09 | **Bug: route did not count as complete though the train ran it.** | Major | ? | 1 [CT] | Video 00:47:52. Train had gone back and forth once before the objective appeared; his guess is that a trip already in progress does not count. Likely the C-14 rule, not a bug. Verify. |
| C-10 | **Lock untaught tools in campaign; keep sandbox open.** | Major | M | 1 [CT] | Part of C-01. Needed by the prototype so the map only exposes what it teaches. |
| C-12 | **Objectives as goals, not steps.** Bonus objectives use only taught mechanics. | Major | M | 1 [CT] | Part of C-01. Write the prototype's objective this way and settle the C-14 wording at the same time. |
| C-20 | Industry chain is unexplained: panel is wordy, building shows no needs, freight stop load/unload is unclear. | Major | M | 3 [CT, IP, LE] | Candidate: input/output icons, missing-input markers, rate per hour. Overlaps C-04. CT video 01:32: set a freight train to load at the works before it had output and could not tell why nothing loaded. IP 00:24:46 "big money here, just don't know how to work with it"; 00:32:35 "where is unload?"; 01:32:25 "not enough explanation." LE QA-03: cargo "stayed in the station yards with no clear way to sell them... How do these get sold?" (an unload where nobody buys pays nothing and the cargo just sits). LE QA-04: "Do I link this + this?" Check with round 2 that the shipped timetable wording covers an unload where nobody buys. |

## Parked or declined

See `decisions.md`. Items there carry a trigger for revisiting.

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
- (IP) Watching a town grow: Ashford went from a village to 956 people with skyscrapers and he kept playing 50 minutes past a failed deadline to do it.
- (IP) Yearly targets and contracts gave him goals after the campaign objective was lost.
- (IP) The look of the game, and "cities, buildings, trains: a very nice combination of mechanics."
- (IP) "Keep playing this map without a goal" after time ran out. Failure was not a hard stop, and that is where his best hour happened.
- (LE) Early profit once stations and demand clicked; "Getting my lines running with no problems, and at a profit" was his best moment. He learned on his own to share trains across lines.
- (LE) No dead time: watching the network earn is enjoyable on its own. Bored "at no point"; played 1h30 against a 30-minute stop offer.
- (LE) Freight is rewarding once solved: "When I figured out the freight train mechanic" was when he felt clever. Third tester to say so.
- (LE) Freedom to keep playing after an objective ends, win or lose. Second tester to call it out.
- (LE) Losing money is readable: he could say why a 3-car freight train lost money (too little cargo for its cost).
- (LE) "The vibe of a cozy transport sim"; "It reminded me of Transport Fever."
