# Campaign redesign: spike (C-01)

Status: proposal, for decision. Absorbs C-10 (tool locks), C-11 (overview), C-12 (goals, not checklists), C-13 (tutorial). Sets up C-15/C-16 (money, deadlines), C-17/C-18/C-40 (stars), C-33/C-34 (eras). Nothing here is built yet.

Code references are `file:symbol` (line numbers as of `origin/master` 16f9499). Time scale: a game day is a month and lasts 12 real minutes at 1× (README *Controls*, `Space`), so a five-month map is about an hour at 1×.

---

## 1. Today

### The six maps

All six go through `createScenario` with `DEFAULT_SCENARIO` underneath (`src/sim/campaign.ts:level`), so every map gets one steel works, a coal mine and an iron mine (`scenario.ts:DEFAULT_SCENARIO.steel`, `placeSteel`) plus 1–2 material factories. Funds and factories below are from running `createCampaignLevel` for each map.

| # | Map | Year | Map / towns | Funds | Deadline | What it asks | What is new vs. the map before | Unlocks |
|---|---|---|---|---|---|---|---|---|
| 1 | First line | 1850 | 60 / 3 | $750k | May 1850 | Connect every town | Everything (walkthrough) | Map 2 |
| 2 | Five towns | 1856 | 80 / 5 | $1.05M | May 1856 | Connect every town | More towns | Map 3 |
| 3 | Across the water | 1869 | 80 / 5 | $1.65M | Jun 1869 | Connect every town | An island town, so a bridge | Map 4 |
| 4 | Shoestring | 1873 | 80 / 5 | $1.15M | Apr 1873 | Connect every town | Tighter money (`budgetMargin: 1.0`), a month less | Map 5 |
| 5 | Big country | 1880 | 100 / 7 | $1.5M | Jul 1880 | Connect every town | More towns, bigger map | Map 6 |
| 6 | Archipelago | 1890 | 80 / 6 | $650k | May 1890 | Connect every town | Island + tight money | – |

- **One goal on every map.** `Goal` (`world.ts:Goal`) only tracks `connected`; it is won in `world.ts:markConnected` when every town is in it. `startGoal` (`scenario.ts`) sets the same goal for every map. The maps differ only in the knobs `size`, `towns`, `deadlineDay`, `budgetMargin`, `islandTown` and `startYear` (`campaign.ts:CAMPAIGN`).
- **What it teaches:** two mechanics in six maps. Map 1 teaches the first line. Maps 3 and 6 teach bridges, though the extra cost of building over water is only mentioned in prose (C-38). Maps 2, 4 and 5 just turn the difficulty up.
- **What it unlocks:** only the next map (`ui/progress.ts:levelOpen`). All eight tools are on the bar from the first minute (`hud.ts:TOOLS`), in every mode.
- **Stars** (`campaign.ts:campaignStars`): win; a full month to spare; no loan and ¼ of the starting money in hand. The star line is worded "No loan, and a quarter of the starting money … in hand" (`hud.ts:showEnd`) (C-17).
- **The same walkthrough on every map.** `ui/objectives.ts:objectives` builds the same six steps (station, second station, track, train, timetable, run), then "Connect every town", then **Bonus: grow a town** (freight) and **Bonus: good service**, whatever the map. The glowing pointer (`hud.ts:pointer`) and **Build my first line for me** (`hud.ts:stepItem`, `firstLineForMe`) come back on each map. Every fresh game opens with the tour (`main.ts`: `if (fresh) hud.startTour()`), which is one welcome card once the first tour has been seen (`hud.ts:startTour`). Tool tips show the first time a tool is picked, once per browser (`hud.ts:firstUseTip`).
- **Overview:** the campaign list is the Campaign tab of New game… (`hud.ts:showScenario`, the `levels` list): number or 🔒, name, year, blurb and stars. In play, only "Map 3: Across the water" shows, as the checklist header (`hud.ts:mapName`). Nothing says how many maps there are or what each one opens.

### Systems the campaign never asks for

