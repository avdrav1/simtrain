# Carnegie playtest report

2026-10-23 · commit `4ca6971` · 322 games · seeds 1–20

## Red flags

None: no crashes, every map was winnable by the generator's own plan, and no idle game was won.

## Outcomes

| Mode | Bot | Games | Goal won | Median win day | Bankrupt | Run won | Median years | Median end cash | Lowest cash (median) | Stuck trains |
|---|---|---|---|---|---|---|---|---|---|---|
| scenario/normal | idle | 20 | 0% | – | 0% | – | – | $1,250k | $1,250k | 0% |
| scenario/normal | first-line | 20 | 0% | – | 0% | – | – | $916k | $916k | 0% |
| scenario/normal | reference | 20 | 100% | 0.39 | 5% | – | – | $293k | $175k | 0% |
| scenario/normal | greedy | 20 | 75% | 0.40 | 0% | – | – | $375k | $257k | 0% |
| scenario/normal | builder | 20 | 75% | 0.40 | 65% | – | – | -$502k | -$504k | 5% |
| scenario/normal | builder-copy | 20 | 75% | 0.40 | 70% | – | – | -$843k | -$843k | 75% |
| scenario/normal | builder-opposite | 20 | 75% | 0.40 | 70% | – | – | -$837k | -$837k | 75% |
| run/heat0 | idle | 20 | 0% | – | 0% | 0% | 0 | $1,750k | $1,250k | 0% |
| run/heat0 | first-line | 20 | 0% | – | 0% | 0% | 0 | $1,526k | $1,046k | 0% |
| run/heat0 | reference | 20 | 100% | 0.39 | 0% | 0% | 1 | $826k | $589k | 0% |
| run/heat0 | greedy | 20 | 80% | 0.40 | 0% | 0% | 1 | $1,163k | $690k | 0% |
| run/heat0 | builder | 20 | 80% | 0.40 | 55% | 0% | 0 | $139k | -$35k | 15% |
| run/heat0 | builder-copy | 20 | 80% | 0.40 | 65% | 0% | 0 | -$224k | -$224k | 80% |
| run/heat0 | builder-opposite | 20 | 80% | 0.40 | 60% | 0% | 0 | -$202k | -$202k | 80% |
| campaign/1 | idle | 1 | 0% | – | 0% | – | – | $750k | $750k | 0% |
| campaign/1 | first-line | 1 | 0% | – | 0% | – | – | $381k | $349k | 0% |
| campaign/1 | reference | 1 | 100% | 0.29 | 0% | – | – | $495k | $287k | 0% |
| campaign/1 | greedy | 1 | 100% | 0.30 | 0% | – | – | $517k | $266k | 0% |
| campaign/1 | builder | 1 | 100% | 0.30 | 0% | – | – | $620k | $137k | 0% |
| campaign/1 | builder-copy | 1 | 100% | 0.30 | 0% | – | – | $506k | $38k | 100% |
| campaign/1 | builder-opposite | 1 | 100% | 0.30 | 0% | – | – | $506k | $38k | 100% |
| campaign/2 | idle | 1 | 0% | – | 0% | – | – | $1,050k | $1,050k | 0% |
| campaign/2 | first-line | 1 | 0% | – | 0% | – | – | $691k | $691k | 0% |
| campaign/2 | reference | 1 | 100% | 0.40 | 0% | – | – | $216k | $151k | 0% |
| campaign/2 | greedy | 1 | 100% | 0.50 | 0% | – | – | $30k | $29k | 0% |
| campaign/2 | builder | 1 | 100% | 0.50 | 100% | – | – | -$1,218k | -$1,220k | 0% |
| campaign/2 | builder-copy | 1 | 100% | 0.50 | 100% | – | – | -$1,183k | -$1,183k | 100% |
| campaign/2 | builder-opposite | 1 | 100% | 0.50 | 100% | – | – | -$1,185k | -$1,185k | 100% |
| campaign/3 | idle | 1 | 0% | – | 0% | – | – | $1,650k | $1,650k | 0% |
| campaign/3 | first-line | 1 | 0% | – | 0% | – | – | $1,066k | $1,066k | 0% |
| campaign/3 | reference | 1 | 100% | 0.39 | 0% | – | – | $229k | $220k | 0% |
| campaign/3 | greedy | 1 | 100% | 0.49 | 0% | – | – | $62k | $56k | 0% |
| campaign/3 | builder | 1 | 100% | 0.49 | 100% | – | – | -$828k | -$840k | 0% |
| campaign/3 | builder-copy | 1 | 100% | 0.49 | 100% | – | – | -$1,853k | -$1,853k | 100% |
| campaign/3 | builder-opposite | 1 | 100% | 0.49 | 100% | – | – | -$1,855k | -$1,855k | 100% |
| campaign/4 | idle | 1 | 0% | – | 0% | – | – | $1,150k | $1,150k | 0% |
| campaign/4 | first-line | 1 | 0% | – | 0% | – | – | $650k | $650k | 0% |
| campaign/4 | reference | 1 | 100% | 0.38 | 0% | – | – | $35k | $14k | 0% |
| campaign/4 | greedy | 1 | 100% | 0.35 | 0% | – | – | $324k | $166k | 0% |
| campaign/4 | builder | 1 | 100% | 0.35 | 100% | – | – | -$292k | -$293k | 0% |
| campaign/4 | builder-copy | 1 | 100% | 0.35 | 100% | – | – | -$748k | -$748k | 100% |
| campaign/4 | builder-opposite | 1 | 100% | 0.35 | 100% | – | – | -$754k | -$754k | 100% |
| campaign/5 | idle | 1 | 0% | – | 0% | – | – | $1,500k | $1,500k | 0% |
| campaign/5 | first-line | 1 | 0% | – | 0% | – | – | $1,173k | $1,173k | 0% |
| campaign/5 | reference | 1 | 100% | 0.43 | 0% | – | – | $365k | $232k | 0% |
| campaign/5 | greedy | 1 | 100% | 0.47 | 0% | – | – | $170k | $145k | 0% |
| campaign/5 | builder | 1 | 100% | 0.47 | 100% | – | – | -$1,116k | -$1,116k | 100% |
| campaign/5 | builder-copy | 1 | 100% | 0.47 | 100% | – | – | -$1,280k | -$1,280k | 100% |
| campaign/5 | builder-opposite | 1 | 100% | 0.47 | 100% | – | – | -$1,267k | -$1,267k | 100% |
| campaign/6 | idle | 1 | 0% | – | 0% | – | – | $650k | $650k | 0% |
| campaign/6 | first-line | 1 | 0% | – | 0% | – | – | $490k | $486k | 0% |
| campaign/6 | reference | 1 | 100% | 0.40 | 0% | – | – | $182k | $14k | 0% |
| campaign/6 | greedy | 1 | 100% | 0.39 | 0% | – | – | $249k | $32k | 0% |
| campaign/6 | builder | 1 | 100% | 0.39 | 100% | – | – | -$254k | -$254k | 100% |
| campaign/6 | builder-copy | 1 | 100% | 0.39 | 100% | – | – | -$721k | -$721k | 100% |
| campaign/6 | builder-opposite | 1 | 100% | 0.39 | 100% | – | – | -$756k | -$756k | 100% |

