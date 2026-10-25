# Carnegie playtest report

2026-10-25 · commit `57aab03` · 322 games · seeds 1–20

## Red flags

- **Reference plan lost the goal** on campaign/2 seed 68: the generator promises every map can be won this way.
- **Reference plan lost the goal** on campaign/3 seed 50 (bankrupt): the generator promises every map can be won this way.
- **Reference plan lost the goal** on campaign/4 seed 17: the generator promises every map can be won this way.
- **Reference plan lost the goal** on campaign/5 seed 94: the generator promises every map can be won this way.
- **Reference plan lost the goal** on campaign/6 seed 19: the generator promises every map can be won this way.

## Outcomes

| Mode | Bot | Games | Goal won | Median win day | Bankrupt | Run won | Median years | Median end cash | Lowest cash (median) | Stuck trains |
|---|---|---|---|---|---|---|---|---|---|---|
| scenario/normal | idle | 20 | 0% | – | 0% | – | – | $1,250k | $1,250k | 0% |
| scenario/normal | first-line | 20 | 0% | – | 0% | – | – | $916k | $916k | 0% |
| scenario/normal | reference | 20 | 100% | 0.39 | 5% | – | – | $293k | $175k | 0% |
| scenario/normal | greedy | 20 | 75% | 0.40 | 0% | – | – | $375k | $257k | 0% |
| scenario/normal | builder | 20 | 75% | 0.40 | 65% | – | – | -$502k | -$504k | 0% |
| scenario/normal | builder-copy | 20 | 75% | 0.40 | 70% | – | – | -$846k | -$846k | 75% |
| scenario/normal | builder-opposite | 20 | 75% | 0.40 | 70% | – | – | -$836k | -$836k | 75% |
| run/heat0 | idle | 20 | 0% | – | 0% | 0% | 0 | $1,750k | $1,250k | 0% |
| run/heat0 | first-line | 20 | 0% | – | 0% | 0% | 0 | $1,526k | $1,046k | 0% |
| run/heat0 | reference | 20 | 100% | 0.39 | 0% | 0% | 1 | $826k | $589k | 0% |
| run/heat0 | greedy | 20 | 80% | 0.40 | 0% | 0% | 1 | $1,163k | $690k | 0% |
| run/heat0 | builder | 20 | 80% | 0.40 | 55% | 0% | 0 | -$7k | -$90k | 5% |
| run/heat0 | builder-copy | 20 | 80% | 0.40 | 65% | 0% | 0 | -$228k | -$228k | 80% |
| run/heat0 | builder-opposite | 20 | 80% | 0.40 | 65% | 0% | 0 | -$227k | -$227k | 80% |
| campaign/1 | idle | 1 | 0% | – | 0% | – | – | $750k | $750k | 0% |
| campaign/1 | first-line | 1 | 0% | – | 0% | – | – | $381k | $349k | 0% |
| campaign/1 | reference | 1 | 100% | 0.29 | 0% | – | – | $495k | $287k | 0% |
| campaign/1 | greedy | 1 | 100% | 0.30 | 0% | – | – | $517k | $266k | 0% |
| campaign/1 | builder | 1 | 100% | 0.30 | 0% | – | – | $620k | $137k | 0% |
| campaign/1 | builder-copy | 1 | 100% | 0.30 | 0% | – | – | $564k | $91k | 100% |
| campaign/1 | builder-opposite | 1 | 100% | 0.30 | 0% | – | – | $633k | $137k | 100% |
| campaign/2 | idle | 1 | 0% | – | 0% | – | – | $800k | $800k | 0% |
| campaign/2 | first-line | 1 | 0% | – | 0% | – | – | $357k | $357k | 0% |
| campaign/2 | reference | 1 | 0% | – | 0% | – | – | $397k | $106k | 0% |
| campaign/2 | greedy | 1 | 100% | 4.61 | 0% | – | – | $467k | $132k | 0% |
| campaign/2 | builder | 1 | 100% | 4.61 | 0% | – | – | $337k | $107k | 0% |
| campaign/2 | builder-copy | 1 | 100% | 4.61 | 100% | – | – | -$503k | -$503k | 100% |
| campaign/2 | builder-opposite | 1 | 100% | 4.61 | 100% | – | – | -$499k | -$499k | 100% |
| campaign/3 | idle | 1 | 0% | – | 0% | – | – | $750k | $750k | 0% |
| campaign/3 | first-line | 1 | 0% | – | 0% | – | – | $112k | $112k | 0% |
| campaign/3 | reference | 1 | 0% | – | 100% | – | – | -$254k | -$254k | 0% |
| campaign/3 | greedy | 1 | 0% | – | 100% | – | – | -$46k | -$46k | 0% |
| campaign/3 | builder | 1 | 0% | – | 100% | – | – | -$46k | -$46k | 0% |
| campaign/3 | builder-copy | 1 | 0% | – | 100% | – | – | -$46k | -$46k | 0% |
| campaign/3 | builder-opposite | 1 | 0% | – | 100% | – | – | -$46k | -$46k | 0% |
| campaign/4 | idle | 1 | 0% | – | 0% | – | – | $750k | $750k | 0% |
| campaign/4 | first-line | 1 | 0% | – | 0% | – | – | $249k | $249k | 0% |
| campaign/4 | reference | 1 | 0% | – | 0% | – | – | $16k | $16k | 0% |
| campaign/4 | greedy | 1 | 0% | – | 0% | – | – | $313k | $227k | 0% |
| campaign/4 | builder | 1 | 0% | – | 0% | – | – | $313k | $227k | 0% |
| campaign/4 | builder-copy | 1 | 0% | – | 0% | – | – | $313k | $227k | 0% |
| campaign/4 | builder-opposite | 1 | 0% | – | 0% | – | – | $313k | $227k | 0% |
| campaign/5 | idle | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/5 | first-line | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/5 | reference | 1 | 0% | – | 0% | – | – | $368k | $120k | 0% |
| campaign/5 | greedy | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/5 | builder | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/5 | builder-copy | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/5 | builder-opposite | 1 | 0% | – | 0% | – | – | $900k | $900k | 0% |
| campaign/6 | idle | 1 | 0% | – | 0% | – | – | $400k | $400k | 0% |
| campaign/6 | first-line | 1 | 0% | – | 0% | – | – | $104k | $104k | 0% |
| campaign/6 | reference | 1 | 0% | – | 0% | – | – | $219k | $219k | 0% |
| campaign/6 | greedy | 1 | 0% | – | 0% | – | – | $104k | $104k | 0% |
| campaign/6 | builder | 1 | 0% | – | 0% | – | – | $104k | $104k | 0% |
| campaign/6 | builder-copy | 1 | 0% | – | 0% | – | – | $104k | $104k | 0% |
| campaign/6 | builder-opposite | 1 | 0% | – | 0% | – | – | $104k | $104k | 0% |

