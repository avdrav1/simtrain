# SimTrain

Isometric railway and city-growth sim. TypeScript + PixiJS, runs in the browser. Inspired by Artdink's *A-Train* series; not affiliated with it.

```bash
pnpm install
pnpm dev        # http://localhost:5173  (?seed=N starts a new game on map N; ?showcase or ?showcase=developed, optionally with &seed=N and &money=N or &money=free, starts one to watch)
pnpm test
pnpm typecheck
```

Live at **https://simtrain.pages.dev** (Cloudflare Pages, direct upload). **Every push to `master` deploys**: the GitHub Actions workflow in `.github/workflows/deploy.yml` typechecks, tests, builds and uploads `dist/` as the production deployment, using the `CLOUDFLARE_API_TOKEN` (Cloudflare Pages: Edit) and `CLOUDFLARE_ACCOUNT_ID` repository secrets. It can also be re-run by hand from the Actions tab.

To deploy from your own machine instead:

```bash
pnpm exec wrangler login --scopes account:read user:read pages:write --use-keyring   # once per machine
pnpm deploy:pages   # tests, builds, uploads dist/ as the production deployment
```

Release notes for players live at **https://simtrain.pages.dev/notes/**, built from `notes/index.html`. Every release that players will notice gets an entry at the top: a plain-language title, the date, what changed in the game, and whether saved games carry over (they don't when the save version changes). The full release checklist is in `CLAUDE.md`.

## The goal: connect the towns

Every new game places five towns, two factories and the railway's main line, which runs off the map at both ends. Where an island of at least 40 tiles lies within 8 tiles of water of the mainland and has room, one of the towns stands on it, so that map needs a bridge; the factories, the main line and the other towns are on the mainland. `&islands` on any link (or **Island town** in the New scenario dialog) asks for such a map: the generator looks on from the seed for one with an island town, and says so if there is none nearby. Link the towns by rail before the end of May, Year 1 (the fifth game day; see *Years*).

- A town counts as **connected** once one of your trains runs between it and another town: it arrives at that town's station having last called at a different town. Passenger and freight trains both count.
- There are two kinds of station. **Passenger** trains stop only at passenger stations and **freight** trains only at freight stations.
- A station **serves** a town when any platform tile is within 4 tiles of the town centre. The Station tool outlines that area, and the station takes the town's name ("Kingsbury", or "Kingsbury Freight" for a freight station).
- Houses, factories and freight yards block track and stations.
- **Money:** you start with about enough for a first line and a train; fares and freight pay for the rest (see *Passengers and money*). Track costs $5,000 per new tile-to-tile connection, plus $2,000 for each wooded tile cleared. **Tunnels:** mountains take track only as a tunnel: straight through, from open ground to open ground, at $60,000 for each connection into or through a mountain tile, $400 a day to keep; no station, signal, yard, house or business goes on a mountain. **Rough ground:** track over hill, rock or marsh costs $4,000, $3,000 or $3,000 a tile extra, once per tile; marsh adds $100 a day to the tile's upkeep, and neither towns nor businesses build on it. **The land** (`src/sim/terrain.ts`): on top of the original water and woods, a second noise stream adds ranges of mountains along ridges with hills round them, patches of rock, marsh within two tiles of water, and two rivers winding from one edge towards the other round the mountains. Towns and factories stand on firm ground only; the generator's paths tunnel as they bridge (at most 10 tiles, each counted as 10 steps). Saves from before keep their land. **Bridges:** track can be dragged straight across water from land to land, at $40,000 for each connection onto or across water; a bridge can't turn, end, branch or be crossed on the water, and carries no station, signal or business. Bridge tiles cost $500 a day to keep, against $100 for track. A passenger station is $50,000, a freight station $70,000 with its yard. A train's price depends on its model (see *Train models*): a Local or Hauler, the first models, is $60,000 + $40,000 per car. Selling a train refunds half its price; demolition is free and refunds nothing. Anything you can't afford is refused.
- **Losing:** the deadline passes with towns unconnected, or the company goes bankrupt: in the red at two midnights in a row while the goal is in play. After the goal is won the game carries on as a business.
- **Every map can be won.** The generator builds a simple reference network (one station per town, one line, one train, kept off the main line but for one crossing, as yours must be) on a scratch copy, runs it alongside the Main Line train, its train out along the line and back, and checks that it wins in time. The funds are the least multiple of its cost (from 1.15×, in steps of 0.1) with which it wins and is still out of the red at the deadline, fares, running costs and upkeep included.
- After you win or lose you can keep playing the same map without a goal.

## Materials, freight and growing towns

Freight is optional for the goal. Materials come from the factories on the map, and from off the map by the railway's main line. Delivered to a town's freight station, they build the town up.