| System | On campaign maps? | Asked for? | Evidence |
|---|---|---|---|
| Freight and town growth | Factories on every map | Only as "Bonus: grow a town", from map 1, before freight is taught (C-12) | `objectives.ts:objectives` (`bonus`) |
| Steel chain (coal + ore → works → metal) | Works and colliery on all 6; iron mine on 2–6 (none fitted on map 1) | Never. Maps 1–2 start before May 1865, so the works make Iron. | `scenario.ts:placeSteel`, `history.ts:WORKS_ERAS` |
| Businesses, land | Tools open from the start | Never; one tip card the first time the tool is picked | `hud.ts:TOOLS`, `hud.ts:firstUseTip` |
| Signals, passing loops | Tool open | Never needed: the reference network that proves each map winnable runs one train | README *The goal* ("Every map can be won"), `scenario.ts:createScenario` |
| Bridges, tunnels, rough ground | Maps 3 and 6 need a bridge | The island town makes you build it; cost is never explained (C-38) | `ScenarioConfig.islandTown` |
| Loans | Finances → Borrow | Discouraged: the third star needs no loan | `campaign.ts:campaignStars`, `hud.ts` Finances (`takeLoan`) |
| Train models, cars | Model and car pickers open | Never | `hud.ts:firstUseTip` (`train`) |
| Eras: inventions, models on and off sale, January prices | Each map has its own start year | Never explained. Only one invention falls inside a goal (air brake, Apr 1869, map 3). No map reaches a second January. | `history.ts:TECH`, `campaign.ts:CAMPAIGN` deadlines |
| Iron rail wear | Iron rails on maps 1–5 | Can't happen: rails last 36 months and no deadline is past 7 | `world.ts:IRON_RAIL_LIFE_DAYS` |
| Train wear, breakdowns | Yes | Near zero: the chance is 0.6% an hour per year of age, and trains are under 7 months old | `wear.ts:BREAKDOWN_PER_YEAR` |
| Contracts, happenings, yearly targets | Yes | Only after the goal ends, never as part of it | `requests.ts:inBusiness`, `world.ts:setYearTargets` |
| Station upgrades, transfers, timetables with departures | Yes | Never | – |

## 2. Evidence

Connor (C, pro designer) played maps 1–6 and then a sandbox game. Ilia (I) played the campaign only: [INFERENCE] maps 1–3, going by the deadlines he reads out (May, then "the end of June", with an island). His transcript is a rough machine transcription; `[INFERENCE]` marks where I read meaning into a line. Each quote gives the tester, the transcript time and the line number.

**Every map is the same**
- C 00:45:47 (L603): "at this point, I want to say this core loop is getting stale." (map 4) · C 00:46:15 (L606): "You're basically doing the same thing over and over right now."
- C 00:30:24 (L413): "I've done the same thing I did on the last level now and I don't really see a clear difference in the mechanics." (map 2)
- C 01:01:55 (L806): "my strategy now is basically just to build them all at once, right? And just connect them and then win the level."
- C 01:40:24 (L1269): "Every single part of the campaign felt entirely the same."
- Connor's written feedback, on what he would change first: "100% the campaign structure … each era introduces something new (signals, freight, steel production, etc.), teaches it, and then lets the player explore it on the map themselves."

**Teach one thing at a time, and unlock as you go (C-10)**
- C 00:30:12 (L412): "you want to teach the player each of these core mechanics kind of one by one, right? So that they're not overwhelmed."
- C 00:16:54 (L240): "that they're just like grayed out where they're locked." · C 00:17:21 (L245): "In a sandbox mode, 100% everything should just be available."
- C 01:50:29 (L1383): "The second mission you go to, you unlock the ability to add signals and they teach you how to use them".
- Written feedback: "I can't reach a town because I haven't unlocked bridges yet, so I need to earn a certain amount of money first."

**Progression and overview (C-11)**
- C 01:00:12–19 (L779–780): "I can see I'm on map five. … I don't know how many maps there are."
- C 01:09:19 (L886): "I'm really missing that sense of progression. I really am."

**Goals read as checklists (C-12)**
- C 01:02:39 (L812): "you're making me fill out a checklist and I feel like I'm going grocery shopping and checking off."
- C 00:23:34 (L328): "That's like my main objective, and how I get there is kind of up to me."
- C 00:28:03 (L385): "This bonus objective should be around stuff that you've already taught me how to do, right? I haven't worked with depots in any way or freight trains". C 00:28:46 (L394): "This is the first time you're letting me do this, but I'm too broke to do it."
- C 00:25:27 (L354): "It would be cool to see like the criteria for star one, star two, star three". C 00:27:24 (L377): "I already completed bonus good service, and now I can't see what that was."