Campaign stars (0–3) by level and bot:

| Level | idle | first-line | reference | greedy | builder | builder-copy | builder-opposite |
|---|---|---|---|---|---|---|---|
| campaign/1 | 0 | 0 | 3 | 3 | 3 | 3 | 3 |
| campaign/2 | 0 | 0 | 2 | 2 | 2 | 2 | 2 |
| campaign/3 | 0 | 0 | 2 | 2 | 2 | 2 | 2 |
| campaign/4 | 0 | 0 | 2 | 2 | 2 | 2 | 2 |
| campaign/5 | 0 | 0 | 2 | 2 | 2 | 2 | 2 |
| campaign/6 | 0 | 0 | 2 | 2 | 2 | 2 | 2 |

## How runs end

| Bot | Lost: goal | Lost: bankrupt | Lost: targets | Won | Missed targets (count) |
|---|---|---|---|---|---|
| idle | 20 | 0 | 0 | 0 | – |
| first-line | 20 | 0 | 0 | 0 | – |
| reference | 0 | 0 | 20 | 0 | Net worth of # (28); Every town you serve at Fair or better (13); Carry # riders (9) |
| greedy | 4 | 0 | 16 | 0 | Net worth of # (20); Every town you serve at Fair or better (13); Carry # riders (6) |
| builder | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6) |
| builder-copy | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6); Carry # riders (4) |
| builder-opposite | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6); Carry # riders (3) |