Campaign stars (0–3) by level and bot:

| Level | idle | first-line | reference | greedy | builder | builder-copy | builder-opposite |
|---|---|---|---|---|---|---|---|
| campaign/1 | 0 | 0 | 3 | 3 | 3 | 3 | 3 |
| campaign/2 | 0 | 0 | 0 | 2 | 2 | 2 | 2 |
| campaign/3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| campaign/4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| campaign/5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| campaign/6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

## How runs end

| Bot | Lost: goal | Lost: bankrupt | Lost: targets | Won | Missed targets (count) |
|---|---|---|---|---|---|
| idle | 20 | 0 | 0 | 0 | – |
| first-line | 20 | 0 | 0 | 0 | – |
| reference | 0 | 0 | 20 | 0 | Net worth of # (28); Every town you serve at Fair or better (13); Carry # riders (9) |
| greedy | 4 | 0 | 16 | 0 | Net worth of # (20); Every town you serve at Fair or better (13); Carry # riders (6) |
| builder | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6) |
| builder-copy | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6); Carry # riders (4) |
| builder-opposite | 4 | 10 | 6 | 0 | Net worth of # (6); Every town you serve at Fair or better (6); Carry # riders (4) |

Year one's net-worth target, measured from the first morning after the goal:

| Bot | Runs | Gain asked (median) | Gain made (median) | Met |
|---|---|---|---|---|
| reference | 20 | $498k | $126k | 0 |
| greedy | 16 | $507k | $38k | 0 |
| builder | 6 | $494k | -$1,252k | 0 |
| builder-copy | 6 | $509k | -$2,049k | 0 |
| builder-opposite | 6 | $509k | -$2,049k | 0 |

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
| Rival coaches | problem | 10 | 1 | 60% | 0% |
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
| scenario/normal | builder | $613k | $79k | $1,282k | $404k | $103k | $1,957k |
| scenario/normal | builder-copy | $100k | $70k | $1,420k | $303k | $100k | $1,599k |
| scenario/normal | builder-opposite | $95k | $68k | $1,420k | $303k | $100k | $1,599k |
| run/heat0 | first-line | $95k | $0k | $108k | $21k | $0k | $215k |
| run/heat0 | reference | $828k | $0k | $268k | $259k | $0k | $1,045k |
| run/heat0 | greedy | $498k | $0k | $268k | $241k | $0k | $951k |
| run/heat0 | builder | $285k | $124k | $667k | $223k | $30k | $2,083k |
| run/heat0 | builder-copy | $54k | $73k | $914k | $228k | $48k | $1,697k |
| run/heat0 | builder-opposite | $57k | $75k | $914k | $228k | $48k | $1,697k |
| campaign/1 | first-line | $383k | $0k | $282k | $84k | $0k | $386k |
| campaign/1 | reference | $576k | $0k | $196k | $88k | $0k | $461k |
| campaign/1 | greedy | $639k | $0k | $196k | $89k | $0k | $483k |
| campaign/1 | builder | $977k | $581k | $569k | $125k | $0k | $749k |
| campaign/1 | builder-copy | $618k | $387k | $660k | $125k | $0k | $833k |
| campaign/1 | builder-opposite | $618k | $387k | $623k | $125k | $0k | $791k |
| campaign/2 | first-line | $222k | $0k | $355k | $75k | $0k | $235k |
| campaign/2 | reference | $969k | $0k | $355k | $238k | $0k | $692k |
| campaign/2 | greedy | $998k | $0k | $344k | $225k | $0k | $665k |
| campaign/2 | builder | $1,026k | $188k | $1,044k | $302k | $60k | $1,235k |
| campaign/2 | builder-copy | $486k | $153k | $1,441k | $279k | $80k | $1,143k |
| campaign/2 | builder-opposite | $490k | $153k | $1,441k | $279k | $80k | $1,143k |
| campaign/3 | first-line | $266k | $0k | $516k | $86k | $0k | $302k |
| campaign/3 | reference | $0k | $0k | $0k | $274k | $0k | $730k |
| campaign/3 | greedy | $565k | $0k | $516k | $217k | $0k | $628k |
| campaign/3 | builder | $565k | $0k | $516k | $217k | $0k | $628k |
| campaign/3 | builder-copy | $565k | $0k | $516k | $217k | $0k | $628k |
| campaign/3 | builder-opposite | $565k | $0k | $516k | $217k | $0k | $628k |
| campaign/4 | first-line | $407k | $0k | $441k | $109k | $0k | $359k |
| campaign/4 | reference | $0k | $0k | $0k | $200k | $0k | $534k |
| campaign/4 | greedy | $707k | $0k | $441k | $169k | $0k | $522k |
| campaign/4 | builder | $707k | $0k | $441k | $169k | $0k | $522k |
| campaign/4 | builder-copy | $707k | $0k | $441k | $169k | $0k | $522k |
| campaign/4 | builder-opposite | $707k | $0k | $441k | $169k | $0k | $522k |
| campaign/5 | first-line | $0k | $0k | $0k | $0k | $0k | $0k |
| campaign/5 | reference | $854k | $0k | $338k | $213k | $0k | $775k |
| campaign/5 | greedy | $0k | $0k | $0k | $0k | $0k | $0k |
| campaign/5 | builder | $0k | $0k | $0k | $0k | $0k | $0k |
| campaign/5 | builder-copy | $0k | $0k | $0k | $0k | $0k | $0k |
| campaign/5 | builder-opposite | $0k | $0k | $0k | $0k | $0k | $0k |
| campaign/6 | first-line | $283k | $0k | $308k | $69k | $0k | $202k |
| campaign/6 | reference | $0k | $0k | $0k | $73k | $0k | $108k |
| campaign/6 | greedy | $283k | $0k | $308k | $69k | $0k | $202k |
| campaign/6 | builder | $283k | $0k | $308k | $69k | $0k | $202k |
| campaign/6 | builder-copy | $283k | $0k | $308k | $69k | $0k | $202k |
| campaign/6 | builder-opposite | $283k | $0k | $308k | $69k | $0k | $202k |