**The tutorial repeats and does the work for you (C-13)**
- C 00:02:13 (L28), on "Build my first line for me": "you may end up with a player that uses that option and then hasn't learned how to do that one mechanic."
- C 00:09:00 (L125–126): "who just kinda presses the glowing thing … we learn a lot more by doing".
- C 00:22:50 (L317), map 2: "This is just the same I've already done. So, like me reading this actually is kind of pointless". C 00:22:19 (L313): "just use this menu here … as like a quest log."
- I 01:04:33 (L450), [INFERENCE] map 3: "Are you forcing me to make station is uh keys for me?" He pushes back on the pointer choosing where his first station goes.

**The deeper systems never surface**
- C 01:04:55 (L835): "the signaling and the land, I don't even know what that is yet. Businesses, I don't know what that is yet. I haven't even pressed them".
- C 01:08:00 (L869): "too scary to like try and learn it on my own because you haven't taught me." · C 01:07:28 (L862), on businesses: "I just don't have any incentive to explore these other options."
- C 01:33:21 (L1175): "I had an expectation that the campaign would guide me through." (about the steel works) · C 01:39:45 (L1258): "I don't know how to sell."
- Eras (C-33): C 01:41:14 (L1277): "I noticed that iron rails could wear out. I never had the problem myself … because each of them were completed so quickly." · C 01:43:25 (L1302): "I don't think I ever got to a second January."
- Money (C-15): C 01:12:17 (L924): "You've never given me a reason to like, oh, I need to reach 100,000".

**The other view: Ilia found the systems on his own**
- I 00:24:46–00:26:04 (L168–176), on an early map: "Iron Works … For sure, it's a big money here. Just don't know how to work with."
- I 01:06:55–01:07:27 (L476–482), [INFERENCE] map 3 (June deadline, island): he runs iron ore to a town on his own and asks "Is it still enough to expand the city? … how it works like some kind of resource is more valuable."
- I 01:32:25 (L638): "Feels like Iron Mine I can connect with still works and something might happen. I'm not sure. It's not enough explanation."
- I 01:31:42 (L634–635): "I spend a lot of money on buying lens. Because I thought it's cheap." (land)
- I 01:38:23–29 (L675–676): "I'd really like to try a free mode … I enjoy the game. I'm curious how it works. I want to continue."

Takeaway: Connor would not touch anything untaught, while Ilia explored and got stuck because nothing explained it. Teaching each system in its own map serves both players. Locking also stops the costly mistakes, like Ilia's land buying, but it would have blocked his discovery on map 3. A prominent free-play mode answers that (decision D2).

**Protect (backlog "What testers liked")**
- The freight and industry chain: C 01:45:11 (L1319): "my most confusing moment is also somehow my most fun moment".
- Yearly targets: C 01:17:12 (L985): "These targets are honestly a lot more fun than the main missions were."
- Bankruptcy you can learn from: C 00:32:29 (L436): "now I know that it was entirely my own fault. And I understand why".

## 3. Proposal

### Principles

1. **One mechanic per map, in three beats.** *Introduce* it with a one-card scene and the tool unlocking. *Teach* it with a guided first use: at most three pointer beats, triggered by what is on the map. *Challenge* the player with the map's goal, which can't be met without the mechanic and has no pointers.
2. **The goal is one sentence about an outcome** ("Grow Hartford to 1,200 people by October"), with a progress bar. How to get there sits behind a folded **How?**, there for players who ask (C-12).
3. **Stars only use mechanics already taught**, are listed under the goal from the start, and stay visible once met (C-17, C-18).
4. **Tools unlock as they are taught.** In the campaign, locked tools show greyed with the map that opens them. Game, Run, Daily and Showcase stay fully open (C-10).
5. **Lessons never repeat.** A map teaches only its own mechanic. Settings → **Skip tutorials** turns lessons off, and **Build it for me** leaves the campaign (C-13).
6. **Money is tight enough to matter.** Start funds are about what the map's first step costs, so income decides the pace (C-15 tunes the numbers).

### The maps

Three acts, eight maps. Start years run forward so the eras pass in order (C-34, gameplay half).