Year one's net-worth target, measured from the first morning after the goal:

| Bot | Runs | Gain asked (median) | Gain made (median) | Met |
|---|---|---|---|---|
| reference | 20 | $498k | $126k | 0 |
| greedy | 16 | $507k | $38k | 0 |
| builder | 6 | $494k | -$1,251k | 0 |
| builder-copy | 6 | $509k | -$2,048k | 0 |
| builder-opposite | 6 | $509k | -$1,584k | 0 |

## Cards (runs where the goal was won)

Each row: games where the card was held at the end, how many years those runs lasted, and how they ended. Cards are picked at random by the harness, so this shows each card's effect only roughly; run more seeds for firmer numbers.

| Card | Kind | Held | Median years | Bankrupt | Won |
|---|---|---|---|---|---|
| Track gang | perk | 1 | 2 | 0% | 0% |
| Investor | perk | 1 | 2 | 0% | 0% |
| Deferred maintenance | policy | 1 | 2 | 0% | 0% |
| Double shifts | policy | 1 | 2 | 0% | 0% |
| Bond issue | problem | 1 | 2 | 0% | 0% |
| Efficient engines | perk | 16 | 1 | 44% | 0% |
| Tax break | perk | 1 | 1 | 0% | 0% |
| Express fares | policy | 11 | 1 | 27% | 0% |
| Builders' merchant | policy | 1 | 1 | 0% | 0% |
| Rival coaches | problem | 10 | 1 | 50% | 0% |
| Land rent | problem | 5 | 1 | 60% | 0% |
| Mill quotas | problem | 12 | 1 | 50% | 0% |
| Hard bargain | problem | 13 | 1 | 0% | 0% |
| Season tickets | perk | 6 | 1 | 50% | 0% |
| Strict inspectors | problem | 6 | 1 | 50% | 0% |
| Freight contracts | perk | 10 | 0 | 60% | 0% |

## Where the money went (median per game)