## Do trains pay for themselves? (whole-game books, all games)

Running cost only: track and station upkeep come on top.

| Bot | Train | Count | Earning more than running cost | Median earned − running |
|---|---|---|---|---|
| first-line | passenger, 1 car | 45 | 31% | -$19k |
| reference | passenger, 1 car | 43 | 95% | $377k |
| greedy | passenger, 1 car | 45 | 89% | $219k |
| builder | passenger, 1 car | 45 | 89% | $187k |
| builder | freight, 2 cars | 65 | 15% | -$81k |
| builder | passenger, 2 cars | 64 | 3% | -$150k |
| builder-copy | passenger, 1 car | 136 | 11% | -$158k |
| builder-copy | freight, 2 cars | 66 | 3% | -$206k |
| builder-opposite | passenger, 1 car | 135 | 11% | -$159k |
| builder-opposite | freight, 2 cars | 66 | 3% | -$206k |

## Bad news players saw (games it appeared in)

- 157× — A coach company now runs from Oakridge: 20% fewer riders set out by train there until your service is Good
- 9× — Juniper Falls Cement Works has stopped work for a month: no Stone from there till it's back
- 6× — Stonebridge Quarry has stopped work for a month: no Stone from there till it's back
- 6× — Oakridge Sawmill has stopped work for a month: no Timber from there till it's back
- 6× — Queensferry Sawmill has stopped work for a month: no Timber from there till it's back
- 3× — Dunmore Timber Yard has stopped work for a month: no Timber from there till it's back
- 3× — Kingsbury Quarry has stopped work for a month: no Stone from there till it's back
- 3× — Dunmore Sawmill has stopped work for a month: no Timber from there till it's back