| # | Map (year) | Mechanic | Goal (as the player reads it) | Unlocks here | Lesson: says / stops when | Stars (taught only) | Money / time |
|---|---|---|---|---|---|---|---|
| **Act I** | **Passengers** | | | | | | |
| 1 | First line (1850) | A passenger line: station, track, train, stops | "Link Ashford, Bexley and Carville by train before May." | Select, Track, Station (passenger), Train (passenger, 1 model), Bulldoze, Undo | Today's six walkthrough steps as pointer beats, for the first two towns only. **Stops** when the first train completes a run; the third town is the challenge. | A month to spare · one train calls at all three towns | Enough for one line plus a little; 4–5 months |
| 2 | Full trains (1853) | Riders and service: waits, giving up, cars, the books | "Dunmore's riders are giving up. Win them back: get its service to Good and keep the line paying." The map **starts with a line already running** with too few seats. | Cars 2–3, model picker, Change model, Reports (Lines, Finances) | Station panel: who is waiting and who gave up. Lines report: upkeep is the biggest cost. **Stops** at the first hour of Fair service. | Two towns at Good · a month's profit over $X | Small; 4 months |
| 3 | Across the water (1855) | Building over hard ground: bridges, tunnels, rough ground, and borrowing to pay for them | "Port Mary is cut off on its island. Reach it by train." The bridge costs more than you start with. | Bridges and tunnels (if D7: locked before), Loans | Over water the drag preview shows the extra cost (C-38). Then Finances: Borrow, or save up from fares. **Stops** once the bridge is built. | Loan paid off at the end · a month to spare | Below the bridge's cost, on purpose; 6 months |
| **Act II** | **Freight and industry** | | | | | | |
| 4 | Building materials (1858) | Freight: yards, Load/Unload, towns building from deliveries | "Grow Hartford to 1,200 people." | Freight stations, freight trains, Load/Unload | Orange catchment at a sawmill, the yard, a Load and an Unload stop. **Stops** at "First delivery paid!". | A second town grows by 200 · freight pays more than fares in a month | Moderate; 6–8 months (growth is slow) |
| 5 | Sharing the line (1862) | Two trains on one track: passing loops, signals | "Run Kingsbury–Ashford at Good service all the way." Needs a second train on the line, so a loop. | Signal, Copy train, Copy (other way), Back up | Fires when a second train is put on a line that has nowhere to pass (`world.ts:noPassingWith` already warns). Shows a loop and signals along it. **Stops** when two trains have passed at a loop. | Three trains on the line · a freight train shares it | Moderate; 5 months |
| 6 | Iron and steel (1865) | Industry chain: coal + ore → works → metal → market. Era beat: Bessemer, in month 5 (May 1865), turns the works' Iron into Steel. | "Get the steel works to level 3." The works grow with customers (`industry.ts:nextFactoryLevel`), so it needs coal, ore and buyers. | Interchange to the eastern market (nothing to lock: it is a freight station by the depot) | Works panel: what it needs and who buys (C-02 ships first). The May 1865 news card. **Stops** at the first metal sold. | Steel delivered to a town · works at level 4 | Big build, needs a loan; 8 months |
| **Act III** | **Business and time** | | | | | | |
| 7 | Company town (1870) | Businesses, land, station upgrades | "Build the company's worth to $X by December." | Business, Land, Station upgrades | Gold land by a busy station, a shop, what it earned. Land is bought by the growing town. **Stops** after the first business earns. Year end, tax and the report card happen naturally in December. | A business at every served town · land sold to a town at a profit | Moderate; ends at the year close. Both rails are on sale in 1870; the rail picker stays locked, so the newest is laid (`world.ts:defaultRail`). |
| 8 | The age of steel (1883) | Time: iron rails ending, wear and overhauls, new models, January prices, skyscrapers | "Raise Chicago's first skyscraper." That needs 2,000 people, Steel delivered and the January 1885 invention. You **inherit an old railroad**: iron rails laid in 1880 and trains three years old. | Rail picker (iron/steel), Overhaul | News beats only: the 1880 iron wears out and is relaid during the first year, iron rails end in Jan 1884, skyscrapers become possible in Jan 1885, and a breakdown points to Overhaul. **No pointers.** | Yearly targets met each year, the feature testers liked; needs targets while the goal is in play, which `world.ts:setYearTargets` skips today · no train older than 5 years | Moderate; wear and upkeep bite; about 30 months (to mid-1885) |