| Mode | Bot | Fares | Freight | Running | Upkeep | Interest | Building |
|---|---|---|---|---|---|---|---|
| scenario/normal | first-line | $341k | $0k | $387k | $71k | $0k | $215k |
| scenario/normal | reference | $661k | $0k | $276k | $235k | $0k | $1,045k |
| scenario/normal | greedy | $559k | $0k | $276k | $233k | $0k | $909k |
| scenario/normal | builder | $661k | $79k | $1,282k | $404k | $103k | $1,957k |
| scenario/normal | builder-copy | $103k | $66k | $1,420k | $303k | $100k | $1,599k |
| scenario/normal | builder-opposite | $134k | $66k | $1,420k | $303k | $100k | $1,624k |
| run/heat0 | first-line | $95k | $0k | $108k | $21k | $0k | $215k |
| run/heat0 | reference | $828k | $0k | $268k | $259k | $0k | $1,045k |
| run/heat0 | greedy | $498k | $0k | $268k | $241k | $0k | $951k |
| run/heat0 | builder | $270k | $122k | $649k | $197k | $30k | $2,083k |
| run/heat0 | builder-copy | $60k | $73k | $914k | $228k | $48k | $1,697k |
| run/heat0 | builder-opposite | $75k | $75k | $914k | $228k | $45k | $1,697k |
| campaign/1 | first-line | $383k | $0k | $282k | $84k | $0k | $386k |
| campaign/1 | reference | $576k | $0k | $196k | $88k | $0k | $461k |
| campaign/1 | greedy | $639k | $0k | $196k | $89k | $0k | $483k |
| campaign/1 | builder | $977k | $581k | $569k | $125k | $0k | $749k |
| campaign/1 | builder-copy | $618k | $387k | $681k | $125k | $0k | $875k |
| campaign/1 | builder-opposite | $618k | $387k | $681k | $125k | $0k | $875k |
| campaign/2 | first-line | $316k | $0k | $355k | $79k | $0k | $241k |
| campaign/2 | reference | $534k | $0k | $244k | $207k | $0k | $895k |
| campaign/2 | greedy | $311k | $0k | $246k | $217k | $0k | $867k |
| campaign/2 | builder | $318k | $93k | $1,462k | $375k | $105k | $1,737k |
| campaign/2 | builder-copy | $17k | $56k | $1,485k | $283k | $105k | $1,433k |
| campaign/2 | builder-opposite | $16k | $56k | $1,485k | $283k | $105k | $1,433k |
| campaign/3 | first-line | $366k | $0k | $516k | $108k | $0k | $326k |
| campaign/3 | reference | $642k | $0k | $351k | $306k | $0k | $1,406k |
| campaign/3 | greedy | $338k | $0k | $353k | $288k | $0k | $1,284k |
| campaign/3 | builder | $544k | $411k | $1,682k | $462k | $105k | $2,185k |
| campaign/3 | builder-copy | $19k | $39k | $2,127k | $364k | $105k | $1,964k |
| campaign/3 | builder-opposite | $17k | $39k | $2,127k | $364k | $105k | $1,964k |
| campaign/4 | first-line | $327k | $0k | $412k | $96k | $0k | $319k |
| campaign/4 | reference | $576k | $0k | $314k | $252k | $0k | $1,122k |
| campaign/4 | greedy | $761k | $0k | $313k | $230k | $0k | $981k |
| campaign/4 | builder | $931k | $279k | $1,242k | $367k | $90k | $1,953k |
| campaign/4 | builder-copy | $363k | $232k | $1,439k | $322k | $90k | $1,642k |
| campaign/4 | builder-opposite | $357k | $232k | $1,439k | $322k | $90k | $1,642k |
| campaign/5 | first-line | $276k | $0k | $384k | $63k | $0k | $156k |
| campaign/5 | reference | $696k | $0k | $236k | $278k | $0k | $1,266k |
| campaign/5 | greedy | $557k | $0k | $237k | $310k | $0k | $1,341k |
| campaign/5 | builder | $473k | $66k | $1,401k | $455k | $105k | $2,194k |
| campaign/5 | builder-copy | $33k | $66k | $1,424k | $386k | $105k | $1,964k |
| campaign/5 | builder-opposite | $45k | $67k | $1,424k | $386k | $105k | $1,964k |
| campaign/6 | first-line | $320k | $0k | $274k | $49k | $0k | $157k |
| campaign/6 | reference | $604k | $0k | $192k | $180k | $0k | $634k |
| campaign/6 | greedy | $660k | $0k | $192k | $165k | $0k | $616k |
| campaign/6 | builder | $793k | $265k | $1,167k | $281k | $85k | $1,428k |
| campaign/6 | builder-copy | $171k | $184k | $1,263k | $232k | $95k | $1,136k |
| campaign/6 | builder-opposite | $165k | $155k | $1,263k | $232k | $95k | $1,136k |

## Do trains pay for themselves? (whole-game books, all games)

Running cost only: track and station upkeep come on top.

| Bot | Train | Count | Earning more than running cost | Median earned − running |
|---|---|---|---|---|
| first-line | passenger, 1 car | 46 | 33% | -$19k |
| reference | passenger, 1 car | 46 | 96% | $364k |
| greedy | passenger, 1 car | 46 | 89% | $223k |
| builder | passenger, 1 car | 46 | 85% | $209k |
| builder | freight, 2 cars | 74 | 14% | -$93k |
| builder | passenger, 2 cars | 71 | 3% | -$147k |
| builder-copy | passenger, 1 car | 149 | 9% | -$160k |
| builder-copy | freight, 2 cars | 75 | 3% | -$210k |
| builder-opposite | passenger, 1 car | 149 | 9% | -$154k |
| builder-opposite | freight, 2 cars | 76 | 3% | -$203k |

## Bad news players saw (games it appeared in)

- 166× — A coach company now runs from Oakridge: 20% fewer riders set out by train there until your service is Good
- 9× — Juniper Falls Cement Works has stopped work for a month: no Stone from there till it's back
- 9× — Oakridge Sawmill has stopped work for a month: no Timber from there till it's back
- 7× — Kingsbury Quarry has stopped work for a month: no Stone from there till it's back
- 6× — Stonebridge Quarry has stopped work for a month: no Stone from there till it's back
- 6× — Queensferry Sawmill has stopped work for a month: no Timber from there till it's back
- 3× — Dunmore Sawmill has stopped work for a month: no Timber from there till it's back
- 3× — Ivybridge Brickworks has stopped work for a month: no Stone from there till it's back
- 2× — Dunmore Timber Yard has stopped work for a month: no Timber from there till it's back