- A **freight station** has a **yard**: three tiles of open ground beside the platform where its stockpile sits. Choose **Freight station** in the Station tool; `R` cycles the platform direction and which side the yard is on. The yard must fit on dry land clear of houses, factories, track and other stations; any woods there are cleared free. Bulldozing a yard tile removes its station.
- There are two **cargoes**. **Timber** comes from sawmills and timber yards, **Stone** from quarries, brickworks and cement works; the main line brings both, by turns. A yard holds each separately, up to 200 t of each. A freight train carries one cargo at a time: at a Load stop it tops up what it carries, or, empty, takes whichever cargo the yard holds most of. Old saves split a yard's stock half and half and count a train's load as Timber.
- A **factory** makes 10 t of its cargo at the top of every game hour. The output goes into the yard of each freight station that **collects** from it: any platform tile within 3 tiles of the factory. The Station tool outlines that area in orange. A freight station that only collects from a factory takes the factory's name.
- A yard holds 200 t of each cargo. When every collecting yard is full of it, the factory's output is lost. Clicking a factory shows where its output goes.
- Pick **Freight** next to the car count with the Train tool to place a freight train. Each car holds 20 t on a Hauler, 35 t on a Heavy hauler.
- Each stop on a freight train's timetable says **Load**, **Unload** or neither. While the train stands at a Load stop it takes materials from the yard until it is full. At an Unload stop it puts its load into the yard until the yard is full, and keeps whatever doesn't fit. Both carry on for the whole dwell, so a long dwell at a Load stop picks up new output.
- **Towns grow** from the materials in their freight stations' yards. Every 15 game minutes each town takes one building job it can pay for: a new house next to its existing ones costs 10 t, and adding a storey costs 10 t × the new height, up to 4 storeys. New houses and first and second storeys are built of Timber, or of Stone when the town hasn't enough Timber; third and fourth storeys need Stone. Each town has an outline of its own (`townReach` in `src/sim/growth.ts`): about 7½ tiles out on average, stretched one way up to 1.6 times its width at an angle, with a few lobes and bays, all worked out from the town itself, so it needs nothing saved. Towns build only inside it, and in their station districts (below), tallest in the middle (4 storeys in the inner 30% of the way out, 3 to 50%, 2 to 75%, then 1), give or take a storey here and there for an uneven skyline. They fill in from the middle out, but with a small fixed nudge for each tile so the edge grows raggedly; tiles within 2 of a station, and next to your track, go sooner; hills go later; and about one tile in twenty is left open as a park or garden.
- **Station districts:** a town can also build within 5 tiles (straight line, `DISTRICT_RADIUS`) of any of its passenger platforms, past its outline, still next to its existing buildings. There a tile counts as nearer the middle the closer it is to a platform (`districtReach`), and may stand 4 storeys within 1.5 tiles of one, 3 within 2.5, 2 within 3.5, else 1 (`districtLevel`), so the tallest buildings crowd round the station. Within 2 tiles of a platform, new buildings lean to shops and workplaces. Bulldozing a station leaves its district standing. A shrinking town knocks down its district's houses before others, as they lie furthest out.
- The **main line** crosses the map between an exit on each of two opposite edges, as in A-Train. It belongs to the railway alone: its track can't be bulldozed, your track can't join it, branch off it or end on it, and you can't build stations on it. Your track may cross it, square across a straight piece; trains go straight over such a crossing, and the railway's train never leaves the main line.
- The railway's **Main Line** train (grey, 3 cars) comes in from each end in turn, full of materials, and unloads them at the **depot**, a freight station on the main line near the towns. It stands there 10 minutes each time. They go straight on to any **interchange**: a freight station of yours with a platform tile within 3 tiles of the depot's platform, outlined in blue while the Station tool is selected. The depot's stock is shared evenly between interchanges as far as their yards have room; with none, it stays at the depot (and builds up the town the depot serves, if it serves one). An interchange not serving a town or factory is named after the depot ("Main Line Interchange"). Every generated map leaves room for one beside the depot. The Main Line train is free and runs itself; you can't sell it or change its timetable, and the depot can't be removed.
- Your trains can't use the main line: the Train tool won't place them at the depot or the exits, and timetables won't take those stations. At an exit the railway's train leaves the map and comes back 60 minutes later full of materials, waiting off the map if a train is standing there. Exits can't be bulldozed. Games saved before this rule had any of your trains standing on the main line sold, at the usual refund, when loaded, and stops there taken off timetables.
- Bulldozing a station loses its stockpile. Selling a train loses its load.
- **On the map**, materials are cubes, as in A-Train, brown for Timber and pale grey for Stone: one per 10 t, stacked on the station's yard, with the exact tonnage above the station's name. Freight wagons carry their load as cubes too.
- **Buildings** look different by height: one storey is a house with a pitched roof (some with chimneys), two a terrace or small block, three a brick or stone block (some L-shaped) with plant on the roof, four a tower on a podium or with a setback, some with a mast. Shops are flat-roofed blocks with a glazed front under a coloured awning; workplaces are workshops with sawtooth roofs up to two storeys and glass office blocks above. Shapes, sizes and colours vary from tile to tile but never change for a given building (`src/render/buildings.ts`).
- **Land use:** each town building is a home, a shop or a workplace, fixed when it is built by the town and the tile (`landUse` in `src/sim/growth.ts`): mostly homes, with shops and workplaces gathering in the middle (about 20% each where reach is under 0.3, 10% and 15% out to 0.6, no workplaces and 10% shops beyond). Each town leans a little toward jobs or homes, and its centre tile is always a home. Raising a building keeps its use.

## Passengers and money

Numbers live in `src/sim/economy.ts`; they are balance choices, and the tests pin behaviour rather than values.