After map 8 the end card offers **Free play** (Game) and **Runs** as "what next".

Notes on the table:
- **Every goal measures state the game already saves**: towns connected (`Goal.connected`), service rating (`economy.ts:serviceOf`), a town's people, a factory's level, net worth, building heights, the loan. So new goal kinds need no new saved progress counters (see D5).
- **Today's maps map onto it.** Old 1 becomes new 1. Old 3 and 6 (islands) become new 3. Old 2, 4 and 5 (more towns, less money) drop, since they teach nothing new; their difficulty knobs come back as stars.
- **Contracts after the goal** (`requests.ts:candidates`) must only ask for taught things: no "Deliver Timber" before map 4, no "Link" before map 1 is won.
- **Map 2's and map 8's scripted starts** reuse the showcase builders (`scenario.ts:createShowcase` already lays lines, a loop with signals and freight branches) and `buildFirstLine`.

### The tutorial (C-13)

| Today | Proposed |
|---|---|
| Six-step walkthrough and pointer on every map (`objectives.ts`, `hud.ts:pointer`) | Pointer beats only for the map's own mechanic, ≤3 beats, then silent |
| Tour welcome card on every fresh game (`main.ts`) | One "New on this map" card per map: goal + the unlock |
| **Build my first line for me** until the first station (`hud.ts:stepItem`) | Not in the campaign. Kept in Game mode for players who just want to watch. |
| Tool tips once per browser (`hud.ts:firstUseTip`) | Replaced in the campaign by the map's lesson. Kept in sandbox. |
| No way to skip | Settings → **Skip tutorials** (remembered), and a **Skip** on each lesson card |
| No help when stuck | **How?** in the goal panel unfolds the steps, the way today's checklist reads |

### Goal panel (replaces the campaign checklist, C-12/C-17/C-18)

```
┌ Map 3 of 8 · Across the water ─────────── ▾ ┐
│ Port Mary is cut off on its island.          │
│ Reach it by train before July.               │
│ ▓▓▓▓▓▓▓░░░  4 of 5 towns · 3 months left     │
│ How? ▸                                       │
│ ─ Stars ─────────────────────────────────── │
│ ★ Reach every town                           │
│ ☆ Finish with no loan left                   │
│ ☆ A month to spare                           │
│ ─ New on this map ───────────────────────── │
│ 🏦 Loans: tap your money → Borrow            │
└──────────────────────────────────────────────┘
```

## 4. Campaign overview (C-11)

It replaces the Campaign tab's level list in New game… (`hud.ts:showScenario`, `levels`) and opens from the goal panel's "Map 3 of 8" header. The end card gains an "Unlocked: Loans" line and goes straight to the next map with no confirmation (C-29, C-40), keeping **Keep playing** (Ilia L405: "I don't like you forcing me to logo to the next level").

```
┌ Campaign ─────────────────────────────── 2 of 8 won · ★ 5 of 24 ┐
│ ACT I · PASSENGERS                                              │
│  ✓ 1 First line         1850  ★★★   Track · Stations · Trains   │
│  ✓ 2 Full trains        1853  ★★☆   Cars · Models · Reports     │
│  ▶ 3 Across the water   1855  ☆☆☆   opens: Loans                │
│ ACT II · FREIGHT AND INDUSTRY                                   │
│  🔒 4 Building materials 1858        opens: Freight              │
│  🔒 5 Sharing the line   1862        opens: Signals              │
│  🔒 6 Iron and steel     1865        opens: Steel market         │
│ ACT III · BUSINESS AND TIME                                     │
│  🔒 7 Company town       1870        opens: Businesses · Land    │
│  🔒 8 The age of steel   1883        opens: Rails · Overhauls    │
│                                                                 │
│  Toolbox: [Track][Station][Train][Bulldoze] [🔒Signal][🔒Business]│
│                                     [ Play map 3: Across the water ]│
└─────────────────────────────────────────────────────────────────┘
```

On touch and narrow screens it is one column, with the toolbox row dropped.

## 5. Effort and build order