## Stuck trains

67 games had a train blocked or without a route for 6+ game hours. Did the game's news mention it? Check the bad-news list above.

- scenario/normal seed 1 (builder-copy): Train 2 blocked from day 4.1 for 198 h; Train 5 blocked from day 4.1 for 198 h; Train 6 blocked from day 5.0 for 175 h; Train 7 blocked from day 6.0 for 151 h → bankrupt
- scenario/normal seed 1 (builder-opposite): Train 2 blocked from day 4.0 for 199 h; Train 5 blocked from day 4.0 for 199 h; Train 6 blocked from day 5.0 for 175 h; Train 7 blocked from day 6.1 for 150 h → bankrupt
- scenario/normal seed 2 (builder-copy): Train 3 blocked from day 1.0 for 272 h; Train 2 blocked from day 1.1 for 271 h; Train 4 blocked from day 2.0 for 248 h; Train 5 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 2 (builder-opposite): Train 2 blocked from day 1.1 for 270 h; Train 3 blocked from day 1.1 for 270 h; Train 4 blocked from day 2.0 for 248 h; Train 5 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 3 (builder-copy): Train 4 blocked from day 1.1 for 271 h; Train 2 blocked from day 1.1 for 270 h; Train 6 blocked from day 2.0 for 248 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 3 (builder-opposite): Train 2 blocked from day 1.0 for 272 h; Train 4 blocked from day 1.0 for 272 h; Train 6 blocked from day 2.0 for 248 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 4 (builder-copy): Train 2 blocked from day 1.1 for 271 h; Train 4 blocked from day 1.1 for 271 h; Train 6 blocked from day 2.0 for 248 h; Train 7 blocked from day 3.0 for 224 h → bankrupt
- scenario/normal seed 4 (builder-opposite): Train 2 blocked from day 1.2 for 269 h; Train 4 blocked from day 1.2 for 268 h; Train 6 blocked from day 2.2 for 244 h; Train 7 blocked from day 3.1 for 222 h → bankrupt
- scenario/normal seed 5 (builder-copy): Train 2 blocked from day 6.0 for 151 h; Train 6 blocked from day 6.0 for 151 h → bankrupt
- scenario/normal seed 5 (builder-opposite): Train 2 blocked from day 6.1 for 150 h; Train 6 blocked from day 6.1 for 150 h → bankrupt

## Bot notes (games each came up in)

- 225× first line built for #
- 160× joined …; # left
- 96× took a loan; loan now #
- 93× freight line … → …; # left
- 76× checklist pointer names no next town (#/# served)
- 62× bought another train like the first (# waiting); # left
- 43× reference network built, # left
- 34× the game warned: … # and … # share a line with nowhere to pass
- 33× bought another train like the first, run the other way (# waiting); # left
- 32× shuttle … ⇄ … (rating #); # left
- 32× can't join … yet: no route
- 16× can't join … yet: short: needs #
- 12× freight to … refused: route vanished after placing the station
- 12× shuttle … → … refused: no route
- 12× freight to … refused: no route
- 5× shuttle … → … refused: route vanished after placing the station
- 5× first line refused: … two towns are on the same side of the main line
- 4× shuttle train refused: … enough money: that costs # you have #
- 4× no room for a second station in …
- 3× freight to … refused: short: needs #

## The bots

- **idle**: Builds nothing. Checks that a do-nothing game ends cleanly at the deadline.
- **first-line**: Presses Build my first line, then does nothing: a stuck beginner.
- **reference**: Builds the generator's own plan (one line through every town, one train). The yardstick.
- **greedy**: Follows the checklist pointer town by town with the Track tool, extending one train's route.
- **builder**: Greedy to win the goal, then each morning: freight lines from factories, and a separate shuttle line for any poorly served town; borrows up to $1M.
- **builder-copy**: Like builder, but adds trains with Buy another like this on the one line, the obvious button for a new player.
- **builder-opposite**: Like builder-copy, but runs every other added train the other way along the single track.