## Stuck trains

80 games had a train blocked or without a route for 6+ game hours. Did the game's news mention it? Check the bad-news list above.

- scenario/normal seed 1 (builder-copy): Train 2 blocked from day 4.1 for 198 h; Train 5 blocked from day 4.1 for 198 h; Train 6 blocked from day 5.1 for 174 h; Train 7 blocked from day 6.0 for 151 h → bankrupt
- scenario/normal seed 1 (builder-opposite): Train 2 blocked from day 4.0 for 199 h; Train 5 blocked from day 4.0 for 199 h; Train 6 blocked from day 5.1 for 174 h; Train 7 blocked from day 6.1 for 150 h → bankrupt
- scenario/normal seed 2 (builder-copy): Train 2 blocked from day 1.1 for 271 h; Train 3 blocked from day 1.1 for 270 h; Train 4 blocked from day 2.0 for 248 h; Train 5 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 2 (builder-opposite): Train 2 blocked from day 1.1 for 271 h; Train 3 blocked from day 1.1 for 271 h; Train 4 blocked from day 2.1 for 247 h; Train 5 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 3 (builder-copy): Train 2 blocked from day 1.1 for 270 h; Train 4 blocked from day 1.1 for 270 h; Train 6 blocked from day 2.0 for 248 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 3 (builder-opposite): Train 2 blocked from day 1.0 for 272 h; Train 4 blocked from day 1.0 for 272 h; Train 6 blocked from day 2.1 for 246 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 4 (builder-copy): Train 2 blocked from day 1.1 for 271 h; Train 4 blocked from day 1.1 for 271 h; Train 6 blocked from day 2.1 for 247 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 4 (builder-opposite): Train 2 blocked from day 1.2 for 268 h; Train 4 blocked from day 1.2 for 268 h; Train 6 blocked from day 2.2 for 244 h; Train 7 blocked from day 3.1 for 222 h → bankrupt
- scenario/normal seed 5 (builder-copy): Train 2 blocked from day 6.0 for 151 h; Train 6 blocked from day 6.0 for 151 h → bankrupt
- scenario/normal seed 5 (builder-opposite): Train 2 blocked from day 6.1 for 150 h; Train 6 blocked from day 6.1 for 150 h → bankrupt

## Bot notes (games each came up in)

- 230× first line built for #
- 168× joined …; # left
- 108× took a loan; loan now #
- 105× freight line … → …; # left
- 84× checklist pointer names no next town (#/# served)
- 71× bought another train like the first (# waiting); # left
- 46× reference network built, # left
- 42× the game warned: … # and … # share a line with nowhere to pass
- 37× bought another train like the first, run the other way (# waiting); # left
- 36× shuttle … ⇄ … (rating #); # left
- 32× can't join … yet: no route
- 15× shuttle … → … refused: no route
- 12× freight to … refused: route vanished after placing the station
- 12× freight to … refused: no route
- 5× shuttle … → … refused: route vanished after placing the station
- 4× shuttle train refused: … enough money: that costs # you have #
- 4× can't join … yet: short: needs #
- 4× no room for a second station in …
- 3× freight to … refused: short: needs #
- 1× shuttle … → … refused: … enough money: that costs # you have #

## The bots

- **idle**: Builds nothing. Checks that a do-nothing game ends cleanly at the deadline.
- **first-line**: Presses Build my first line, then does nothing: a stuck beginner.
- **reference**: Builds the generator's own plan (one line through every town, one train). The yardstick.
- **greedy**: Follows the checklist pointer town by town with the Track tool, extending one train's route.
- **builder**: Greedy to win the goal, then each morning: freight lines from factories, and a separate shuttle line for any poorly served town; borrows up to $1M.
- **builder-copy**: Like builder, but adds trains with Buy another like this on the one line, the obvious button for a new player.
- **builder-opposite**: Like builder-copy, but runs every other added train the other way along the single track.