- **Residents:** each storey of a town's homes has room for 15 people (`PEOPLE_PER_STOREY`), but a town's people (`Town.residents`) are counted apart from its room for them. Every hour each town closes 2% of the gap (at least one person) to a target share of its homes (`occupancyTarget` in `src/sim/economy.ts`): with no passenger station, 72% + 10% × employment; otherwise 57% + 30% × its service rating + 10% × the share of 3 towns its riders can reach + 10% × employment (at most 100%). A new town starts at 82%. A town that loses a storey loses anyone who no longer has a home. The town panel shows people, homes and jobs, and whether people are moving in or out.
- **Jobs and commuters:** half a town's people work (`WORKER_SHARE`). Jobs (`World.jobs`) are 15 to each storey of its shops and workplaces, plus 20, 30 or 80 at each of the player's shops, hotels and offices there, plus 60 at each open factory it is the nearest town to (factory output doesn't depend on them). Workers take jobs in town first. Those left over commute to the towns their riders can reach that have jobs left open and a way back, shared by open jobs over distance (a change counting half), and capped so no town takes in more than its open jobs (`World.commutes`). Employment, the share of a town's workers with a job in town or by train, feeds its target above.
- **Migration:** at each midnight, people move from a town to each town its riders can reach whose target share (above) is higher by more than 0.02: 25% of its people × the difference, split evenly across the towns it reaches (`migrate` in `src/sim/world.ts`). Moves never take a town below 40% of its homes (`OCCUPANCY_FLOOR`) or another past its homes. The hourly drift keeps pulling each town back toward its own target, so a poorly served town settles below it and a well-served one above. A move of at least 10 people and 5% of the town is announced; the town panel shows last night's moves.
- **Riders:** every game hour a town with a passenger station sends 2.5% of its people on other trips (shopping, visits) to its passenger stations, shared between them, rounded up: half as many overnight (22:00–06:00, `leisureFactor`). On top come **commuters**: each day's flow rides out 15%, 45% and 40% in the hours from 06:00, 07:00 and 08:00, and home in the same shares from 16:00 (`COMMUTE_OUT`, `COMMUTE_BACK`), bound for their work or home town; the clock turns amber in the rush hours 07:00–09:00 and 17:00–19:00. Commuters going home aren't tracked one by one: the evening flow is the morning flow sent back. A station holds 300; more go home at once.
- **Demand:** a town sends riders in proportion to its people up to 300 people; beyond that riders grow as people to the power 0.7 (`travellers` in `src/sim/economy.ts`), so a city of 2,500 sends about half as many per head.
- **Changing trains:** riders can make one change. Where no train of yours links two towns but one line and another both call in a third town, riders are bound across it with a change there (`World.routes`, the nearest such town where there are several, a change on the spot counting as `TRANSFER_WALK` tiles nearer than a walk). They get off at the first line's station in that town and wait for the second there, or, if no train from there goes on to their town, walk to the passenger station in the town that one does (`World.changeStation`). A journey with a change draws half the riders a straight one would (`TRANSFER_APPEAL`). They ride the first train to the change, get off without arriving (no business takings), pay that leg's fare, and wait there for a train to their town, paying again for that leg. Riders whose train stops calling at their change get off at its next stop and wait there instead.
- **Wear** (`src/sim/wear.ts`): each full year since a train was built or overhauled adds 10% to its running costs, up to 50%. Each hour on the move it may break down, a chance of 0.6% for each year of age up to 4% (rolled from the train and the hour, so the same every run): it stands where it is for 90 minutes, holding up trains behind it, and the repair costs 3% of its price. A train's panel shows its age and reliability; **Overhaul** (Tools) costs 40% of its price and makes it as good as new, as does changing its model. Lines show **Broken down**, and **Wearing out** from three years. Trains from older saves count as new.
- **Destinations:** riders are bound for a particular town, among the towns a passenger train of yours calls at as well as theirs (or one change away), shared by population over straight-line distance (bigger and nearer towns draw more; whole riders by largest remainder, no randomness). With no such town yet they take any train to another town, as riders from games saved before destinations do. The station panel lists who is waiting for where.
- Riders wait on the platform, oldest first, and **give up after 5 game hours** (2½ real minutes at 1×). Those count against the town.
- A passenger train standing at a stop lets off riders bound for this town, then takes the longest-waiting riders it can, as many as its seats allow (40 a car on a Local): those bound for a town it calls at before it next comes back to this one. On an out-and-back line that is the way towards their town. They stay aboard through other towns, get off at their own and pay **$40 + $3.20 a tile**, straight line between the station they boarded at and this one. A train that leaves full counts only riders it could have taken as left behind.
- **Costs:** a train that isn't idle costs its model's running cost each game hour: $1,000 + $600 a car for a Local or Hauler, more as it ages (see *Wear*). At midnight, upkeep is $100 a tile of your track and $2,000 a station (the main line and its stations are the railway's). Towns pay $400 a tonne for materials your freight trains unload at their freight stations, so a factory line delivering its factory's full output (240 t a day) pays for a 3-car freight train with something to spare.
- **Loans** come in $500,000 steps up to $2,000,000, at 1% interest a day, from the Finances panel (tap your money). Finances shows today's and yesterday's fares, freight, running costs, upkeep and interest, and the running profit.
- **Service rating:** each town with a passenger station has a rating from 0 to 1, starting at 0.5. Each hour with riders served or lost it moves a fifth of the way towards that hour's score: the share served, less up to half for long waits. Good is 0.7 and up, Fair 0.4 and up, Poor below.
- The rating sets the **pace of building**: Good builds a job every 15 minutes (with materials), Fair or no passenger station every 30, Poor not at all. Below 0.2 for 12 hours, a town loses a storey every 2 hours, tallest and outermost first, never below the storeys it started with.
- **Day and night:** the map shades from day (07:00–17:00) through dusk to night (21:00–05:00) and back through dawn; town windows light up after dark (`src/render/daylight.ts`). Labels and tool previews are never shaded. Game menu → **Night shading** turns it off; the choice is remembered in the browser.
- **On the map**, waiting riders stand on the platform, one figure per 5 up to 18, green, amber and then red as they near giving up; a dot above each town's name shows its service. Tap a town's houses for its people, riders and growth.
- **Lines:** every train runs a line of its own, and keeps a tally of today and yesterday (`TrainDay` in `src/sim/economy.ts`): round trips, departures, riders carried and boarded with the minutes they had waited, riders left behind when it left a stop full, tonnes loaded and delivered, how full it left its stops (freight: its Load stops only), fares or freight pay, running costs, and riders or tonnes on and off at each stop. Game menu → **Reports** opens as a wide sheet over the map (the checklist and overview step aside while it is open; train, station and town panels stay at the side). **Lines** lists every line with what it carried, how full it ran, the wait, the profit and a verdict, in Passenger and Freight sections that fold, each with its total carried and profit. Each line shows its route by its ends ("Larkspur → Ashford · 5 stops"), and a wait as "1h 05". Chips above count the lines with each verdict; tap one to show only those. Tap a column heading to sort by it; by default lines needing a look come first, biggest losses first among them (`compareLines` in `src/ui/lines.ts`). Tap a line for its train, whose panel shows the same for today and yesterday, with advice and the per-stop tallies. Verdicts, in order (`src/ui/lines.ts`): no timetable, no route, held up, no runs yet; for passengers, full with riders left behind, then long waits (60% of patience); losing money; mostly empty (under 25% full); for freight, nothing delivered, then running light (under 30%); busy (85% full or more); otherwise healthy.
- Showcases run the full economy too (see *Showcase*); a developed showcase's towns never shrink below the size they start at. With no goal in play, or after winning, bankruptcy is announced and play carries on.

## Years and the annual report

- **Calendar:** each game day counts as a month, twelve to a year, so the clock reads "Mar, Year 1 08:00" (`dayName` and `YEAR_DAYS` in `src/sim/time.ts`). Goal deadlines and train models' sale dates are given as months.
- **Year to date:** each midnight the day's books are added to the year's (`World.yearLedger`), and each train and business keeps its takings for the year.
- **Year end:** at the midnight that ends December the year closes (`closeYear` in `src/sim/world.ts`):
  - **Tax:** 30% of the year's running profit (`CORPORATE_TAX`), nothing on a loss. It is charged to the first day of the new year as "Tax on last year's profit", before the check for bankruptcy.
  - **Report:** a year report goes in `World.years`, with the year's books, the tax, net worth, riders carried, tonnes delivered, population then and now, the best and weakest lines by the year's profit, and the town that grew most.
  - **Net worth:** cash, plus what the businesses and trains would sell for, less the loan.
- **The report card** pauses the game. Finances shows a column for the year so far and every business's takings (today, yesterday, this year) and value. Reports → **Years** lists each closed year (profit, tax, net worth, riders, targets met); tapping one reopens its report. Reports → **History** charts the last 120 days (`World.history`, a `DaySnapshot` taken at each midnight): cash and net worth, daily profit as bars, riders and tonnes, each town's population, and each of the player's trains' profit (top six, then the rest together), over the last 12 days or all. The charts are plain SVG (`src/ui/chart.ts`); tap or hover for a day's numbers.
- **Free building:** where building is free the report still counts riders, tonnes and growth, with no money or tax.
- **Yearly targets:** once the connect goal is won (or from the start in a showcase with money), each year has three targets, set from where the company stands (`setYearTargets` in `src/sim/world.ts`): a net worth 25% higher (at least $500,000 more, and at least a tenth more than the company's recent pace: last year's profit after tax, or yesterday's running profit over the months left), every town with a passenger station at Fair service or better at the year's close, and a tenth more riders than last year (for a first or part year, half of what the towns could send). Over a part year the gain asked is scaled to the months left. The checklist shows them with progress; the year's report scores them with a star each.

## Businesses

Numbers live in `src/sim/business.ts`. The **Business** tool (`H`) buys one of these on open land with a tile within 4 tiles (straight line) of a platform of one of your passenger stations in a town; that land is shaded gold while the tool is on.

| Business | Size | Price | Upkeep an hour | Earns each hour |
|---|---|---|---|---|
| Shop | 1×1 | $150,000 | $250 | $40 for each rider who got off at its station in the hour |
| Hotel | 1×1 | $400,000 | $1,000 | $2 for each tile each of those riders rode, so far-travelled riders pay most |
| Office | 2×2 | $600,000 | $800 | $20 a rider, plus $8 for every 10 people in its town |

Each business also offers its town jobs: 20 at a shop, 30 at a hotel, 80 at an office.

- A business earns from the nearest of your passenger stations within reach; with none left it only costs its upkeep. Businesses of the same kind at one station share its riders evenly. Earnings are ×1.25 when its town's service is Good, ×0.75 when Poor.
- **Land value:** it sells for its price × (0.6 + 0.4 × the town's population now ÷ when bought, at most 2.5), ×1.1 for Good service or ×0.85 for Poor. Sell it from its panel (tap it), or bulldoze it, which sells it too.
- Earnings less upkeep go in the books as **Businesses**, part of the running profit; buying and selling count with building. Where building is free, businesses cost and earn nothing.
- Towns never build over a business, and nothing else can be built on one. A developed showcase starts with a shop and a hotel beside its biggest town's station.

## Town requests and happenings

Once the company is in business (there is money, and the connect goal has been won or lost, or, with no goal, the year has targets), towns ask for things and things happen on the map. Both are rolled at midnight from the map and the day (`mapSalt` and `roll`), so a game replays the same. Numbers live in `src/sim/requests.ts` and `src/sim/events.ts`.

- **Requests:** each midnight with fewer than 2 open, a 60% chance one town without a request asks for something: a kind is picked first, then a town. **Deliver** 100–250 t of Timber or Stone to its freight stations within 3 months ($1,200 a tonne asked for, on top of the usual freight pay; only that cargo, unloaded by your trains, counts). **Link** it by passenger train to the nearest town no train of yours links it to yet, within 3 months ($150,000 + $4,000 a tile, straight line). **Riders:** 60% of the riders the town sends over 2 months boarding in town, offered only where it has a passenger station ($300 a rider asked for).
- Requests are checked on the hour. Met: the bonus goes in the books as **Town requests** (part of the running profit) and the town's rating rises by 0.05. Past due: no bonus, and its rating drops by 0.1. **Decline** in the checklist takes one off at no cost. The checklist lists open requests with live progress and **Happening now**; a town's panel shows its request.
- **Happenings:** each midnight a 40% chance of one, picked by weight among those that can happen: a **fair** in a town with a passenger station (twice its riders until midnight), a factory something collects from working **double shifts** (twice its output for 2 months) or **stopping work** (nothing for a month), a **new factory** while fewer are open than towns + 1, or, from January of Year 3, a factory **closing** for good when another open one makes the same cargo. A new factory opens on open, firm land 10–20 tiles (Chebyshev) from the nearest town centre, 12 from other factories, with room for a freight station; it makes whichever cargo fewer factories make, is named after its nearest town, and any freight station of yours in reach that collects from nothing starts collecting from it. A closed factory stands grey with no chimney, labelled "(closed)"; its yards keep their stock, and new stations don't collect from it.
- News of each request and happening shows as a toast. Requests, happenings and closed factories are saved; older saves load with none.

## Saving

The game saves to the browser every 30 seconds, when the tab is hidden or closed, and when you press **Save**. **Opening the page** (with no link to a particular game) shows the start menu: the New game dialog, titled SimTrain, set to Campaign at your next map. With a saved game, that game is on the map behind it and a card at the top offers **Continue**; starting something new then asks before replacing it. With none, the map behind is only scenery and is never saved, and the menu can't be closed without choosing. **Open a save file…** imports an exported game. Links (`?campaign=N`, `?seed=N`, `?showcase`) still go straight to their game. **Cheats → Unlimited money** in the dialog (`&cheat=money` on any of those links; `World.unlimitedMoney`, saved) refuses nothing for want of money and never goes bankrupt; money is still counted and may go below zero, and the money button shows ∞. A campaign map won with it on opens the next map but earns no stars (stored as 0 in the campaign progress, shown as ✓), and never replaces stars earned fairly.

- **Export** downloads the game as a JSON file and **Import** loads one back.
- Files are validated before anything is replaced. A damaged file, or one from an incompatible version, is refused with a reason. Saves from before passenger and freight stations (versions 1–4) can't be loaded.
- If the browser save can't be read, it is kept under `simtrain.save.unreadable` and a new game starts.
- **New game** starts on a fresh random map.

## Showcase

`?showcase` (optionally with `&seed=N`, and `&islands` for a town across the water) starts a map that is already running, for watching the towns grow rather than playing the goal. A passenger line joins every town and crosses the main line just once; where it has a straight stretch with room beside it, the middle gets a passing loop with signals, and a second passenger train runs the line the other way round, passing the first at the loop. Materials come from the factories and the depot's interchange, on track any player could lay: each factory, and the depot by way of an interchange beside it, gets a freight station, a branch line out to the towns it is the nearest source of Timber or Stone for (a town is joined to the nearest of each it can reach, the interchange counting as both), and a 3-car freight train that loads there and unloads at each of those towns' freight stations in turn. The interchange gets about twice what a factory makes, so it takes more of the towns, and its train waits there for as long as the Main Line train can take between deliveries, so every town on its round gets a load. No new line runs off the map; only the main line does. The branches share no running track with any other line and cross the passenger line only square on. On a map with more than five towns (`&size=large` or `huge`), the towns are taken in line order in groups of about four (`lineCuts`, `splitIntoLines`), and each group gets a line of its own: its own track, laid clear of all other track, its own stations, a passing loop and two trains, exactly like a Normal showcase's line. Lines share no track or stations, so no line's trains can hold up another's; neighbouring lines meet in a town, where each has a station of its own and riders walk across to change. Each layout is test-run for three game days, with the trains it will run (Commuters on a developed map), before it is handed over, and is rejected if any train gets stuck or strays onto another line. There is no goal. The network is laid out for free, then the showcase runs on money with the full economy: it starts with $1,000,000, or `&money=N` dollars (e.g. `?showcase=developed&money=250000`); `&money=free` makes building free with no money at all. Bankruptcy is announced and play carries on. It saves and resumes like any other game. The map is the one for that seed when everything fits there; otherwise it is the next map where it does.

`?showcase=developed` is the same map and lines with the towns already grown, built round the track and stations by the ordinary growth rules: one town is a city with a core of 3–4 storey blocks, the rest range from good-sized towns down to villages, and which town becomes the city depends on the seed. Its passenger trains are Commuters, for the bigger crowds. The trains carry on as usual, so the towns keep growing.

## Controls

| Input | Action |
|---|---|
| `Q` Select | Click a train, station (or its yard) or factory to open its panel |
| `T` Track | Drag to lay track (goes along x first, then y). While dragging, the line it would lay is drawn over everything: white with a dark edge, amber where it will bridge water, red where it can't be built, with the cost, or the reason, by its far end |
| `S` Station | Pick passenger or freight, then click to build a 3-tile platform; `R` turns it (and moves a freight yard round) |
| `H` Business | Pick Shop, Hotel or Office next to the tools, then click open land near one of your passenger stations (shaded gold) |
| `U` or Ctrl/⌘+Z, **↶ Undo** | Takes back the last thing you built (track, a station, signal, business or train), newest first, at its full price. Only for things built in the last 2 game hours, and not once they are in use: a train that has run, a station a train calls at or stands in, track a train is on or that has been built onto since |
| `G` Signal | Click a straight piece of your track to put a signal there ($10,000). Bulldoze removes it before the track |
| `B` Bulldoze | Click or drag. Removes a station first (its track stays), then track |
| `N` Train | Click a station to place a passenger or freight train (1–3 cars) there; each kind only goes on its own kind of station, never on the main line |
| Right/middle drag, arrow keys | Pan |
| Wheel, `+`/`-` | Zoom |
| `Space` | Pause or resume; the speed button beside it steps through 1×, 2×, 4× and 8× (1× = 2 game minutes per second, so a game day is 12 real minutes). The clock reads like "Mar Y1 08:00" and turns amber in the rush hours |
| `Esc` or ✕ | Close the panel |
| `M`, or Sound in the Game menu | Sound effects on or off (remembered) |

The **Game** menu is short and sectioned: **New game…**, **Reports** (Finances, Lines and Years as tabs of one panel), **Save** with Export and Import beside it, **Settings** (Night shading and Sound as switches) and **Help** (How to play, Take the tour). **Size** (games and showcases): Small (60 tiles, 3 towns, 1 factory, to April), Normal (80, 5, 2, May), Large (120, 8, 3, July) or Huge (160, 12, 5, September); `MAP_SIZES` in `src/sim/scenario.ts`, `&size=small|large|huge` in the link. Starting money comes from the usual budget search. Town names past the first twenty come from a second list, so existing seeds keep their maps. **Campaign** (`src/sim/campaign.ts`) is six goal maps on fixed seeds, each harder than the last: First line (3 towns, small map, generous money), Five towns, Across the water (an island town), Shoestring (least money, a month less), Big country (7 towns on a bigger map) and Archipelago (6 towns, an island, least money). Each still goes through `createScenario`, so the reference network can win it. A win earns up to three stars (`campaignStars`): winning, a full day (month) to spare, and no loan with a quarter of the starting funds in hand. The best stars per map are kept in this browser (`simtrain.campaign`, `src/ui/progress.ts`); a map opens once the one before it is won. `?campaign=N` starts map N, and `World.campaign` marks the map in the save. **New game…** builds the address for you: a game, a showcase or a developed showcase; a map number (blank for random, or roll the dice); and for showcases the money to start with (free, a preset, or a typed sum such as `750k`). Start it straight away, or copy the link to share or come back to (`src/ui/scenario.ts`).

**Touchscreens (iPad):** tap to build and select; drag one finger to lay track or bulldoze, or to move the map with Select (the starting tool on touch). Two fingers pan and pinch to zoom. Nothing is built until the finger lifts, and a second finger down cancels it. Buttons get larger on touch.

**Goal checklist:** the panel on the left walks a new player through a first line (a station in a town, a second, track between them, a train, its timetable, a run), each step with a button that picks the right tool. Then it counts every town (tap one to look at it) and offers a bonus freight step. Steps are worked out from the map as it stands (`src/ui/objectives.ts`); the panel folds away and remembers that. While it is open, a glowing pointer shows where the step at hand happens: the tool to pick, then the town, station or button to tap. Its heading is its minimise button: tap it to tuck the checklist away to a small pill that still shows progress ("0 of 3 done", "2 of 5 towns"), and tap again to open it; the choice is remembered.

**Tour:** a new game opens with an eight-stop tour that highlights one part of the screen at a time (a town, the checklist, the tools, Undo, money and time, the clock, the Game menu). Once seen or skipped, later new games open with a one-card welcome instead. The game stays paused until the player starts the clock. The first time Signal, Business or Train is picked, a one-off card says what it is for. How to play (Game menu) has a short section on each part of the game, in showcases too. Pointers and the tour live in `src/ui/coach.ts`.

**Toolbar:** three glass islands across the top, on one row on an iPad in landscape (whenever the three don't fit side by side, as on an iPad held upright or a laptop whose mouse-sized buttons are wider, the HUD measures them and Time drops to a second row under the tools, keeping Build top left and Company top right; `fitBar` in `src/ui/hud.ts`): **Build** on the left (the tools as one segmented control, and Undo), **Time** in the middle (pause or resume, speed and the clock in one pill) and the **Company** on the right (money, the goal and the Game menu). The current tool's choices (kind of station, train model and cars, kind of business) appear in a small bar under Build.

**Big maps:** zooming out stops where the whole map fits the screen (or at 0.35, whichever is further), and the map can't be dragged out of sight. Town names keep a readable size when zoomed far out, and station names hide below 0.3. The **overview** (`src/ui/overview.ts`), bottom right, is a small picture of the whole map with the view outlined: tap or drag on it to look there, **Go to town…** jumps to a town, **Whole map** zooms right out. It shows by default on maps wider than 80 tiles; Settings → Overview map turns it on or off (remembered). It steps aside whenever a panel is open, and comes back when the panel closes. The ground and buildings are drawn in 16×16-tile blocks (`Chunk` in `src/render/renderer.ts`): a cheap fingerprint of each block's tiles means only changed blocks are redrawn, and only blocks on screen are shown; a selection change redraws just the stations.

**Look:** the HUD's colours, radii, shadows and frosted-glass surfaces are CSS variables at the top of `src/style.css`; the font is Inter (Google Fonts, falling back to the system font). Tools and controls carry line icons from `src/ui/icons.ts`, drawn in the button's text colour; on touch screens each tool shows its icon over a small label. A train's panel has a health badge by its name, stat tiles and Overview, Timetable and Tools tabs (the tab is remembered; a train serving fewer than two towns opens on Timetable). Messages appear as toasts in the bottom-left corner, up to three at once, fading after four seconds; refusals are red.

**Sound:** building, buying, bulldozing, refusals, tool changes, ticked-off steps, newly connected towns and the end of the game each have a short effect, synthesised with Web Audio (`src/ui/sound.ts`), so there are no audio files. Browsers only allow sound after the first tap, click or key press.

You can build while the game is paused.

## Train models

Every train is one of these models (`src/sim/models.ts`). Pick the model next to the kind with the Train tool; the hint gives the price, seats or tonnes, speed and running cost. In a game, models go on sale on the day shown; in a showcase all are on sale from the start.

| Model | Kind | Speed | Per car | Price | Running an hour | On sale |
|---|---|---|---|---|---|---|
| Local | passenger | 1 tile a minute | 40 seats | $60,000 + $40,000 a car | $1,000 + $600 a car | January |
| Commuter | passenger | 0.9 | 70 seats | $80,000 + $55,000 a car | $1,200 + $880 a car | February |
| Express | passenger | 1.6 | 30 seats | $140,000 + $70,000 a car | $1,800 + $1,000 a car | March |
| Hauler | freight | 1 | 20 t | $60,000 + $40,000 a car | $1,000 + $600 a car | January |
| Heavy hauler | freight | 0.8 | 35 t | $90,000 + $55,000 a car | $1,280 + $800 a car | April |

**Change model**, in a train's panel, turns it into another model of its kind while it stands at a platform, keeping its cars and timetable. It costs the new model's price less the usual half refund on the old one (it can come out as money back), and is refused if more are aboard than the new model holds. Trains from games saved before models existed are Locals and Haulers.

## How trains behave

- **Line tools** in a train's panel: **⇄ Reverse** runs its timetable the other way round (same first stop, the rest reversed; an out-and-back timetable is unchanged); **Copy train** buys another like it on the same timetable, starting from the first of its stops with a free platform; **Copy, other way** starts the copy from the far end, running back the way the first came, for two trains passing at a loop; **First stop: Leave every…** fills the first stop's departures every 20 minutes to 2 hours from 06:00 to 23:00. Copies can be undone.
- A timetable is a looping list of stops. At each stop the train waits at least its *dwell*, then leaves at the next listed departure time (`HH:MM`, comma separated), or immediately if none are listed.
- Trains stop with the head at the far end of the platform. They reverse only when standing still: at a platform end or a buffer stop. The router plans those reversals itself.
- A train cannot enter a tile another train is on. Two trains meeting head-on on single track wait forever, as in A-Train. The panel reports it as a deadlock. Fix it with a passing loop with signals, or by changing a timetable.
- **Signals** split your track into blocks (`blocks()` in `src/sim/world.ts`). A block next to a signal is *guarded*: a train looks up to two steps ahead, and won't pass a signal into a guarded block another train is in or has been given a clear signal into. Once it has a clear signal, the block is its until it goes through. Crossings are see-through, so lines that cross keep their own blocks; the main line is never part of one. Track with no signal next to it behaves exactly as before.
- A train held at a signal looks for another way to its stop, once a game minute, that keeps out of the block it's waiting for: the free side of a passing loop. So a **passing loop** works when each side is longer than the trains using it and has a signal at each end; trains then wait at the loop and pass there. A train held up by another just in front of it, with no signal involved, waits as before.

## Play statistics

The game posts anonymous play events to `/api/events`, a Pages Function (`functions/api/events.ts`) that stores them in the D1 database `simtrain-telemetry` (binding `DB` in `wrangler.toml`; schema in `migrations/`). The client is `src/telemetry/client.ts`; the batch format and the list of event names, shared by both ends, are in `src/telemetry/batch.ts`.

- **Events:** `session_start` (how the game began: new, resumed, campaign, showcase, or `menu` for the start menu with no saved game; seed, map fingerprint `mapSalt`, size, touch, screen), `tour_end` (completed or skipped, at which stop), `step_done` (checklist step id), `goal_end` (won, timed out or bankrupt; towns connected, money, campaign stars), `bankrupt`, `year_closed` (the year report's figures), `session_end` (seconds on the page and the state of play) and `error` (uncaught errors and rejections, up to 5 distinct ones a visit).
- **Privacy:** a visit is a random UUID made at page load and never stored; no cookies, names or saves. The server adds its clock, the host and Cloudflare's country. Settings → **Share play statistics** turns it off (remembered as `simtrain.telemetry`); it starts off when the browser sends Global Privacy Control or Do Not Track.
- **Sending:** events queue and go out with `sendBeacon` every minute, when the tab is hidden, on an error and when the page is left. Only a built game posts; under `pnpm dev` each batch is logged to the console instead. The endpoint refuses whole any batch over 32 KB, over 50 events, or with an unknown event name.
- **Local run:** `pnpm build && pnpm exec wrangler d1 migrations apply simtrain-telemetry --local && pnpm exec wrangler pages dev` serves the built game with the function and a local database on port 8788. For the dashboard, put `ADMIN_PASSWORD=…` in `.dev.vars` (ignored by git) first.
- **Dashboard:** **/admin** (`functions/admin/index.ts`) draws the figures as one page: visits by day and how they started, time on the page, how far visits got, the tour, the checklist, goals per campaign map, years closed, devices, countries, builds and errors. Links at the top pick the period (24 hours to all time) and the host (production by default). Everything under `/admin` asks for a password over HTTP Basic auth (`functions/admin/_middleware.ts`; any user name), the Pages secret `ADMIN_PASSWORD`: set it with `pnpm exec wrangler pages secret put ADMIN_PASSWORD --project-name simtrain`, then deploy, since a deployment keeps the secrets it was made with. With no password set, `/admin` answers 503.
- **Schema changes:** add a numbered file to `migrations/` and run `pnpm exec wrangler d1 migrations apply simtrain-telemetry --remote` before shipping the code that needs it.
- **Reading it** (`pnpm exec wrangler d1 execute simtrain-telemetry --remote --command "…"`; drop rows whose `host` isn't `simtrain.pages.dev` to leave out previews and local runs):

```sql
-- Visits and how they started, by day
SELECT date(received_at / 1000, 'unixepoch') AS day, json_extract(props, '$.kind') AS kind, count(*) FROM events
WHERE name = 'session_start' GROUP BY day, kind ORDER BY day DESC;
-- How far new players get through the checklist
SELECT json_extract(props, '$.step') AS step, count(DISTINCT session) FROM events WHERE name = 'step_done' GROUP BY step ORDER BY 2 DESC;
-- Wins and losses per campaign map
SELECT json_extract(props, '$.campaign') AS map, json_extract(props, '$.status') AS status, json_extract(props, '$.bankrupt') AS bankrupt, count(*)
FROM events WHERE name = 'goal_end' GROUP BY map, status, bankrupt;
-- Most common errors in a build
SELECT build, json_extract(props, '$.message') AS message, count(*) FROM events WHERE name = 'error' GROUP BY build, message ORDER BY 3 DESC LIMIT 20;
```

## Layout

```
src/sim/        pure simulation, no rendering: world, track, routing, trains, industry, town growth, time, scenario, save format
src/render/     PixiJS isometric renderer
src/ui/         input controller, HTML HUD, browser save storage
src/telemetry/  play statistics: the client and the batch format it shares with the endpoint
functions/      Cloudflare Pages Functions: /api/events, and the password-protected /admin dashboard
migrations/     D1 schema for the play statistics
test/           vitest, simulation only
```

## Roadmap

1. Map, track, stations, trains on timetables ← done
2. Goal: connect the towns on a budget ← done
3. Save/load ← done
4. Materials: factories produce, freight trains carry, stations stockpile ← done
5. City growth that uses up stockpiles ← done (towns build from delivered materials); passengers from population ← done, with destinations and rush hours
6. Income: fares, running costs, loans, bankruptcy ← done, with a yearly close, tax and annual report
7. Subsidiaries (shops, hotels, offices) and land value ← done; day and night ← done
8. Train models and upgrades ← done
9. Bridges, and towns on islands ← done
10. Charts of the company's history ← done
11. A campaign of maps ← done
12. Mountains and tunnels, hills, rivers, rough ground ← done
13. Two cargoes, Timber and Stone ← done
14. Town requests and happenings on the map ← done
15. A population model: residents apart from homes ← done; migration between linked towns ← done; homes and jobs with commuters ← done; station districts ← done