| Piece | What | Effort |
|---|---|---|
| A. Level data | `Level` gains `goal`, `stars`, `unlocks`, `lesson` (`campaign.ts`) | S |
| B. Goal kinds | Connect, service, population, factory level, net worth, skyscraper; win and lose generalised from `markConnected` and the deadline check; vitest per kind | M–L |
| C. Tool locks (C-10) | Tool buttons, station and train kind, cars and models, Borrow, the Signal key; refusals name the map that opens them; campaign only | M |
| D. Goal panel (C-12/17/18) | Replaces the checklist on campaign maps; How? fold; stars listed | M |
| E. Lessons (C-13) | ≤3 beats per map on `Coach` and the existing pointer; Skip tutorials setting; no Build it for me in the campaign | M (+S a map) |
| F. Overview (C-11) | New game Campaign tab, header link, end card "Unlocked" | M |
| G. Scripted starts | A pre-built line with poor service (map 2), an inherited aged railroad (map 8), funds below the bridge cost (map 3); reuse showcase builders | L |
| H. Winnability | "Every map can be won" today proves only *connect* (`createScenario`'s reference network). New goals need a scripted solution per map, run in a test on the fixed seed. | L |
| I. Tuning (C-15/C-16) | Funds and deadlines per map after a playtest | M |
| J. README, notes | Each slice | S |

Slices, each shippable to `next` for a playtest:

1. **Goal panel and quiet tutorial on today's maps** (D, part of E): one-sentence goal, stars listed, walkthrough on map 1 only, no Build it for me in the campaign, Skip tutorials, freight bonus removed. No new maps; answers C-12, C-13, C-17, C-18 on its own. *M.*
2. **Act I and the frame** (A, C, F, B for connect/service, G for maps 2 and 3, H for 1–3): new maps 1–3 with locks and the overview. Old maps 4–6 stay, after them, as "Classic" maps with everything open until Act II lands. *L.*
3. **Act II, freight and signals** (maps 4–5; population goal). *L.*
4. **Steel and business** (maps 6–7; needs C-02 shipped; factory-level and net-worth goals). *M–L.*
5. **Finale** (map 8; after D1; aged-railroad start, skyscraper goal). *M–L.*
6. **Economy pass** (C-15, C-16, then the copy pass C-23) across all eight, from playtest data. *M.*

## 6. Open decisions

| # | Decision | Options | Suggest |
|---|---|---|---|
| D1 | Are era mechanics core? (C-33) | (a) Core: map 8 as above, plus era news beats from map 6 on · (b) Flavour: keep them as news; map 8 becomes "three years of targets" with no era beats | (a), light: only the beats that change a decision (rails, models, skyscrapers). Rail wear stays one notice, never a chore (Connor's warning). |
| D2 | Locks outside the campaign? | Campaign only · also in Game | Campaign only, as Connor asked (L245). Give Free play a clear place on the start menu for players like Ilia (L675). |
| D3 | Existing stars and progress (`simtrain.campaign`, kept by map number) | Reset (new key) · map old wins onto new maps · open every map for anyone who won old map 6 | Reset with a new key; few players have progress. Check first with the README's `goal_end` query by campaign map. |
| D4 | Campaign games in progress when the new maps ship | Treat old campaign saves as plain games (connect goal kept) · bump `SAVE_VERSION` | Plain games: the map and goal are saved whole, only the level index means something new. Needs a marker on `World.campaign` (an additive field with a default, as `save.ts` does for `campaign` itself), or a `SAVE_VERSION` bump. |
| D5 | Save shape for new goal kinds | Goal definition read from `CAMPAIGN[level]`, progress derived from saved state (no new progress fields) · a `goal.kind` field | The first. It ties a save to its level's definition, so keep level definitions stable once shipped. |
| D6 | Eight maps? | 8 (one per system) · 6 (merge 2+3 and 6+7) | 8. With tight money each runs 45–60 min. |
| D7 | Lock bridges before map 3? (Connor's "obstacle" idea) | Track routes round water and refuses to bridge until map 3 · bridges always allowed | Lock. Maps 1–2 then need no water crossings, which the seeds have to guarantee. |
| D8 | Keep Run and Daily on the start menu while the campaign is rebuilt? Connor: "keep it to the campaign plus one sandbox mode" | Keep · hide behind "More modes" | Keep. They don't conflict, and the daily board has players. |
| D9 | Stars or a score? (C-40) | Three stars per map · earnings as a score | Stars, with per-map criteria in plain words. Show earnings beside them on the end card. |
