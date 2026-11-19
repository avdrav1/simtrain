import type { Dir } from "../sim/dir";
import { BUILD_INTERVAL } from "../sim/growth";
import {
  CARGO_INFO,
  FACTORY_LOSS_SHARE,
  FACTORY_MAX_LEVEL,
  FACTORY_OUTPUT,
  FACTORY_SHRINK_DAYS,
  FACTORY_SIZE,
  type Factory,
  OFF_MAP_MINUTES,
  STOCKPILE_CAPACITY,
  factoryCargo,
  factoryLevelFor,
  stockText,
} from "../sim/industry";
import { ERAS, MINUTES_PER_DAY, MONTHS, YEAR_DAYS, dayOfDate, departuresEvery, formatClock, minuteOfDay, parseDepartures, timeLeft, yearOf } from "../sim/time";
import { CAR_LENGTH, type FreightAction, MAX_CARS, type Train, type TrainKind, cargoCapacity, pointBehindHead } from "../sim/train";
import {
  COSTS,
  FULL_REFUND_MINUTES,
  EAST_HAUL_TILES,
  IRON_RAIL_LIFE_DAYS,
  type GoalStatus,
  INTERCHANGE_REACH,
  listNames,
  LOOP_MIN_SPAN,
  NAME_MAX,
  ROUGH_GROUND,
  type RailKind,
  type Station,
  type StopInput,
  TRAIN_COLORS,
  type Town,
  type World,
} from "../sim/world";
import { COACH_RIDERS, eventTitle, eventUntil, factoryOutput } from "../sim/events";
import { CONTRACT_FORFEIT, type TownRequest, inBusiness, sandboxOffers } from "../sim/requests";
import { OfferWatch, contractRow } from "./offers";
import { type Controller, type HintChip, STATION_TURNS, type UiState } from "./controller";
import { formatMoney } from "./format";
import { EVERY_FIRST, EVERY_LAST, EVERY_MINUTES, everyOf, stopMarker, suggestStop } from "./stops";
import { HILL_SPEED } from "../sim/world";
import { LEVEL_KEY, trainHillsText } from "./tracktag";
import { releaseOnChange } from "./keys";
import {
  FREIGHT_BASE,
  FREIGHT_PER_TILE,
  LOAN_INTEREST_PER_DAY,
  LOAN_LIMIT,
  LOAN_STEP,
  type Ledger,
  PATIENCE,
  STATION_UPGRADES,
  SEATS_PER_CAR,
  RESIDENT_DRIFT,
  SHRINK_AFTER,
  type Service,
  UPKEEP_PER_PLOT,
  UPKEEP_PER_STATION,
  UPKEEP_PER_TRACK_TILE,
  isRushHour,
  type YearReport,
  addLedger,
  operatingProfit,
  serviceOf,
} from "../sim/economy";
import { PANICS, TECH, priceLevel, worksEra } from "../sim/history";
import { CHOICE_NAME, type EraBeat, PANIC_DAYS, PANIC_FARES, PANIC_FREIGHT, TRADE_IN_DAYS, TRADE_IN_REFUND, WORN_IRON_EXTRA, pendingBeat } from "../sim/era";
import { EraChip, beatCard, eraRecap, eraSection, onTradeIn, tradeInButton } from "./era";
import { MAP_SIZES, type MapSize, buildFirstLine, cheapestLink, suggestedStationTile } from "../sim/scenario";
import { Coach, SPOT_RADIUS, type Target, type TourStop } from "./coach";
import { Replay, hasGrowth } from "./replay";
import { type LineReport, type LineSort, type Tone, compareLines, formatMinutes, lineReport, routeSummary, shortMinutes } from "./lines";
import { trainLoad, trainState } from "./trainlist";
import { MODELS, type ModelId, type TrainModel, isModelId, modelSummary, modelsOf, wheelsText } from "../sim/models";
import { BUSINESSES, BUSINESS_KINDS, type BusinessKind, LAND_PRICE } from "../sim/business";
import { type IconName, icon } from "./icons";
import { homesTitle, townMaterials } from "./townbuild";
import { engineHead, engineSvg } from "./engine";
import { engineLabel } from "../sim/engines";
import { buyersSection } from "./buyers";
import { dwellNote, stopRole } from "./chain";
import { factoryIssue, worksInputs } from "../sim/status";
import { type Series, chart, compact } from "./chart";
import { Overview } from "./overview";
import { ageYears, reliability, wearFactor } from "../sim/wear";
import { CARDS, KIND_LABEL, RUN_TARGETS_NEEDED, RUN_YEARS, combosOf } from "../sim/cards";
import { CAMPAIGN, STAR_FUNDS_SHARE, type Tool, campaignStars, offers } from "../sim/campaign";
import { MISSIONS, MISSION_KEEP_SHARE, missionStars } from "../sim/mission";
import {
  bestRunScore,
  campaignProgress,
  dailyEntry,
  levelOpen,
  mapNumber,
  markDailyPosted,
  nextLevel,
  recordDailyEnd,
  recordRunScore,
  recordStars,
  starText,
  starsWon,
  unlockHeat,
  unlockedHeat,
} from "./progress";
import type { ScoreReply } from "../leaderboard/shared";
import { postScore } from "../leaderboard/client";
import { dailyShareText, ordinal } from "./daily";
import { telemetry } from "../telemetry/client";
import { MAX_NOTE } from "../telemetry/playtest";
import type { DaySnapshot } from "../sim/economy";
import { type Objectives, type Step, type StepAction, bonusTitle, objectives, playerStations, routable } from "./objectives";
import { type Tip, type TipId, lessonFor } from "./lesson";
import { goalCount, goalNote, goalPanel, goalSentence, goalShort, moneyStarText, spareText, tallyTile } from "./goal";
import { MAX_SEED, type ScenarioChoice, type ScenarioMode, defaultStartYear, parseSeed, scenarioQuery } from "./scenario";
import { nextMap, restartQuery } from "./restart";
import { FundsWatch, type FundsWarning, LOW_FUNDS_DAYS, canBorrow } from "../sim/funds";
import { linesPaidOn, railwayPayoff, townGrowth, trainPayoff, yardGrowth } from "./payoff";
import { RIVAL_PAIR_MIN, RIVAL_SHARE, RIVAL_LINE_EVERY_DAYS } from "../sim/rival";
import { rivalPanel, rivalSurveyRow, rivalTownLine } from "./rival";

const TOOLS: Array<{ tool: Tool; label: string; key: string; icon: IconName }> = [
  { tool: "select", label: "Select", key: "Q", icon: "select" },
  { tool: "track", label: "Track", key: "T", icon: "track" },
  { tool: "station", label: "Station", key: "P", icon: "station" },
  { tool: "bulldoze", label: "Bulldoze", key: "B", icon: "bulldoze" },
  { tool: "signal", label: "Signal", key: "G", icon: "signal" },
  { tool: "business", label: "Business", key: "H", icon: "business" },
  { tool: "land", label: "Land", key: "L", icon: "land" },
];
const SPEEDS = [1, 2, 4, 8];
const MESSAGE_MS = 4000;
/** What each start year in the New game dialog is known for. */
const ERA_LABELS: Record<(typeof ERAS)[number], string> = { 1835: "Iron rails", 1856: "Bessemer", 1875: "Edgar Thomson", 1890: "Open hearth" };
const FREIGHT_LABELS: Record<FreightAction, string> = { none: "—", load: "Load", unload: "Unload" };
/** Screen direction of each grid direction (N, E, S, W) in the isometric view. */
const YARD_ARROWS: Readonly<Record<Dir, string>> = ["↗", "↘", "↙", "↖"];
const SERVICE_LABEL: Record<Service, string> = {
  good: "Good service",
  fair: "Fair service",
  poor: "Poor service",
  none: "No passenger service",
};
/** Remembers whether the player folded the goal checklist away. */
const GUIDE_FOLDED_KEY = "simtrain.guide.folded";
/** "0" once the Tool hints switch is off; and the tools whose hint the player has closed with its ×, as a JSON list. */
const HINTS_KEY = "simtrain.hints";
const HINTS_OFF_KEY = "simtrain.hints.off";
/** "0" once the Lesson tips switch is off: the goal panel shows just the goal, and the first map's checklist just its steps. */
const LESSON_TIPS_KEY = "simtrain.tips";
/** Set once the player has finished or skipped the tour, so later new games only get a short welcome. */
const TOUR_SEEN_KEY = "simtrain.tour.seen";
/** The first game's three stops, the one-card welcome for later games, the goal panel's own card (a mission, a later campaign map), or the full look round from the Game menu. */
type TourKind = "first" | "welcome" | "goal" | "full";
/** Set once the player has been shown, or found for themselves, the faster speeds. */
const SPEED_TIP_KEY = "simtrain.tip.speed";
/** Set once the player has run the clock faster than 1×: until then the speed button glows gold while a train runs at 1×. */
const SPEED_USED_KEY = "simtrain.speed.used";
/** The speed tip shows after this long without a key or a touch, at 1× with a train on the move: soon, so a new player meets it in their first minutes. */
const SPEED_TIP_IDLE_MS = 8_000;
/** How long the day's summary shows after midnight. */
const DAY_SUMMARY_MS = 6_000;
/** True on a device driven by fingers rather than a mouse. */
/** What the folded checklist's pill says while an offer waits, once the goal is decided. */
const OFFER_NEXT = "✉ New offer";
const TOUCH = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
/** The narrowest stretch of map, between the checklist and the panel, a tool hint gets: the panel narrows to leave it. */
const MAP_GAP_MIN = 300;
/** The panel narrows for the hint no further than this. */
const PANEL_MIN_WIDTH = 380;
/** How high the tool hint sits off the bottom of the screen, clear of the turn buttons, unless a panel below it pushes it up. */
const HINT_BOTTOM = 56;
/**
 * A phone, upright or on its side (or a browser window as small): the tools go in a dock along the
 * bottom and the panel opens as a sheet (`.phone` on the HUD). Tablets and laptops keep the top bar.
 */
export const PHONE = "(max-width: 600px), (max-height: 500px)";
/** On a phone, how far the tool hint sits above the bottom of the map, to clear the turn buttons. */
const TURN_ROW = 48;
/** Screen pixels kept between the Build bar and what it offers to build. */
const BUILD_CLEARANCE = 40;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  if (tag === "select") releaseOnChange(node as HTMLSelectElement);
  return node;
}

/** What each campaign map teaches, as the icon on its card in New game. */
const LEVEL_ICONS: Record<string, IconName> = {
  "First line": "track",
  "Full trains": "timetable",
  "Across the water": "bridge",
  "Building materials": "cargo",
  "Sharing the line": "loop",
  "Coal and ore": "works",
  "Every half hour": "signal",
};

/** A tool hint: its line, then its prices and keys as chips, each an icon or a key and a few words. */
function hintContent(text: string, chips: readonly HintChip[]): Node[] {
  return [
    el("span", { className: "hint-lead" }, [text]),
    ...chips.map((c) => el("span", { className: "hint-chip" }, [...(c.icon ? [icon(c.icon)] : []), ...(c.key ? [el("kbd", {}, [c.key])] : []), c.text])),
  ];
}

/** The Name field of a station's or a train's panel: the text box with a pencil drawn in it, so it reads as something to change. */
function renameField(input: HTMLInputElement): HTMLLabelElement {
  return el("label", { className: "field rename", title: "Rename" }, ["Name ", el("span", { className: "rename-box" }, [input, icon("pencil")])]);
}

/** A pencil beside a panel's title that puts the cursor in its Name field. */
function renamePencil(input: HTMLInputElement): HTMLButtonElement {
  return el("button", {
    className: "rename-pencil",
    title: "Rename",
    ariaLabel: "Rename",
    onclick: () => {
      input.focus();
      input.select();
    },
  }, [icon("pencil")]);
}

export function describeTrain(world: World, train: Train): string {
  const stop = train.stops[train.stopIndex];
  const name = stop ? (world.stations.get(stop.stationId)?.name ?? "?") : "";
  if (train.brokenUntil !== null && world.time < train.brokenUntil) return `Broken down: running again at ${formatClock(train.brokenUntil)}`;
  switch (train.status) {
    case "idle":
      return name ? `Waiting at ${name}: add a stop for it to go to` : "Idle — add stops to its timetable";
    case "running":
      return `Running to ${name}`;
    case "blocked": {
      const other = world.trains.find((t) => t.id === train.blockedBy) ?? world.rivalTrainById(train.blockedBy);
      const jam = world.jam(train);
      if (jam?.queued) return `Stuck behind ${listNames(jam.ring)}, who are each waiting for the other. Back one of them up`;
      if (jam?.ring.length === 2) return `Stuck: it and ${jam.ring[1]!.name} are each waiting for the other. Back it up, or add a passing loop`;
      if (jam) return `Stuck: it, ${listNames(jam.ring.slice(1))} are each waiting for the next. Back it up, or add a passing loop`;
      return `Waiting for ${other?.name ?? "the line ahead"} (to ${name})`;
    }
    case "dwelling": {
      const note = dwellNote(world, train);
      return note ? `At ${name}: ${note}. Departs ${formatClock(train.departAt)}` : `At ${name}, departs ${formatClock(train.departAt)}`;
    }
    case "noRoute":
      return `No route to ${name} — connect the track`;
    case "away":
      return world.time < train.departAt
        ? `Off the map, back at ${formatClock(train.departAt)}${train.kind === "freight" ? " with a full load" : ""}`
        : "Waiting to come back onto the map: another train is on the platform";
  }
}

/** "2 years old, 88% reliable, running costs up 30%". */
export function trainCondition(world: World, train: Train): string {
  const age = ageYears(train.builtAt, world.time);
  const years = Math.floor(age);
  const old = years === 0 ? "Less than a year old" : `${years} year${years > 1 ? "s" : ""} old`;
  const extra = wearFactor(age) - 1;
  return `${old}, ${Math.round(reliability(age) * 100)}% reliable${extra > 0 ? `, running costs up ${Math.round(extra * 100)}%` : ""}`;
}

/** Whole-game commands the HUD offers; main.ts owns how they are carried out. */
export interface GameActions {
  save(): void;
  exportFile(): void;
  /** Downloads a picture of the whole map, captioned `caption`. */
  exportPicture(caption: string): void;
  importFile(file: File): void;
  /** Sends a problem report with the player's note and, if `withGame`, the save; resolves to null once sent, or to why it wasn't. */
  reportProblem(note: string, withGame: boolean): Promise<string | null>;
  newGame(): void;
  /** Leaves this game for the scenario at `query` (an address's ?… part), first asking if that replaces a game. */
  start(query: string, replacing?: boolean): void;
  /** Starts this goal game over on the same map from day 1 (see restart.ts), first asking if `ask`. */
  restart(ask: boolean): void;
  /** Turns the map's night shading on or off; returns whether it is now on. */
  toggleNight(): boolean;
  nightShading(): boolean;
  /** Turns the seasons on the map on or off; returns whether they are now on. */
  toggleSeasons(): boolean;
  seasons(): boolean;
}

/** HTML toolbar, clock and the side panel for the selected train or station. */
export class Hud {
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  /** Trains, at the end of the tools: opens the list of your trains, where Buy a train is. */
  private readonly trainsButton: HTMLButtonElement;
  /** Cycles the game speed through SPEEDS. */
  private readonly speedButton: HTMLButtonElement;
  private readonly speedLabel: HTMLSpanElement;
  private readonly pauseLabel: HTMLSpanElement;
  private readonly pauseIcon: { play: SVGSVGElement; pause: SVGSVGElement };
  /** Under the toolbar: the current tool's options (kind of station, train model…), shown only when it has some. */
  private readonly toolOptions: HTMLDivElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  /** Turns the next station: its platform direction and, for freight, the side of its yard. */
  private readonly turnButton: HTMLButtonElement;
  private readonly stationKindSelect: HTMLSelectElement;
  /** Iron or steel rails for the Track tool, while both are on sale. */
  private readonly railSelect: HTMLSelectElement;
  /** The Track tool's choice: track the cheapest way, or a passing loop beside track dragged along. */
  private readonly trackModeSelect: HTMLSelectElement;
  private readonly businessSelect: HTMLSelectElement;
  private readonly carsSelect: HTMLSelectElement;
  private readonly kindSelect: HTMLSelectElement;
  private readonly modelSelect: HTMLSelectElement;
  /** What the model list was built for: kind and which models were on sale. */
  private modelsFor = "";
  /** A picture of the model about to be bought, beside the model list, and what it shows. */
  private readonly modelLook = el("span", { className: "model-look" });
  private modelLookFor = "";
  /** The model about to be bought in numbers: price, seats or tonnes, running cost, and its wheels in words. */
  private readonly modelInfo = el("span", { className: "model-info" });
  private modelInfoFor = "";
  private readonly clock: HTMLSpanElement;
  private readonly funds: HTMLButtonElement;
  /** The region's people, with how they changed in the last hour; its figure, so it is only rewritten on a change. */
  private readonly peopleChip: HTMLButtonElement;
  private readonly peopleCount: HTMLSpanElement;
  private peopleShown = "";
  private readonly goalChip: HTMLButtonElement;
  private readonly hint: HTMLDivElement;
  private readonly hintText: HTMLSpanElement;
  /** What the hint strip shows, so it is redrawn only when that changes. */
  private hintKey = "";
  private readonly hintClose: HTMLButtonElement;
  /** The Tool hints switch. */
  private hintsOn = readHintsOn();
  /** The Lesson tips switch. */
  private tipsOn = readTipsOn();
  /** Tools whose hint the player closed; its refusals still show. */
  private readonly hintsOff = readHintsOff();
  /** On a touch screen, in place of the hint while track or a station waits to be built: what it is, Cancel and Build. */
  private readonly buildBar: HTMLDivElement;
  private readonly buildText: HTMLSpanElement;
  private readonly buildButton: HTMLButtonElement;
  /** The proposal the map was last moved for, so it moves once per proposal. */
  private buildShown = "";
  private readonly message: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly modal: HTMLDivElement;
  private readonly root: HTMLElement;
  /** On a phone, whether the panel's sheet is pulled up to the whole height of the map. */
  private sheetTall = false;
  /** The step the folded pill last named, so it pulses only when that changes. */
  private guideNext: string | null = null;
  /** The checklist was just opened from a pill naming a new offer, so it opens scrolled to the contracts. */
  private guideToOffers = false;
  /** On a phone, whether the checklist shows everything rather than just what to do now (`.brief` parts). */
  private guideFull = false;
  /** The goal checklist under the toolbar. */
  private readonly guide: HTMLDivElement;
  /** Picks a save file to open (Game → Import, and the start menu). */
  private readonly fileInput: HTMLInputElement;
  private guideFolded: boolean;
  /** World.version the checklist was last built for, or -1 to rebuild. */
  private guideKey = "";
  /** Refreshes the parts of the checklist that change every frame (time left, a train's progress). */
  private guideLive: (() => void) | null = null;
  /** Steps already ticked, so finishing one is announced once. Null until the first look. */
  private doneSteps: Set<string> | null = null;
  /** The checklist as last worked out, for the in-play pointer. */
  private obj: Objectives | null = null;
  /** On a mission: the lesson's tip at hand, for the panel and the pointer, and the tips done so far (null until the first look). */
  private tip: Tip | null = null;
  private tipsDone: Set<TipId> | null = null;
  /** On a mission, while the tip at hand is the freight train: a mine's station no track joins to the works' yet, for the pointer. */
  private looseMine: Station | null = null;
  /** The checklist's cheapest link, worked out once per set of served towns (pricing routes is too slow for every frame). */
  private linkFor: { key: string; pair: [Town, Town] | null } | null = null;
  /** Where the "Click inside the outline" pointer rings: the middle tile of a platform that can be built there, worked out
   * again only when something is built (a scan of the town's catchment is too slow for every frame). Null: no room. */
  private stationSpot: { key: string; tile: number | null } | null = null;
  /** The pointer text a hidden map spot was last revealed for: each target is revealed once, so it never fights the player's own panning. */
  private revealedFor = "";
  /** The current step's button in the checklist, the open train's "+ Add stop" and the Trains list's "Buy a train". */
  private stepButton: HTMLButtonElement | null = null;
  private addStopButton: HTMLButtonElement | null = null;
  private buyTrainButton: HTMLButtonElement | null = null;
  /** The open train's Back up button and its Overview tab, where the pointer leads when two trains are stuck. */
  private backUpButton: HTMLButtonElement | null = null;
  private overviewTab: HTMLButtonElement | null = null;
  /** The pair of trains last found stuck nose to nose ("4:5"), so each jam is announced once. */
  private seenStuck = "";
  private readonly menuButton: HTMLButtonElement;
  private shownMessage: unknown = null;
  private readonly overview: Overview;
  /** Each train's breakdown last told about, so each is told once. */
  private readonly seenBreakdowns = new Map<number, number>();
  private readonly muteItem: HTMLButtonElement;
  /** Towns connected when last looked, so each new one rings a bell. */
  private connectedCount: number;
  private readonly coach: Coach;
  /** Refreshes the parts of the open panel that change without World.version moving (status, cargo, stock). */
  private live: (() => void) | null = null;
  /** What the panel was last built for; rebuilt when this changes. */
  private panelKey = "";
  /** Whether the panel being built is the one already open, rebuilt after a change, rather than newly opened. */
  private panelRebuilt = false;
  /** Today's takings when last looked, and whether the money was in the red, for the money sounds. */
  private lastTakings = 0;
  private wasRed = false;
  /** When the company went bankrupt, as last seen, so that is announced once. */
  private seenBankruptAt: number | null;
  /** Warns as the money heads for bankruptcy; an in-the-red warning waits here while another card is open. */
  private readonly fundsWatch: FundsWatch;
  private fundsPending: FundsWarning | null = null;
  /** By the clock: what history has in force (a panic, a trade-in offer, worn iron), tapped for the details. */
  private readonly eraChip: EraChip;
  /** The era card waiting when last looked, and the cards answered here, so one taken by default is counted as such. */
  private seenPending: number | null = null;
  private readonly eraChosen = new Set<number>();
  /** The tab last picked in each kind of panel. */
  private readonly panelTabs = new Map<string, string>();
  /** The tool picked last frame, to notice a tool being picked for the first time. */
  private lastTool: Tool | null = null;
  /** Year reports already shown; a new one opens its card. */
  private seenYears: number;
  /** The last piece of news shown, so each new one gets a toast. */
  private seenNews: number;
  /** Offers and contracts last seen, for the play statistics. */
  private readonly offerWatch = new OfferWatch();
  /** Goal status last seen, so the end screen shows once, when it changes. */
  private seenGoalStatus: GoalStatus | null;
  /** Run status last seen, so the run's end shows once, when it changes. */
  private seenRunStatus: "playing" | "won" | "lost" | null;
  /** Clock speed last seen, so each change by the player is counted once. */
  private seenSpeed: number;
  /** Whether the company had taken any fares or freight pay when last looked, so the first is counted once. */
  private earnedBefore: boolean;
  /** Whether the player had "Build my first line for me" build their first line, for the play statistics. */
  private usedHelper = false;
  /** When the player last pressed a key or touched the screen, to offer the speed tip only while they wait. */
  private lastInput = performance.now();
  /** Whether the speed tip has been shown, or the faster speeds found, in this browser. */
  private speedTipSeen = readFlag(SPEED_TIP_KEY);
  /** Whether the player has ever run the clock faster than 1× in this browser. */
  private speedUsed = readFlag(SPEED_USED_KEY);
  /** After each midnight, a pill with the day's profit, riders and growing towns. */
  private readonly daySummary: HTMLDivElement;
  /** The last day's numbers the pill was shown for, by DaySnapshot.day. */
  private seenDay: number;
  private daySummaryTimer = 0;
  /** The price level the business list was priced at, so it is priced again when prices rise. */
  private pricedAt = -1;
  /** The replay playing, with the bar over the map and the cover that keeps input off it; null when none is. */
  private replay: { replay: Replay; label: string; block: HTMLElement; bar: HTMLElement; caption: HTMLElement } | null = null;

  constructor(
    private readonly world: World,
    private readonly ui: UiState,
    private readonly controller: Controller,
    private readonly actions: GameActions,
    root: HTMLElement,
  ) {
    // Three islands across the top: building on the left, time in the middle, the company on the right.
    const toolbar = el("div", { className: "toolbar bar" });
    const build = el("div", { className: "group build" });
    const time = el("div", { className: "group time" });
    const company = el("div", { className: "group company" });
    toolbar.append(build, time, company);
    this.fitBar(toolbar, [build, time, company], build, company);
    const tools = el("div", { className: "tools" });
    /** A tool button, or, where this map keeps the tool back, a dimmed one with a padlock that only says so. */
    const toolButton = (tool: Tool, label: string, key: string, name: IconName, title: string, pick: () => void) => {
      const locked = !offers(world, tool);
      const button = el("button", {
        className: locked ? "tool locked" : "tool",
        title: locked ? `${label}: not on this map` : title,
        onclick: () => (locked ? controller.say(`${label} isn't on this map`) : pick()),
      }, [icon(locked ? "lock" : name), el("span", { className: "label" }, [label]), el("kbd", {}, [key])]);
      if (locked) button.setAttribute("aria-disabled", "true");
      tools.append(button);
      return button;
    };
    const addTool = ({ tool, label, key, icon: name }: (typeof TOOLS)[number]) =>
      this.toolButtons.set(tool, toolButton(tool, label, key, name, `${label} (${key})`, () => controller.setTool(tool)));
    for (const entry of TOOLS) if (entry.tool !== "bulldoze") addTool(entry);
    // Managing trains is apart from buying them: Trains lists yours, and buying is a button in the list.
    this.trainsButton = toolButton("train", "Trains", "N", "train", "Your trains (N): find one, or buy another", () =>
      controller.select(ui.selection?.kind === "trains" ? null : { kind: "trains", id: 0 }),
    );
    // Bulldoze undoes building, so it stands apart at the end rather than among the tools that build.
    tools.append(el("span", { className: "sep" }));
    addTool(TOOLS.find((t) => t.tool === "bulldoze")!);
    build.append(tools);
    this.turnButton = el("button", {
      title: "Station direction (R)",
      onclick: () => {
        ui.stationTurn = (ui.stationTurn + 1) % STATION_TURNS.length;
      },
    });
    this.stationKindSelect = el(
      "select",
      { title: "Kind of station", onchange: () => (ui.stationKind = this.stationKindSelect.value as UiState["stationKind"]) },
      [el("option", { value: "passenger" }, ["Passenger station"]), el("option", { value: "freight" }, ["Freight station"])],
    );
    this.stationKindSelect.value = ui.stationKind;
    this.railSelect = el(
      "select",
      { title: "Rails to lay", onchange: () => (ui.rail = this.railSelect.value as RailKind) },
      [el("option", { value: "iron" }), el("option", { value: "steel" })],
    );
    this.railSelect.value = ui.rail;
    this.trackModeSelect = el(
      "select",
      { title: "What a drag lays", onchange: () => (ui.trackMode = this.trackModeSelect.value as UiState["trackMode"]) },
      [
        el("option", { value: "track" }, ["Track"]),
        el("option", { value: "level", title: `Goes round hills to keep trains fast; costs more${TOUCH ? "" : ` (${LEVEL_KEY.toUpperCase()})`}` }, ["Level track"]),
        el("option", { value: "loop" }, ["Passing loop"]),
      ],
    );
    this.trackModeSelect.value = ui.trackMode;
    this.businessSelect = el(
      "select",
      { title: "Kind of business", onchange: () => (ui.businessKind = this.businessSelect.value as BusinessKind) },
      BUSINESS_KINDS.map((k) => el("option", { value: k })),
    );
    this.businessSelect.value = ui.businessKind;
    this.carsSelect = el(
      "select",
      { title: "Cars per new train", onchange: () => (ui.cars = Number(this.carsSelect.value)) },
      Array.from({ length: MAX_CARS }, (_, i) => el("option", { value: String(i + 1) }, [`${i + 1} car${i ? "s" : ""}`])),
    );
    this.carsSelect.value = String(ui.cars);
    this.kindSelect = el(
      "select",
      { title: "Kind of train", onchange: () => (ui.trainKind = this.kindSelect.value as TrainKind) },
      [el("option", { value: "passenger" }, ["Passenger"]), el("option", { value: "freight" }, ["Freight"])],
    );
    this.kindSelect.value = ui.trainKind;
    this.modelSelect = el("select", {
      title: "Model of train",
      onchange: () => (ui.models[ui.trainKind] = this.modelSelect.value as ModelId),
    });
    // The tool's own choices sit in a bar of their own under the toolbar, so the toolbar keeps to one row on an iPad.
    this.toolOptions = el("div", { className: "toolbar tool-options" }, [
      this.stationKindSelect,
      this.trackModeSelect,
      this.railSelect,
      this.businessSelect,
      this.turnButton,
      this.kindSelect,
      this.modelSelect,
      this.modelLook,
      this.carsSelect,
      this.modelInfo,
    ]);
    this.undoButton = el("button", { className: "undo", onclick: () => controller.undo() }, [icon("undo"), el("span", { className: "label" }, ["Undo"])]);
    this.pauseIcon = { play: icon("play"), pause: icon("pause") };
    this.pauseLabel = el("span", { className: "label" });
    this.pauseButton = el("button", { className: "pause", title: "Pause (Space)", onclick: () => (ui.paused = !ui.paused) }, [this.pauseIcon.play, this.pauseLabel]);
    this.speedLabel = el("span", { className: "label" });
    this.speedButton = el("button", {
      className: "speed",
      title: "Game speed 1×: tap for 2×",
      onclick: () => {
        ui.speed = SPEEDS[(SPEEDS.indexOf(ui.speed) + 1) % SPEEDS.length]!;
        ui.paused = false;
      },
    }, [icon("speed"), this.speedLabel]);
    build.append(this.undoButton);
    time.append(this.pauseButton, this.speedButton);
    this.clock = el("span", { className: "clock" });
    this.funds = el("button", {
      className: "funds",
      title: "Cash in hand: tap for your finances",
      onclick: () => controller.select({ kind: "finances", id: 0 }),
    });
    this.peopleCount = el("span", { className: "label" });
    this.peopleChip = el("button", { className: "people", onclick: () => controller.select({ kind: "population", id: 0 }) }, [icon("people"), this.peopleCount]);
    this.goalChip = el("button", {
      className: "goal",
      title: goalPanel(world)
        ? "How far the goal has got, and time left before the deadline: tap to show or hide the goal"
        : "Towns connected, and time left before the deadline: tap to show or hide the goal checklist",
      onclick: () => this.foldGuide(!this.guideFolded),
    });
    this.eraChip = new EraChip(() => this.showEraRecap());
    time.append(this.clock, this.eraChip.button);
    company.append(this.peopleChip, this.funds, this.goalChip);

    const fileInput = (this.fileInput = el("input", {
      type: "file",
      accept: "application/json,.json",
      hidden: true,
      onchange: () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (file) actions.importFile(file);
      },
    }));
    const menu = el("div", { className: "menu", hidden: true });
    const menuItem = (label: string, title: string, run: () => void) =>
      el("button", {
        title,
        onclick: () => {
          menu.hidden = true;
          run();
        },
      }, [label]);
    const small = (label: string, title: string, run: () => void) => {
      const b = menuItem(label, title, run);
      b.className = "small";
      return b;
    };
    const toggle = (label: string, title: string, on: boolean, flip: () => boolean) => {
      const b: HTMLButtonElement = el("button", {
        className: "switch-row",
        title,
        role: "switch",
        onclick: () => b.setAttribute("aria-checked", String(flip())),
      }, [el("span", {}, [label]), el("span", { className: "switch" })]);
      b.setAttribute("aria-checked", String(on));
      return b;
    };
    const heading = (text: string) => el("div", { className: "menu-heading" }, [text]);
    this.muteItem = toggle("Sound effects", "Sound effects on or off (M)", !controller.sound.muted, () => {
      controller.sound.setMuted(!controller.sound.muted);
      return !controller.sound.muted;
    });
    // Shown once this campaign map is won, so it is there after choosing to keep building.
    const nextItem = menuItem("Next map", "Go on to the next campaign map", () => this.startNextMap());
    const showNext = () => {
      const next = nextMap(this.world);
      nextItem.hidden = next === null;
      if (next) nextItem.textContent = `Next map: ${next.name}`;
    };
    menu.append(
      nextItem,
      menuItem("New game…", "Start a campaign map or a sandbox game", () => this.showScenario()),
      ...(restartQuery(world) ? [menuItem("Restart this map", "Start this map again from the beginning, with the same towns, money and deadline", () => actions.restart(true))] : []),
      menuItem("Reports", "Finances, lines and past years", () =>
        controller.select({ kind: this.world.money === null ? "lines" : "finances", id: 0 }),
      ),
      el("div", { className: "menu-row" }, [
        menuItem("Save", "Save now (the game also saves itself every 30 seconds)", () => actions.save()),
        small("Export", "Download this game as a file", () => actions.exportFile()),
        small("Picture", "Download a picture of the whole map", () => actions.exportPicture(this.summary())),
        small("Import", "Load a game from a file", () => fileInput.click()),
      ]),
      heading("Settings"),
      toggle("Night shading", "Darken the map at night, or keep it light all day", actions.nightShading(), () => actions.toggleNight()),
      toggle("Seasons", "Snow in winter, blossom in spring and turning leaves in autumn, or summer all year", actions.seasons(), () => actions.toggleSeasons()),
      toggle("Overview map", "A small map of the whole world in the corner, to jump around it", Overview.wanted(world), () => this.overview.toggle()),
      this.muteItem,
      toggle("Tool hints", "What each tool does and costs, in a strip at the bottom of the map; a hint's × hides that tool's", this.hintsOn, () => {
        this.setHints(!this.hintsOn);
        return this.hintsOn;
      }),
      toggle("Lesson tips", "On each map, a tip for what to do next under the goal, and on the first, a line on how to do each step", this.tipsOn, () => {
        this.setTips(!this.tipsOn);
        return this.tipsOn;
      }),
      toggle("Music", "Music on or off", controller.sound.music, () => {
        controller.sound.setMusic(!controller.sound.music);
        return controller.sound.music;
      }),
      toggle("Share play statistics", "Send anonymous figures on how the game goes (no names, no saved games) to help improve it", telemetry.enabled, () => {
        telemetry.setEnabled(!telemetry.enabled);
        return telemetry.enabled;
      }),
      heading("Help"),
      menuItem("How to play", "The goal, controls and rules", () => this.showIntro()),
      menuItem("Take the tour", "A quick look round the controls", () => this.startTour("full")),
      menuItem("Report a problem…", "Tell us what went wrong or what confused you, with a copy of this game", () => this.showReport()),
    );
    const menuButton = el("button", {
      className: "menu-button",
      title: "New game, reports, save, settings and help",
      onclick: () => {
        showNext();
        menu.hidden = !menu.hidden;
        // On a short screen it scrolls rather than run off the bottom.
        if (!menu.hidden) menu.style.maxHeight = `${Math.max(160, innerHeight - menu.getBoundingClientRect().top - 8)}px`;
      },
    }, [
      icon("menu"),
      el("span", { className: "label" }, ["Game"]),
    ]);
    this.menuButton = menuButton;
    company.append(el("span", { className: "menu-anchor" }, [menuButton, menu]), fileInput);
    document.addEventListener("pointerdown", (e) => {
      if (!menu.hidden && !(e.target instanceof Node && menuButton.parentElement!.contains(e.target))) menu.hidden = true;
    });

    this.hintText = el("span", { className: "hint-text" });
    this.hintClose = el("button", { className: "hint-close", title: "Hide this tool's hints (Game menu → Settings → Tool hints shows them again)", ariaLabel: "Hide this tool's hints", onclick: () => this.dismissHint() }, ["×"]);
    this.hint = el("div", { className: "hint-bar" }, [this.hintText, this.hintClose]);
    this.buildText = el("span", { className: "build-text" });
    this.buildButton = el("button", { className: "primary", onclick: () => controller.confirm() }, ["Build"]);
    this.buildBar = el("div", { className: "build-bar", hidden: true, role: "group", ariaLabel: "Build what is shown" }, [
      this.buildText,
      el("span", { className: "build-actions" }, [el("button", { onclick: () => controller.cancelProposal() }, ["Cancel"]), this.buildButton]),
    ]);
    this.daySummary = el("div", { className: "day-summary", hidden: true });
    this.message = el("div", { className: "toasts", role: "status", ariaLive: "polite" });
    this.panel = el("div", { className: "panel", hidden: true });
    this.modal = el("div", { className: "modal-backdrop", hidden: true });
    this.guide = el("div", { className: "guide" });
    // A phone starts with it folded to its pill, which names the step at hand, unless the player opened it before.
    this.guideFolded = readFolded(matchMedia(PHONE).matches);
    this.root = root;
    this.overview = new Overview(world, controller);
    // Bottom right: buttons to turn the map, above the overview when it is shown.
    const turn = (by: 1 | -1, label: string, title: string) =>
      el("button", { className: "turn", title, ariaLabel: title, onclick: () => controller.rotate(by) }, [label]);
    const turns = el("div", { className: "turn-row" }, [
      turn(-1, "↺", "Turn the map anticlockwise (,)"),
      turn(1, "↻", "Turn the map clockwise (.)"),
    ]);
    const corner = el("div", { className: "map-corner" }, [turns, this.overview.element]);
    const main = el("div", { className: "main" }, [this.guide, this.panel]);
    // On a phone the tools and their choices move to a dock along the bottom, in reach of a thumb.
    const dock = el("div", { className: "toolbar bar dock", hidden: true });
    root.append(toolbar, this.toolOptions, main, dock, this.hint, this.buildBar, this.daySummary, this.message, corner, this.modal);
    const phone = matchMedia(PHONE);
    const placeTools = () => {
      root.classList.toggle("phone", phone.matches);
      dock.hidden = !phone.matches;
      if (phone.matches) dock.append(this.toolOptions, build);
      else {
        toolbar.prepend(build);
        toolbar.after(this.toolOptions);
      }
    };
    placeTools();
    phone.addEventListener("change", placeTools);
    this.fitMapGap(main);
    // Its pointer moves aside rather than cover the tool's choices under the toolbar, the checklist or the panel.
    this.coach = new Coach(root, [this.toolOptions, this.guide, this.panel]);
    this.seenGoalStatus = world.goal?.status ?? null;
    this.seenBankruptAt = world.bankruptAt;
    this.fundsWatch = new FundsWatch(world);
    this.seenYears = world.years.length;
    this.seenRunStatus = world.run?.status ?? null;
    this.seenNews = world.news.at(-1)?.id ?? 0;
    this.connectedCount = world.goal?.connected.length ?? 0;
    this.seenDay = world.history.at(-1)?.day ?? 0;
    this.seenSpeed = ui.speed;
    this.earnedBefore = world.takings() > 0;
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => (this.lastInput = performance.now()), { capture: true });
  }

  /**
   * Puts the top bar on two rows (see `.toolbar.bar.stacked`) whenever its three groups don't fit
   * side by side: on a narrow screen, a laptop whose wider mouse-sized buttons need more room, at a
   * browser zoom, or once the money grows longer. Where even the tools and the company island don't fit
   * side by side (a Chromebook's 1280 pixels), the company joins the time pill on the second row
   * (`.crowded`) rather than take a third. The groups keep their widths either way, so it settles.
   */
  private fitBar(bar: HTMLElement, groups: HTMLElement[], build: HTMLElement, company: HTMLElement): void {
    const fit = () => {
      const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
      // The tools count only while they are in the bar, not in a phone's dock.
      const width = (g: HTMLElement) => (g.hidden || g.parentElement !== bar ? 0 : g.getBoundingClientRect().width);
      const room = bar.clientWidth + 0.5;
      const needed = groups.reduce((sum, g) => sum + width(g), 0) + gap * (groups.length - 1);
      bar.classList.toggle("stacked", needed > room);
      bar.classList.toggle("crowded", width(build) + gap + width(company) > room);
    };
    const watch = new ResizeObserver(fit);
    for (const node of [bar, ...groups]) watch.observe(node);
  }

  /**
   * Keeps the tool hint and the day's summary over the map between the checklist and the panel
   * (`--map-left` and `--map-right` on the HUD), so on a short screen, where both run to the bottom,
   * neither is covered; and narrows the panel (`--panel-room`) where the map left between them would be
   * too thin to read a hint in. Side by side only: stacked, on a narrow screen, the hint spans it.
   */
  private fitMapGap(main: HTMLElement): void {
    let queued = 0;
    const fit = () => {
      queued = 0;
      const style = getComputedStyle(main);
      const row = style.flexDirection === "row";
      const gap = parseFloat(style.columnGap) || 0;
      const box = main.getBoundingClientRect();
      const guide = this.guide.getBoundingClientRect();
      const left = row && guide.width > 0 ? guide.right : box.left;
      const panel = this.panel.getBoundingClientRect();
      const right = row && panel.width > 0 ? panel.left : box.right;
      this.root.style.setProperty("--panel-room", row ? `${Math.max(PANEL_MIN_WIDTH, box.right - left - 2 * gap - MAP_GAP_MIN)}px` : "100%");
      this.root.style.setProperty("--map-left", `${left + gap}px`);
      this.root.style.setProperty("--map-right", `${innerWidth - right + gap}px`);
      // Stacked, the panel runs the screen's width at the bottom: the hint goes above it.
      const above = !row && panel.height > 0 ? innerHeight - panel.top + gap : 0;
      if (this.root.classList.contains("phone")) {
        // Above a phone's dock (or the sheet over it): the turn buttons at the bottom of the map, the hint over them.
        const floor = Math.max(innerHeight - box.bottom + gap, above);
        this.root.style.setProperty("--map-top", `${box.top}px`);
        this.root.style.setProperty("--map-floor", `${floor}px`);
        this.root.style.setProperty("--map-bottom", `${floor + TURN_ROW}px`);
      } else this.root.style.setProperty("--map-bottom", `${Math.max(HINT_BOTTOM, above)}px`);
    };
    // A frame later: setting the panel's room resizes it, and that is measured on the next pass.
    const watch = new ResizeObserver(() => (queued ||= requestAnimationFrame(fit)));
    for (const node of [main, this.guide, this.panel]) watch.observe(node);
  }

  /** Where the checklist is, for the tour and help to say: at the top of a phone held upright, else on the left; folded on a phone, so tap it. */
  private guideSide(): string {
    if (!this.root.classList.contains("phone")) return "on the left";
    return `${innerHeight > innerWidth ? "at the top" : "on the left"} (tap it to open it)`;
  }

  private foldGuide(folded: boolean): void {
    this.guideToOffers = !folded && this.guideFolded && this.guideNext === OFFER_NEXT;
    this.guideFolded = folded;
    this.guideKey = "";
    try {
      localStorage.setItem(GUIDE_FOLDED_KEY, folded ? "1" : "0");
    } catch {
      // Only a convenience; the checklist simply opens again next time.
    }
  }

  private runStep(action: StepAction): void {
    if (action.kind === "train") {
      this.controller.select({ kind: "train", id: action.trainId });
      return;
    }
    this.controller.setTool(action.tool);
    if (action.tool === "station") this.ui.stationKind = action.stationKind;
    if (action.tool === "train") this.ui.trainKind = action.trainKind;
  }

  /**
   * The checklist's heading, which is also its minimise button: tap anywhere on it to tuck the
   * checklist away to a small pill, which keeps showing `progress`, and tap again to open it.
   */
  private guideHeader(title: string, progress: () => string, next: string | null = null): HTMLElement {
    const folded = this.guideFolded;
    const summary = el("span", { className: "guide-progress" });
    const button = el(
      "button",
      { className: "guide-head toggle", title: folded ? "Show the checklist" : "Minimise the checklist", ariaExpanded: String(!folded), onclick: () => this.foldGuide(!this.guideFolded) },
      [
        el("strong", {}, [title]),
        ...(folded ? [summary] : []),
        el("span", { className: "chevron", ariaHidden: "true" }, [folded ? "⌄" : "⌃"]),
        // On a phone the pill also names the step at hand, highlighted, and pulses when it changes.
        ...(folded && next ? [el("span", { className: "guide-next" }, [next])] : []),
      ],
    );
    this.guide.classList.toggle("nudge", folded && next !== null);
    if (next !== this.guideNext) {
      this.guideNext = next;
      this.guide.classList.remove("fresh");
      if (next) requestAnimationFrame(() => this.guide.classList.add("fresh"));
    }
    // Folded, the pill keeps its progress up to date; open, the list below does that.
    this.guideLive = folded
      ? () => {
          const text = progress();
          if (summary.textContent !== text) summary.textContent = text;
        }
      : null;
    this.guideLive?.();
    return button;
  }

  /** The goal checklist: ticks off the steps to a first line, then counts the towns. */
  private syncGuide(): void {
    const goal = this.world.goal;
    const targets = this.world.yearTargets;
    this.guide.hidden = goal === null && targets === null;
    if (this.guide.hidden) return;
    const key = `${this.world.version}:${targets?.year ?? 0}`;
    if (this.guideKey !== key) {
      this.guideKey = key;
      if (goalPanel(this.world)) {
        this.obj = null;
        this.buildGoalPanel();
      } else if (goal) {
        const obj = objectives(this.world);
        this.obj = obj;
        this.announce(obj);
        this.buildGuide(obj);
      } else {
        this.obj = null;
        this.buildTargetsGuide();
      }
      if (!this.guideFolded) this.guide.append(this.guideMore());
      this.guide.classList.toggle("full", this.guideFull);
    }
    this.guideLive?.();
  }

  /**
   * On a phone the checklist shows only what to do now (its `.brief` parts: the step at hand, the goal's
   * count and tip); this link opens the rest (stars, notes, contracts, help) and closes it again.
   */
  private guideMore(): HTMLElement {
    return el("button", {
      className: "link guide-more",
      onclick: () => {
        this.guideFull = !this.guideFull;
        this.guideKey = "";
      },
    }, [this.guideFull ? "Show less" : "Show more"]);
  }

  /** A showcase with money has no goal: the checklist shows just the year's targets. */
  private buildTargetsGuide(): void {
    const targetsDone = () => {
      const all = this.world.targetProgress();
      return `${all.filter((t) => t.met).length} of ${all.length} done`;
    };
    this.guide.replaceChildren(this.guideHeader(`${this.world.startYear + this.world.yearTargets!.year - 1} targets`, targetsDone));
    this.guide.classList.toggle("folded", this.guideFolded);
    if (this.guideFolded) return;
    const { list, live } = this.targetsList();
    const help = el("button", { className: "link", onclick: () => this.showIntro() }, ["How to play"]);
    const business = this.businessLists();
    this.guide.append(list, ...business.nodes, el("div", { className: "guide-foot" }, [help]));
    this.guideLive = () => {
      live();
      business.live();
    };
  }

  /** The year's targets as a checklist, kept up to date. */
  private targetsList(): { list: HTMLElement; live: () => void } {
    const list = el("ol", { className: "steps brief" });
    const items = this.world.targetProgress().map(() => {
      const title = el("span", { className: "title" });
      const progress = el("p", {});
      const item = el("li", {}, [title, progress]);
      list.append(item);
      return { item, title, progress };
    });
    const live = () => {
      const now = this.world.targetProgress();
      now.forEach((t, i) => {
        const row = items[i];
        if (!row) return;
        row.item.className = t.met ? "done target" : "target";
        if (row.title.textContent !== t.name) row.title.textContent = t.name;
        if (row.progress.textContent !== t.text) row.progress.textContent = t.text;
      });
    };
    live();
    return { list, live };
  }

  /**
   * Towns' contracts and what is going on on the map, once the company is in business. With
   * `offersFirst` (a sandbox map, where they go above the year's targets) the heading counts new
   * offers and a phone shows the offers without Show more.
   */
  private businessLists(offersFirst = false): { nodes: HTMLElement[]; contracts: HTMLElement[]; head: HTMLElement | null; happenings: HTMLElement[]; live: () => void } {
    const world = this.world;
    if (!inBusiness(world)) return { nodes: [], contracts: [], head: null, happenings: [], live: () => {} };
    const era = eraSection(world, this.controller);
    const fresh = world.requests.filter((r) => !r.accepted).length;
    const brief = offersFirst && fresh > 0 ? " brief" : "";
    const head = el("div", { className: `guide-head sub${brief}` }, [
      el("strong", {}, ["Contracts"]),
      ...(offersFirst && fresh > 0 ? [el("span", { className: "offer-count" }, [`✉ ${fresh} new`])] : []),
    ]);
    const nodes: HTMLElement[] = [...era.nodes, head];
    const rows: Array<() => void> = [era.live];
    if (world.requests.length === 0) {
      nodes.push(
        el("p", { className: "guide-note" }, [
          offersFirst ? "None right now. Towns and factories send offers every few months." : "None on offer. Now and then a town offers a contract, with a bonus for doing it in time.",
        ]),
      );
    } else {
      const list = el("ol", { className: `steps${brief}` });
      for (const r of world.requests) {
        const row = contractRow(world, this.controller, r, { link: true, brief: offersFirst });
        rows.push(row.live);
        list.append(row.node);
      }
      nodes.push(list);
    }
    const survey = rivalSurveyRow(world);
    const happenings: HTMLElement[] = [];
    if (world.events.length > 0 || survey) {
      happenings.push(el("div", { className: "guide-head sub" }, [el("strong", {}, ["Happening now"])]));
      happenings.push(
        el(
          "ol",
          { className: "steps" },
          [
            ...world.events.map((e) =>
              el("li", { className: "happening" }, [
                el("span", { className: "title" }, [eventTitle(world, e)]),
                el("p", {}, [capitalise(eventUntil(this.world, e))]),
              ]),
            ),
            ...(survey ? [survey] : []),
          ],
        ),
      );
    }
    const live = () => {
      for (const row of rows) row();
    };
    live();
    return { nodes: [...nodes, ...happenings], contracts: nodes, head, happenings, live };
  }

  /** Says so when a step is ticked off in play (not when the game is first loaded). */
  private announce(obj: Objectives): void {
    const connected = this.world.goal?.connected.length ?? 0;
    const more = connected > this.connectedCount;
    this.connectedCount = connected;
    if (more && this.world.goal?.status === "playing") this.controller.sound.play("connected");
    const all = [...obj.steps, ...(obj.profit ? [obj.profit] : []), ...(obj.bonus ? [obj.bonus] : []), obj.service];
    const done = new Set(all.filter((s) => s.done).map((s) => s.id));
    const before = this.doneSteps;
    this.doneSteps = done;
    if (!before) return;
    const fresh = all.filter((s) => s.done && !before.has(s.id));
    for (const step of fresh) telemetry.track("step_done", { step: step.id, minutes: Math.round(this.world.time) });
    // The walkthrough steps can tick together when the first train runs; name only the last.
    const last = fresh.at(-1);
    if (!last) return;
    const next = obj.steps.find((s) => !s.done);
    const title = last === obj.bonus || last === obj.service ? bonusTitle(last) : last.title;
    if (!more) this.controller.sound.play("step");
    this.controller.say(next ? `✓ ${title}. Next: ${next.title.toLowerCase()}` : `✓ ${title}`);
  }

  private buildGuide(obj: Objectives): void {
    const goal = this.world.goal!;
    const townsDone = () => `${goal.connected.length} of ${this.world.towns.length} towns`;
    const offer = this.world.requests.some((r) => !r.accepted);
    const next =
      goal.status === "playing"
        ? ([...obj.steps, ...(obj.profit ? [obj.profit] : [])].find((s) => !s.done)?.title ?? (obj.service.done ? null : bonusTitle(obj.service)))
        : offer
          ? OFFER_NEXT
          : null;
    this.guide.replaceChildren(this.guideHeader(this.mapName() ?? (this.world.run ? "Run: connect the towns" : "Goal: connect the towns"), townsDone, next));
    this.stepButton = null;
    this.guide.classList.toggle("folded", this.guideFolded);
    if (this.guideFolded) return;

    const walkthrough = obj.steps.slice(0, -1);
    const all = obj.steps.at(-1)!;
    const list = el("ol", { className: "steps brief" });
    const current = obj.steps.find((s) => !s.done);
    const liveTrains: Array<() => void> = [];
    if (walkthrough.every((s) => s.done)) {
      list.append(el("li", { className: "done" }, ["First line running"]));
    } else {
      for (const step of walkthrough) list.append(this.stepItem(step, step === current, liveTrains));
    }
    const allItem = this.stepItem(all, all === current, liveTrains);
    allItem.append(this.townList(goal.connected));
    list.append(allItem);
    const run = this.world.run;
    if (goal.status === "won") {
      const next = nextMap(this.world);
      const won = el("li", { className: "done won" }, [
        run
          ? `Every town linked. Now meet ${RUN_TARGETS_NEEDED} of each year's three targets.`
          : next
            ? "You won! Keep building, or go on to the next map."
            : "You won! Keep building, or start a new game from the Game menu.",
      ]);
      if (next) won.append(el("button", { className: "primary", onclick: () => this.startNextMap() }, [`Next map: ${next.name}`]));
      list.append(won);
    }
    if (goal.status === "lost") {
      const why = goal.bankrupt ? "The company went bankrupt" : "Time ran out";
      const again = restartQuery(this.world) !== null;
      const lost = el("li", { className: "lost" }, [
        run
          ? `${why}: the run is over. You can keep playing this map.`
          : `${why}. ${again ? "Try this map again, or keep" : "You can keep"} playing it without a goal.`,
      ]);
      if (again) lost.append(el("button", { className: "primary", onclick: () => this.actions.restart(true) }, ["Try this map again"]));
      list.append(lost);
    }
    // The bonus steps, once the first line runs: under a heading of their own, lighter than the goal, a done one ticked.
    const bonus: HTMLElement[] = [];
    if (walkthrough.every((s) => s.done)) {
      if (obj.profit) list.append(this.stepItem(obj.profit, !obj.profit.done && all.done, liveTrains));
      const extras = el("ol", { className: "steps bonus-steps" });
      for (const step of [...(obj.bonus ? [obj.bonus] : []), obj.service]) extras.append(this.stepItem(step, !step.done, liveTrains, true));
      bonus.push(el("div", { className: "guide-head sub bonus-head" }, [el("strong", {}, ["Bonus"]), el("span", {}, ["optional"])]), extras);
    }

    const help = el("button", { className: "link", onclick: () => this.showIntro() }, ["How to play"]);
    // Lost, the line above offers it already.
    const restart =
      goal.status !== "lost" && restartQuery(this.world)
        ? [" · ", el("button", { className: "link", onclick: () => this.actions.restart(true) }, ["Restart this map"])]
        : [];
    // While the towns are still to link, the countdown to the deadline under the steps.
    const timeRow = goal.status === "playing" ? el("p", { className: "mission-row time-left brief" }) : null;
    const year = this.world.yearTargets;
    let targetsLive: (() => void) | null = null;
    // On a sandbox map the world's offers come before the year's targets.
    const offersFirst = sandboxOffers(this.world);
    const business = this.businessLists(offersFirst);
    // Only the contracts: what is happening on the map stays below the targets.
    const first = offersFirst ? business.contracts : [];
    if (year && goal.status !== "playing") {
      const { list: targets, live } = this.targetsList();
      targetsLive = live;
      this.guide.append(list, ...first, el("div", { className: "guide-head sub" }, [el("strong", {}, [`${this.world.startYear + year.year - 1} targets`])]), targets, ...bonus);
    } else {
      this.guide.append(list, ...(timeRow ? [timeRow] : []), ...first, ...bonus);
    }
    if (run) {
      const line =
        run.status === "playing"
          ? `Run: ${this.world.calendarYear()}, year ${Math.min(yearOf(this.world.time), RUN_YEARS)} of ${RUN_YEARS}`
          : run.status === "won"
            ? `Run complete: ${formatMoney(run.score!)}`
            : "Run over";
      this.guide.append(el("div", { className: "guide-head sub" }, [el("strong", {}, [line])]));
      if (run.cards.length > 0) {
        this.guide.append(
          el("ul", { className: "cards-held" }, [
            ...run.cards.map((id) => el("li", { title: CARDS[id].text }, [CARDS[id].name])),
            ...combosOf(run.cards).map((c) => el("li", { className: "combo", title: c.text }, [`★ ${c.name}`])),
          ]),
        );
      }
      const entry = run.daily ? dailyEntry(run.daily) : null;
      if (entry && !entry.posted) {
        this.guide.append(
          el("button", {
            className: "link",
            onclick: () => void this.postDaily().then((reply) => reply && this.controller.say(placeText(reply), "good")),
          }, ["Post today's result"]),
        );
      }
    }
    this.guide.append(...(offersFirst ? business.happenings : business.nodes), el("div", { className: "guide-foot" }, [help, ...restart]));
    // Opened from a pill that named a new offer: the contracts are what it should show first. Their
    // heading, not whatever is placed ahead of it.
    const head = business.head;
    if (this.guideToOffers && offersFirst && head) {
      requestAnimationFrame(() => {
        this.guide.scrollTop += head.getBoundingClientRect().top - this.guide.getBoundingClientRect().top;
      });
    }
    this.guideToOffers = false;
    this.guideLive = () => {
      for (const f of liveTrains) f();
      if (timeRow) this.showTimeLeft(timeRow);
      targetsLive?.();
      business.live();
    };
  }

  /** Leaves this won campaign map for what comes next, without asking: its stars were kept when it was won. */
  private startNextMap(): void {
    const next = nextMap(this.world);
    if (next) this.actions.start(next.query, false);
  }

  /** Keeps a goal's countdown row ("3 months left", "29 h left") up to date, amber in its last month. */
  private showTimeLeft(row: HTMLElement): void {
    const left = this.world.deadline! - this.world.time;
    const text = timeLeft(left);
    if (row.textContent !== text) row.textContent = text;
    row.classList.toggle("soon", left < MINUTES_PER_DAY);
  }

  /**
   * The goal panel, on a mission and on every campaign map after the first: the goal as one sentence and
   * how far it has got, money and time left, the lesson's tip while one is needed, and the stars, which
   * ask only for what the map has taught.
   */
  private buildGoalPanel(): void {
    const world = this.world;
    const goal = world.goal!;
    const count = goalCount(world);
    const amount = (n: number) => n.toLocaleString("en-US");
    const short = () => {
      const now = goalCount(world);
      return `${amount(now.done)}/${amount(now.target)}${now.unit.startsWith("t ") ? " t" : ""}`;
    };
    this.tip = goal.status === "playing" ? this.currentTip() : null;
    this.guide.replaceChildren(this.guideHeader(this.mapName() ?? "Goal", short, this.tip?.title ?? null));
    this.guide.classList.toggle("folded", this.guideFolded);
    const yards = [...world.stations.values()].filter((s) => s.kind === "freight" && s.factoryId !== null);
    const worksYards = yards.filter((s) => world.worksOf(s));
    this.looseMine =
      this.tip?.id === "train" ? (yards.find((s) => !world.worksOf(s) && !worksYards.some((w) => routable(world, s, w))) ?? null) : null;
    if (this.guideFolded) return;

    const fill = el("span");
    fill.style.width = `${Math.min(100, (count.done / count.target) * 100)}%`;
    const money = el("p", { className: "mission-row" });
    const time = el("p", { className: "mission-row time-left" });
    const red = offers(world, "loan") ? "" : " Borrowing isn't on this map, and";
    const level = world.campaign ? CAMPAIGN[world.campaign.level] : undefined;
    const body: HTMLElement[] = [
      el("p", { className: "mission-goal brief", title: goalSentence(world) }, [goalShort(world)]),
      el("div", { className: "meter brief" }, [fill]),
      el("p", { className: "mission-row brief" }, [el("strong", {}, [`${amount(count.done)} of ${amount(count.target)}`]), ` ${count.unit}`]),
      money,
      ...(goal.status === "playing" ? [time] : []),
      el("p", { className: "guide-note" }, [`${goalNote(world)}${red}${red ? " two" : " Two"} midnights in a row in the red is bankruptcy.`]),
    ];
    const tip = this.tip;
    if (tip) body.push(el("div", { className: "mission-tip brief" }, [el("strong", {}, [tip.title]), el("p", {}, [tip.text])]));
    if (goal.status === "won") body.push(el("p", { className: "mission-end won brief" }, ["Done! The map is yours to keep building."]));
    if (goal.status === "lost") {
      const why = goal.bankrupt ? "The company went bankrupt" : "Time ran out";
      body.push(
        el("p", { className: "mission-end lost brief" }, [`${why} at ${amount(count.done)} of ${amount(count.target)} ${count.unit}. Try this map again, or keep playing it without a goal.`]),
        el("p", { className: "brief" }, [el("button", { className: "primary", onclick: () => this.actions.restart(true) }, ["Try this map again"])]),
      );
    }
    const star = (met: boolean, text: string) => el("li", { className: met ? "met" : "" }, [`${met ? "★" : "☆"} ${text}`]);
    const early = `A month to spare: done by the end of ${world.dayName(goal.deadlineDay - 1)}`;
    let starItems: HTMLElement[];
    if (world.mission) {
      const stars = missionStars(world);
      starItems = [
        star(goal.status === "won", `Make ${count.target} ${count.unit} in time`),
        star(stars.early, early),
        star(stars.kept, `${formatMoney(Math.round(goal.startingFunds * MISSION_KEEP_SHARE))} or more still in hand`),
      ];
    } else {
      const won = goal.status === "won" && goal.endedAt !== null;
      starItems = [
        star(won, "Meet the goal in time"),
        star(won && goal.deadlineDay * MINUTES_PER_DAY - goal.endedAt! >= MINUTES_PER_DAY, early),
        star(
          won && world.loan === 0 && (world.money ?? 0) >= goal.startingFunds * STAR_FUNDS_SHARE,
          moneyStarText(world),
        ),
      ];
    }
    body.push(el("div", { className: "guide-head sub" }, [el("strong", {}, ["Stars"])]), el("ul", { className: "star-list" }, starItems));
    if (level) body.push(el("p", { className: "guide-note" }, [`New on this map: ${level.teaches}.`]));
    this.guide.append(...body);
    const year = world.yearTargets;
    let targetsLive: (() => void) | null = null;
    if (year && goal.status !== "playing") {
      const { list, live } = this.targetsList();
      targetsLive = live;
      this.guide.append(el("div", { className: "guide-head sub" }, [el("strong", {}, [`${world.startYear + year.year - 1} targets`])]), list);
    }
    const business = this.businessLists();
    const help = el("button", { className: "link", onclick: () => this.showIntro() }, ["How to play"]);
    // Lost, the line above offers it already.
    const restart = goal.status === "lost" ? [] : [" · ", el("button", { className: "link", onclick: () => this.actions.restart(true) }, ["Restart this map"])];
    this.guide.append(...business.nodes, el("div", { className: "guide-foot" }, [help, ...restart]));
    this.guideLive = () => {
      const cash = `${formatMoney(world.money ?? 0)} in hand${world.loan > 0 ? `, ${formatMoney(world.loan)} borrowed` : ""}`;
      if (money.textContent !== cash) money.textContent = cash;
      money.classList.toggle("red", (world.money ?? 0) < 0);
      this.showTimeLeft(time);
      targetsLive?.();
      business.live();
    };
  }

  /**
   * The lesson's tip at hand: the first that matters and isn't done. A tip done once never comes
   * back, even if what it asked for is taken away; each is ticked off with a word as it is done.
   */
  private currentTip(): Tip | null {
    const lesson = this.tipsOn ? lessonFor(this.world) : null;
    if (!lesson) return null;
    const first = this.tipsDone === null;
    const done = (this.tipsDone ??= new Set());
    for (const tip of lesson.tips) {
      if (!tip.done || done.has(tip.id)) continue;
      done.add(tip.id);
      if (first) continue;
      telemetry.track("step_done", { step: `${lesson.key}-${tip.id}`, minutes: Math.round(this.world.time) });
      this.controller.sound.play("step");
      this.controller.say(`✓ ${tip.title}`);
    }
    return lesson.tips.find((t) => t.relevant && !done.has(t.id)) ?? null;
  }

  /** Where the in-play pointer goes on the goal panel: the control or the spot on the map the tip at hand is about, or Resume once a train has stops. */
  private lessonPointer(): { target: Target; text: string } | null {
    const tip = this.tip;
    const world = this.world;
    if (!tip) return this.ui.paused && world.trains.some((t) => !t.railway && t.stops.length > 1) ? { target: [this.pauseButton], text: "Press Resume to start the clock" } : null;
    const tap = TOUCH ? "Tap" : "Click";
    const at = (f: Factory) => this.controller.screenPoint(f.x + FACTORY_SIZE / 2, f.y + FACTORY_SIZE / 2);
    const tileAt = (t: number) => this.controller.screenPoint((t % world.width) + 0.5, Math.floor(t / world.width) + 0.5);
    const pick = (tool: Tool, label: string) => (this.ui.tool === tool ? null : { target: [this.toolButtons.get(tool)!], text: `Pick ${label}` });
    /** Freight stations wanted at factories making `cargoes`: the tool, Freight station, then the next factory without one. */
    const freightStation = (cargoes: string[]) => {
      const picked = pick("station", "Station");
      if (picked) return picked;
      if (this.ui.stationKind !== "freight") return { target: [this.stationKindSelect], text: "Choose Freight station" };
      const collected = new Set([...world.stations.values()].map((s) => s.factoryId));
      const next = world.factories.find((f) => !f.closed && cargoes.includes(factoryCargo(f, world)) && !collected.has(f.id));
      return next ? { target: at(next), text: `${tap} inside the orange outline round ${next.name}` } : null;
    };
    /** Toward a train's timetable: its + Add stop once it is open, else the Trains list; or Buy a train with none. */
    const timetable = (train: Train | undefined, text: string) => {
      if (!train) return this.buyTrainButton?.isConnected ? { target: [this.buyTrainButton], text: "Buy a train" } : { target: [this.trainsButton], text: "Open Trains" };
      const sel = this.ui.selection;
      if (sel?.kind === "train" && sel.id === train.id && this.addStopButton?.isConnected) return { target: [this.addStopButton], text };
      return { target: [this.trainsButton], text: `Open Trains, then ${train.name}` };
    };
    const passenger = world.trains.find((t) => !t.railway && t.kind === "passenger");
    switch (tip.id) {
      case "stations":
        return freightStation(["steel", "iron", "coal", "ore"]);
      case "freightStations":
        return freightStation(["timber", "stone"]);
      case "train": {
        const train = world.trains.find((t) => !t.railway && t.kind === "freight");
        const loose = this.looseMine;
        if (!train && loose) return pick("track", "Track") ?? { target: tileAt(loose.tiles[1]!), text: `Drag from ${loose.name} to the works' station` };
        if (train) return timetable(train, "Add the mines and the works as stops");
        if (this.ui.tool === "train") {
          const mine = [...world.stations.values()].find((s) => s.factoryId !== null && world.factories[s.factoryId - 1]!.kind !== "steelWorks");
          return mine ? { target: tileAt(mine.tiles[1]!), text: `${tap} ${mine.name} to put a train there` } : null;
        }
        return timetable(undefined, "");
      }
      case "freightTrain":
        return timetable(world.trains.find((t) => !t.railway && t.kind === "freight"), "Add the factory and the town as stops");
      case "sell": {
        const works = world.factories.find((f) => f.kind === "steelWorks" && !f.closed);
        if (!works || this.ui.selection?.kind === "factory") return null;
        return { target: at(works), text: `${tap} the works to see who buys steel` };
      }
      case "stops":
        return timetable(passenger, "Add more towns as stops");
      case "cars":
        if (this.ui.tool === "train") return { target: [this.carsSelect], text: "Choose 2 or 3 cars" };
        return timetable(undefined, "");
      case "borrow":
        return this.ui.selection?.kind === "finances" ? null : { target: [this.funds], text: "Tap your money to borrow" };
      case "bridge":
        return pick("track", "Track");
      case "second":
        return passenger ? { target: [this.trainsButton], text: `Open Trains, then ${passenger.name}, then Copy, other way` } : null;
      case "loop":
        return pick("track", "Track");
      case "ring": {
        const served = new Set([...world.stations.values()].filter((s) => s.kind === "passenger").map((s) => s.townId));
        if (world.towns.some((t) => !served.has(t.id))) return pick("station", "Station");
        return timetable(passenger, "Add each town as a stop, in turn round the ring");
      }
      case "more":
        return passenger ? { target: [this.trainsButton], text: `Open Trains, then ${passenger.name}, then Copy train` } : null;
      case "signals":
        return pick("signal", "Signal");
    }
  }

  private stepItem(step: Step, current: boolean, live: Array<() => void>, bonus = false): HTMLLIElement {
    const item = el("li", { className: [step.done ? "done" : current ? "current" : "todo", bonus ? "bonus" : ""].join(" ") }, [
      el("span", { className: "title" }, [step.title]),
    ]);
    if (!current || step.done) return item;
    if (this.tipsOn) item.append(el("p", {}, [step.detail]));
    const train = this.world.trains.find((t) => t.id === step.trainId);
    if (train) {
      const status = el("p", { className: "train-status" });
      live.push(() => {
        status.textContent = `${train.name}: ${describeTrain(this.world, train)}`;
      });
      item.append(status);
    }
    if (step.action) {
      const { label, do: action } = step.action;
      const button = el("button", { className: "primary", onclick: () => this.runStep(action) }, [label]);
      if (!bonus) this.stepButton = button;
      item.append(button);
    }
    if (step.id === "station") {
      item.append(el("button", { className: "link", onclick: () => this.firstLineForMe() }, ["Build my first line for me"]));
    }
    return item;
  }

  /** The checklist's "Build my first line for me": two stations, the track between and a train, at the usual prices. */
  private firstLineForMe(): void {
    const built = buildFirstLine(this.world);
    if (!built.ok) {
      this.controller.refuse(built.reason);
      return;
    }
    this.usedHelper = true;
    this.controller.sound.play("train");
    const [a, b] = built.value.stationIds.map((id) => this.world.stations.get(id)!) as [Station, Station];
    const w = this.world.width;
    const [ma, mb] = [a, b].map((s) => s.tiles[Math.floor(s.tiles.length / 2)]!) as [number, number];
    this.controller.centerOn(((ma % w) + (mb % w)) / 2 + 0.5, (Math.floor(ma / w) + Math.floor(mb / w)) / 2 + 0.5);
    this.controller.say(`✓ First line built: ${a.name} to ${b.name}, ${formatMoney(built.value.cost)}.${this.ui.paused ? " Press Resume to start the clock." : ""}`);
  }

  /** Every town, ticked once connected; tapping one brings it into view. */
  private townList(connected: readonly number[]): HTMLUListElement {
    return el(
      "ul",
      { className: "towns" },
      this.world.towns.map((town) => {
        const done = connected.includes(town.id);
        return el("li", { className: done ? "done" : "todo" }, [
          el("button", {
            className: "link",
            title: `Look at ${town.name}`,
            onclick: () => this.controller.centerOn(town.x + 0.5, town.y + 0.5),
          }, [town.name]),
        ]);
      }),
    );
  }

  private openModal(title: string, paragraphs: Array<string | Node>, buttons: HTMLButtonElement[]): void {
    this.ui.paused = true;
    this.modal.classList.remove("over-toasts");
    this.modal.replaceChildren(
      el("div", { className: "modal" }, [
        el("h1", {}, [title]),
        ...paragraphs.map((p) => (typeof p === "string" ? el("p", {}, [p]) : p)),
        el("div", { className: "modal-actions" }, buttons),
      ]),
    );
    this.modal.hidden = false;
  }

  private closeModal(resume: boolean): void {
    this.modal.hidden = true;
    if (resume) this.ui.paused = false;
  }

  /** Game → Report a problem: a note, and a copy of the game unless the player leaves it out. */
  private showReport(): void {
    const resume = !this.ui.paused;
    const note = el("textarea", {
      className: "report-note",
      rows: 6,
      maxLength: MAX_NOTE,
      placeholder: "What happened, and what did you expect? Where on the map were you, and what were you doing?",
    });
    const withGame = el("input", { type: "checkbox", checked: true });
    const problem = el("p", { className: "report-problem", hidden: true });
    const cancel = el("button", { onclick: () => this.closeModal(resume) }, ["Cancel"]);
    const send: HTMLButtonElement = el("button", {
      className: "primary",
      disabled: true,
      onclick: () => {
        send.disabled = cancel.disabled = note.disabled = withGame.disabled = true;
        send.textContent = "Sending…";
        problem.hidden = true;
        void this.actions.reportProblem(note.value.trim(), withGame.checked).then((reason) => {
          if (reason === null) {
            this.openModal("Thank you", ["Your report is in. It helps make the game better."], [
              el("button", { className: "primary", onclick: () => this.closeModal(resume) }, ["Back to the game"]),
            ]);
            return;
          }
          problem.textContent = reason;
          problem.hidden = false;
          send.textContent = "Send";
          send.disabled = cancel.disabled = note.disabled = withGame.disabled = false;
        });
      },
    }, ["Send"]);
    note.oninput = () => (send.disabled = note.value.trim() === "");
    const tester = telemetry.tester;
    this.openModal(
      "Report a problem",
      [
        "Something not working, or not making sense? Say what happened and it goes straight to the developer.",
        note,
        el("label", { className: "report-game" }, [withGame, "Send a copy of this game too (the map and your progress), so the problem can be seen as it was"]),
        ...(tester ? [el("p", { className: "hint" }, [`Sent as playtester “${tester}”.`])] : []),
        problem,
      ],
      [cancel, send],
    );
    note.focus();
  }

  /** The goal briefing: shown at the start of a new game and from the goal chip. */
  showIntro(): void {
    const goal = this.world.goal;
    const railway = this.world.trains.find((t) => t.railway);
    const depotStop = railway?.stops.find((s) => s.freight === "unload");
    const depot = depotStop ? this.world.stations.get(depotStop.stationId) : undefined;
    const more = (summary: string, paragraphs: string[]) =>
      el("details", {}, [el("summary", {}, [summary]), ...paragraphs.map((p) => el("p", {}, [p]))]);
    const price = (list: number) => formatMoney(this.world.price(list));
    const level = Math.round(this.world.priceLevel() * 100);
    this.openModal(
      "How to play",
      [
        goal ? goalSentence(this.world) : "A showcase: a railway already running, to watch or build on. There's no deadline.",
        ...(goal && goalPanel(this.world)
          ? [
              `The panel ${this.guideSide()} shows how far you've got, your money and the time left, with a tip when you need one; a pointer shows where to go. Tools the campaign hasn't taught yet are locked.`,
            ]
          : goal
            ? [
                `The checklist ${this.guideSide()} takes you through your first line one step at a time; its buttons pick the tool you need, and a pointer shows where to go next. Tap a town's name there to find it on the map.`,
              ]
            : []),
        TOUCH
          ? "Tap to build and to select. Drag with one finger to lay track or bulldoze, or to move the map with the Select tool. Drag with two fingers to move the map, pinch to zoom, and twist them to turn the map a quarter turn (or use the ↺ ↻ buttons in the corner). Track and stations show where your finger lifts, with their price: press Build to build them, or Cancel. Put a second finger down mid-drag to call it off. A tap picks a train or station even if your finger is a little off."
          : "Click to build and to select; drag to lay track. Right-drag, the arrow keys or W A S D move the map, the wheel zooms, and , and . (or the ↺ ↻ buttons in the corner) turn it a quarter turn to see it from another side. Each tool's key is shown on its button.",
        more("Stations and towns", [
          "A town counts as connected once one of your trains runs between it and another town. A station serves a town when it is within the outlined area around it (shown while the Station tool is selected). The outline grows as the town does, up to two tiles past most of its houses; next to a factory, the railway's depot or another town it stops short, so a town there can spread past it. A station of yours that a growing outline reaches, and that a train calls at, starts serving the town.",
          `Stations are for passengers or freight. Freight stations have a yard where cargo stockpiles: Timber, from sawmills and timber yards; Stone, from quarries, brickworks and cement works; Coal, from collieries and coal mines; Iron ore, from iron mines; and Iron, then Steel, from the steel works. Factories make ${FACTORY_OUTPUT} t an hour into any freight station within their orange outline, and more as they grow: a level for each customer your freight trains take their output to, up to ${FACTORY_MAX_LEVEL} levels (${FACTORY_OUTPUT * FACTORY_MAX_LEVEL} t an hour), as long as their yards keep being emptied. A freight train carries one cargo at a time. Towns use what reaches their freight stations straight away: Timber for new houses and their first two storeys, Stone up to four, and, once skyscrapers are built from 1885, Steel for anything taller. Stone stands in for Timber, and Iron for Stone, when a town is short.`,
          `A steel works makes metal only from the coal and iron ore your trains bring to its yard, and pays for both as they arrive. Before Bessemer steel reaches America in May 1865 it puddles wrought Iron; after, it makes Steel, using less coal and making more as the years go on. Its metal pays best of any freight: sell it at an interchange, which takes the whole load for the eastern market and pays as if carried ${EAST_HAUL_TILES} tiles further, or take it to a town's freight station. The main line brings Timber, Stone, Coal and Iron ore, by turns.`,
        ]),
        more("The main line", [
          `The main line runs off the map at both ends and belongs to the railway. Its ${railway?.name ?? "Main Line"} train brings materials in from off the map and unloads them at ${depot?.name ?? "its depot"}, from where they go on to any freight station of yours within ${INTERCHANGE_REACH} tiles of it: an interchange, outlined in blue while the Station tool is selected. Your trains can't run on the main line or call at its stations; your track can cross it, straight across, but can't join it.`,
        ]),
        more("Passengers and service", [
          `People in a town with a passenger station set out by train every hour, more from bigger towns: commuters riding to work in the morning rush (07:00–09:00) and home in the evening (17:00–19:00), when the clock turns amber, and fewer at night. Each wants a particular town your trains go to, more often big, near ones, and only boards a train heading there. They give up after ${PATIENCE / 60} hours if none comes. A 4-4-0 American seats ${SEATS_PER_CAR} a car; riders pay a fare by the distance when they reach their town. Big towns send fewer riders per head than small ones. Tap a station to see who is waiting for where. Shops and workplaces in the middle of town, your offices, shops and hotels, and factories all offer jobs; people from towns without enough work ride your trains to them.`,
          "Riders can change trains once, in a town two of your lines both call at, to reach a town no single train goes to: at the same station, or by walking across town to the other line's station. Fewer make a journey with a change than a straight one, and each leg pays its own fare.",
          "Each town has a service rating. Good service lets it grow at full pace with materials, fair at half pace, and poor not at all; poor service for long and it starts to shrink. Tap a town's houses to see how it is doing. Not every home is lived in: good service and trains to more towns fill a town up, poor service empties it.",
        ]),
        more("Money", [
          `${goal ? `You have ${formatMoney(goal.startingFunds)}${offers(this.world, "loan") ? "" : " and can't borrow on this map"}: what your trains earn has to pay for the rest. ` : ""} This year track costs ${formatMoney(this.world.connectionPrice("track", this.world.defaultRail()))} a tile with ${this.world.defaultRail()} rails (+${price(COSTS.clearing)} to clear woods; ${this.world.bridgeMetal()} bridges ${formatMoney(this.world.connectionPrice("bridge", this.world.defaultRail()))} a span), passenger stations ${price(COSTS.station)}, freight stations ${price(COSTS.freightStation)}, a 1-car train ${formatMoney(this.world.trainPrice(1))}. Drag track from one end to the other and it takes the cheapest way between them. Removing a train refunds half what a new one costs; bulldozing track gives back half what it costs this year, and demolishing a station gives nothing back.`,
          `Rails are bought at that year's market price a ton. Until 1867 they are wrought iron, which wears out: after ${IRON_RAIL_LIFE_DAYS / 12} years iron track is relaid at midnight, in steel once steel is made, and you pay for the new rails. Steel rails go on sale in January 1867 at about twice iron's price but last; iron rails stop being made in January 1884, by when steel costs less. Bridges are iron, costing twice the upkeep, until the Eads Bridge opens in July 1874; from then they are built of steel.`,
          `Running a 1-car train costs ${formatMoney(this.world.runningPrice(1, "american"))} an hour this year, more for longer ones; track and stations cost upkeep every midnight. Towns pay for the materials you deliver: ${formatMoney(FREIGHT_BASE)} a tonne plus ${formatMoney(FREIGHT_PER_TILE)} a tonne for each tile from where it was loaded, so longer freight lines pay more.${offers(this.world, "loan") ? " Borrow from Finances (tap your money) if you need to." : ""} Two midnights in a row in the red and the company is bankrupt.`,
          `Prices follow the historical market: every January the price level moves with the wholesale price index of that year, so everything you pay (building, trains, upgrades, businesses, running costs and upkeep) costs ${level}% of list in ${this.world.calendarYear()}. Prices fell for most of the century after the Civil War, so later years build cheaper. Fares, freight pay and contract bonuses stay the same.`,
        ]),
        more("Wear and overhauls", [
          "Trains wear out. Each full year of age puts their running costs up, and older trains break down more often: a broken-down train stands where it is for an hour and a half, holding up the line behind it, and the repair costs money. A train's panel shows its age and reliability; an overhaul (Tools tab) makes it as good as new, and changing its model gives you a new train.",
        ]),
        more("Signals and passing loops", [
          "A train waits before a stretch of single track while another train is on it, so trains never meet head-on. Build a passing loop, a second track beside the line, longer than your trains, and trains going opposite ways wait at the loop and pass there. Two trains sharing a line with nowhere to pass get stuck waiting for each other: tap one and Back up, and build a loop.",
          `A signal (${price(COSTS.signal)} this year) on a straight piece of your track holds a train while the track beyond it has another train on it. Put signals along a long stretch and trains going the same way can follow each other along it.`,
        ]),
        more("Train models", [
          `Trains (N) lists your trains; its Buy a train button buys another: pick the kind, the model and the cars, then tap a station. Each locomotive is on sale from the month it was first built, and some only until they stopped being built: the 4-2-0 Jervis (1832–1855), the 4-4-0 American (from 1837), the roomy 4-6-0 Ten-Wheeler (from 1847), the fast 4-4-2 Atlantic (from 1894) and the 4-6-2 Pacific (from 1902); for freight the 0-4-0 Grasshopper (1832–1850), the 4-4-0 Freight (from 1837), the 0-8-0 Camel (1848–1875), the 2-6-0 Mogul (from 1863) and the 2-8-0 Consolidation (from July 1866). A train's panel can change its model while it stands at a platform.`,
        ]),
        more("Businesses", [
          "The Business tool buys a shop, hotel or office on open land near one of your passenger stations (shaded gold). They earn from the riders getting off there, cost upkeep every hour, and are worth more as the town grows. Sell one from its panel or by bulldozing it.",
        ]),
        more("Land", [
          `The Land tool buys plots of the same shaded land, ${price(LAND_PRICE)} a tile this year, for ${price(UPKEEP_PER_PLOT)} a day to keep: drag across several at once. A plot is worth more as its town grows and is well served. When the town builds on your plot it buys it from you at what it is worth, so land never holds a town back. Sell one from its panel or by bulldozing it.`,
        ]),
        more("Bridges, tunnels and rough ground", [
          `Track crosses water on a bridge, straight from bank to bank, at ${formatMoney(this.world.connectionPrice("bridge", this.world.defaultRail()))} a span this year. It can't turn or branch on the water. A drag across water bridges it unless going round nearby costs less. Some maps have a town on an island; Island town in New game… asks for one.`,
          `Mountains take a tunnel, straight through from open ground to open ground, at ${price(COSTS.tunnel)} a tile this year; a drag through a mountain tunnels unless going round nearby costs less. Nothing else can be built on a mountain.`,
          `Hills (light green mounds), rocky ground (grey stones) and marsh (dark, with reeds) cost extra to lay track over: ${price(ROUGH_GROUND.hill!)}, ${price(ROUGH_GROUND.rock!)} and ${price(ROUGH_GROUND.marsh!)} a tile this year. Marsh also costs more to keep, and towns won't build on it.`,
          `Hills slow trains to ${Math.round(HILL_SPEED * 100)}%; platforms, bridges and tunnels don't. Level track (${TOUCH ? "" : `${LEVEL_KEY.toUpperCase()}, `}in the Track tool's choices) goes round hills for a price. While you drag, the price tag shows the bill in parts, the hills marked ▲ on the line, and what a level way would cost.`,
        ]),
        more("Years and tax", [
          `Each game day counts as a month, and the calendar is history's: this game began in January ${this.world.startYear}. At the end of December the year's books close: a report shows how you did, and 30% of a profitable year's running profit goes in tax. Finances shows the year so far and past years.`,
        ]),
        this.historySection(),
        more("Contracts and happenings", [
          `Once the towns are linked (or from the start in a showcase with money), towns offer contracts now and then: Timber or Stone delivered, a passenger line to another town, or more of their people taking the train. Each shows in the checklist with its bonus, how long you'd have, and what you'd forfeit if you missed it; press Accept before the month is out, or let it lapse at no cost. Do an accepted contract in time for the bonus and a better rating in that town; miss it and you pay ${CONTRACT_FORFEIT * 100}% of the bonus, and the town thinks less of your railway.`,
          `Things happen on the map too. A town's fair sends out twice the riders for a day. Where a town's service isn't Good, a rival coach company may move in and take ${Math.round((1 - COACH_RIDERS) * 100)}% of its riders until its service is Good. A factory may work double shifts or stop work for a while, a new factory may open, and once the game is well on an old one may run out and close for good. The checklist shows what is going on.`,
        ]),
        more("Eras", [
          `Once you're in business, history pushes back every few game years, each time with a card and a choice. A panic cuts freight pay by ${Math.round((1 - PANIC_FREIGHT) * 100)}% and fares by ${Math.round((1 - PANIC_FARES) * 100)}% for ${PANIC_DAYS} months: ride it out, or cut back (lower upkeep, fewer riders), and this year's net worth target comes down to match. A new engine that hauls much more than yours opens a trade-in offer: for ${TRADE_IN_DAYS} months old engines fetch ${Math.round(TRADE_IN_REFUND * 100)}% of their price, not half. Once steel rails are on sale, iron track two years old wears and costs ${WORN_IRON_EXTRA + 1} times the upkeep until it is relaid: relay it in steel now, or wait for steel to get cheaper. The chip by the clock shows what is on, and the checklist's This era rows have the buttons. Not in runs.`,
        ]),
        more("Rival railroad", [
          `In a Sandbox game, once the towns are linked (or the time runs out), a rival railroad is chartered. It surveys a line between two towns, those your trains link first, and opens it a month later with its own track, a platform in each town and a train shuttling between them. About ${RIVAL_LINE_EVERY_DAYS} months after each opening it surveys another, up to one for every two towns (three at most), at least ${RIVAL_PAIR_MIN} tiles apart. On a crowded map it may find no room and build fewer.`,
          `Of the riders between its two towns it takes ${Math.round(RIVAL_SHARE.good * 100)}% while your service where they set out is Good, ${Math.round(RIVAL_SHARE.fair * 100)}% at Fair and ${Math.round(RIVAL_SHARE.poor * 100)}% at Poor; it takes none of your riders on routes you don't run. Run that route well to keep them. Tap its line or train to see what it takes.`,
          "Its track is its own: you can't build on it, bulldoze it or join it, but your track can cross it straight across, and one train at a time goes over the crossing. Turn it off with Rival in New game….",
        ]),
        more("Map sizes and getting around", [
          "A Sandbox game in New game… comes in Small, Normal, Large and Huge: from 3 towns to 12, with longer to link them up on a bigger map. On a big map the overview in the corner shows all of it: tap or drag on it to look somewhere else, pick a town to go straight there, or press Whole map to zoom right out. It steps aside while a panel is open. Turn it on or off under Settings in the Game menu.",
        ]),
        more("Undo, night and seasons", [
          "Undo (or U) takes back the last thing you built, with all the money back, within two game hours and while it is unused. It puts back what you bulldozed too, a whole drag at once, for what that brought in.",
          "The map darkens through the evening and town windows light up; turn it off with Night shading in the Game menu.",
          "Each month the land changes with the seasons: snow from December to February, blossom in April, turning leaves in autumn. Turn it off with Seasons in the Game menu to keep it summer.",
        ]),
        "The clock is stopped while this is open. You can build while paused.",
      ],
      [el("button", { className: "primary", onclick: () => this.closeModal(false) }, ["Close"])],
    );
  }

  /** How to play's History: every advance and locomotive by its month, those still to come dimmed. */
  private historySection(): HTMLElement {
    const entries = [
      ...TECH.map((t) => ({ at: t.at, text: t.text })),
      ...Object.values(MODELS).map((m) => ({ at: m.onSale, text: `The ${m.name} goes on sale: ${m.blurb}.` })),
      ...PANICS.map(([year, month, flavour]) => ({ at: [year, month] as const, text: `The Panic of ${year}: ${flavour}` })),
    ].sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
    return el("details", {}, [
      el("summary", {}, ["History"]),
      el("p", {}, ["Steelmaking and the railroads advance on their real dates. What has happened by now, and what is still to come:"]),
      el(
        "ul",
        { className: "history" },
        entries.map(({ at, text }) => el("li", { className: this.world.reached(at) ? "" : "hint" }, [`${MONTHS[at[1] - 1]} ${at[0]} · ${text}`])),
      ),
    ]);
  }

  /**
   * A new game starts with a tour. The first ever is three stops ending on the Station tool at a
   * town; someone who has seen it gets a one-card welcome instead. The Game menu offers the full
   * look round the controls.
   */
  startTour(kind: TourKind = goalPanel(this.world) ? "goal" : readFlag(TOUR_SEEN_KEY) ? "welcome" : "first"): void {
    const goal = this.world.goal;
    if (!goal) return;
    this.ui.paused = true;
    // On a phone it stays folded to its pill, which already names the step at hand.
    if (!this.root.classList.contains("phone")) this.foldGuide(false);
    const names = this.world.towns.map((t) => t.name);
    const panel = goalPanel(this.world);
    const level = this.world.campaign ? CAMPAIGN[this.world.campaign.level] : undefined;
    const about = this.world.mission
      ? "The works make steel from the coal and iron ore your freight trains bring them, and steel sells."
      : level
        ? `New on this map: ${level.teaches.toLowerCase()}.`
        : "";
    const welcome: TourStop = panel
      ? {
          title: this.mapName() ?? "Your goal",
          text:
            kind === "full"
              ? `${goalSentence(this.world)} Here's a quick look round first.`
              : `${goalSentence(this.world)} ${about} The panel ${this.guideSide()} keeps count. Time is stopped: build, then press Resume.`,
          target: () => null,
        }
      : {
          title: "Connect the towns",
          text:
            kind === "full"
              ? `${goalSentence(this.world)} Here's a quick look round first.`
              : kind === "first"
                ? `${goalSentence(this.world)} The checklist ${this.guideSide()} leads you there, a step at a time.`
                : `${goalSentence(this.world)} The checklist ${this.guideSide()} shows what to do next; the tour is in the Game menu.${this.world.campaign ? "" : " For a run of maps that each teach something new, try Campaign in Game → New game…."}`,
          target: () => null,
        };
    const town = panel ? undefined : (this.nextTown([]) ?? this.world.towns[0]);
    const tools = [...this.toolButtons.values(), this.trainsButton];
    const checklist: TourStop = panel
      ? {
          title: "Your goal",
          text: "How far you've got, and a tip when you need one. A glowing pointer shows you where to go.",
          target: () => [this.guide],
        }
      : {
          title: "Your checklist",
          text: "The next thing to do is always here, and its button picks the tool for it. A glowing pointer shows you where to go.",
          target: () => [this.guide.querySelector<HTMLElement>("li.current") ?? this.guide],
        };
    const stops: TourStop[] =
      kind === "welcome" || kind === "goal"
        ? [welcome]
        : kind === "first"
          ? [
              welcome,
              checklist,
              ...(town
                ? [
                    {
                      title: "Your first station",
                      text: `${TOUCH ? "Tap" : "Click"} inside the outline round ${town.name} to build a passenger station there, or press "Build my first line for me" in the checklist.`,
                      enter: () => {
                        this.controller.setTool("station");
                        this.ui.stationKind = "passenger";
                        this.controller.centerOn(town.x + 0.5, town.y + 0.5);
                      },
                      target: () => this.controller.screenPoint(town.x + 0.5, town.y + 0.5),
                    },
                  ]
                : []),
            ]
          : [
              welcome,
              ...(town
                ? [
                    {
                      title: town.name,
                      text: `One of your ${names.length} towns. A town counts as connected once one of your trains runs between it and another town. ${
                        TOUCH
                          ? "Drag with two fingers to move the map, and pinch to zoom."
                          : "Right-drag, the arrow keys or W A S D move the map; the wheel zooms."
                      }`,
                      enter: () => this.controller.centerOn(town.x + 0.5, town.y + 0.5),
                      target: () => this.controller.screenPoint(town.x + 0.5, town.y + 0.5),
                    },
                  ]
                : []),
              checklist,
              {
                title: "Tools",
                text: `Lay track and build stations here; Trains lists your trains and buys new ones. Later on, Signal lets two trains share a line, and Business buys shops and hotels by your stations. The bar at the bottom of the screen shows what something will cost before it is built.`,
                target: () => tools,
              },
              {
                title: "Undo",
                text: "Built something in the wrong place, or bulldozed the wrong thing? Undo takes back the last thing you did, with all your money back for what you built, while it is still unused.",
                target: () => [this.undoButton],
              },
              {
                title: "Money and time",
                text: this.world.mission
                  ? `You have ${formatMoney(goal.startingFunds)}: coal and iron ore pay as they reach the works, steel pays as it is sold, and running trains costs money every hour. Tap your money for the books. The yellow counter shows the steel made and how long is left.`
                  : `You have ${formatMoney(goal.startingFunds)}: fares come in as trains carry people between towns, and running trains costs money every hour. Tap your money for the books. The yellow counter shows ${panel ? "how far the goal has got" : "how many towns are connected"} and how long is left.`,
                target: () => [this.funds, this.goalChip],
              },
              {
                title: "The clock",
                text: "Time is stopped, and you can build while it is. When your first train is ready, press Resume to set it going; the button beside it changes the speed. Each day is a month, and the books close at the end of December.",
                target: () => [this.pauseButton, this.speedButton],
              },
              {
                title: "Game menu",
                text: "The full rules, saving and a new map are in here. Now for your first station.",
                target: () => [this.menuButton],
              },
            ];
    this.coach.startTour(stops, (completed, stop) => {
      // The goal panel's card isn't the first game's tour: a game on a new map still gets that.
      if (kind !== "goal") setFlag(TOUR_SEEN_KEY);
      telemetry.track("tour_end", { tour: kind, completed, stop: completed ? stops.length : stop + 1, stops: stops.length });
    });
  }

  /** The first time Signal, Business, Land or Train is picked, a card on what it is for, and Track's rails list the first time there's a choice. Shown once per browser. */
  private firstUseTip(tool: Tool): void {
    const tips: Partial<Record<Tool, { title: string; text: string; target: () => HTMLElement[] }>> = {
      signal: {
        title: "Signals",
        text: "Signals on straight track let trains follow each other: each holds a train till the line ahead is clear.",
        target: () => [this.toolButtons.get("signal")!],
      },
      business: {
        title: "Businesses",
        text: "Shops, hotels and offices on gold land by your stations earn from riders getting off.",
        target: () => [this.businessSelect],
      },
      land: {
        title: "Land",
        text: "Buy gold land by your stations. It gains value as the town grows, and the town buys it when it builds there.",
        target: () => [this.toolButtons.get("land")!],
      },
      train: {
        title: "Buying a train",
        text: "Pick passenger or freight, a model and its cars here, then tap a station.",
        target: () => [this.kindSelect, this.modelSelect, this.carsSelect],
      },
    };
    // Track's card is about its rails, and only while there is a choice of them.
    if (this.world.railsOnSale().length > 1) {
      tips.track = {
        title: "Iron or steel",
        text: "Pick the rails here. Iron is cheaper but wears out in about three years and is relaid at your cost; steel costs more and lasts.",
        target: () => [this.railSelect],
      };
    }
    const tip = tips[tool];
    const key = tool === "track" ? "simtrain.tip.rails" : `simtrain.tip.${tool}`;
    if (!tip || readFlag(key) || this.coach.touring || !this.modal.hidden) return;
    setFlag(key);
    this.coach.startTour([tip], () => {});
  }

  /** Trains in a jam, each waiting for the next round a ring, starting from one of the player's, if any. */
  private stuckRing(): Train[] | null {
    for (const train of this.world.trains) {
      const jam = train.railway ? undefined : this.world.jam(train);
      if (jam && !jam.queued) return jam.ring;
    }
    return null;
  }

  /**
   * Trains in a jam come before anything else the pointer would show, on any map: it points at one
   * of them, then, with its panel open, at Overview and Back up.
   */
  private stuckPointer(): { target: Target; text: string } | null {
    const ring = this.stuckRing();
    if (!ring) return null;
    const sel = this.ui.selection;
    const open = sel?.kind === "train" ? ring.find((t) => t.id === sel.id && !t.railway) : undefined;
    if (open) {
      // A suggested loop on the map: the pointer leaves the panel to the player.
      if (this.ui.pendingLoop?.trainId === open.id) return null;
      const waiting = ring.filter((t) => t.blockedBy === open.id);
      if (this.backUpButton?.isConnected && this.backUpButton.offsetParent !== null) return { target: [this.backUpButton], text: `Back up to let ${listNames(waiting)} by` };
      if (this.overviewTab?.isConnected) return { target: [this.overviewTab], text: "Open Overview to back it up" };
    }
    const head = ring[0]!.path[0]!.tile;
    return {
      target: this.controller.screenPoint((head % this.world.width) + 0.5, Math.floor(head / this.world.width) + 0.5),
      text: `${listNames(ring)} are stuck waiting for each other: ${TOUCH ? "tap" : "click"} one, then Back up`,
    };
  }

  /** Where the in-play pointer goes: the control or the spot on the map for the step at hand. */
  private pointer(): { target: Target; text: string } | null {
    if (!this.modal.hidden) return null;
    const stuck = this.stuckPointer();
    if (stuck) return stuck;
    const goal = this.world.goal;
    if (goal?.status !== "playing" || this.guideFolded) return null;
    if (goalPanel(this.world)) return this.lessonPointer();
    if (!this.obj) return null;
    const step = this.obj.steps.find((s) => !s.done);
    if (!step) return null;
    const tap = TOUCH ? "Tap" : "Click";
    const pick = (tool: Tool, label: string) =>
      this.ui.tool === tool ? null : { target: [this.toolButtons.get(tool)!], text: `Pick ${label}` };
    const mine = playerStations(this.world).filter((s) => s.townId !== null);
    const centre = (tile: number) => this.controller.screenPoint((tile % this.world.width) + 0.5, Math.floor(tile / this.world.width) + 0.5);
    switch (step.id) {
      case "station":
      case "second": {
        const town = this.nextTown(mine.map((s) => s.townId!));
        if (!town) return null;
        // Ring a spot a station can go, facing the town it will be linked to: the town's centre is all buildings.
        const spot = this.stationSpotFor(town);
        return (
          pick("station", "Station") ?? {
            target: spot === null ? this.controller.screenPoint(town.x + 0.5, town.y + 0.5) : centre(spot),
            text: `${tap} inside the outline round ${town.name}`,
          }
        );
      }
      case "track": {
        const a = mine[0];
        const b = mine.find((s) => s.townId !== a?.townId);
        if (!a || !b) return null;
        return pick("track", "Track") ?? { target: centre(a.tiles[1]!), text: `Drag from ${a.name} towards ${b.name}` };
      }
      case "train": {
        const a = mine[0];
        if (!a) return null;
        if (this.ui.tool !== "train") {
          return this.buyTrainButton?.isConnected ? { target: [this.buyTrainButton], text: "Buy a train" } : { target: [this.trainsButton], text: "Open Trains" };
        }
        return { target: centre(a.tiles[1]!), text: `${tap} ${a.name} to put a train there` };
      }
      case "timetable": {
        const sel = this.ui.selection;
        if (sel?.kind === "train" && sel.id === step.trainId && this.addStopButton?.isConnected) {
          return { target: [this.addStopButton], text: "Add a stop in each town" };
        }
        return this.stepButton?.isConnected ? { target: [this.stepButton], text: "Open its timetable" } : null;
      }
      case "run":
        return this.ui.paused ? { target: [this.pauseButton], text: "Press Resume to start the clock" } : null;
      default:
        return null;
    }
  }

  /** The middle tile of a platform the player could build in `town` now, nearest the town it would be linked to and turned
   * the way the Station tool is (see stationSpot). */
  private stationSpotFor(town: Town): number | null {
    const partner = this.linkFor?.pair?.find((t) => t !== town);
    const { axis } = STATION_TURNS[this.ui.stationTurn]!;
    const key = `${town.id}:${partner?.id ?? ""}:${axis}:${this.world.version}:${this.world.buildingsVersion}`;
    if (this.stationSpot?.key !== key) this.stationSpot = { key, tile: suggestedStationTile(this.world, town, partner ?? town, axis) };
    return this.stationSpot.tile;
  }

  /**
   * The town to build in next: of the pair of towns cheapest to link by track, the one nearer the middle of the screen, or,
   * with a town served, the town cheapest to link to it. When no link can be priced, the town nearest a town already served,
   * or nearest the middle of the screen.
   */
  private nextTown(served: number[]): Town | undefined {
    const key = served.slice().sort().join(",");
    if (this.linkFor?.key !== key) {
      const from = playerStations(this.world).find((s) => s.townId !== null && served.includes(s.townId)) ?? null;
      this.linkFor = { key, pair: cheapestLink(this.world, from, new Set(served)) };
    }
    const pair = this.linkFor.pair;
    if (pair) {
      if (served.length > 0) return pair[1];
      const off = (t: Town) => {
        const p = this.controller.screenPoint(t.x, t.y);
        return Math.hypot(p.x - innerWidth / 2, p.y - innerHeight / 2);
      };
      return off(pair[0]) <= off(pair[1]) ? pair[0] : pair[1];
    }
    const from = this.world.towns.filter((t) => served.includes(t.id));
    const open = this.world.towns.filter((t) => !served.includes(t.id));
    const middle = from.length > 0 ? null : { x: innerWidth / 2, y: innerHeight / 2 };
    const distance = (t: { x: number; y: number }) => {
      if (middle) {
        const p = this.controller.screenPoint(t.x, t.y);
        return Math.hypot(p.x - middle.x, p.y - middle.y);
      }
      return Math.min(...from.map((f) => Math.hypot(f.x - t.x, f.y - t.y)));
    };
    return open.sort((a, b) => distance(a) - distance(b))[0];
  }

  /**
   * What the game opens with: the New game dialog, on Campaign, with the saved game to continue at the
   * top when there is one (the saved game is what's on the map behind it). `problem` says why a save
   * couldn't be read. With no saved game there is nothing to go back to, so a choice has to be made.
   */
  showStartMenu(saved: boolean, problem: string | null): void {
    this.showScenario({ saved, problem });
  }

  /** "Map 3: Across the water · March 1869 · 2 of 5 towns linked · $1,250,000": the game on the map, in a line. */
  summary(): string {
    const world = this.world;
    const kind = this.mapName() ?? (world.run ? "Run" : world.goal ? "Sandbox" : "Showcase");
    const count = world.goal ? goalCount(world) : null;
    const towns = count
      ? ` · ${count.done.toLocaleString("en-US")} of ${count.target.toLocaleString("en-US")} ${count.unit}${world.goal!.steel ? " made" : world.goal!.quota ? "" : " linked"}`
      : ` · ${world.towns.length} towns`;
    const money = world.money === null ? "" : ` · ${formatMoney(world.money)}`;
    return `${kind} · ${world.dayName(world.today())}${towns}${money}`;
  }

  /**
   * The New game dialog: Campaign (its seven maps, then the steel mission) or Sandbox, on which map, as a
   * link or straight away. Runs, the daily run and showcases aren't offered here; their links still work.
   * Opened from the intro, `back` (a Back button) returns to it, and `resume` is what the saved game's
   * Continue does after closing the dialog.
   */
  showScenario(opening?: { saved: boolean; problem: string | null; back?: () => void; resume?: () => void }): void {
    const wasPaused = this.ui.paused;
    const progress = campaignProgress();
    const finaleOpen = levelOpen(CAMPAIGN.length, progress);
    // The campaign map being played and not yet won, to come back to.
    const unfinished = this.world.campaign && this.world.goal?.status !== "won" ? this.world.campaign.level : null;
    const campaignFirst = opening !== undefined || this.world.campaign !== null || this.world.mission !== null;
    const choice: ScenarioChoice = {
      mode: this.world.mission || (campaignFirst && unfinished === null && finaleOpen) ? "mission" : campaignFirst ? "campaign" : "game",
      seed: null,
      money: "free",
      islands: false,
      level: unfinished ?? nextLevel(progress),
      size: "normal",
    };
    const random = () => Math.floor(Math.random() * (MAX_SEED + 1));
    const preview = el("code", { className: "scenario-link" });
    const refresh: Array<() => void> = [];
    const update = () => {
      for (const f of refresh) f();
      const query = scenarioQuery(choice, () => 0);
      preview.textContent = `${location.host}/${choice.seed === null ? query.replace(/seed=\d+/, "seed=random") : query}`;
    };
    /** A row of buttons, one of them lit, standing for a choice. */
    const segmented = <T,>(options: Array<[string, T]>, get: () => T, set: (v: T) => void) => {
      const row = el("div", { className: "segmented" });
      for (const [label, value] of options) {
        const b = el("button", { type: "button", onclick: () => (set(value), update()) }, [label]);
        refresh.push(() => b.classList.toggle("active", get() === value));
        row.append(b);
      }
      return row;
    };
    const sandbox = () => choice.mode === "game";
    // The steel mission is the campaign's last step, so Campaign stays lit while it is picked.
    const mode = segmented<ScenarioMode>(
      [
        ["Campaign", "campaign"],
        ["Sandbox", "game"],
      ],
      () => (sandbox() ? "game" : "campaign"),
      (v) => {
        if (v === "game" || sandbox()) choice.mode = v;
      },
    );
    const islands = segmented<boolean>(
      [
        ["Any map", false],
        ["Island town", true],
      ],
      () => choice.islands === true,
      (v) => (choice.islands = v),
    );
    const sizes = segmented<MapSize>(
      [
        ["Small", "small"],
        ["Normal", "normal"],
        ["Large", "large"],
        ["Huge", "huge"],
      ],
      () => choice.size ?? "normal",
      (v) => (choice.size = v),
    );
    const sizeHint = el("span", { className: "hint" });
    refresh.push(() => {
      const c = MAP_SIZES[choice.size ?? "normal"];
      sizeHint.textContent = `${c.towns} towns, ${c.size}×${c.size} tiles, until the end of ${MONTHS[c.deadlineDay - 1]}`;
    });
    const yearRow = el("div", { className: "field-row" }, [
      el("label", {}, ["Start year"]),
      segmented<number>(
        ERAS.map((y) => [`${y} · ${ERA_LABELS[y]}`, y]),
        () => choice.year ?? defaultStartYear(choice.mode),
        (v) => (choice.year = v),
      ),
    ]);
    const modeHint = el("p", { className: "hint" });
    refresh.push(() => {
      modeHint.textContent = sandbox()
        ? "Connect the towns before the deadline, with just enough money to start, then keep building as long as you like."
        : "Each map teaches something new. Win one to open the next, for up to three stars.";
    });
    const seedInput = el("input", { type: "text", inputMode: "numeric", placeholder: "random", className: "seed" });
    seedInput.oninput = () => {
      choice.seed = parseSeed(seedInput.value);
      seedInput.classList.toggle("bad", seedInput.value.trim() !== "" && choice.seed === null);
      update();
    };
    const dice = el("button", {
      type: "button",
      title: "Pick a map number",
      onclick: () => {
        choice.seed = random();
        seedInput.value = String(choice.seed);
        seedInput.classList.remove("bad");
        update();
      },
    }, ["🎲"]);
    const cheat = segmented<boolean>(
      [
        ["Off", false],
        ["Unlimited money", true],
      ],
      () => choice.cheat === true,
      (v) => (choice.cheat = v),
    );
    const cheatHint = el("span", { className: "hint" });
    refresh.push(() => {
      cheatHint.textContent = choice.cheat
        ? `Buy anything and never go bankrupt.${choice.mode === "campaign" ? " A win opens the next map but earns no stars." : ""}`
        : "";
    });
    const cheatRow = el("div", { className: "field-row" }, [el("label", {}, ["Cheats"]), cheat, cheatHint]);
    const rival = segmented<boolean>(
      [
        ["On", true],
        ["Off", false],
      ],
      () => choice.rival !== false,
      (v) => (choice.rival = v),
    );
    // What the rival does, behind a "?".
    const rivalHint = el("details", { className: "ask" }, [
      el("summary", { title: "What the rival does", ariaLabel: "What the rival does" }, ["?"]),
      el("span", { className: "hint" }, ["After your first goal, a rival railroad builds lines on your busiest routes and takes a share of their riders."]),
    ]);
    refresh.push(() => (rivalHint.hidden = choice.rival === false));
    const rivalRow = el("div", { className: "field-row" }, [el("label", {}, ["Rival"]), rival, rivalHint]);
    // A mission's budget is its challenge: no cheat.
    refresh.push(() => (cheatRow.hidden = choice.mode === "mission"));
    const levels = el("ol", { className: "levels" });
    // What the picked map teaches and its story, under the cards.
    const levelDetail = el("p", { className: "level-detail" });
    /** One step of the campaign as a card: what it teaches as an icon, its number, name and year, and the stars won on it or a lock. */
    const step = (label: string, name: string, year: number, mark: IconName, detail: string, open: boolean, stars: HTMLElement, picked: () => boolean, pick: () => void) => {
      const b = el("button", {
        type: "button",
        disabled: !open,
        title: open ? "" : "Win the map before to open this one",
        ariaLabel: `${label}: ${name}, ${year}${open ? "" : ", locked"}`,
        onclick: () => {
          pick();
          update();
        },
      }, [
        icon(mark),
        el("span", { className: "level-num" }, [label]),
        el("strong", { className: "level-name" }, [name]),
        el("span", { className: "level-year" }, [String(year)]),
        open ? stars : el("span", { className: "level-lock" }, [icon("lock")]),
      ]);
      refresh.push(() => {
        b.classList.toggle("active", picked());
        if (picked()) levelDetail.textContent = detail;
      });
      levels.append(el("li", {}, [b]));
    };
    CAMPAIGN.forEach((level, i) => {
      const stars = progress[i] ?? 0;
      step(
        `Map ${i + 1}`,
        level.name,
        level.config.startYear ?? 0,
        LEVEL_ICONS[level.name] ?? "flag",
        `New: ${level.teaches.toLowerCase()}. ${level.blurb}`,
        levelOpen(i, progress),
        el("span", { className: "level-stars", title: progress[i] === 0 ? "Won with unlimited money: no stars" : "" }, [stars ? starText(stars) : progress[i] === 0 ? "✓" : ""]),
        () => choice.mode === "campaign" && choice.level === i,
        () => {
          choice.mode = "campaign";
          choice.level = i;
        },
      );
    });
    step(
      "Finale",
      MISSIONS.steel.name,
      MISSIONS.steel.config.startYear ?? 0,
      "steel",
      `All of it together. ${MISSIONS.steel.blurb}`,
      finaleOpen,
      el("span", { className: "level-stars" }),
      () => choice.mode === "mission",
      () => (choice.mode = "mission"),
    );
    const sizeRow = el("div", { className: "field-row" }, [el("label", {}, ["Size"]), sizes, sizeHint]);
    const mapRow = el("div", { className: "field-row" }, [el("label", {}, ["Map"]), seedInput, dice]);
    const landRow = el("div", { className: "field-row" }, [el("label", {}, ["Land"]), islands]);
    refresh.push(() => {
      levels.hidden = sandbox();
      levelDetail.hidden = sandbox();
      for (const row of [sizeRow, yearRow, mapRow, landRow, rivalRow]) row.hidden = !sandbox();
    });
    const query = () => scenarioQuery(choice, random);
    const copy = el("button", {
      onclick: () => {
        const url = `${location.origin}/${query()}`;
        void navigator.clipboard?.writeText(url).then(
          () => this.controller.say("Link copied: open it any time to start this scenario"),
          () => this.controller.say(url),
        );
      },
    }, ["Copy link"]);
    update();
    // Opening the game: the saved game to go back to, or why it couldn't be, above the choices.
    const top: Node[] = [];
    if (opening?.saved) {
      top.push(
        el("div", { className: "continue" }, [
          el("div", {}, [el("strong", {}, ["Your saved game"]), el("span", { className: "hint" }, [this.summary()])]),
          el("button", {
            className: "primary",
            onclick: () => {
              this.closeModal(true);
              this.controller.say("Welcome back");
              opening.resume?.();
            },
          }, ["Continue"]),
        ]),
        el("h3", {}, ["Or start something new"]),
      );
    }
    if (opening?.problem) top.push(el("p", { className: "hint" }, [opening.problem]));
    const open = opening
      ? el("button", { className: "link", title: "Open a game saved with Export", onclick: () => this.fileInput.click() }, ["Open a save file…"])
      : null;
    const back = opening?.back;
    const backButton = back ? el("button", { onclick: () => (this.closeModal(false), back()) }, ["Back"]) : null;
    this.openModal(
      opening ? "Carnegie" : "New game",
      [
        ...top,
        el("div", { className: "field-row" }, [el("label", {}, ["Start"]), mode]),
        modeHint,
        levels,
        levelDetail,
        sizeRow,
        yearRow,
        mapRow,
        landRow,
        rivalRow,
        cheatRow,
        el("p", { className: "hint" }, ["Link: ", preview]),
      ],
      [
        // From the intro, Back goes back to it; so does Escape, below.
        ...(backButton ? [backButton] : []),
        // Opening the game there is nothing to cancel back to: Continue stands for it when there's a save.
        ...(opening ? (open ? [open] : []) : [el("button", { onclick: () => this.closeModal(!wasPaused) }, ["Cancel"])]),
        copy,
        el("button", { className: opening?.saved ? "" : "primary", onclick: () => this.actions.start(query(), !opening || opening.saved) }, ["Start"]),
      ],
    );
    if (backButton) {
      // Escape goes back to the intro too, for as long as this dialog is the modal on screen.
      const onEscape = (e: KeyboardEvent) => {
        if (!backButton.isConnected || this.modal.hidden) {
          removeEventListener("keydown", onEscape, true);
          return;
        }
        if (e.key !== "Escape") return;
        e.stopPropagation();
        backButton.click();
      };
      addEventListener("keydown", onEscape, { capture: true });
    }
  }

  /** The annual report: shown when a year closes, and from Past years in Finances. */
  showYear(report: YearReport): void {
    const world = this.world;
    const money = world.money !== null;
    const previous = world.years.find((y) => y.year === report.year - 1);
    const row = (label: string, n: number, className = "") =>
      el("tr", { className }, [el("td", {}, [label]), el("td", { className: n < 0 ? "neg" : "" }, [formatMoney(n)])]);
    const l = report.ledger;
    const taxPct = report.operatingProfit > 0 ? Math.round((report.tax / report.operatingProfit) * 100) : Math.round(world.taxRate() * 100);
    const books = el("table", { className: "ledger" }, [
      el("tbody", {}, [
        row("Fares", l.fares),
        row("Freight delivered", l.freight),
        row("Businesses", l.business),
        row("Contracts", l.requests),
        row("Running trains", -l.running),
        row("Upkeep", -l.upkeep),
        row("Loan interest", -l.interest),
        row("Running profit", report.operatingProfit, "total"),
        row(`Tax (${taxPct}% of a profit)`, -report.tax),
        row("Profit after tax", report.operatingProfit - report.tax, "total"),
      ]),
    ]);
    const lineButton = (line: NonNullable<YearReport["best"]>) =>
      el("button", {
        className: "link",
        onclick: () => {
          this.closeModal(false);
          if (world.trains.some((t) => t.id === line.trainId)) this.controller.select({ kind: "train", id: line.trainId });
        },
      }, [line.name]);
    const people = report.population - report.populationBefore;
    const facts: Array<string | Node> = [
      `${report.riders.toLocaleString("en-US")} riders carried and ${report.tonnes.toLocaleString("en-US")} t delivered. The towns are home to ${report.population.toLocaleString("en-US")} people, ${people >= 0 ? `${people.toLocaleString("en-US")} more` : `${(-people).toLocaleString("en-US")} fewer`} than a year ago.`,
    ];
    if (report.netWorth !== null) {
      const change = previous?.netWorth != null ? report.netWorth - previous.netWorth : null;
      const holdings = ["trains"];
      if (report.businessValue) holdings.push(`businesses (${formatMoney(report.businessValue)})`);
      if (report.landValue) holdings.push(`land (${formatMoney(report.landValue)})`);
      const held = holdings.length === 1 ? holdings[0]! : `${holdings.slice(0, -1).join(", ")} and ${holdings.at(-1)!}`;
      facts.push(
        `Net worth ${formatMoney(report.netWorth)}${change === null ? "" : `, ${change >= 0 ? "up" : "down"} ${formatMoney(Math.abs(change))} on last year`}: cash, plus what your ${held} would sell for, less the loan.`,
      );
    }
    if (report.best) {
      facts.push(
        el("p", {}, [
          "Best line: ",
          lineButton(report.best),
          money ? ` (${formatMoney(report.best.profit)})` : "",
          ...(report.worst ? ["; weakest: ", lineButton(report.worst), money ? ` (${formatMoney(report.worst.profit)})` : ""] : []),
          ".",
        ]),
      );
    }
    if (report.grew) facts.push(`${report.grew.name} grew the most, from ${report.grew.from.toLocaleString("en-US")} to ${report.grew.to.toLocaleString("en-US")} people.`);
    if (report.targets.length > 0) {
      const met = report.targets.filter((t) => t.met).length;
      facts.push(
        el("div", { className: "targets" }, [
          el("p", {}, [`Targets: ${"★".repeat(met)}${"☆".repeat(report.targets.length - met)} (${met} of ${report.targets.length})`]),
          el("ul", {}, report.targets.map((t) => el("li", { className: t.met ? "done" : "missed" }, [`${t.met ? "✓" : "✗"} ${t.name}`]))),
        ]),
      );
    }
    if (world.run && report.targets.length > 0) {
      const met = report.targets.filter((t) => t.met).length;
      facts.push(met >= RUN_TARGETS_NEEDED ? "Run: enough targets met." : `Run: fewer than ${RUN_TARGETS_NEEDED} targets met.`);
    }
    const wasPaused = this.ui.paused;
    this.controller.sound.play("won");
    const latest = world.years.at(-1) === report;
    const carryOn = world.run?.offer && latest ? "Pick a card" : world.run && latest && world.run.status !== this.seenRunStatus ? "See how the run went" : "Carry on";
    const fromDay = (report.year - 1) * YEAR_DAYS;
    const toDay = report.year * YEAR_DAYS;
    const calendar = world.startYear + report.year - 1;
    this.openModal(`${calendar}: the books are closed`, [...(money ? [books] : []), ...facts], [
      ...(hasGrowth(world, fromDay, toDay) ? [el("button", { onclick: () => this.startReplay(fromDay, toDay, `${calendar}`) }, ["Watch the year grow"])] : []),
      el("button", { className: "primary", onclick: () => this.closeModal(!wasPaused) }, [carryOn]),
    ]);
  }

  private showBankrupt(): void {
    this.controller.sound.play("lost");
    this.openModal(
      "Bankrupt",
      [
        `The company spent two midnights in a row in the red and went bankrupt on ${this.world.formatDateTime(this.world.bankruptAt!)}.`,
        `You can keep playing this map to see how it goes${offers(this.world, "loan") ? ", borrow from Finances," : ""} or start a new one.`,
      ],
      [
        el("button", { onclick: () => this.closeModal(true) }, ["Keep playing"]),
        el("button", { className: "primary", onclick: () => this.actions.newGame() }, ["New game"]),
      ],
    );
  }

  /**
   * The warnings on the way to bankruptcy, once each time the money crosses into trouble: a toast as
   * cash falls below LOW_FUNDS_DAYS of bills, and a card when a midnight leaves the company in the red
   * with one more to go (held back while another card is open).
   */
  private warnFunds(): void {
    const warning = this.fundsWatch.check(this.world);
    if (warning?.kind === "low") {
      this.controller.sound.play("error");
      const remedy = canBorrow(this.world) ? "Tap your money to borrow." : "Two midnights in a row in the red and the company is bankrupt.";
      this.toast(`Money is running low: less than ${LOW_FUNDS_DAYS} days of bills left. ${biggestBill(warning)}${remedy}`, "error");
    } else if (warning) this.fundsPending = warning;
    if (!this.fundsPending || !this.modal.hidden) return;
    const pending = this.fundsPending;
    this.fundsPending = null;
    if (this.world.bankruptAt !== null || this.world.redMidnights === 0) return;
    const wasPaused = this.ui.paused;
    const money = this.world.money ?? 0;
    this.controller.sound.play("error");
    this.openModal(
      "In the red",
      [
        `${money < 0 ? `The company is ${formatMoney(-money)} in the red after midnight.` : "The company ended the day in the red."} If it is still in the red at the next midnight, it goes bankrupt.`,
        `${biggestBill(pending)}Bills come to ${formatMoney(pending.bills.total)} a day in all.`,
        canBorrow(this.world)
          ? `Borrow from Finances to get back above zero: ${formatMoney(LOAN_STEP)} at a time, at ${LOAN_INTEREST_PER_DAY * 100}% interest a day.`
          : `${offers(this.world, "loan") ? `You have borrowed all you can (${formatMoney(LOAN_LIMIT)})` : "Borrowing isn't on this map"}: bring in fares and freight before midnight, or bulldoze track you don't need, which gives back half its cost and ends its upkeep.`,
      ],
      [
        el("button", { onclick: () => this.closeModal(!wasPaused) }, ["Carry on"]),
        el("button", {
          className: "primary",
          onclick: () => {
            this.closeModal(!wasPaused);
            this.controller.select({ kind: "finances", id: 0 });
          },
        }, ["Open Finances"]),
      ],
    );
  }

  /**
   * A panic, a new engine or steel rails: its card opens once no other card is (held back like the In
   * the red card, as the year's card can come the same midnight), and opens again after any card that
   * took its place. One answered by default (the game left running headless) is counted as such.
   */
  private eraCards(): void {
    const world = this.world;
    const pending = world.era.pending;
    if (this.seenPending !== null && pending !== this.seenPending) {
      const beat = world.era.beats.find((b) => b.id === this.seenPending);
      if (beat?.choice && !this.eraChosen.has(beat.id)) this.trackBeat(beat, true);
    }
    this.seenPending = pending;
    const beat = pendingBeat(world);
    if (!beat || !this.modal.hidden || this.coach.touring || this.replay) return;
    this.showBeat(beat);
  }

  private trackBeat(beat: EraBeat, auto: boolean): void {
    telemetry.track("era_beat", { kind: beat.kind, name: beat.name, year: this.world.calendarYear(), choice: beat.choice, auto });
  }

  private showBeat(beat: EraBeat): void {
    const wasPaused = this.ui.paused;
    const card = beatCard(this.world, beat, (choice) => {
      const result = this.world.chooseBeat(beat.id, choice);
      if (!result.ok) {
        this.controller.refuse(result.reason);
        return;
      }
      this.eraChosen.add(beat.id);
      this.trackBeat(beat, false);
      this.closeModal(!wasPaused);
      this.controller.say(`✓ ${CHOICE_NAME[choice]}`);
    });
    this.openModal(beat.name, card.body, []);
    this.modal.firstElementChild!.classList.add("era-card");
    this.modal.firstElementChild!.prepend(card.stamp);
    // It opens at midnight, with the day's news: that waits under it rather than hide what happened.
    this.modal.classList.add("over-toasts");
    this.controller.sound.play("era");
  }

  /** The chip by the clock: what is in force, the choice taken, and the buttons that go with it. */
  private showEraRecap(): void {
    const wasPaused = this.ui.paused;
    this.openModal("This era", eraRecap(this.world, this.controller), [el("button", { className: "primary", onclick: () => this.closeModal(!wasPaused) }, ["Close"])]);
    this.modal.firstElementChild!.classList.add("era-card");
  }

  private showEnd(status: GoalStatus): void {
    this.controller.sound.play(status === "won" ? "won" : "lost");
    const goal = this.world.goal!;
    const when = goal.endedAt === null ? "" : this.world.formatDateTime(goal.endedAt);
    const steel = goal.steel;
    if (steel && this.world.mission) {
      const stars = missionStars(this.world);
      const keep = formatMoney(Math.round(goal.startingFunds * MISSION_KEEP_SHARE));
      const lines: Array<string | HTMLElement> =
        status === "won"
          ? [
              `The works had made ${steel.target} t of steel on ${when}, with ${formatMoney(this.world.money ?? 0)} in hand.`,
              el("p", { className: "stars" }, [starText(stars.count)]),
              el("ul", { className: "star-list" }, [
                el("li", { className: "met" }, [`★ ${steel.target} t of steel made in time`]),
                el("li", { className: stars.early ? "met" : "" }, [`${stars.early ? "★" : "☆"} A month to spare`]),
                el("li", { className: stars.kept ? "met" : "" }, [`${stars.kept ? "★" : "☆"} ${keep} or more still in hand`]),
              ]),
              "Keep building: the map is yours, with a year's targets to chase. Or play the mission again for more stars.",
            ]
          : [
              goal.bankrupt
                ? `The company spent two midnights in a row in the red and went bankrupt on ${when}, with ${steel.made} of ${steel.target} t of steel made.`
                : `Time ran out at the end of ${this.world.dayName(goal.deadlineDay)} with ${steel.made} of ${steel.target} t of steel made.`,
              "Try the mission again, or keep playing this map without a goal.",
            ];
      const again = () => this.actions.start(scenarioQuery({ mode: "mission", seed: null, money: "free" }, () => 0));
      this.openModal(`${MISSIONS[this.world.mission].name}: ${status === "won" ? "won!" : goal.bankrupt ? "bankrupt" : "time's up"}`, lines, [
        el("button", { className: status === "won" ? "primary" : "", onclick: () => this.closeModal(true) }, ["Keep playing"]),
        el("button", { className: status === "won" ? "" : "primary", onclick: again }, [status === "won" ? "Play again" : "Try again"]),
      ]);
      return;
    }
    const count = goalCount(this.world);
    const connect = !goal.steel && !goal.quota;
    const tally = `${count.done.toLocaleString("en-US")} of ${count.target.toLocaleString("en-US")} ${count.unit}${connect ? " connected" : ""}`;
    const body =
      status === "won"
        ? [
            connect
              ? `Every town is connected, on ${when}, with ${formatMoney(this.world.money ?? 0)} in hand. The railway is yours to run: keep the towns well served and the books in the black.`
              : `Done on ${when}: ${tally}, with ${formatMoney(this.world.money ?? 0)} in hand. The railway is yours to keep building.`,
          ]
        : goal.bankrupt
          ? [`The company spent two midnights in a row in the red and went bankrupt on ${when}, at ${tally}.`]
          : [`Time ran out at the end of ${this.world.dayName(goal.deadlineDay)} at ${tally}.`];
    const title = status === "won" ? (connect ? "All towns connected!" : "Goal met!") : goal.bankrupt ? "Bankrupt" : "Time's up";
    const campaign = this.world.campaign;
    if (campaign && CAMPAIGN[campaign.level]) {
      const level = campaign.level;
      if (status === "won") {
        this.showCampaignWin(level, connect);
        return;
      }
      const lines: Array<string | HTMLElement> = [...body, "Try the map again from the start, or keep playing it without a goal."];
      this.openModal(`${CAMPAIGN[level]!.name}: ${title.toLowerCase()}`, lines, [
        el("button", { onclick: () => this.closeModal(true) }, ["Keep playing"]),
        el("button", { className: "primary", onclick: () => this.actions.restart(false) }, ["Try this map again"]),
      ]);
      return;
    }
    const again = status === "lost" && restartQuery(this.world) !== null;
    const after =
      status === "won"
        ? "Keep playing, or start a new map."
        : again
          ? "Try this map again from the start, keep playing it without a goal, or start a new one."
          : "You can keep playing this map without a goal, or start a new one.";
    this.openModal(title, [...body, after], [
      el("button", { onclick: () => this.closeModal(true) }, ["Keep playing"]),
      el("button", { className: again ? "" : "primary", onclick: () => this.actions.newGame() }, ["New game"]),
      ...(again ? [el("button", { className: "primary", onclick: () => this.actions.restart(false) }, ["Try this map again"])] : []),
    ]);
  }

  /**
   * A won campaign map's end card: the stars first, then tiles for the money in hand, the time to spare
   * and the map's tally, the stars' list, a line, and what the win opened with the stars won so far.
   * Keep building and Next map are the two choices; replaying is a link. Next map needs no
   * asking (its stars are kept the moment it is won); Replay asks, as a misclick there would start the map over.
   */
  private showCampaignWin(level: number, connect: boolean): void {
    const world = this.world;
    const goal = world.goal!;
    const cheat = world.unlimitedMoney;
    // A cheat win opens the next map but earns no stars, and never replaces stars earned fairly.
    const stars = cheat ? 0 : campaignStars(world);
    recordStars(level, stars);
    const spare = goal.deadlineDay * MINUTES_PER_DAY - (goal.endedAt ?? world.time);
    const left = spare >= MINUTES_PER_DAY;
    const kept = world.loan === 0 && (world.money ?? 0) >= goal.startingFunds * STAR_FUNDS_SHARE;
    const tile = (label: string, value: string, sub: string, tone = "") =>
      el("div", { className: "tile" }, [el("div", { className: "label" }, [label]), el("div", { className: `value ${tone}` }, [value]), el("div", { className: "sub" }, [sub])]);
    const tally = tallyTile(world);
    const lines: Array<string | HTMLElement> = [
      ...(cheat ? [] : [el("p", { className: "stars" }, [starText(stars)])]),
      el("div", { className: "tiles end-tiles" }, [
        tile("In hand", formatMoney(world.money ?? 0), world.loan > 0 ? `${formatMoney(world.loan)} borrowed` : "no loan", (world.money ?? 0) < 0 ? "bad" : ""),
        tile("Time to spare", spareText(spare), goal.endedAt === null ? "" : `won ${world.formatDateTime(goal.endedAt)}`),
        ...(tally ? [tile(tally.label, tally.value, tally.sub, "good")] : []),
      ]),
      ...(cheat
        ? ["Unlimited money was on: this win opens the next map but earns no stars."]
        : [
            el("ul", { className: "star-list" }, [
              el("li", { className: "met" }, [connect ? "★ Every town connected" : "★ The goal met in time"]),
              el("li", { className: left ? "met" : "" }, [`${left ? "★" : "☆"} A full month to spare`]),
              el("li", { className: kept ? "met" : "" }, [`${kept ? "★" : "☆"} ${moneyStarText(world)}`]),
            ]),
          ]),
      connect ? "Every town is connected. The railway is yours to keep building." : "The railway is yours to keep building.",
    ];
    const next = nextMap(world);
    const total = starsWon();
    if (next) {
      const number = mapNumber(world.campaign!.level + 1);
      lines.push(
        el("p", { className: "end-next" }, [el("strong", {}, [`${number} is open: ${next.name}.`]), ` ${next.blurb}`]),
      );
    }
    lines.push(el("p", { className: "end-total" }, [`Stars so far: ${total.won} of ${total.max}`]));
    const replay = scenarioQuery({ mode: "campaign", seed: null, money: "free", level }, () => 0);
    lines.push(
      el("p", { className: "end-replay" }, [
        el("button", { className: "link", onclick: () => this.actions.start(replay) }, [stars < 3 && !cheat ? "Replay this map for more stars" : "Replay this map"]),
      ]),
    );
    const buttons = [el("button", { className: "primary equal", onclick: () => this.closeModal(true) }, ["Keep building"])];
    if (next) buttons.push(el("button", { className: "primary equal", onclick: () => this.actions.start(next.query, false) }, ["Next map"]));
    this.openModal(`${CAMPAIGN[level]!.name}: won!`, lines, buttons);
  }

  /** A run's cards on offer: no way out but to pick one. */
  private showOffer(): void {
    const run = this.world.run!;
    const offer = [...run.offer!];
    const title = run.cards.length === 0 ? "Pick a card to start your run" : `Pick a card for ${this.world.calendarYear()}`;
    const paragraphs: Array<string | Node> = [
      `Cards last the whole run. Get through ${RUN_YEARS} years: meet at least ${RUN_TARGETS_NEEDED} of each year's three targets and stay out of bankruptcy. Your score is your net worth at the end.`,
    ];
    if (run.cards.length > 0) paragraphs.push(`Your cards so far: ${run.cards.map((id) => CARDS[id].name).join(", ")}.`);
    const pick = (id: (typeof offer)[number]) => {
      const card = CARDS[id];
      const result = this.world.pickCard(id);
      if (!result.ok) {
        this.controller.refuse(result.reason);
        return;
      }
      telemetry.track("card_pick", { pick: run.cards.length, card: id, kind: card.kind, rare: card.rare, offered: offer.join(","), year: yearOf(this.world.time) });
      this.closeModal(true);
      this.controller.say(`✓ ${card.name}`);
    };
    paragraphs.push(
      el(
        "div",
        { className: "cards" },
        offer.map((id) => {
          const card = CARDS[id];
          // A combo this card would make with one already held.
          const combo = combosOf([...run.cards, id]).find((c) => c.cards.includes(id));
          return el("button", { className: `card ${card.kind}${card.rare ? " rare" : ""}`, onclick: () => pick(id) }, [
            el("span", { className: "card-kind" }, [card.rare ? `${KIND_LABEL[card.kind]} · Rare` : KIND_LABEL[card.kind]]),
            el("strong", {}, [card.name]),
            el("span", { className: "card-text" }, [card.text]),
            ...(combo ? [el("span", { className: "card-combo" }, [`Combo: ${combo.name}. ${combo.text}`])] : []),
          ]);
        }),
      ),
    );
    this.openModal(title, paragraphs, []);
  }

  /** The end of a run: its score if complete, why it ended if not, and the cards it held; a daily run's place on the board. */
  private showRunEnd(): void {
    const run = this.world.run!;
    const won = run.status === "won";
    this.controller.sound.play(won ? "won" : "lost");
    const year = yearOf(Math.max(0, run.endedAt! - 1));
    const lines: Array<string | Node> = [];
    if (won) {
      lines.push(`${RUN_YEARS} years done${run.heat ? ` at heat ${run.heat}` : ""}: final net worth ${formatMoney(run.score!)}.`);
      lines.push(recordRunScore(run.score!, run.heat) ? "A new best!" : `Your best: ${formatMoney(bestRunScore(run.heat)!)}.`);
      const open = unlockedHeat();
      unlockHeat(run.heat + 1);
      if (unlockedHeat() > open) lines.push(`Heat ${run.heat + 1} is open: every year's targets ask more.`);
    } else {
      lines.push(
        run.reason === "bankrupt"
          ? `The company went bankrupt in ${this.world.startYear + year - 1}, year ${year} of the run.`
          : run.reason === "targets"
            ? `${this.world.startYear + year - 1} closed with fewer than ${RUN_TARGETS_NEEDED} of its three targets met.`
            : "The towns weren't all linked in time.",
      );
    }
    lines.push(run.cards.length ? `Your cards: ${run.cards.map((id) => CARDS[id].name).join(", ")}.` : "You took no cards.");
    const combos = combosOf(run.cards);
    if (combos.length > 0) lines.push(`Combos: ${combos.map((c) => c.name).join(", ")}.`);
    const newRun = () =>
      this.actions.start(scenarioQuery({ mode: "run", seed: null, money: "free", heat: run.heat }, () => Math.floor(Math.random() * (MAX_SEED + 1))), false);
    const keep = el("button", { onclick: () => this.closeModal(true) }, ["Keep playing"]);
    const lastDay = Math.floor(this.world.time / MINUTES_PER_DAY) + 1;
    const watch = hasGrowth(this.world, 0, lastDay) ? [el("button", { onclick: () => this.startReplay(0, lastDay, "your run") }, ["Watch your run"])] : [];
    const day = run.daily;
    if (day === null) {
      this.openModal(won ? "Run complete" : "Run over", lines, [keep, ...watch, el("button", { className: "primary", onclick: newRun }, ["New run"])]);
      return;
    }
    const first = recordDailyEnd({ day, status: won ? "won" : "lost", score: run.score, year, cards: [...run.cards] });
    if (first) {
      const post: HTMLButtonElement = el("button", {
        className: "primary",
        onclick: async () => {
          post.disabled = true;
          const reply = await this.postDaily();
          post.disabled = false;
          if (reply) post.replaceWith(this.boardResult(reply));
        },
      }, ["Post to today's board"]);
      lines.push("This is your entry for today.", el("p", {}, [post]));
    } else {
      lines.push("Practice: your first run today is your entry.");
    }
    const copy = el("button", {
      onclick: () => {
        const text = dailyShareText(this.world, first ? dailyEntry(day) : null);
        const copied = navigator.clipboard?.writeText(text);
        if (!copied) this.controller.say(text);
        else copied.then(() => this.controller.say("Result copied: paste it anywhere"), () => this.controller.say(text));
      },
    }, ["Copy result"]);
    this.openModal(won ? "Today's run complete" : "Today's run over", lines, [
      keep,
      ...watch,
      copy,
      ...(first ? [] : [el("button", { className: "primary", onclick: newRun }, ["New run"])]),
    ]);
  }

  /** Posts the day's entry to the board; says why not and gives null if it can't. */
  private async postDaily(): Promise<ScoreReply | null> {
    const run = this.world.run;
    const entry = run?.daily ? dailyEntry(run.daily) : null;
    if (!run || !entry) return null;
    const reply = await postScore({
      day: entry.day,
      seed: run.seed,
      status: entry.status,
      score: entry.score,
      year: entry.year,
      cards: entry.cards,
      build: import.meta.env.VITE_BUILD || "local",
    });
    if (!reply) {
      this.controller.refuse("Couldn't reach the board just now: try again in a moment");
      return null;
    }
    markDailyPosted(entry.day, reply);
    // The checklist's reminder to post goes.
    this.guideKey = "";
    return reply;
  }

  /** "You placed 3rd of 41 completed today (97 played)." and the day's best scores. */
  private boardResult(reply: ScoreReply): HTMLElement {
    return el("div", { className: "board-result" }, [
      el("p", {}, [placeText(reply)]),
      ...(reply.top.length > 0 ? [el("ol", { className: "board" }, reply.top.map((score) => el("li", {}, [formatMoney(score)])))] : []),
    ]);
  }

  /** "Map 3 of 8: Across the water" on a campaign map, "Map 8 of 8: Steel mission" on the mission at its end, else null. */
  private mapName(): string | null {
    // The one mission is the campaign's last map.
    if (this.world.mission) return `${mapNumber(CAMPAIGN.length)}: ${MISSIONS[this.world.mission].name}`;
    const c = this.world.campaign;
    const level = c ? CAMPAIGN[c.level] : undefined;
    return level ? `${mapNumber(c!.level)}: ${level.name}` : null;
  }

  private goalText(): string {
    const goal = this.world.goal;
    if (!goal) return "";
    const run = this.world.run;
    if (run && run.status !== "playing") return run.status === "won" ? "✓ Run complete" : "✗ Run over";
    if (run && goal.status === "won") return `Run · ${this.world.calendarYear()} (${Math.min(yearOf(this.world.time), RUN_YEARS)}/${RUN_YEARS})`;
    // Short, to keep the toolbar to one row; the chip's title says it in full.
    const count = goalCount(this.world);
    const tonnes = goal.steel !== undefined || goal.quota?.kind === "materials";
    const progress = `${count.done}/${count.target}${tonnes ? " t" : ""}`;
    const of = tonnes ? progress : `${progress} ${count.unit}`;
    if (goal.status === "won") return `✓ Won · ${of}`;
    if (goal.status === "lost") return `✗ ${goal.bankrupt && (goal.steel || goal.quota) ? "Bankrupt" : "Time's up"} · ${of}`;
    return `${progress} · ${timeLeft(goal.deadlineDay * MINUTES_PER_DAY - this.world.time, true)}`;
  }

  /**
   * Shows a message in the corner: at most three at once, each fading after a few seconds. An era
   * card covers them, so their seconds don't count while one is open: the midnight's news is still
   * there when it closes.
   */
  /** Hides the current tool's hints, until Tool hints in Settings is switched on again. */
  private dismissHint(): void {
    const tool = this.ui.tool;
    this.hintsOff.add(tool);
    try {
      localStorage.setItem(HINTS_OFF_KEY, JSON.stringify([...this.hintsOff]));
    } catch {
      // Only a convenience: the hint is back next visit.
    }
    this.controller.say(`${tool[0]!.toUpperCase()}${tool.slice(1)} hints hidden. Tool hints, under Settings in the Game menu, shows them again`);
  }

  private setTips(on: boolean): void {
    this.tipsOn = on;
    this.guideKey = "";
    try {
      localStorage.setItem(LESSON_TIPS_KEY, on ? "1" : "0");
    } catch {
      // Only a convenience: the switch is back next visit.
    }
  }

  private setHints(on: boolean): void {
    this.hintsOn = on;
    if (on) this.hintsOff.clear();
    try {
      localStorage.setItem(HINTS_KEY, on ? "1" : "0");
      if (on) localStorage.removeItem(HINTS_OFF_KEY);
    } catch {
      // Only a convenience: the switch is back next visit.
    }
  }

  /** A message in the corner; it goes after a few seconds, or when tapped. */
  private toast(text: string, kind: "info" | "good" | "great" | "error"): void {
    const last = this.message.lastElementChild;
    if (last && last.textContent === text && !last.classList.contains("leaving")) last.remove();
    const item = el("div", { className: `toast ${kind}`, title: "Dismiss" }, [text]);
    this.message.append(item);
    const live = [...this.message.children].filter((c) => !c.classList.contains("leaving"));
    for (const old of live.slice(0, Math.max(0, live.length - 3))) old.remove();
    const tick = 250;
    let left = MESSAGE_MS;
    const leave = () => {
      window.clearInterval(timer);
      item.classList.add("leaving");
      window.setTimeout(() => item.remove(), 300);
    };
    const timer = window.setInterval(() => {
      if (!this.modal.hidden && this.modal.classList.contains("over-toasts")) return;
      left -= tick;
      if (left > 0 && item.isConnected) return;
      leave();
    }, tick);
    item.onclick = leave;
  }

  update(): void {
    for (const [tool, button] of this.toolButtons) button.classList.toggle("active", this.ui.tool === tool);
    this.trainsButton.classList.toggle("active", this.ui.tool === "train" || this.ui.selection?.kind === "trains");
    const speedText = `${this.ui.speed}×`;
    if (this.speedLabel.textContent !== speedText) {
      this.speedLabel.textContent = speedText;
      const next = SPEEDS[(SPEEDS.indexOf(this.ui.speed) + 1) % SPEEDS.length]!;
      this.speedButton.title = `Game speed ${speedText}: tap for ${next}×`;
    }
    this.speedButton.classList.toggle("active", !this.ui.paused);
    // Until the player has tried a faster speed, the button glows while a train of theirs runs at 1×.
    this.speedButton.classList.toggle(
      "slow",
      !this.speedUsed && this.ui.speed === 1 && !this.ui.paused && this.world.trains.some((t) => !t.railway && t.status === "running"),
    );
    const soundOn = String(!this.controller.sound.muted);
    if (this.muteItem.getAttribute("aria-checked") !== soundOn) this.muteItem.setAttribute("aria-checked", soundOn);
    const pauseText = this.ui.paused ? "Resume" : "Pause";
    if (this.pauseLabel.textContent !== pauseText) {
      this.pauseLabel.textContent = pauseText;
      this.pauseButton.replaceChildren(this.ui.paused ? this.pauseIcon.play : this.pauseIcon.pause, this.pauseLabel);
    }
    const next = this.world.nextUndo();
    this.undoButton.disabled = next === null;
    this.undoButton.title =
      next === null
        ? "Nothing to undo (U, Ctrl/⌘+Z)"
        : next.reason ?? `Undo ${next.label}${next.cost > 0 ? `: ${formatMoney(next.cost)} back` : next.cost < 0 ? `: costs ${formatMoney(-next.cost)}` : ""} (U, Ctrl/⌘+Z)`;
    this.pauseButton.classList.toggle("active", this.ui.paused);
    // Freight stations and trains wait for the campaign map that teaches them: until then there's no choosing.
    const freight = offers(this.world, "freight");
    if (!freight) {
      this.ui.stationKind = "passenger";
      this.ui.trainKind = "passenger";
    }
    const { axis, yard } = STATION_TURNS[this.ui.stationTurn]!;
    const axisArrow = axis === "x" ? "↘" : "↙";
    this.turnButton.textContent =
      this.ui.stationKind === "freight" ? `Station ${axisArrow}, yard ${YARD_ARROWS[yard]} (R)` : `Station ${axisArrow} (R)`;
    this.turnButton.hidden = this.ui.tool !== "station";
    this.stationKindSelect.hidden = this.ui.tool !== "station" || !freight;
    this.businessSelect.hidden = this.ui.tool !== "business";
    // The business list shows this year's prices.
    const level = this.world.priceLevel();
    if (level !== this.pricedAt) {
      this.pricedAt = level;
      for (const option of this.businessSelect.options) {
        const type = BUSINESSES[option.value as BusinessKind];
        option.textContent = `${type.name} ${formatMoney(this.world.price(type.price))}`;
      }
      // So is each tool's tooltip, where this map offers it.
      for (const { tool, label, key } of TOOLS) {
        const button = this.toolButtons.get(tool)!;
        if (!button.classList.contains("locked")) button.title = toolTitle(this.world, tool, label, key);
      }
    }
    if (this.stationKindSelect.value !== this.ui.stationKind) this.stationKindSelect.value = this.ui.stationKind;
    if (this.kindSelect.value !== this.ui.trainKind) this.kindSelect.value = this.ui.trainKind;
    this.carsSelect.hidden = this.ui.tool !== "train";
    this.kindSelect.hidden = this.ui.tool !== "train" || !freight;
    this.modelSelect.hidden = this.ui.tool !== "train";
    this.modelLook.hidden = this.modelSelect.hidden;
    this.modelInfo.hidden = this.modelSelect.hidden;
    if (this.ui.tool === "train") this.syncModels();
    // A choice of rails only while iron and steel are both made.
    const railChoice = this.ui.tool === "track" && this.world.railsOnSale().length > 1;
    this.railSelect.hidden = !railChoice;
    if (railChoice) {
      for (const option of this.railSelect.options) {
        const text = `${option.value === "iron" ? "Iron" : "Steel"} rails $${this.world.railPrice(option.value as RailKind).toFixed(2)}/t`;
        if (option.textContent !== text) option.textContent = text;
      }
      if (this.railSelect.value !== this.ui.rail) this.railSelect.value = this.ui.rail;
    }
    this.trackModeSelect.hidden = this.ui.tool !== "track";
    if (this.trackModeSelect.value !== this.ui.trackMode) this.trackModeSelect.value = this.ui.trackMode;
    this.toolOptions.hidden = !["station", "train", "business", "track"].includes(this.ui.tool);
    if (this.ui.tool !== this.lastTool) {
      this.lastTool = this.ui.tool;
      this.firstUseTip(this.ui.tool);
    }
    // Short, so the toolbar keeps to one row: "Mar 1875 08:00", amber in the rush hours.
    const day = Math.floor(this.world.time / MINUTES_PER_DAY);
    const rush = isRushHour(minuteOfDay(this.world.time));
    const clock = `${MONTHS[day % YEAR_DAYS]!.slice(0, 3)} ${this.world.calendarYear()} ${formatClock(this.world.time)}`;
    if (this.clock.textContent !== clock) this.clock.textContent = clock;
    this.clock.classList.toggle("rush", rush);
    this.clock.title = `${this.world.formatDateTime(this.world.time)}${rush ? ", rush hour: commuters on the move" : ""}`;
    const money = this.world.money;
    const unlimited = this.world.unlimitedMoney;
    this.funds.textContent = money === null ? "" : `${formatMoney(money)}${this.world.loan > 0 ? ` · owe ${formatMoney(this.world.loan)}` : ""}${unlimited ? " ∞" : ""}`;
    this.funds.hidden = money === null;
    const low = money !== null && money >= 0 && this.fundsWatch.low(this.world);
    this.funds.title = unlimited
      ? "Unlimited money (cheat): nothing is refused and you can't go bankrupt. Tap for your finances"
      : low
        ? `Cash in hand, running low: less than ${LOW_FUNDS_DAYS} days of bills. Tap for your finances`
        : "Cash in hand: tap for your finances";
    this.funds.classList.toggle("red", money !== null && money < 0 && !unlimited);
    this.funds.classList.toggle("low", low);
    const people = this.world.towns.reduce((sum, t) => sum + this.world.population(t), 0);
    const hours = this.world.populationHours;
    const shown = `${people}:${hours.at(-1)?.hour}`;
    if (shown !== this.peopleShown) {
      this.peopleShown = shown;
      const [before, after] = hours.slice(-2);
      const lastHour = before && after ? Object.values(after.population).reduce((s, n) => s + n, 0) - Object.values(before.population).reduce((s, n) => s + n, 0) : 0;
      this.peopleCount.textContent = `${people.toLocaleString("en-US")}${lastHour > 0 ? " ↑" : lastHour < 0 ? " ↓" : ""}`;
      this.peopleChip.classList.toggle("up", lastHour > 0);
      this.peopleChip.classList.toggle("down", lastHour < 0);
      const change = lastHour === 0 ? "no change" : `${lastHour > 0 ? "+" : "−"}${Math.abs(lastHour).toLocaleString("en-US")}`;
      this.peopleChip.title = `${people.toLocaleString("en-US")} people in ${this.world.towns.length} towns, ${change} in the last hour: tap for every town's`;
    }
    this.moneySounds();
    if (this.ui.speed !== this.seenSpeed) {
      this.seenSpeed = this.ui.speed;
      telemetry.track("speed_change", { speed: this.ui.speed, day: Math.floor(this.world.time / MINUTES_PER_DAY) + 1, minutes: Math.round(this.world.time) });
      // Found the button on their own: no need to point it out.
      if (this.ui.speed > 1 && !this.speedTipSeen) {
        this.speedTipSeen = true;
        setFlag(SPEED_TIP_KEY);
      }
      if (this.ui.speed > 1 && !this.speedUsed) {
        this.speedUsed = true;
        setFlag(SPEED_USED_KEY);
      }
    }
    if (
      !this.speedTipSeen &&
      this.ui.speed === 1 &&
      !this.ui.paused &&
      this.modal.hidden &&
      !this.coach.touring &&
      performance.now() - this.lastInput > SPEED_TIP_IDLE_MS &&
      this.world.trains.some((t) => !t.railway && t.status === "running")
    ) {
      this.speedTipSeen = true;
      setFlag(SPEED_TIP_KEY);
      this.coach.startTour(
        [
          {
            title: "Speed up",
            text: "Waiting for a train? This button runs the clock at 2×, 4× or 8×: tap it again to go faster. Pause stops time whenever you want to build.",
            target: () => [this.speedButton],
          },
        ],
        () => {},
      );
    }
    if (!this.earnedBefore && this.world.takings() > 0) {
      this.earnedBefore = true;
      const world = this.world;
      const fares = world.ledger.today.fares > 0;
      telemetry.track("first_fare", {
        kind: fares ? "fares" : "freight",
        minutes: Math.round(world.time),
        day: Math.floor(world.time / MINUTES_PER_DAY) + 1,
        trains: world.trains.filter((t) => !t.railway).length,
        goal: world.goal?.status ?? null,
        campaign: world.campaign ? world.campaign.level + 1 : null,
        mission: world.mission,
        run: world.run !== null,
        helper: this.usedHelper,
      });
      if (world.goal) {
        const how = fares ? "Riders pay as they get off, more the farther they ride." : "Freight pays as it is unloaded, more the farther it came.";
        this.controller.say(`✓ Your first takings: ${formatMoney(world.takings())}. ${how}`);
      }
    }
    this.goalChip.textContent = this.goalText();
    this.goalChip.hidden = this.goalChip.textContent === "";
    this.goalChip.hidden = this.world.goal === null;
    const hintKey = JSON.stringify([this.ui.hint, this.ui.hintChips]);
    if (this.hintKey !== hintKey) {
      this.hintKey = hintKey;
      this.hintText.replaceChildren(...hintContent(this.ui.hint ?? "", this.ui.hintChips));
    }
    const proposed = this.controller.proposed;
    // A closed hint only comes back to say why the tool can't do it here.
    const hintsHidden = !this.hintsOn || this.hintsOff.has(this.ui.tool);
    this.hintClose.hidden = hintsHidden;
    // A finger drawing on the map is over the bottom of it, where the hint is: the price rides above the finger instead.
    this.hint.hidden = !this.ui.hint || (hintsHidden && !this.ui.hintReason) || proposed !== null || this.controller.fingerDown;
    this.buildBar.hidden = proposed === null;
    if (proposed) {
      if (this.buildText.textContent !== proposed.text) this.buildText.textContent = proposed.text;
      const label = proposed.price ? `Build · ${proposed.price}` : "Build";
      if (this.buildButton.textContent !== label) this.buildButton.textContent = label;
      this.buildButton.disabled = !proposed.ok;
    }
    if (proposed && proposed.key !== this.buildShown) {
      this.buildShown = proposed.key;
      // Moves the map up, once, if the bar would cover what it offers to build.
      const top = this.buildBar.getBoundingClientRect().top - BUILD_CLEARANCE;
      const low = Math.max(...proposed.ends.map((p) => p.y));
      const high = Math.min(...proposed.ends.map((p) => p.y));
      if (low > top) this.controller.panBy(0, -Math.min(low - top, Math.max(0, high - BUILD_CLEARANCE * 2)));
    }

    // A replay holds the clock and the map until it is over.
    if (this.replay) {
      this.ui.paused = true;
      if (this.replay.replay.tick(performance.now())) {
        const caption = `Watching ${this.replay.label}: ${this.world.dayName(this.replay.replay.day)}`;
        if (this.replay.caption.textContent !== caption) this.replay.caption.textContent = caption;
        return;
      }
      this.endReplay();
    }
    const status = this.world.goal?.status ?? null;
    if (status !== this.seenGoalStatus) {
      this.seenGoalStatus = status;
      if (status === "won" || status === "lost") {
        const goal = this.world.goal!;
        telemetry.track("goal_end", {
          status,
          bankrupt: goal.bankrupt,
          minutes: Math.round(goal.endedAt ?? this.world.time),
          deadlineDay: goal.deadlineDay,
          connected: goal.connected.length,
          towns: this.world.towns.length,
          money: this.world.money,
          startingFunds: goal.startingFunds,
          loan: this.world.loan,
          campaign: this.world.campaign ? this.world.campaign.level + 1 : null,
          mission: this.world.mission,
          steel: goal.steel?.made ?? null,
          quota: goal.quota ? `${goal.quota.kind}:${goal.quota.done}` : null,
          stars: status !== "won" ? null : this.world.mission ? missionStars(this.world).count : this.world.campaign ? campaignStars(this.world) : null,
        });
        if (this.world.run) {
          if (status === "won") this.controller.say(`✓ Every town connected. Now meet ${RUN_TARGETS_NEEDED} of each year's three targets.`, "good");
        } else {
          this.showEnd(status);
        }
      }
    }
    // Bankrupt with no goal in play (a showcase, or after winning): say so, and carry on.
    if (this.world.years.length > this.seenYears) {
      this.seenYears = this.world.years.length;
      const report = this.world.years.at(-1)!;
      telemetry.track("year_closed", {
        year: report.year,
        profit: report.operatingProfit,
        tax: report.tax,
        netWorth: report.netWorth,
        riders: report.riders,
        tonnes: report.tonnes,
        population: report.population,
        targets: report.targets.length,
        targetsMet: report.targets.filter((t) => t.met).length,
        rivalRiders: this.world.rival?.takenLastYear ?? null,
      });
      this.showYear(report);
    }
    const runStatus = this.world.run?.status ?? null;
    if (runStatus !== this.seenRunStatus && this.modal.hidden) {
      this.seenRunStatus = runStatus;
      if (runStatus === "won" || runStatus === "lost") {
        const run = this.world.run!;
        telemetry.track("run_end", {
          status: runStatus,
          reason: run.reason,
          year: yearOf(Math.max(0, run.endedAt! - 1)),
          score: run.score,
          cards: run.cards.join(","),
          seed: run.seed,
          heat: run.heat,
          daily: run.daily !== null,
        });
        this.showRunEnd();
      }
    }
    if (this.world.run?.offer && this.modal.hidden) this.showOffer();
    if (this.world.bankruptAt !== this.seenBankruptAt) {
      this.seenBankruptAt = this.world.bankruptAt;
      if (this.world.bankruptAt !== null && !this.world.goal?.bankrupt && this.world.run?.reason !== "bankrupt") {
        telemetry.track("bankrupt", { minutes: Math.round(this.world.bankruptAt), money: this.world.money, loan: this.world.loan });
        this.showBankrupt();
      }
    }
    this.warnFunds();
    this.eraChip.update(this.world);
    this.eraCards();

    for (const train of this.world.trains) {
      const until = train.brokenUntil;
      if (until === null || this.seenBreakdowns.get(train.id) === until) continue;
      this.seenBreakdowns.set(train.id, until);
      this.controller.say(`${train.name} has broken down: running again at ${formatClock(until)}`, "error");
    }
    for (const news of this.world.news) {
      if (news.id <= this.seenNews) continue;
      this.seenNews = news.id;
      this.toast(news.text, news.tone === "bad" ? "error" : news.tone);
      if (news.cue) this.controller.sound.play(news.cue === "payoff" ? "payoff" : "connected");
      else if (news.text.startsWith("✉")) this.controller.sound.play("tick");
      else if (news.tone === "good" || news.tone === "great") this.controller.sound.play("step");
    }
    this.offerWatch.check(this.world);
    // A jam is said once, with the way out, when no dialog is open; the pointer then leads there (stuckPointer).
    const ring = this.stuckRing();
    const stuck = ring ? ring.map((t) => t.id).sort((a, b) => a - b).join(":") : "";
    if (stuck !== this.seenStuck && this.modal.hidden) {
      this.seenStuck = stuck;
      if (ring) {
        this.toast(`${listNames(ring)} are stuck, each waiting for ${ring.length === 2 ? "the other" : "the next"} on single track. Open one and press Back up, or Add a passing loop so they can get by.`, "error");
        this.controller.sound.play("error");
      }
    }
    const msg = this.ui.message;
    if (msg !== null && msg !== this.shownMessage) {
      this.shownMessage = msg;
      this.toast(msg.text, msg.kind);
    }
    const lastDay = this.world.history.at(-1);
    if (lastDay && lastDay.day !== this.seenDay) {
      this.seenDay = lastDay.day;
      if (this.modal.hidden && this.world.trains.some((t) => !t.railway)) this.showDaySummary(lastDay);
    }
    this.syncPanel();
    this.syncGuide();
    this.overview.update();
    this.root.classList.toggle("panel-open", !this.panel.hidden);
    const hint = this.pointer();
    this.coach.update(this.revealPointer(hint) ? this.pointer() : hint);
  }

  /**
   * Pans the map once when the pointer's spot on it sits under the checklist or a panel, so the player can see where to tap, or brings a pointed-at tool into view in a phone's dock.
   * Whether it panned: the pointer then needs working out afresh.
   */
  private revealPointer(hint: { target: Target; text: string } | null): boolean {
    if (!hint || hint.text === this.revealedFor) return false;
    this.revealedFor = hint.text;
    if (Array.isArray(hint.target)) {
      // A tool scrolled out of sight in a phone's dock scrolls into view.
      for (const e of hint.target) if (e.closest(".dock")) e.scrollIntoView({ block: "nearest", inline: "nearest" });
      return false;
    }
    const p = hint.target;
    const r = SPOT_RADIUS + 16;
    const covers = [this.guide, this.panel].filter((e) => !e.hidden && e.getBoundingClientRect().width > 0).map((e) => e.getBoundingClientRect());
    const b = covers.find((c) => p.x > c.left - r && p.x < c.right + r && p.y > c.top - r && p.y < c.bottom + r);
    if (!b) return false;
    const shifts = [
      { dx: b.right + r - p.x, dy: 0 },
      { dx: b.left - r - p.x, dy: 0 },
      { dx: 0, dy: b.bottom + r - p.y },
    ].filter(({ dx, dy }) => p.x + dx >= r && p.x + dx <= innerWidth - r && p.y + dy >= r && p.y + dy <= innerHeight - r);
    const shift = shifts.sort((m, n) => Math.abs(m.dx) + Math.abs(m.dy) - (Math.abs(n.dx) + Math.abs(n.dy)))[0];
    if (!shift) return false;
    this.controller.panBy(shift.dx, shift.dy);
    return true;
  }

  /** "March 1875: +$12,400 · 340 riders · 2 towns growing", for a few seconds after midnight. */
  private showDaySummary(day: DaySnapshot): void {
    const parts: Array<string | Node> = [];
    if (this.world.money !== null) {
      parts.push(el("span", { className: "profit" }, [`${day.profit < 0 ? "−" : "+"}${formatMoney(Math.abs(day.profit))}`]));
    }
    if (day.riders > 0) parts.push(`${day.riders.toLocaleString("en-US")} riders`);
    const before = this.world.history.at(-2);
    if (before) {
      const growing = this.world.towns.filter((t) => (day.population[t.id] ?? 0) > (before.population[t.id] ?? Infinity)).length;
      if (growing > 0) parts.push(`${growing} ${growing === 1 ? "town" : "towns"} growing`);
    }
    const paid = linesPaidOn(this.world, day.day);
    if (paid > 0) parts.push(`${paid} ${paid === 1 ? "line" : "lines"} paid off`);
    if (parts.length === 0) return;
    this.daySummary.replaceChildren(`${this.world.dayName(day.day)}: `, ...parts.flatMap((p, i) => (i === 0 ? [p] : [" · ", p])));
    this.daySummary.classList.toggle("loss", day.profit < 0);
    this.daySummary.hidden = false;
    clearTimeout(this.daySummaryTimer);
    this.daySummaryTimer = window.setTimeout(() => (this.daySummary.hidden = true), DAY_SUMMARY_MS);
  }

  /** Whether a replay is playing: the buildings on the map are not the game's own until it ends. */
  get replaying(): boolean {
    return this.replay !== null;
  }

  /** Replays the towns growing from the end of `fromDay` to the end of `toDay`, on the whole map, with the clock stopped. */
  private startReplay(fromDay: number, toDay: number, label: string): void {
    this.closeModal(false);
    this.ui.paused = true;
    this.controller.select(null);
    this.controller.showWholeMap();
    const caption = el("span", { className: "replay-caption" });
    const bar = el("div", { className: "replay-bar" }, [caption, el("button", { onclick: () => this.endReplay() }, ["Stop"])]);
    // Over the map, so nothing is built or picked while the buildings aren't the game's own.
    const block = el("div", { className: "replay-block" });
    this.root.append(block, bar);
    this.replay = { replay: new Replay(this.world, fromDay, toDay), label, block, bar, caption };
  }

  /** Puts the map back as it was. */
  private endReplay(): void {
    if (!this.replay) return;
    this.replay.replay.restore();
    this.replay.block.remove();
    this.replay.bar.remove();
    this.replay = null;
    this.controller.say("Replay over");
  }

  private syncPanel(): void {
    const sel = this.ui.selection;
    if (sel?.kind === "train" && !this.world.trains.some((t) => t.id === sel.id)) this.controller.select(null);
    if (sel?.kind === "station" && !this.world.stations.has(sel.id)) this.controller.select(null);
    if (sel?.kind === "factory" && !this.world.factories.some((f) => f.id === sel.id)) this.controller.select(null);
    if (sel?.kind === "business" && !this.world.businesses.some((b) => b.id === sel.id)) this.controller.select(null);
    if (sel?.kind === "plot" && !this.world.plots.some((p) => p.id === sel.id)) this.controller.select(null);
    if (sel?.kind === "finances" && this.world.money === null) this.controller.select(null);
    if (sel?.kind === "rival" && !this.world.rival) this.controller.select(null);
    const current = this.ui.selection;
    const key = current ? `${current.kind}:${current.id}:${this.world.version}` : "";
    // Half-typed text in the panel (a name) survives a midnight or a breakdown: the panel is rebuilt
    // once typing is done. Another selection, or none, rebuilds it at once.
    const typing =
      current !== null &&
      this.panelKey.startsWith(`${current.kind}:${current.id}:`) &&
      document.activeElement instanceof HTMLInputElement &&
      this.panel.contains(document.activeElement);
    if (key !== this.panelKey && !typing) {
      // Another thing picked opens at the top, not scrolled as far as the last one was.
      this.panelRebuilt = this.panelKey.startsWith(`${current?.kind}:${current?.id}:`);
      if (!this.panelRebuilt) this.panel.scrollTop = 0;
      this.panelKey = key;
      this.panel.replaceChildren();
      this.live = null;
      this.panel.hidden = current === null;
      // Reports are read rather than used with the map: they get a wide sheet.
      const wide = current !== null && ["finances", "lines", "population", "years", "history", "milestones"].includes(current.kind);
      this.panel.classList.toggle("wide", wide);
      this.root.classList.toggle("sheet-open", wide);
      if (current?.kind === "train") this.buildTrainPanel(current.id);
      if (current?.kind === "station") this.buildStationPanel(current.id);
      if (current?.kind === "factory") this.buildFactoryPanel(current.id);
      if (current?.kind === "town") this.buildTownPanel(current.id);
      if (current?.kind === "business") this.buildBusinessPanel(current.id);
      if (current?.kind === "plot") this.buildPlotPanel(current.id);
      if (current?.kind === "finances") this.buildFinancesPanel();
      if (current?.kind === "lines") this.buildLinesPanel();
      if (current?.kind === "trains") this.buildTrainsPanel();
      if (current?.kind === "population") this.buildPopulationPanel();
      if (current?.kind === "years") this.buildYearsPanel();
      if (current?.kind === "history") this.buildHistoryPanel();
      if (current?.kind === "milestones") this.buildMilestonesPanel();
      if (current?.kind === "rival") this.buildRivalPanel();
      if (current) {
        this.panel.prepend(el("button", { className: "close", title: "Close (Esc)", onclick: () => this.controller.select(null) }, ["✕"]));
        // On a phone held upright the panel is a sheet over the bottom of the map: its grip pulls it up to the top and back.
        this.panel.prepend(
          el("button", {
            className: "grip",
            title: "Pull the panel up, or back down",
            ariaLabel: "Pull the panel up, or back down",
            onclick: () => {
              this.sheetTall = !this.sheetTall;
              this.root.classList.toggle("sheet-tall", this.sheetTall);
            },
          }),
        );
      }
    }
    this.live?.();
  }

  private buildTrainPanel(id: number): void {
    const train = this.world.trains.find((t) => t.id === id);
    if (!train) return;
    const freight = train.kind === "freight";
    // Trains only stop at their own kind of station, or where the line leaves the map.
    const stations = [...this.world.stations.values()].filter((s) => s.kind === train.kind && !this.world.onMainLine(s));
    const status = el("div", { className: "status" });
    const cargo = el("div", { className: "meta" });
    const condition = el("div", { className: "meta" });
    const performance = this.linePerformance(train);
    const backUp = el("button", {
      title: "Turn round where it stands and run back to where it can wait, then on once the line is clear",
      onclick: () => {
        const waiting = this.world.jam(train)?.ring.filter((t) => t.blockedBy === train.id) ?? [];
        const result = this.world.backUp(train.id);
        if (!result.ok) this.controller.refuse(result.reason);
        else this.controller.say(`${train.name} backs up to let ${waiting.length > 0 ? listNames(waiting) : "the other train"} by`);
      },
    }, ["⇦ Back up"]);
    // A passing loop where their line has room: shown on the map with its price, built once confirmed.
    const addLoop = el("button", {
      title: "Find a straight stretch of their line with room beside it, and show where a passing loop would go",
      onclick: () => {
        const suggestion = this.world.suggestLoop(train.id);
        if (!suggestion) {
          this.controller.refuse(`No straight stretch of their line ${LOOP_MIN_SPAN + 1} tiles long has room beside it. Pick Track, then Passing loop, and drag along your track where you want one`);
          return;
        }
        this.ui.pendingLoop = { ...suggestion, trainId: train.id };
        const [x, y] = suggestion.path[Math.floor(suggestion.path.length / 2)]!;
        this.controller.centerOn(x + 0.5, y + 0.5);
      },
    }, ["⇄ Add a passing loop"]);
    const buildLoop = el("button", {
      className: "primary",
      onclick: () => {
        const pending = this.ui.pendingLoop;
        if (!pending) return;
        const result = this.world.layLoop(pending.from.x, pending.from.y, pending.to.x, pending.to.y);
        if (!result.ok) {
          this.controller.refuse(result.reason);
          return;
        }
        this.ui.pendingLoop = null;
        this.controller.sound.play("track", LOOP_MIN_SPAN);
        // Back one of the stuck trains up so the loop gets used, this one first.
        const jam = this.world.jam(train);
        const movers = jam ? [train, ...jam.ring.filter((t) => t !== train)].filter((t) => !t.railway && !this.world.jam(t)?.queued) : [];
        const moved = movers.find((t) => this.world.backUp(t.id).ok);
        const cost = result.value > 0 ? `: ${formatMoney(result.value)}` : "";
        this.controller.say(moved ? `Passing loop built${cost}. ${moved.name} backs up to let the other by` : `Passing loop built${cost}`);
      },
    }, ["Build it"]);
    const cancelLoop = el("button", { onclick: () => (this.ui.pendingLoop = null) }, ["Cancel"]);
    const stuck = el("div", { className: "actions" }, [backUp, addLoop, buildLoop, cancelLoop]);
    this.backUpButton = backUp;
    this.live = () => {
      performance.refresh();
      status.textContent = describeTrain(this.world, train);
      const jam = this.world.jam(train);
      const pending = this.ui.pendingLoop?.trainId === train.id ? this.ui.pendingLoop : null;
      stuck.hidden = train.railway || (!jam && !pending);
      backUp.hidden = !jam || jam.queued || pending !== null;
      addLoop.hidden = pending !== null;
      buildLoop.hidden = cancelLoop.hidden = pending === null;
      if (pending) {
        const text = this.world.money === null ? "Build the loop" : `Build the loop: ${formatMoney(pending.cost)}`;
        if (buildLoop.textContent !== text) buildLoop.textContent = text;
      }
      condition.textContent = trainCondition(this.world, train);
      cargo.textContent = freight
        ? train.cargo > 0 && train.cargoKind
          ? `Carrying ${train.cargo} of ${cargoCapacity(train, this.world.freightCarFactor())} t of ${CARGO_INFO[train.cargoKind].name.toLowerCase()}`
          : `Empty: room for ${cargoCapacity(train, this.world.freightCarFactor())} t of any one cargo`
        : `${this.world.ridersAboard(train)} of ${this.world.seats(train)} seats taken`;
    };
    if (train.railway) {
      const swatch = el("span", { className: "swatch" });
      swatch.style.background = `#${train.color.toString(16).padStart(6, "0")}`;
      const stopName = (stationId: number) => this.world.stations.get(stationId)?.name ?? "?";
      this.panel.append(
        el("h2", {}, [swatch, train.name]),
        el("div", { className: "meta" }, [`Freight train run by the railway, ${train.cars} cars`]),
        status,
        cargo,
        el("p", { className: "hint" }, [
          "It brings materials in from off the map at each end of the main line and unloads them at the depot. It is not yours: you cannot sell it or change its timetable. The main line is the railway's alone; your track can cross it but not join it.",
        ]),
        el("h3", {}, ["Timetable"]),
        el(
          "ol",
          {},
          train.stops.map((s, i) =>
            el("li", { className: i === train.stopIndex ? "current" : "" }, [
              stopName(s.stationId),
              s.freight === "unload" ? " — unload" : "",
            ]),
          ),
        ),
      );
      return;
    }
    const draft: Array<{ stationId: number; dwell: string; departures: string; freight: FreightAction }> = train.stops.map((s) => ({
      stationId: s.stationId,
      dwell: String(s.dwell),
      departures: s.departures.map(formatClock).join(", "),
      freight: s.freight,
    }));

    const apply = (): void => {
      const stops: StopInput[] = [];
      for (const [i, row] of draft.entries()) {
        const departures = parseDepartures(row.departures);
        const dwell = Number(row.dwell);
        if (departures === null) {
          this.controller.say(`Stop ${i + 1}: departures must be HH:MM times, e.g. 06:00, 06:30`);
          return;
        }
        if (row.dwell.trim() === "" || !Number.isFinite(dwell) || dwell < 0) {
          this.controller.say(`Stop ${i + 1}: dwell must be zero or more minutes`);
          return;
        }
        stops.push({ stationId: row.stationId, dwell, departures, freight: row.freight });
      }
      const result = this.world.setTimetable(train.id, stops);
      if (!result.ok) this.controller.refuse(result.reason);
      else this.warnNoPassing(train);
    };

    const rows = el("div", { className: "stops" });
    const stopNotes: Array<() => void> = [];
    draft.forEach((row, i) => {
      const select = el(
        "select",
        {
          onchange: () => {
            row.stationId = Number(select.value);
            if (this.world.stations.get(row.stationId)?.exit != null) row.freight = "none";
            apply();
          },
        },
        stations.map((s) => el("option", { value: String(s.id) }, [`${stopMarker(this.world, s)} ${s.name}`])),
      );
      select.value = String(row.stationId);
      select.title = freight ? "◆ interchange by the depot, ▣ freight station" : "Station to stop at";
      const dwell = el("input", {
        type: "number",
        min: "0",
        step: "1",
        value: row.dwell,
        title: "Minimum minutes at the platform",
        onchange: () => {
          row.dwell = dwell.value;
          apply();
        },
      });
      const deps = el("input", {
        type: "text",
        value: row.departures,
        placeholder: "any time",
        title: "Departure times (HH:MM, comma separated). Blank: leave after the dwell.",
        onchange: () => {
          row.departures = deps.value;
          apply();
        },
      });
      const move = (delta: number) => () => {
        const j = i + delta;
        if (j < 0 || j >= draft.length) return;
        [draft[i], draft[j]] = [draft[j]!, draft[i]!];
        apply();
      };
      const current = i === train.stopIndex ? "current" : "";
      const action = el(
        "select",
        {
          className: "freight",
          title: "Load takes materials from this station's yard; Unload puts them into it",
          onchange: () => {
            row.freight = action.value as FreightAction;
            apply();
          },
        },
        (Object.keys(FREIGHT_LABELS) as FreightAction[]).map((a) => el("option", { value: a }, [FREIGHT_LABELS[a]])),
      );
      action.value = row.freight;
      const station = this.world.stations.get(row.stationId);
      if (station?.exit != null) {
        action.disabled = true;
        action.title = "Trains fill up off the map here";
      }
      // What Load or Unload does at this stop, kept up to date while the panel is open.
      const note = el("div", { className: "stop-note" });
      if (freight && station && station.exit == null) stopNotes.push(() => (note.textContent = stopRole(this.world, station, row.freight)));
      rows.append(
        el("div", { className: `stop ${current}` }, [
          el("span", { className: "idx" }, [String(i + 1)]),
          select,
          ...(freight ? [action] : []),
          el("label", {}, ["dwell ", dwell, " min"]),
          el("label", { className: "deps" }, ["depart ", deps]),
          this.everySelect(row, apply),
          el("button", { title: "Move up", onclick: move(-1) }, ["↑"]),
          el("button", { title: "Move down", onclick: move(1) }, ["↓"]),
          el("button", {
            title: "Remove stop",
            onclick: () => {
              draft.splice(i, 1);
              apply();
            },
          }, ["✕"]),
        ]),
        ...(freight && station && station.exit == null ? [note] : []),
      );
    });

    const addStop = (this.addStopButton = el("button", {
      disabled: stations.length === 0,
      title: stations.length === 0 ? (freight ? "Build a freight station first" : "Build a passenger station first") : "",
      onclick: () => {
        const next = suggestStop(this.world, train, draft.map((r) => r.stationId), stations);
        if (!next) return;
        // A guess the player can change: pick up where a factory delivers, drop off everywhere else.
        const action = this.world.freightGuess(train.kind, next);
        draft.push({ stationId: next.id, dwell: "1", departures: "", freight: action });
        apply();
        // Show where it went, in case it isn't the one the player meant.
        if (train.stops.at(-1)?.stationId === next.id) this.controller.flashStation(next.id);
      },
    }, ["+ Add stop"]));

    const swatch = el("span", { className: "swatch" });
    swatch.style.background = `#${train.color.toString(16).padStart(6, "0")}`;
    const chip = el("span", { className: "chip" });
    const tiles = this.trainTiles(train);
    // The hills its line climbs, worked out again only when the track or the timetable changes.
    const hills = el("div", { className: "meta" });
    hills.hidden = true;
    let hillsKey = "";
    const payoff = trainPayoff(this.world, train);
    const liveBefore = this.live;
    this.live = () => {
      liveBefore?.();
      tiles.refresh();
      const key = `${this.world.version},${train.stops.map((s) => s.stationId).join(",")}`;
      if (key !== hillsKey) {
        hillsKey = key;
        hills.textContent = trainHillsText(this.world, train);
        hills.hidden = hills.textContent === "";
      }
      payoff.refresh();
      for (const refresh of stopNotes) refresh();
      const health = lineReport(this.world, train, "today").health;
      chip.textContent = health.label;
      chip.className = `chip ${health.tone}`;
    };
    const overview = [
      el("div", { className: "meta" }, [
        `${MODELS[train.model].name} ${freight ? "freight" : "passenger"} train, ${train.cars} car${train.cars > 1 ? "s" : ""}: `,
        modelSummary(MODELS[train.model], train.cars),
        this.world.money === null
          ? ""
          : `, ${formatMoney(this.world.trainRunning(train))} an hour to run`,
      ]),
      hills,
      condition,
      status,
      stuck,
      cargo,
      tiles.element,
      payoff.element,
      performance.element,
      el("h3", {}, ["Model"]),
      el("div", { className: "meta" }, [wheelsText(MODELS[train.model].wheels)]),
      this.modelChanger(train),
      el("h3", {}, ["Cars"]),
      this.carsChanger(train),
    ];
    const timetable = [
      el("p", { className: "hint" }, ["Stops run in order and repeat. The train leaves at the first listed time after its dwell, or straight away if none are listed."]),
      ...(freight
        ? [
            el("p", { className: "hint" }, [
              "Load and Unload work while the train stands at the platform, so a longer dwell at a Load stop waits for more materials.",
            ]),
          ]
        : []),
      rows,
      addStop,
    ];
    // Sold within half an hour of buying, before it has left, a train fetches all it cost.
    const sell = el("button", {
      className: "danger",
      onclick: () => {
        const full = this.world.fullRefund(train);
        const result = this.world.removeTrain(train.id);
        if (result.ok && this.world.money !== null) this.controller.say(`${train.name} sold for ${formatMoney(result.value)}${full ? ", a full refund" : ""}`);
        this.controller.select(null);
      },
    });
    const sellFor = () => {
      const full = this.world.fullRefund(train);
      const text = this.world.money === null ? "Remove train" : `Sell train for ${formatMoney(this.world.saleValue(train))}${full ? " (full refund)" : ""}`;
      if (sell.textContent !== text) sell.textContent = text;
      sell.title = this.world.money === null
        ? ""
        : full
          ? `Bought in the last ${FULL_REFUND_MINUTES} minutes and not yet left: you get back all it cost`
          : `A train sells for ${Math.round(COSTS.trainRefund * 100)}% of what a new one costs`;
    };
    sellFor();
    const liveBeforeSell = this.live;
    this.live = () => {
      liveBeforeSell?.();
      sellFor();
    };
    const overhaul = this.world.overhaulCost(train.id);
    const young = ageYears(train.builtAt, this.world.time) < 1 / YEAR_DAYS;
    const tools = [
      el("h3", {}, ["Upkeep"]),
      el("p", { className: "hint" }, [
        "Trains wear out: each year of age adds to the running costs, and older trains break down more often. An overhaul makes a train as good as new.",
      ]),
      el("div", { className: "actions" }, [
        el("button", {
          title: young ? "It is less than a month old" : "As good as new: running costs back to normal and far fewer breakdowns",
          disabled: young || !overhaul.ok,
          onclick: () => {
            const result = this.world.overhaulTrain(train.id);
            if (!result.ok) this.controller.refuse(result.reason);
            else this.controller.say(`✓ ${train.name} overhauled: as good as new${result.value ? ` for ${formatMoney(result.value)}` : ""}`);
          },
        }, [overhaul.ok && overhaul.value > 0 ? `Overhaul (${formatMoney(overhaul.value)})` : "Overhaul"]),
      ]),
      el("h3", {}, ["Line tools"]),
      el("div", { className: "actions" }, [
        el("button", {
          title: "Run the timetable the other way round",
          disabled: train.stops.length < 3,
          onclick: () => {
            const result = this.world.reverseTimetable(train.id);
            if (!result.ok) this.controller.refuse(result.reason);
            else this.controller.say(`${train.name} now runs the other way round`);
          },
        }, ["⇄ Reverse"]),
        this.copyButton(train, false),
        this.copyButton(train, true),
      ]),
      el("div", { className: "actions" }, [sell]),
    ];
    // A train without a working timetable opens on it, where the next thing to do is (but stays on the
    // tab in use when a change, such as adding a car, rebuilds the panel).
    const fresh = new Set(train.stops.map((s) => this.world.stations.get(s.stationId)?.townId)).size < 2;
    const name = el("input", {
      type: "text",
      value: train.name,
      maxLength: NAME_MAX,
      onchange: () => {
        const result = this.world.renameTrain(train.id, name.value);
        if (!result.ok) {
          this.controller.say(result.reason);
          name.value = train.name;
        }
      },
    });
    const colours = el(
      "div",
      { className: "colours" },
      TRAIN_COLORS.map((color) => {
        const swatchButton = el("button", {
          className: color === train.color ? "colour active" : "colour",
          title: "Line colour",
          onclick: () => {
            const result = this.world.recolourTrain(train.id, color);
            if (!result.ok) this.controller.refuse(result.reason);
          },
        });
        swatchButton.style.background = `#${color.toString(16).padStart(6, "0")}`;
        return swatchButton;
      }),
    );
    const tabbed = this.tabs("train", [
      { id: "overview", label: "Overview", content: overview },
      { id: "timetable", label: `Timetable (${train.stops.length})`, content: timetable },
      { id: "tools", label: "Tools", content: tools },
    ], this.world.jam(train) ? "overview" : fresh && !this.panelRebuilt ? "timetable" : undefined);
    this.overviewTab = tabbed[0]!.firstElementChild as HTMLButtonElement;
    const head = engineHead(this.world, train);
    const liveBeforeHead = this.live;
    this.live = () => {
      liveBeforeHead?.();
      head.refresh();
    };
    this.panel.append(
      el("button", { className: "link", onclick: () => this.controller.select({ kind: "trains", id: 0 }) }, ["← All trains"]),
      head.element,
      el("h2", {}, [swatch, train.name, chip, renamePencil(name)]),
      renameField(name),
      colours,
      ...tabbed,
    );
  }

  /**
   * Tabs over a panel's sections: a strip of buttons and the sections, one shown at a time. The tab
   * picked is remembered for this kind of panel, as panels are rebuilt whenever the world changes.
   */
  private tabs(kind: string, tabs: Array<{ id: string; label: string; content: HTMLElement[] }>, force?: string): HTMLElement[] {
    const chosen = force ?? this.panelTabs.get(kind) ?? tabs[0]!.id;
    const current = tabs.some((t) => t.id === chosen) ? chosen : tabs[0]!.id;
    const strip = el("div", { className: "tabs", role: "tablist" });
    const sections = tabs.map((t) => el("div", { className: "tab-section", hidden: t.id !== current }, t.content));
    const buttons = tabs.map((t, i) =>
      el("button", {
        className: t.id === current ? "tab active" : "tab",
        onclick: () => {
          this.panelTabs.set(kind, t.id);
          buttons.forEach((b, j) => b.classList.toggle("active", j === i));
          sections.forEach((sec, j) => (sec.hidden = j !== i));
        },
      }, [t.label]),
    );
    strip.append(...buttons);
    return [strip, ...sections];
  }

  /** Number tiles for a train's day so far, each with yesterday's figure beneath. */
  private trainTiles(train: Train): { element: HTMLElement; refresh: () => void } {
    const passenger = train.kind === "passenger";
    const money = this.world.money !== null;
    const defs: Array<{ label: string; of: (r: LineReport) => string; tone?: (r: LineReport) => string }> = [
      { label: passenger ? "Riders" : "Delivered", of: (r) => (passenger ? r.day.riders.toLocaleString("en-US") : `${r.day.delivered.toLocaleString("en-US")} t`) },
      ...(money ? [{ label: "Profit", of: (r: LineReport) => formatMoney(r.profit ?? 0), tone: (r: LineReport) => ((r.profit ?? 0) < 0 ? "bad" : (r.profit ?? 0) > 0 ? "good" : "") }] : []),
      { label: "Full", of: (r) => (r.load === null ? "–" : `${Math.round(r.load * 100)}%`) },
      ...(passenger ? [{ label: "Wait", of: (r: LineReport) => (r.wait === null ? "–" : formatMinutes(r.wait)) }] : [{ label: "Trips", of: (r: LineReport) => String(r.day.trips) }]),
    ];
    const tiles = defs.map((d) => {
      const value = el("div", { className: "value" });
      const sub = el("div", { className: "sub" });
      return { d, value, sub, tile: el("div", { className: "tile" }, [el("div", { className: "label" }, [d.label]), value, sub]) };
    });
    const refresh = () => {
      const today = lineReport(this.world, train, "today");
      const yesterday = lineReport(this.world, train, "yesterday");
      for (const t of tiles) {
        t.value.textContent = t.d.of(today);
        t.value.className = `value ${t.d.tone?.(today) ?? ""}`;
        t.sub.textContent = `yesterday ${t.d.of(yesterday)}`;
      }
    };
    return { element: el("div", { className: "tiles" }, tiles.map((t) => t.tile)), refresh };
  }

  /** Buys another train like `train` on its line, the same way round or the other way from the far end. */
  private copyButton(train: Train, opposite: boolean): HTMLButtonElement {
    const price = this.world.money === null ? "" : ` (${formatMoney(this.world.trainPrice(train.cars, train.model))})`;
    return el("button", {
      title: opposite
        ? "Another train like this one, starting from the far end and running the other way: with a passing loop, the two pass each other"
        : "Another train like this one, on the same timetable",
      disabled: train.stops.length < 2 || train.railway,
      onclick: () => {
        const result = this.world.copyTrain(train.id, opposite);
        if (!result.ok) {
          this.controller.refuse(result.reason);
          return;
        }
        const at = this.world.stations.get(this.world.stationOf[result.value.path[0]!.tile]!)?.name ?? "its first stop";
        this.controller.say(`${result.value.name} starts from ${at}${opposite ? ", the other way round" : ""}`);
        this.warnNoPassing(result.value);
        this.controller.sound.play("train");
        this.controller.select({ kind: "train", id: result.value.id });
      },
    }, [`${opposite ? "Copy, other way" : "Copy train"}${price}`]);
  }

  /** Warns when a train shares its line with another and there is nowhere along it for them to pass. */
  private warnNoPassing(train: Train): void {
    const other = this.world.noPassingWith(train);
    if (other) this.controller.say(`${train.name} and ${other.name} share a line with nowhere to pass: they will get stuck waiting for each other. Add a passing loop`, "error");
  }

  /** "Every …" beside a stop's departure times: fills them through the day, or clears them to leave when ready. */
  private everySelect(row: { departures: string }, apply: () => void): HTMLElement {
    const pick = el("select", { className: "every", title: "Leave at set times through the day (06:00 to 23:00), or whenever ready" });
    const every = everyOf(row.departures);
    pick.append(
      el("option", { value: "" }, ["when ready"]),
      ...EVERY_MINUTES.map((m) => el("option", { value: String(m) }, [`every ${m < 60 ? `${m} min` : `${m / 60} h`}`])),
      ...(every === null ? [el("option", { value: "custom", disabled: true }, ["own times"])] : []),
    );
    pick.value = every === null ? "custom" : every === 0 ? "" : String(every);
    pick.onchange = () => {
      const m = Number(pick.value);
      row.departures = m > 0 ? departuresEvery(EVERY_FIRST, m, EVERY_LAST).map(formatClock).join(", ") : "";
      apply();
    };
    return pick;
  }

  private buildStationPanel(id: number): void {
    const station = this.world.stations.get(id);
    if (!station) return;
    const name = el("input", {
      type: "text",
      value: station.name,
      maxLength: NAME_MAX,
      onchange: () => {
        const result = this.world.renameStation(station.id, name.value);
        if (!result.ok) {
          this.controller.say(result.reason);
          name.value = station.name;
        }
      },
    });
    const serving = this.world.trains.filter((t) => t.stops.some((s) => s.stationId === id));
    const factory = this.world.factories.find((f) => f.id === station.factoryId);
    const stock = el("div", { className: "status" });
    const riders = el("div", { className: "status" });
    const loadRole = el("span");
    const unloadRole = el("span");
    const fed = yardGrowth(this.world, station);
    this.live = () => {
      fed.refresh();
      stock.textContent = `In the yard: ${stockText(station.stock) || "nothing"} (each cargo up to ${STOCKPILE_CAPACITY} t)`;
      if (station.kind === "freight") {
        loadRole.textContent = stopRole(this.world, station, "load");
        unloadRole.textContent = stopRole(this.world, station, "unload");
      }
      const waiting = this.world.waitingAt(station);
      const oldest = station.waiting[0];
      const longest = oldest ? Math.floor(this.world.time - oldest.since) : 0;
      const bound = new Map<string, number>();
      for (const g of station.waiting) {
        const town = g.to === null ? "any town" : (this.world.towns.find((t) => t.id === g.to)?.name ?? "?");
        const at = g.via === null ? undefined : this.world.stations.get(g.via);
        const via = at ? ` (change in ${this.world.towns.find((t) => t.id === at.townId)?.name ?? at.name})` : "";
        bound.set(town + via, (bound.get(town + via) ?? 0) + g.count);
      }
      const where = [...bound]
        .sort((a, b) => b[1] - a[1])
        .map(([to, n]) => `${to} ${n}`)
        .join(" · ");
      riders.textContent =
        waiting === 0
          ? "Nobody waiting"
          : `${waiting} waiting, the longest for ${longest < 60 ? `${longest} min` : `${Math.floor(longest / 60)} h ${longest % 60} min`}. Bound for: ${where}`;
    };
    const town = this.world.towns.find((t) => t.id === station.townId);
    const kindText = { passenger: "Passenger station", freight: "Freight station", exit: "Where the line leaves the map" };
    this.panel.append(
      el("h2", {}, [station.name, renamePencil(name)]),
      el("div", { className: "meta" }, [kindText[station.kind]]),
      renameField(name),
      ...(station.kind === "passenger" && station.exit === null && !this.world.onMainLine(station) ? this.upgradeSection(station) : []),
      el("p", { className: "hint" }, [
        station.exit !== null
          ? `The main line runs off the map here. The railway's train leaves the map here and comes back ${OFF_MAP_MINUTES} minutes later full of materials.`
          : station.townId === null
            ? "Not near any town, so trains calling here do not count towards the goal."
            : `Serves ${town?.name ?? "?"}.`,
      ]),
      station.kind === "freight" && town
        ? el("p", { className: "hint" }, [
            `Materials unloaded here build up ${town.name}: one building job every ${BUILD_INTERVAL} minutes while they last.`,
          ])
        : "",
      ...this.world.trains
        .filter((t) => t.railway && t.stops.some((s) => s.stationId === id && s.freight === "unload"))
        .map((t) => el("p", { className: "hint" }, [`${t.name} unloads materials from off the map here; it cannot be removed.`])),
      ...this.interchangeNotes(station),
      factory
        ? el("p", { className: "hint" }, [
            "Collects materials from ",
            el("button", { className: "link", onclick: () => this.controller.select({ kind: "factory", id: factory.id }) }, [
              factory.name,
            ]),
            ".",
          ])
        : "",
      station.kind === "freight" ? stock : "",
      fed.element,
      // The player's trains can't call at the railway's depot.
      ...(station.kind === "freight" && !this.world.onMainLine(station)
        ? [el("h3", {}, ["What freight trains do here"]), el("ul", { className: "roles" }, [el("li", {}, [loadRole]), el("li", {}, [unloadRole])])]
        : []),
      ...(factory?.kind === "steelWorks" ? buyersSection(this.world, factory, (s) => this.controller.select(s)) : []),
      station.kind === "passenger" && town ? riders : "",
      station.kind === "passenger" && town
        ? el("p", { className: "hint" }, [
            `Riders give up after ${this.world.patience(station) / 60} hours. `,
            el("button", { className: "link", onclick: () => this.controller.select({ kind: "town", id: town.id }) }, [town.name]),
            `: ${SERVICE_LABEL[serviceOf(town.rating)].toLowerCase()}.`,
          ])
        : "",
      el("h3", {}, ["Trains calling here"]),
      serving.length
        ? el(
            "ul",
            {},
            serving.map((t) =>
              el("li", {}, [
                el("button", { className: "link", onclick: () => this.controller.select({ kind: "train", id: t.id }) }, [
                  t.name,
                ]),
              ]),
            ),
          )
        : el("p", { className: "hint" }, [
            this.world.onMainLine(station)
              ? "None of yours: the main line belongs to the railway."
              : "None yet. Open Trains (N) and press Buy a train, then tap this station and add stops.",
          ]),
    );
  }

  /** A passenger station's upgrade so far, what it holds, and a button for the next. */
  private upgradeSection(station: Station): HTMLElement[] {
    const level = station.level;
    const built = level === 0 ? "Platform only" : STATION_UPGRADES[level - 1]!.name;
    const out: HTMLElement[] = [
      el("p", { className: "status" }, [
        `${built}: room for ${this.world.waitingRoom(station)} waiting; riders wait up to ${this.world.patience(station) / 60} hours.`,
      ]),
    ];
    const next = STATION_UPGRADES[level];
    if (next) {
      const price = this.world.money === null ? "" : `: ${formatMoney(this.world.price(next.cost))}, ${formatMoney(this.world.price(next.upkeep))} a day`;
      out.push(
        el("button", {
          className: "upgrade",
          title: `Room for ${next.room} waiting, and riders wait up to ${next.patience / 60} hours`,
          onclick: () => {
            const result = this.world.upgradeStation(station.id);
            if (!result.ok) {
              this.controller.refuse(result.reason);
              return;
            }
            this.controller.sound.play("station");
            this.controller.say(`✓ ${station.name}: ${next.name} built`);
          },
        }, [`Add a ${next.name.toLowerCase()}${price}`]),
      );
    }
    return out;
  }

  /** Fares and freight pay chime as they come in; going into the red sounds a warning, once. */
  private moneySounds(): void {
    const money = this.world.money;
    if (money === null) return;
    const takings = this.world.ledger.today.fares + this.world.ledger.today.freight;
    if (takings > this.lastTakings) this.controller.sound.play("coin");
    this.lastTakings = takings;
    // With unlimited money a balance below zero is no warning.
    const red = money < 0 && !this.world.unlimitedMoney;
    if (red && !this.wasRed) this.controller.sound.play("error");
    this.wasRed = red;
  }

  private buildFinancesPanel(): void {
    const world = this.world;
    const rows: Array<[string, (l: Ledger) => number]> = [
      ["Fares", (l) => l.fares],
      ["Freight delivered", (l) => l.freight],
      ["Businesses", (l) => l.business],
      ["Contracts", (l) => l.requests],
      ["Running trains", (l) => -l.running],
      ["Upkeep", (l) => -l.upkeep],
      ["Loan interest", (l) => -l.interest],
    ];
    const cells = rows.map(([label]) => [el("td", {}, [label]), el("td"), el("td"), el("td")] as const);
    const profit = [el("td", {}, ["Running profit"]), el("td"), el("td"), el("td")] as const;
    const tax = [el("td", {}, ["Tax on last year's profit"]), el("td"), el("td"), el("td")] as const;
    const building = [el("td", {}, ["Building, trains, businesses and land"]), el("td"), el("td"), el("td")] as const;
    // This year's column: the closed days so far plus today.
    const thisYear = () => {
      const sum = { ...world.yearLedger };
      addLedger(sum, world.ledger.today);
      return sum;
    };
    const paidBack = railwayPayoff(world);
    // Each business's takings, and all of them together; a row opens the business.
    const businessRows: Array<() => void> = [];
    const businessSection: HTMLElement[] = [el("h3", {}, ["Your businesses"])];
    if (world.businesses.length === 0) {
      businessSection.push(el("p", { className: "hint" }, ["None yet. Buy a shop, hotel or office near one of your passenger stations with the Business tool (H)."]));
    } else {
      const line = (b: (typeof world.businesses)[number] | null) => {
        const tds = [el("td"), el("td"), el("td"), el("td")] as const;
        const label = b
          ? el("button", { className: "link", onclick: () => this.controller.select({ kind: "business", id: b.id }) }, [
              `${BUSINESSES[b.kind].name}, ${world.towns.find((t) => t.id === b.townId)?.name ?? "?"}`,
            ])
          : "All businesses";
        businessRows.push(() => {
          const list = b ? [b] : world.businesses;
          money(tds[0], list.reduce((s, x) => s + x.earnedToday, 0));
          money(tds[1], list.reduce((s, x) => s + x.earnedYesterday, 0));
          money(tds[2], list.reduce((s, x) => s + x.earnedYear, 0));
          money(tds[3], list.reduce((s, x) => s + world.businessValue(x), 0));
        });
        return el("tr", { className: b ? "" : "total" }, [el("td", {}, [label]), tds[0], tds[1], tds[2], tds[3]]);
      };
      businessSection.push(
        el("table", { className: "ledger" }, [
          el("thead", {}, [el("tr", {}, [el("th"), el("th", {}, ["Today"]), el("th", {}, ["Yesterday"]), el("th", {}, ["This year"]), el("th", {}, ["Worth"])])]),
          el("tbody", {}, [...world.businesses.map((b) => line(b)), line(null)]),
        ]),
      );
    }
    // The player's plots by town, and all of them together.
    const landSection: HTMLElement[] = [el("h3", {}, ["Your land"])];
    if (world.plots.length === 0) {
      landSection.push(el("p", { className: "hint" }, ["None yet. Pick the Land tool (L) and drag across the shaded land near your passenger stations."]));
    } else {
      const line = (townId: number | null) => {
        const tds = [el("td"), el("td"), el("td")] as const;
        const label = townId === null ? "All land" : (world.towns.find((t) => t.id === townId)?.name ?? "?");
        businessRows.push(() => {
          const list = townId === null ? world.plots : world.plots.filter((p) => p.townId === townId);
          tds[0].textContent = String(list.length);
          money(tds[1], list.reduce((s, p) => s + p.paid, 0));
          money(tds[2], list.reduce((s, p) => s + world.plotValue(p), 0));
        });
        return el("tr", { className: townId === null ? "total" : "" }, [el("td", {}, [label]), tds[0], tds[1], tds[2]]);
      };
      const towns = [...new Set(world.plots.map((p) => p.townId))];
      landSection.push(
        el("table", { className: "ledger" }, [
          el("thead", {}, [el("tr", {}, [el("th"), el("th", {}, ["Plots"]), el("th", {}, ["Paid"]), el("th", {}, ["Worth"])])]),
          el("tbody", {}, [...towns.map((id) => line(id)), line(null)]),
        ]),
      );
    }
    const money = (td: HTMLElement, n: number) => {
      td.textContent = formatMoney(n);
      td.classList.toggle("neg", n < 0);
    };
    this.live = () => {
      const { today, yesterday } = world.ledger;
      const year = thisYear();
      rows.forEach(([, of], i) => {
        money(cells[i]![1], of(today));
        money(cells[i]![2], of(yesterday));
        money(cells[i]![3], of(year));
      });
      money(profit[1], operatingProfit(today));
      money(profit[2], operatingProfit(yesterday));
      money(profit[3], operatingProfit(year));
      money(tax[1], -today.tax);
      money(tax[2], -yesterday.tax);
      money(tax[3], -year.tax);
      money(building[1], -today.building);
      money(building[2], -yesterday.building);
      money(building[3], -year.building);
      for (const update of businessRows) update();
      paidBack.refresh();
    };
    const act = (run: () => { ok: boolean; reason?: string }) => () => {
      const result = run();
      if (!result.ok) this.controller.refuse(result.reason ?? "");
    };
    // The numbers a player looks for first, as tiles; the loan's buttons under them.
    const tile = (label: string) => {
      const value = el("div", { className: "value" });
      const sub = el("div", { className: "sub" });
      return { value, sub, tile: el("div", { className: "tile" }, [el("div", { className: "label" }, [label]), value, sub]) };
    };
    const cashTile = tile("Cash");
    const profitTile = tile(`Profit ${world.calendarYear()}`);
    const loanTile = tile("Loan");
    const keyNumbers = () => {
      const year = operatingProfit(thisYear());
      cashTile.value.textContent = formatMoney(world.money ?? 0);
      cashTile.value.className = `value ${(world.money ?? 0) < 0 ? "bad" : ""}`;
      cashTile.sub.textContent = `net worth ${formatMoney(world.netWorth() ?? 0)}`;
      profitTile.value.textContent = formatMoney(year);
      profitTile.value.className = `value ${year < 0 ? "bad" : year > 0 ? "good" : ""}`;
      profitTile.sub.textContent = `yesterday ${formatMoney(operatingProfit(world.ledger.yesterday))}`;
      loanTile.value.textContent = formatMoney(world.loan);
      loanTile.sub.textContent = `of ${formatMoney(LOAN_LIMIT)}, ${LOAN_INTEREST_PER_DAY * 100}% a day`;
    };
    const liveLedger = this.live;
    this.live = () => {
      liveLedger?.();
      keyNumbers();
    };
    // Businesses and land a player hasn't bought fold away; once there are some they show.
    const holdings = [
      { name: "Businesses", has: world.businesses.length > 0, nodes: businessSection },
      { name: "Land", has: world.plots.length > 0, nodes: landSection },
    ];
    const none = holdings.filter((h) => !h.has);
    const unowned =
      none.length === 0
        ? []
        : [
            el("details", { className: "fold" }, [
              el("summary", {}, [`${none.map((h, i) => (i === 0 ? h.name : h.name.toLowerCase())).join(" and ")}: none yet`]),
              ...none.flatMap((h) => h.nodes),
            ]),
          ];
    this.panel.append(
      el("h2", {}, ["Reports"]),
      this.reportTabs("finances"),
      el("div", { className: "tiles books" }, [cashTile.tile, profitTile.tile, loanTile.tile]),
      el("div", { className: "actions" }, [
        offers(world, "loan")
          ? el("button", { onclick: act(() => world.takeLoan()) }, [`Borrow ${formatMoney(LOAN_STEP)}`])
          : el("button", { className: "locked", title: "Borrowing isn't on this map", ariaDisabled: "true", onclick: () => this.controller.say("Borrowing isn't on this map") }, [
              icon("lock"),
              `Borrow ${formatMoney(LOAN_STEP)}`,
            ]),
        el("button", { onclick: act(() => world.repayLoan()) }, [`Repay ${formatMoney(LOAN_STEP)}`]),
      ]),
      el("table", { className: "ledger" }, [
        el("thead", {}, [el("tr", {}, [el("th"), el("th", {}, ["Today"]), el("th", {}, ["Yesterday"]), el("th", {}, [`${world.calendarYear()}`])])]),
        el("tbody", {}, [
          ...cells.map((c) => el("tr", {}, [...c])),
          el("tr", { className: "total" }, [...profit]),
          el("tr", {}, [...tax]),
          el("tr", { className: "aside" }, [...building]),
        ]),
      ]),
      paidBack.element,
      ...holdings.filter((h) => h.has).flatMap((h) => h.nodes),
      ...unowned,
      el("details", { className: "fold" }, [
        el("summary", {}, ["How the books work"]),
        el("p", { className: "hint" }, [
          `Trains cost money every hour they run; track and stations cost upkeep at midnight. ${world.unlimitedMoney ? "Unlimited money is on: nothing is refused and the company can't go bankrupt, however far into the red." : "Two midnights in a row in the red and the company is bankrupt."} Each game day is a month: at the end of December the year's books close and ${Math.round(world.taxRate() * 100)}% of a year's running profit is paid in tax.`,
        ]),
        el("p", { className: "hint price-level" }, [priceLevelText(world)]),
        el("p", { className: "hint" }, [`Loans cost ${LOAN_INTEREST_PER_DAY * 100}% interest a day.`]),
      ]),
      el("button", { className: "link", onclick: () => this.controller.select({ kind: "lines", id: 0 }) }, ["See how each line is doing →"]),
    );
  }

  /** Every line at a glance: what it carried, how full and how long riders waited, what it made, and a verdict. */
  /** Finances, Lines, Population, Years, History and Milestones: one Reports panel, a tab for each. */
  private reportTabs(current: "finances" | "lines" | "population" | "years" | "history" | "milestones"): HTMLElement {
    const tabs: Array<[typeof current, string]> = [
      ...(this.world.money === null ? [] : ([["finances", "Finances"]] as Array<[typeof current, string]>)),
      ["lines", "Lines"],
      ["population", "Population"],
      ["years", "Years"],
      ["history", "History"],
      ["milestones", "Milestones"],
    ];
    return el(
      "div",
      { className: "tabs", role: "tablist" },
      tabs.map(([kind, label]) =>
        el("button", { className: kind === current ? "tab active" : "tab", onclick: () => this.controller.select({ kind, id: 0 }) }, [label]),
      ),
    );
  }

  /** Reports → Milestones: what the towns, lines and company have reached, newest first. */
  private buildMilestonesPanel(): void {
    const reached = (this.world.milestones ?? []).filter((m) => m.day !== null).reverse();
    this.panel.append(el("h2", {}, ["Reports"]), this.reportTabs("milestones"));
    if (reached.length === 0) {
      this.panel.append(el("p", { className: "hint" }, ["Nothing yet: milestones come as towns grow, lines carry more riders and the books turn a profit."]));
      return;
    }
    this.panel.append(
      el(
        "ol",
        { className: "milestones" },
        reached.map((m) => el("li", {}, [`★ ${m.text} `, el("span", { className: "hint" }, [this.world.dayName(m.day!)])])),
      ),
    );
  }

  /** Every closed year at a glance; tap one for its report. */
  /** Reports → History: charts of the last days, picked from a strip, over the last year or all of it. */
  private buildHistoryPanel(): void {
    const world = this.world;
    const all = world.history;
    this.panel.append(el("h2", {}, ["Reports"]), this.reportTabs("history"));
    if (all.length === 0) {
      this.panel.append(el("p", { className: "hint" }, ["Charts start after the first midnight: come back tomorrow."]));
      return;
    }
    const money = world.money !== null;
    type Pick = { id: string; label: string; make: (days: DaySnapshot[]) => HTMLElement };
    const labels = (days: DaySnapshot[]) => days.map((d) => world.dayName(d.day));
    const kinds: Pick[] = [
      ...(money
        ? [
            {
              id: "money",
              label: "Money",
              make: (days: DaySnapshot[]) =>
                chart({
                  labels: labels(days),
                  format: formatMoney,
                  series: [
                    { name: "Cash", colour: "var(--accent-strong)", values: days.map((d) => d.money) },
                    { name: "Net worth", colour: "var(--gold)", values: days.map((d) => d.netWorth) },
                  ],
                }),
            },
            {
              id: "profit",
              label: "Profit",
              make: (days: DaySnapshot[]) =>
                chart({ labels: labels(days), format: formatMoney, bars: true, series: [{ name: "Profit", colour: "var(--good)", values: days.map((d) => d.profit) }] }),
            },
          ]
        : []),
      {
        id: "riders",
        label: "Riders",
        make: (days) =>
          chart({
            labels: labels(days),
            format: (n) => Math.round(n).toLocaleString("en-US"),
            series: [
              { name: "Riders", colour: "var(--accent-strong)", values: days.map((d) => d.riders) },
              { name: "Tonnes", colour: "var(--warn)", values: days.map((d) => d.tonnes) },
            ],
          }),
      },
      {
        id: "lines",
        label: "By line",
        make: (days) => {
          const totals = new Map<number, number>();
          for (const d of days) for (const [id, p] of Object.entries(d.lines)) totals.set(Number(id), (totals.get(Number(id)) ?? 0) + p);
          const ranked = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)!);
          const top = ranked.slice(0, 6);
          const rest = ranked.slice(6);
          const series: Series[] = top.map((id, i) => {
            const train = world.trains.find((t) => t.id === id);
            return {
              name: train?.name ?? "Sold train",
              colour: train ? `#${train.color.toString(16).padStart(6, "0")}` : PALETTE[i % PALETTE.length]!,
              values: days.map((d) => d.lines[id] ?? null),
            };
          });
          if (rest.length > 0) {
            series.push({
              name: "Others",
              colour: "var(--text-dim)",
              values: days.map((d) => {
                const here = rest.filter((id) => id in d.lines);
                return here.length ? here.reduce((sum, id) => sum + d.lines[id]!, 0) : null;
              }),
            });
          }
          return chart({ labels: labels(days), format: money ? formatMoney : (n) => `${Math.round(n)}`, series });
        },
      },
    ];
    const chosen = kinds.find((k) => k.id === this.panelTabs.get("history.chart")) ?? kinds[0]!;
    let kind = chosen;
    let range = this.panelTabs.get("history.range") ?? "year";
    const body = el("div", { className: "chart-body" });
    const legend = el("div", { className: "chart-note" });
    const draw = () => {
      const days = range === "year" ? all.slice(-YEAR_DAYS) : all;
      const made = kind.make(days);
      body.replaceChildren(made);
      legend.textContent = `${days.length === 1 ? "1 day" : `${days.length} days`}: ${world.dayName(days[0]!.day)} to ${world.dayName(days.at(-1)!.day)}. Tap the chart for a day's numbers.`;
    };
    this.panel.append(
      this.chartStrip("history.chart", kinds, kind.id, (id) => ((kind = kinds.find((k) => k.id === id)!), draw())),
      body,
      el("div", { className: "chart-foot" }, [
        legend,
        this.chartStrip("history.range", [{ id: "year", label: "Last 12 days" }, { id: "all", label: "All" }], range, (id) => ((range = id), draw())),
      ]),
    );
    draw();
  }

  /** A row of small tabs over a chart; the pick is remembered under `key` while the game is open. */
  private chartStrip(key: string, items: Array<{ id: string; label: string }>, current: string, choose: (id: string) => void): HTMLElement {
    const buttons = items.map((item) =>
      el("button", {
        className: item.id === current ? "tab active" : "tab",
        onclick: () => {
          this.panelTabs.set(key, item.id);
          buttons.forEach((b, i) => b.classList.toggle("active", items[i] === item));
          choose(item.id);
        },
      }, [item.label]),
    );
    return el("div", { className: "tabs small", role: "tablist" }, buttons);
  }

  /**
   * Reports → Population: the region's people and every town's, live, with where each is heading and
   * how it has moved, and a chart of the region or each town by the hour (last two days) or by the day.
   */
  private buildPopulationPanel(): void {
    const world = this.world;
    this.panel.append(el("h2", {}, ["Reports"]), this.reportTabs("population"));
    const people = (n: number) => n.toLocaleString("en-US");
    const change = (n: number) => (n > 0 ? `+${people(n)}` : n < 0 ? `−${people(-n)}` : "0");
    const tone = (n: number) => (n > 0 ? "good" : n < 0 ? "bad" : "");
    const colour = new Map(world.towns.map((t, i) => [t.id, PALETTE[i % PALETTE.length]!]));

    // The region at a glance.
    const tile = (label: string) => {
      const value = el("div", { className: "value" });
      const sub = el("div", { className: "sub" });
      return { value, sub, element: el("div", { className: "tile" }, [el("div", { className: "label" }, [label]), value, sub]) };
    };
    const tiles = { people: tile("People"), homes: tile("Homes"), heading: tile("Heading for"), year: tile("This year") };

    // Every town, biggest first, then the region's total.
    const rows = [...[...world.towns].sort((a, b) => world.population(b) - world.population(a)), null].map((town) => {
      const c = { people: el("td"), homes: el("td"), full: el("td"), heading: el("td"), month: el("td"), year: el("td"), moved: el("td") };
      if (!town) return { town, c, row: el("tr", { className: "total" }, [el("td", {}, ["Region"]), ...Object.values(c)]) };
      const swatch = el("span", { className: "swatch" });
      swatch.style.background = colour.get(town.id)!;
      const row = el(
        "tr",
        {
          className: "line-row",
          onclick: () => {
            this.controller.centerOn(town.x + 0.5, town.y + 0.5);
            this.controller.select({ kind: "town", id: town.id });
          },
        },
        [el("td", {}, [el("div", { className: "line-name" }, [swatch, ` ${town.name}`])]), ...Object.values(c)],
      );
      return { town, c, row };
    });
    const heads = ["Town", "People", "Homes", "Lived in", "Heading for", "This month", "This year", "Last night"].map((h) => el("th", {}, [h]));

    // The chart: the region or each town, by the hour or the day.
    let view = this.panelTabs.get("population.view") ?? "region";
    let range = this.panelTabs.get("population.range") ?? "hours";
    const body = el("div", { className: "chart-body" });
    const legend = el("div", { className: "chart-note" });
    const draw = () => {
      const hourly = range === "hours";
      const points = hourly
        ? world.populationHours.map((h) => ({ label: world.formatDateTime(h.hour * 60), population: h.population }))
        : (range === "year" ? world.history.slice(-YEAR_DAYS) : world.history).map((d) => ({ label: world.dayName(d.day), population: d.population }));
      if (points.length === 0) {
        body.replaceChildren(
          el("p", { className: "hint" }, [hourly ? "Hourly figures start at the top of the next hour." : "Daily figures start after the first midnight: come back tomorrow."]),
        );
        legend.textContent = "";
        return;
      }
      // The region on one chart; each town on a scale of its own, biggest first, so a village's changes show beside a city's.
      const plots: Array<{ head: HTMLElement | null; series: Series }> =
        view === "region"
          ? [{ head: null, series: { name: "Region", colour: "var(--accent-strong)", values: points.map((p) => Object.values(p.population).reduce((sum, n) => sum + n, 0)) } }]
          : rows.flatMap(({ town }) => {
              if (!town) return [];
              const values = points.map((p) => p.population[town.id] ?? null);
              const seen = values.filter((v): v is number => v !== null);
              const moved = seen.length > 1 ? seen.at(-1)! - seen[0]! : 0;
              const swatch = el("span", { className: "swatch" });
              swatch.style.background = colour.get(town.id)!;
              const head = el("h3", {}, [swatch, ` ${town.name} `, el("span", { className: tone(moved) }, [change(moved)])]);
              return [{ head, series: { name: town.name, colour: colour.get(town.id)!, values } }];
            });
      const made = plots.map(({ head, series }) => {
        const drawn = chart({
          labels: points.map((p) => p.label),
          format: (n) => `${people(Math.round(n))} people`,
          short: (n) => (Math.abs(n) >= 100_000 ? compact(n) : people(n)),
          fromZero: false,
          whole: true,
          series: [series],
        });
        return head ? el("div", { className: "town-chart" }, [head, drawn]) : drawn;
      });
      body.replaceChildren(view === "region" ? made[0]! : el("div", { className: "town-charts" }, made));
      const count = points.length === 1 ? `1 ${hourly ? "hour" : "day"}` : `${points.length} ${hourly ? "hours" : "days"}`;
      legend.textContent = `${count}: ${points[0]!.label} to ${points.at(-1)!.label}. Tap the chart for ${hourly ? "an hour's" : "a day's"} numbers.`;
    };

    let drawnFor = "";
    let last = -1;
    this.live = () => {
      // A new hour or day redraws the chart; the figures refresh twice a second.
      const drawn = `${world.populationHours.at(-1)?.hour}:${world.history.at(-1)?.day}`;
      if (drawn !== drawnFor) {
        drawnFor = drawn;
        draw();
      }
      const now = performance.now();
      if (now - last < 500) return;
      last = now;
      const routes = world.routes();
      const commutes = world.commutes(routes);
      // The month counts from its midnight; in a game's first month, from its start.
      const midnight = world.history.at(-1);
      const monthStart = midnight && midnight.day === Math.floor(world.time / MINUTES_PER_DAY) ? midnight.population : world.yearStartPopulation;
      const sum = { people: 0, homes: 0, heading: 0, month: 0, year: 0, moved: 0 };
      const fill = (c: (typeof rows)[number]["c"], f: Omit<typeof sum, "moved">, moved: string) => {
        c.people.textContent = people(f.people);
        c.homes.textContent = people(f.homes);
        c.full.textContent = `${f.homes > 0 ? Math.round((f.people / f.homes) * 100) : 0}%`;
        c.heading.textContent = `${people(f.heading)} ${f.heading > f.people ? "↑" : f.heading < f.people ? "↓" : "="}`;
        c.heading.className = tone(f.heading - f.people);
        c.heading.title = f.heading > f.people ? "Moving in" : f.heading < f.people ? "Moving out" : "Settled";
        c.month.textContent = change(f.month);
        c.month.className = tone(f.month);
        c.year.textContent = change(f.year);
        c.year.className = tone(f.year);
        c.moved.textContent = moved;
      };
      for (const { town, c } of rows) {
        if (!town) {
          fill(c, sum, sum.moved === 0 ? "–" : `${people(sum.moved)} moved`);
          continue;
        }
        const pop = world.population(town);
        const homes = world.capacity(town);
        const f = {
          people: pop,
          homes,
          heading: Math.round(world.occupancyGoal(town, routes, commutes) * homes),
          month: pop - (monthStart[town.id] ?? pop),
          year: pop - (world.yearStartPopulation[town.id] ?? pop),
        };
        fill(c, f, town.movedIn + town.movedOut === 0 ? "–" : `+${people(town.movedIn)} −${people(town.movedOut)}`);
        sum.people += f.people;
        sum.homes += f.homes;
        sum.heading += f.heading;
        sum.month += f.month;
        sum.year += f.year;
        sum.moved += town.movedIn;
      }
      tiles.people.value.textContent = people(sum.people);
      tiles.people.sub.textContent = `${change(sum.month)} this month, in ${world.towns.length} towns`;
      tiles.homes.value.textContent = people(sum.homes);
      tiles.homes.sub.textContent = `${sum.homes > 0 ? Math.round((sum.people / sum.homes) * 100) : 0}% lived in`;
      tiles.heading.value.textContent = people(sum.heading);
      tiles.heading.value.className = `value ${tone(sum.heading - sum.people)}`;
      tiles.heading.sub.textContent = sum.heading > sum.people ? "moving in" : sum.heading < sum.people ? "moving out" : "settled";
      tiles.year.value.textContent = change(sum.year);
      tiles.year.value.className = `value ${tone(sum.year)}`;
      tiles.year.sub.textContent = `from ${people(sum.people - sum.year)} in January`;
    };

    this.panel.append(
      el("div", { className: "tiles region" }, Object.values(tiles).map((t) => t.element)),
      this.chartStrip("population.view", [{ id: "region", label: "Region" }, { id: "towns", label: "Each town" }], view, (id) => ((view = id), draw())),
      body,
      el("div", { className: "chart-foot" }, [
        legend,
        this.chartStrip(
          "population.range",
          [{ id: "hours", label: "Last 48 hours" }, { id: "year", label: "Last 12 days" }, { id: "all", label: "All" }],
          range,
          (id) => ((range = id), draw()),
        ),
      ]),
      el("table", { className: "lines population" }, [el("thead", {}, [el("tr", {}, heads)]), el("tbody", {}, rows.map((r) => r.row))]),
      el("p", { className: "hint" }, [
        `Heading for: how many would live in each town at today's service, links to other towns and work within reach. Every hour a town closes ${RESIDENT_DRIFT * 100}% of the gap; at midnight people move to linked towns heading higher (Last night: in and out). New homes, built from delivered materials, make room for more. Tap a town to look at it.`,
      ]),
    );
  }

  private buildYearsPanel(): void {
    const world = this.world;
    const money = world.money !== null;
    this.panel.append(
      el("h2", {}, ["Reports"]),
      this.reportTabs("years"),
      world.years.length === 0
        ? el("p", { className: "hint" }, [
            `The books close at the end of December; each year's report will be here. ${world.yearTargets ? `This year's targets are in the checklist.` : ""}`,
          ])
        : el("table", { className: "ledger" }, [
            el("thead", {}, [
              el("tr", {}, [
                el("th"),
                ...(money ? [el("th", {}, ["Profit"]), el("th", {}, ["Tax"]), el("th", {}, ["Net worth"])] : []),
                el("th", {}, ["Riders"]),
                el("th", {}, ["Targets"]),
              ]),
            ]),
            el(
              "tbody",
              {},
              [...world.years].reverse().map((y) =>
                el("tr", { className: "line-row", onclick: () => this.showYear(y) }, [
                  el("td", {}, [el("button", { className: "link" }, [`${world.startYear + y.year - 1}`])]),
                  ...(money
                    ? [
                        el("td", { className: y.operatingProfit < 0 ? "neg" : "" }, [formatMoney(y.operatingProfit)]),
                        el("td", {}, [formatMoney(-y.tax)]),
                        el("td", {}, [y.netWorth === null ? "–" : formatMoney(y.netWorth)]),
                      ]
                    : []),
                  el("td", {}, [y.riders.toLocaleString("en-US")]),
                  el("td", {}, [y.targets.length === 0 ? "–" : "★".repeat(y.targets.filter((t) => t.met).length) + "☆".repeat(y.targets.filter((t) => !t.met).length)]),
                ]),
              ),
            ),
          ]),
    );
  }

  /**
   * Every line at a glance, in a wide sheet: counts by verdict that filter the list, passenger and
   * freight lines in sections of their own with totals, columns that sort when their heading is
   * tapped, and a row per line with its route by its ends.
   */
  private buildLinesPanel(): void {
    const world = this.world;
    const money = world.money !== null;
    let which: "today" | "yesterday" = "today";
    let sort: LineSort = "attention";
    let filter: string | null = null;
    const folded = new Set<TrainKind>();
    const columns: Array<[LineSort, string]> = [
      ["name", "Line"],
      ["carried", "Carried"],
      ["load", "Full"],
      ["wait", "Wait"],
      ...(money ? ([["profit", "Profit"]] as Array<[LineSort, string]>) : []),
      ["attention", "Health"],
    ];
    const heads = columns.map(([key, label]) =>
      el("th", {}, [el("button", { className: "sort", title: `Sort by ${label.toLowerCase()}`, onclick: () => ((sort = key), arrange()) }, [label])]),
    );
    const width = columns.length;
    const tabs = el("div", { className: "segmented" });
    const tab = (label: string, value: typeof which) => {
      const b = el("button", { onclick: () => ((which = value), (last = -1), arrange()) }, [label]);
      tabs.append(b);
      return () => b.classList.toggle("active", which === value);
    };
    const tabStates = [tab("Today", "today"), tab("Yesterday", "yesterday")];
    const chips = el("div", { className: "chips" });
    let chipsFor = "";
    type Cells = Record<"row" | "route" | "carried" | "load" | "wait" | "profit" | "health", HTMLElement>;
    const rows = new Map<number, Cells>();
    // The coin beside a line that has paid for its train.
    const paidMarks = new Map<number, HTMLElement>();
    const sections = (["passenger", "freight"] as const).map((kind) => {
      const total = el("span", { className: "section-total" });
      const toggle = el("button", { className: "section-toggle", onclick: () => (folded.has(kind) ? folded.delete(kind) : folded.add(kind), arrange()) });
      const head = el("tr", { className: "section-row" }, [el("td", { colSpan: width }, [toggle, total])]);
      return { kind, body: el("tbody", {}, [head]), head, toggle, total };
    });
    const empty = el("p", { className: "hint" });
    const lines = () => world.trains.filter((t) => !t.railway);
    let rowsFor = "";
    let last = -1;

    /** Puts the rows in order, in their sections, filtered and folded: only when something asks for it, so rows hold still under a finger. */
    const arrange = () => {
      for (const [i, h] of heads.entries()) h.classList.toggle("sorted", columns[i]![0] === sort);
      for (const sec of sections) {
        const mine = lines().filter((t) => t.kind === sec.kind);
        const shown = mine
          .map((t) => ({ train: t, name: t.name, report: lineReport(world, t, which) }))
          .filter((x) => filter === null || x.report.health.label === filter)
          .sort((a, b) => compareLines(sort, a, b));
        const label = sec.kind === "passenger" ? "Passenger" : "Freight";
        sec.toggle.textContent = `${folded.has(sec.kind) ? "▸" : "▾"} ${label} · ${mine.length} line${mine.length === 1 ? "" : "s"}`;
        sec.body.hidden = mine.length === 0 || (filter !== null && shown.length === 0);
        sec.body.replaceChildren(sec.head, ...(folded.has(sec.kind) ? [] : shown.map((x) => rows.get(x.train.id)!.row)));
      }
      const count = lines().length;
      empty.textContent = count === 0 ? "No trains yet." : "Tap a line for its stops and advice; tap a heading to sort.";
    };

    this.live = () => {
      // Figures move every step; a twice-a-second refresh is plenty.
      const now = performance.now();
      if (now - last < 500) return;
      last = now;
      for (const f of tabStates) f();
      const trains = lines();
      const ids = trains.map((t) => t.id).join(",");
      if (ids !== rowsFor) {
        rowsFor = ids;
        rows.clear();
        for (const train of trains) {
          const swatch = el("span", { className: "swatch" });
          swatch.style.background = `#${train.color.toString(16).padStart(6, "0")}`;
          const cells = { route: el("div", { className: "route" }), carried: el("td"), load: el("td"), wait: el("td"), profit: el("td"), health: el("span") };
          const coin = el("span", { title: "Paid for its train", hidden: true }, [icon("coin")]);
          paidMarks.set(train.id, coin);
          const row = el("tr", { className: "line-row", onclick: () => this.controller.select({ kind: "train", id: train.id }) }, [
            el("td", {}, [el("div", { className: "line-name" }, [swatch, ` ${train.name}`, coin]), cells.route]),
            cells.carried,
            cells.load,
            cells.wait,
            ...(money ? [cells.profit] : []),
            el("td", {}, [cells.health]),
          ]);
          rows.set(train.id, { row, ...cells });
        }
        arrange();
      }
      const reports = trains.map((train) => ({ train, r: lineReport(world, train, which) }));
      for (const { train, r } of reports) {
        const c = rows.get(train.id)!;
        const coin = paidMarks.get(train.id);
        if (coin) coin.hidden = train.life?.paidAt == null;
        const names = this.routeNames(train);
        c.route.textContent = routeSummary(names);
        c.route.title = names.join(" ⇄ ");
        c.carried.textContent = `${r.carried.toLocaleString("en-US")}${r.unit === "t" ? " t" : ""}`;
        c.load.textContent = r.load === null ? "–" : `${Math.round(r.load * 100)}%`;
        c.wait.textContent = r.wait === null ? "–" : shortMinutes(r.wait);
        c.profit.textContent = r.profit === null ? "–" : formatMoney(r.profit);
        c.profit.className = r.profit !== null && r.profit < 0 ? "neg" : "";
        c.health.textContent = r.health.label;
        c.health.className = `tag ${r.health.tone}`;
        c.health.title = r.health.advice;
      }
      for (const sec of sections) {
        const mine = reports.filter((x) => x.train.kind === sec.kind);
        const carried = mine.reduce((sum, x) => sum + x.r.carried, 0).toLocaleString("en-US");
        const profit = mine.reduce((sum, x) => sum + (x.r.profit ?? 0), 0);
        sec.total.textContent = `${carried} ${sec.kind === "passenger" ? "riders" : "t"}${money ? ` · ${formatMoney(profit)}` : ""}`;
        sec.total.classList.toggle("neg", money && profit < 0);
      }
      const filtered = filter !== null;
      // A chip for each verdict, worst first, with how many lines have it; tapping one shows only those.
      const counts = new Map<string, { tone: Tone; n: number }>();
      for (const { r } of reports.sort((a, b) => compareLines("attention", { name: a.train.name, report: a.r }, { name: b.train.name, report: b.r }))) {
        const c = counts.get(r.health.label) ?? { tone: r.health.tone, n: 0 };
        c.n++;
        counts.set(r.health.label, c);
      }
      // A filtered list follows verdicts as they change; when none is left with the one picked, show them all.
      if (filter !== null && !counts.has(filter)) filter = null;
      if (filtered) arrange();
      const key = `${filter}|${[...counts].map(([l, c]) => `${l}:${c.n}`).join(",")}`;
      if (key !== chipsFor) {
        chipsFor = key;
        const chip = (label: string, text: string, tone: Tone | "all", value: string | null) =>
          el("button", { className: `chip ${tone}${filter === value ? " active" : ""}`, onclick: () => ((filter = filter === value ? null : value), (chipsFor = ""), (last = -1), arrange()) }, [text]);
        chips.replaceChildren(
          ...(reports.length === 0 ? [] : [chip("All", `All ${reports.length}`, "all", null)]),
          ...[...counts].map(([label, c]) => chip(label, `${label} ${c.n}`, c.tone, label)),
        );
      }
    };
    this.panel.append(
      el("h2", {}, ["Reports"]),
      this.reportTabs("lines"),
      el("div", { className: "lines-bar" }, [tabs, chips]),
      empty,
      el("table", { className: "lines" }, [el("thead", {}, [el("tr", {}, heads)]), ...sections.map((s) => s.body)]),
      el("p", { className: "hint" }, [
        "Carried: riders taken to their town, or tonnes delivered. Full: how full it left its stops (freight: its Load stops). Wait: how long its riders had waited for it.",
      ]),
    );
  }

  /**
   * Trains (N): every train of yours, to find one by, apart from buying one. A row opens the train's
   * panel and centres the map on it; Buy a train picks the tool that puts a new one on a station.
   */
  private buildTrainsPanel(): void {
    const world = this.world;
    const money = world.money !== null;
    const buy = (this.buyTrainButton = el("button", {
      title: "Pick the kind, model and cars under the tools, then tap a station to buy the train and put it there (N)",
      onclick: () => this.controller.setTool("train"),
    }, [icon("train"), "Buy a train"]));
    const cancel = el("button", { title: "Stop buying (Esc)", onclick: () => this.controller.setTool("select") }, ["Cancel"]);
    const buying = el("p", { className: "hint" }, [
      "Choose passenger or freight, the model and the cars under the tools, then tap one of your stations to buy the train and put it there.",
    ]);
    const empty = el("p", { className: "hint" });
    const heads = ["Train", "Doing", "Aboard", ...(money ? ["Yesterday"] : [])].map((h) => el("th", {}, [h]));
    // Passenger and freight trains in sections of one table, as in Reports → Lines, so the columns line up.
    const sections = (["passenger", "freight"] as const).map((kind) => {
      const title = el("span", { className: "section-toggle" });
      return { kind, title, head: el("tr", { className: "section-row" }, [el("td", { colSpan: heads.length }, [title])]), body: el("tbody") };
    });
    const table = el("table", { className: "lines" }, [el("thead", {}, [el("tr", {}, heads)]), ...sections.map((s) => s.body)]);
    const rows = new Map<number, { route: HTMLElement; state: HTMLElement; where: HTMLElement; load: HTMLElement; cargo: HTMLElement; profit: HTMLElement; trade: HTMLElement }>();
    // Null until the first refresh, so the list (or "No trains yet") is drawn even with no trains.
    let rowsFor: string | null = null;
    let last = -1;
    this.live = () => {
      const shopping = this.ui.tool === "train";
      buy.classList.toggle("primary", shopping);
      cancel.hidden = buying.hidden = !shopping;
      // Figures move every step; a twice-a-second refresh is plenty.
      const now = performance.now();
      if (now - last < 500) return;
      last = now;
      const trains = world.trains.filter((t) => !t.railway);
      // Rebuilt for a new model or colour too, as each row shows the engine's picture.
      const ids = trains.map((t) => `${t.id}:${t.model}:${t.color}`).join(",");
      if (ids !== rowsFor) {
        rowsFor = ids;
        rows.clear();
        for (const sec of sections) {
          const mine = trains.filter((t) => t.kind === sec.kind);
          sec.body.hidden = mine.length === 0;
          sec.title.textContent = `${sec.kind === "passenger" ? "Passenger" : "Freight"} · ${mine.length}`;
          sec.body.replaceChildren(
            sec.head,
            ...mine.map((train) => {
              const look = engineSvg(train.model, train.color, 30);
              const cells = {
                route: el("div", { className: "route" }),
                state: el("span"),
                where: el("div", { className: "route" }),
                load: el("span"),
                cargo: el("div", { className: "route" }),
                profit: el("td", { title: "Yesterday's takings less its running costs" }),
                trade: el("span", { className: "tag good", title: "A trade-in offer covers it: open it to trade it in", hidden: true }, ["Trade-in"]),
              };
              rows.set(train.id, cells);
              return el("tr", {
                className: "line-row",
                title: `${engineLabel(train.engine)} · ${MODELS[train.model].name} · Open it and find it on the map`,
                onclick: () => {
                  // Look at the middle of the train, then open its panel.
                  const at = pointBehindHead(world.width, train, (train.cars * CAR_LENGTH) / 2);
                  this.controller.centerOn(at.x, at.y);
                  this.controller.select({ kind: "train", id: train.id });
                },
              }, [
                el("td", {}, [el("div", { className: "line-name" }, [look, ` ${train.name}`]), cells.route]),
                // With its state, so the name cell stays one line on a phone.
                el("td", {}, [cells.state, cells.trade, cells.where]),
                el("td", {}, [cells.load, cells.cargo]),
                ...(money ? [cells.profit] : []),
              ]);
            }),
          );
        }
        table.hidden = trains.length === 0;
        empty.textContent =
          trains.length === 0 ? "No trains yet. Buy a train, then tap one of your stations to put it there." : "Tap a train to open it and find it on the map.";
      }
      for (const train of trains) {
        const c = rows.get(train.id)!;
        c.route.textContent = `${MODELS[train.model].name}, ${train.cars} car${train.cars > 1 ? "s" : ""} · ${routeSummary(this.routeNames(train))}`;
        const state = trainState(world, train);
        c.state.textContent = state.label;
        c.state.className = `tag ${state.tone}`;
        c.state.title = describeTrain(world, train);
        c.where.textContent = state.where;
        const load = trainLoad(world, train);
        c.load.textContent = load.text;
        c.cargo.textContent = load.detail;
        const day = train.stats.yesterday;
        const profit = day.earned - day.running;
        c.profit.textContent = day.departures === 0 && day.running === 0 ? "–" : formatMoney(profit);
        c.profit.className = profit < 0 ? "neg" : "";
        c.trade.hidden = !onTradeIn(world, train);
      }
    };
    this.panel.append(
      el("h2", {}, ["Trains"]),
      el("div", { className: "actions" }, [buy, cancel]),
      buying,
      empty,
      table,
      el("button", { className: "link", onclick: () => this.controller.select({ kind: "lines", id: 0 }) }, ["How each line is doing: Reports → Lines →"]),
    );
  }

  /** Why model `m` can't be bought now, as a short note after its name: "(Jan 1863)", "(no longer built)"; "" when it can. */
  private saleNote(m: TrainModel): string {
    if (this.world.modelOnSale(m.id)) return "";
    return this.world.reached(m.onSale) ? " (no longer built)" : ` (${this.world.dayName(dayOfDate(this.world.startYear, m.onSale), true)})`;
  }

  /** The Train tool's model list, rebuilt when the kind changes or a model comes on sale. */
  private syncModels(): void {
    const kind = this.ui.trainKind;
    const models = modelsOf(kind);
    // Each model on sale with its price for the cars picked, so they can be compared in the list.
    const label = (m: TrainModel) =>
      `${m.name}${this.saleNote(m) || (this.world.money === null ? "" : ` · ${formatMoney(this.world.trainPrice(this.ui.cars, m.id))}`)}`;
    const labels = models.map(label);
    const key = `${kind}:${labels.join(",")}`;
    if (key !== this.modelsFor) {
      this.modelsFor = key;
      this.modelSelect.replaceChildren(
        ...models.map((m, i) => el("option", { value: m.id, disabled: !this.world.modelOnSale(m.id) }, [labels[i]!])),
      );
    }
    if (!this.world.modelOnSale(this.ui.models[kind])) this.ui.models[kind] = this.world.defaultModel(kind);
    if (this.modelSelect.value !== this.ui.models[kind]) this.modelSelect.value = this.ui.models[kind];
    // Painted in the colour the next train will get.
    const color = TRAIN_COLORS[(this.world.nextTrainId - 1) % TRAIN_COLORS.length]!;
    const look = `${this.ui.models[kind]}:${color}`;
    if (look !== this.modelLookFor) {
      this.modelLookFor = look;
      this.modelLook.replaceChildren(engineSvg(this.ui.models[kind], color, 60));
    }
    const facts = this.modelFacts(this.ui.models[kind], this.ui.cars);
    const info = `${facts.numbers}|${facts.wheels}`;
    if (info !== this.modelInfoFor) {
      this.modelInfoFor = info;
      this.modelInfo.replaceChildren(el("span", { className: "numbers" }, [facts.numbers]), el("span", { className: "wheels" }, [facts.wheels]));
    }
  }

  /**
   * A model in numbers for `cars` cars, at this year's prices: "$59,000 · 80 seats, normal speed ·
   * $660 an hour to run", and its wheel arrangement in words.
   */
  private modelFacts(model: ModelId, cars: number): { numbers: string; wheels: string } {
    const m = MODELS[model];
    const money = this.world.money !== null;
    const numbers = [
      money ? formatMoney(this.world.trainPrice(cars, model)) : "",
      modelSummary(m, cars),
      money ? `${formatMoney(this.world.runningPrice(cars, model))} an hour to run` : "",
    ].filter(Boolean).join(" · ");
    return { numbers, wheels: wheelsText(m.wheels) };
  }

  /** Change a train to another model of its kind, while it stands at a platform, for the difference in price. */
  private modelChanger(train: Train): HTMLElement {
    if (train.railway) return el("span");
    const others = modelsOf(train.kind).filter((m) => m.id !== train.model);
    const pick = el(
      "select",
      { title: "Model to change to" },
      others.map((m) =>
        el("option", { value: m.id, disabled: !this.world.modelOnSale(m.id) }, [`${m.name}: ${modelSummary(m, train.cars)}${this.saleNote(m)}`]),
      ),
    );
    pick.value = others.find((m) => this.world.modelOnSale(m.id))?.id ?? "";
    // The engine it would get.
    const look = el("span", { className: "model-look" });
    // What the picked model would be, in the same numbers as the model list when buying.
    const facts = el("div", { className: "meta model-facts" });
    const showLook = () => {
      look.replaceChildren(...(isModelId(pick.value) ? [engineSvg(pick.value, train.color, 60)] : []));
      if (isModelId(pick.value)) {
        // The list already gives seats and speed: here what it would cost to run, and its wheels.
        const running = this.world.money === null ? "" : `Runs ${formatMoney(this.world.runningPrice(train.cars, pick.value))} an hour. `;
        facts.replaceChildren(`${running}${wheelsText(MODELS[pick.value].wheels)}`);
      } else facts.replaceChildren();
    };
    showLook();
    const trade = tradeInButton(this.world, train, this.controller);
    const go = el("button", {
      onclick: () => {
        const result = this.world.changeModel(train.id, pick.value as ModelId);
        if (!result.ok) {
          this.controller.refuse(result.reason);
          return;
        }
        this.controller.say(
          `${train.name} is now a ${MODELS[train.model].name}${this.world.money === null ? "" : result.value >= 0 ? `, for ${formatMoney(result.value)}` : `, with ${formatMoney(-result.value)} back`}`,
        );
        this.controller.sound.play("train");
      },
    }, ["Change model"]);
    const price = el("span", { className: "meta" });
    const refresh = () => {
      trade.refresh();
      if (!isModelId(pick.value)) {
        // Early on the other models may not be on sale yet.
        const next = others.find((m) => !this.world.reached(m.onSale));
        price.textContent = next ? `No other model on sale now: the ${next.name} comes in ${this.world.dayName(dayOfDate(this.world.startYear, next.onSale))}` : "No other model on sale now";
        go.disabled = true;
        return;
      }
      const cost = this.world.modelChangeCost(train.id, pick.value);
      price.textContent = !cost.ok ? cost.reason : this.world.money === null ? "" : cost.value >= 0 ? `costs ${formatMoney(cost.value)}` : `${formatMoney(-cost.value)} back`;
      go.disabled = !cost.ok;
    };
    pick.onchange = () => {
      showLook();
      refresh();
    };
    // Whether it may change depends on where it is, so keep the price line current.
    const timer = setInterval(() => (pick.isConnected ? refresh() : clearInterval(timer)), 500);
    refresh();
    return others.length === 0 ? el("span") : el("div", {}, [trade.element, el("div", { className: "model-change" }, [look, pick, go, price]), facts]);
  }

  /**
   * Add a car to a train or take one off, while it stands at a platform: "Cars − 2 +", with what each
   * costs or gives back beside it.
   */
  private carsChanger(train: Train): HTMLElement {
    if (train.railway) return el("span");
    const count = el("span", { className: "cars-count" });
    const change = (cars: number) => {
      const result = this.world.changeCars(train.id, cars);
      if (!result.ok) {
        this.controller.refuse(result.reason);
        return;
      }
      const money = this.world.money === null ? "" : result.value >= 0 ? `, for ${formatMoney(result.value)}` : `, with ${formatMoney(-result.value)} back`;
      this.controller.say(`${train.name} now has ${cars} car${cars > 1 ? "s" : ""}${money}`);
      this.controller.sound.play("train");
    };
    const less = el("button", { title: "Take a car off", onclick: () => change(train.cars - 1) }, ["−"]);
    const more = el("button", { title: "Add a car", onclick: () => change(train.cars + 1) }, ["+"]);
    const note = el("span", { className: "meta" });
    const refresh = () => {
      count.textContent = `${train.cars} car${train.cars > 1 ? "s" : ""}`;
      const add = train.cars < MAX_CARS ? this.world.carsChangeCost(train.id, train.cars + 1) : null;
      const off = train.cars > 1 ? this.world.carsChangeCost(train.id, train.cars - 1) : null;
      more.disabled = !add?.ok;
      less.disabled = !off?.ok;
      const free = this.world.money === null;
      const parts: string[] = [];
      if (add?.ok) parts.push(free ? "add one" : `add one for ${formatMoney(add.value)}`);
      if (off?.ok) parts.push(free ? "take one off" : `take one off for ${formatMoney(-off.value)} back`);
      const refused = [add, off].find((r) => r && !r.ok);
      if (parts.length > 0) {
        const text = parts.join(", ");
        note.textContent = text.charAt(0).toUpperCase() + text.slice(1);
      } else note.textContent = refused && !refused.ok ? refused.reason : "";
    };
    const timer = setInterval(() => (count.isConnected ? refresh() : clearInterval(timer)), 500);
    refresh();
    return el("div", {}, [
      el("div", { className: "model-change cars-change" }, [less, count, more, note]),
      el("p", { className: "hint" }, [`Up to ${MAX_CARS} cars, the length of a platform. Cars go on or come off only while the train stands at a platform.`]),
    ]);
  }

  /** A train's stops in order, with repeats squeezed out: "Ashford ⇄ Brookvale ⇄ Cedar Hill". */
  private routeText(train: Train): string {
    return this.routeNames(train).join(" ⇄ ") || "No stops";
  }

  /** A train's stop names in order, with repeats squeezed out. */
  private routeNames(train: Train): string[] {
    const names: string[] = [];
    for (const s of train.stops) {
      const name = this.world.stations.get(s.stationId)?.name ?? "?";
      if (names.at(-1) !== name && !(names.length > 1 && names.includes(name))) names.push(name);
    }
    return names;
  }

  /** A train's own figures for today and yesterday, its verdict, and what happened at each stop. */
  private linePerformance(train: Train): { element: HTMLElement; refresh: () => void } {
    const world = this.world;
    const passenger = train.kind === "passenger";
    const verdict = el("p", { className: "health-line" });
    const advice = el("p", { className: "hint" });
    const rows: Array<[string, (r: LineReport) => string]> = [
      ["Trips", (r) => String(r.day.trips)],
      [passenger ? "Riders carried" : "Delivered", (r) => (passenger ? r.day.riders.toLocaleString("en-US") : `${r.day.delivered.toLocaleString("en-US")} t`)],
      ...(passenger
        ? ([
            ["Full", (r) => (r.load === null ? "–" : `${Math.round(r.load * 100)}%`)],
            ["Waited", (r) => (r.wait === null ? "–" : formatMinutes(r.wait))],
            ["Left behind", (r) => r.day.leftBehind.toLocaleString("en-US")],
          ] as Array<[string, (r: LineReport) => string]>)
        : ([
            ["Loaded", (r) => `${r.day.loaded.toLocaleString("en-US")} t`],
            ["Full leaving Load stops", (r) => (r.load === null ? "–" : `${Math.round(r.load * 100)}%`)],
          ] as Array<[string, (r: LineReport) => string]>)),
      ...(world.money === null
        ? []
        : ([
            [passenger ? "Fares" : "Freight pay", (r) => formatMoney(r.day.earned)],
            ["Running", (r) => formatMoney(-r.day.running)],
            ["Profit", (r) => formatMoney(r.profit ?? 0)],
          ] as Array<[string, (r: LineReport) => string]>)),
    ];
    const cells = rows.map(([label]) => [el("td", {}, [label]), el("td"), el("td")] as const);
    const stops = el("ul", { className: "stop-tallies" });
    const refresh = () => {
      const today = lineReport(world, train, "today");
      const yesterday = lineReport(world, train, "yesterday");
      rows.forEach(([, of], i) => {
        cells[i]![1].textContent = of(today);
        cells[i]![2].textContent = of(yesterday);
      });
      verdict.textContent = today.health.label;
      verdict.className = `health-line ${today.health.tone}`;
      advice.textContent = today.health.advice;
      const tallies = Object.entries(today.day.stops);
      stops.replaceChildren(
        ...tallies.map(([id, t]) =>
          el("li", {}, [
            `${world.stations.get(Number(id))?.name ?? "?"}: `,
            passenger ? `${t.on} on, ${t.off} off` : `${t.on} t loaded, ${t.off} t unloaded`,
          ]),
        ),
      );
    };
    const element = el("div", { className: "performance" }, [
      el("h3", {}, ["How it's doing"]),
      verdict,
      advice,
      el("table", { className: "ledger" }, [
        el("thead", {}, [el("tr", {}, [el("th"), el("th", {}, ["Today"]), el("th", {}, ["Yesterday"])])]),
        el("tbody", {}, cells.map((c) => el("tr", {}, [...c]))),
      ]),
      el("div", { className: "meta" }, ["At each stop today:"]),
      stops,
    ]);
    return { element, refresh };
  }

  private buildTownPanel(id: number): void {
    const world = this.world;
    const town = world.towns.find((t) => t.id === id);
    if (!town) return;
    const stations = [...world.stations.values()].filter((s) => s.townId === id && s.kind === "passenger");
    const status = el("div", { className: "status" });
    const facts = el("p", { className: "meta" });
    const growth = el("p", { className: "hint" });
    const moving = el("p", { className: "hint" });
    const commuting = el("p", { className: "meta" });
    const built = townGrowth(world, town, (selection) => this.controller.select(selection));
    const materials = townMaterials(world, town);
    // "homes for 800", with what that means on hover.
    const people = document.createTextNode("");
    const homes = el("span", { className: "explained" });
    const rest = document.createTextNode("");
    facts.append(people, homes, rest);
    this.live = () => {
      built.refresh();
      materials.refresh();
      const service = serviceOf(town.rating);
      status.textContent = `${SERVICE_LABEL[service]}${town.rating === null ? "" : ` (${Math.round(town.rating * 100)}%)`}`;
      status.className = `status service-${service}`;
      const waiting = stations.reduce((sum, s) => sum + world.waitingAt(s), 0);
      const pop = world.population(town);
      const cap = world.capacity(town);
      const jobs = world.jobs(town);
      people.data = `${pop.toLocaleString("en-US")} people, `;
      homes.textContent = `homes for ${cap.toLocaleString("en-US")}`;
      homes.title = homesTitle(cap);
      rest.data = ` · ${jobs.toLocaleString("en-US")} jobs · ${waiting} waiting · today ${town.servedToday} took a train, ${town.lostToday} gave up`;
      const routes = world.routes();
      const commutes = world.commutes(routes);
      const goal = Math.round(world.occupancyGoal(town, routes, commutes) * cap);
      const lastNight = town.movedIn + town.movedOut > 0 ? ` Last night ${town.movedIn} moved in and ${town.movedOut} moved out.` : "";
      moving.textContent =
        (goal > pop
          ? "Moving in: people are arriving while the town is this well served and linked."
          : goal < pop
            ? "Moving out: better service, links to more towns, or work within reach would keep people here."
            : "Settled: as full as its service and links allow.") + lastNight;
      const out = commutes.reduce((sum, c) => sum + (c.from === town.id ? c.count : 0), 0);
      const into = commutes.reduce((sum, c) => sum + (c.to === town.id ? c.count : 0), 0);
      const spare = world.workers(town) - Math.min(world.workers(town), jobs);
      commuting.hidden = out + into === 0 && spare === 0;
      commuting.textContent =
        out + into > 0
          ? `Every day ${out.toLocaleString("en-US")} ride out to work and ${into.toLocaleString("en-US")} ride in to work here.`
          : "Not enough work here: link it to a town with jobs and people will commute.";
      const shrinking = town.poorSince !== null && world.time - town.poorSince >= SHRINK_AFTER;
      growth.textContent = shrinking
        ? "Shrinking: service has been poor too long, so the town is losing storeys."
        : service === "poor"
          ? "Stalled: poor service, so it builds nothing even with materials."
          : world.fullPace(service)
            ? `Growing at full pace with materials: one building job every ${BUILD_INTERVAL} minutes.`
            : `Growing at half pace with materials: better service would double it.`;
    };
    const owned = world.businesses.filter((b) => b.townId === id);
    this.panel.append(
      el("h2", {}, [town.name]),
      status,
      facts,
      growth,
      materials.element,
      built.element,
      moving,
      commuting,
      ...this.contractRows(world.requests.filter((r) => r.townId === id)),
      ...world.events.filter((e) => e.townId === id).map((e) => el("p", { className: "status" }, [`★ ${eventTitle(world, e)}, ${eventUntil(world, e)}.`])),
      ...[rivalTownLine(world, town, (s) => this.controller.select(s))].filter((n) => n !== null),
      ...(owned.length === 0
        ? []
        : [
            el("h3", {}, ["Your businesses here"]),
            el(
              "ul",
              {},
              owned.map((b) =>
                el("li", {}, [
                  el("button", { className: "link", onclick: () => this.controller.select({ kind: "business", id: b.id }) }, [BUSINESSES[b.kind].name]),
                ]),
              ),
            ),
          ]),
      el("p", { className: "hint" }, [
        stations.length === 0
          ? "No passenger station yet: build one inside the outline round the town and its people start taking trains."
          : `Riders head for the towns your trains link this one to, more to big, near ones, and commuters in the rush hours (07:00–09:00, 17:00–19:00). They give up after waiting ${PATIENCE / 60} hours: run more trains, or longer ones, to keep up.`,
      ]),
      el("button", { className: "link", onclick: () => this.controller.select({ kind: "population", id: 0 }) }, ["Every town's people, hour by hour →"]),
    );
  }

  /** The rival railroad: its lines, what it takes and what it plans (see src/ui/rival.ts). */
  private buildRivalPanel(): void {
    const { nodes, live } = rivalPanel(this.world, (town) => {
      this.controller.centerOn(town.x + 0.5, town.y + 0.5);
      this.controller.select({ kind: "town", id: town.id });
    });
    this.panel.append(...nodes);
    this.live = live;
  }

  /** For the depot, where its materials go; for an interchange, where its come from. */
  private interchangeNotes(station: Station): HTMLElement[] {
    const link = (s: Station) =>
      el("button", { className: "link", onclick: () => this.controller.select({ kind: "station", id: s.id }) }, [s.name]);
    if (this.world.depots().some((d) => d.id === station.id)) {
      const out = this.world.interchangesOf(station);
      return [
        el("p", { className: "hint" }, [
          out.length
            ? "Its materials go on to "
            : `Build a freight station within ${INTERCHANGE_REACH} tiles of it (outlined in blue while the Station tool is selected) and its materials go on there.`,
          ...out.flatMap((s, i) => [i === 0 ? "" : i === out.length - 1 ? " and " : ", ", link(s)]),
          out.length ? "." : "",
        ]),
      ];
    }
    const depot = this.world.depotNear(station.tiles);
    if (station.kind !== "freight" || !depot) return [];
    return [el("p", { className: "hint" }, ["Takes the materials the railway unloads at ", link(depot), "."])];
  }

  private buildBusinessPanel(id: number): void {
    const world = this.world;
    const business = world.businesses.find((b) => b.id === id);
    if (!business) return;
    const type = BUSINESSES[business.kind];
    const town = world.towns.find((t) => t.id === business.townId);
    const status = el("div", { className: "status" });
    const facts = el("p", { className: "meta" });
    const value = el("p", { className: "meta" });
    const sell = el("button", {
      onclick: () => {
        const price = world.money === null ? null : world.businessValue(business);
        const result = world.sellBusiness(business.id);
        if (!result.ok) {
          this.controller.refuse(result.reason);
          return;
        }
        this.controller.say(`Sold the ${type.name.toLowerCase()}${price === null ? "" : ` for ${formatMoney(price)}`}`);
        this.controller.sound.play("coin");
        this.controller.select(null);
      },
    }, ["Sell"]);
    this.live = () => {
      const station = world.businessStation(business.tiles);
      status.textContent = station ? `Earns from riders arriving at ${station.name}` : "No station of yours nearby: it only costs its upkeep";
      facts.textContent =
        world.money === null
          ? "Building is free here, so it earns nothing"
          : `Last hour ${formatMoney(business.lastHour)} · today ${formatMoney(business.earnedToday)} · yesterday ${formatMoney(business.earnedYesterday)}, after ${formatMoney(world.price(type.upkeep))} an hour upkeep`;
      value.textContent = world.money === null ? "" : `Worth ${formatMoney(world.businessValue(business))}; a new one costs ${formatMoney(world.price(type.price))} this year`;
    };
    this.panel.append(
      el("h2", {}, [`${type.name}${town ? ` in ${town.name}` : ""}`]),
      status,
      facts,
      value,
      el("p", { className: "hint" }, [
        `${type.blurb}. Busier stations pay more, and businesses of the same kind at one station share its riders. It is worth more as ${town?.name ?? "the town"} grows and is well served, less if it shrinks.`,
      ]),
      el("div", { className: "actions" }, [sell]),
    );
  }

  private buildPlotPanel(id: number): void {
    const world = this.world;
    const plot = world.plots.find((p) => p.id === id);
    if (!plot) return;
    const town = world.towns.find((t) => t.id === plot.townId);
    const name = town?.name ?? "the town";
    const facts = el("p", { className: "meta" });
    const sell = el("button", {
      onclick: () => {
        const result = world.sellPlot(plot.id);
        if (!result.ok) {
          this.controller.refuse(result.reason);
          return;
        }
        this.controller.say(world.money === null ? "Sold the plot" : `Sold the plot for ${formatMoney(result.value)}`);
        this.controller.sound.play("coin");
        this.controller.select(null);
      },
    }, ["Sell"]);
    this.live = () => {
      facts.textContent =
        world.money === null
          ? "Building is free here, so land is worth nothing"
          : `Bought for ${formatMoney(plot.paid)} · worth ${formatMoney(world.plotValue(plot))} now · ${formatMoney(world.price(UPKEEP_PER_PLOT))} a day to keep`;
    };
    this.panel.append(
      el("h2", {}, [`Your land in ${name}`]),
      facts,
      el("p", { className: "hint" }, [
        `Worth more as ${name} grows and is well served, less if it shrinks. When ${name} builds here it buys the plot from you at what it is worth then.`,
      ]),
      el("div", { className: "actions" }, [sell]),
    );
  }

  /** A panel's contracts and offers, with Accept and Not now, kept up to date with the panel. */
  private contractRows(requests: TownRequest[]): HTMLElement[] {
    if (requests.length === 0) return [];
    const rows = requests.map((r) => contractRow(this.world, this.controller, r, { link: false, brief: false }));
    const before = this.live;
    this.live = () => {
      before?.();
      for (const row of rows) row.live();
    };
    return [el("ol", { className: "offers" }, rows.map((row) => row.node))];
  }

  private buildFactoryPanel(id: number): void {
    const factory = this.world.factories.find((f) => f.id === id);
    if (!factory) return;
    const yards = [...this.world.stations.values()].filter((s) => s.factoryId === id);
    const status = el("div", { className: "status" });
    const size = el("p", { className: "meta" });
    const outlook = el("p", { className: "hint" });
    const works = factory.kind === "steelWorks";
    // The recipe: what goes in (a works' coal and ore), what comes out, and who wants it.
    const cell = (glyph: IconName, title: string, extra: Array<Node | string> = []) => {
      const name = el("span", { className: "name" }, [title]);
      const amount = el("span", { className: "amount" }, extra);
      return { node: el("div", { className: "ingredient" }, [icon(glyph), name, amount]), name, amount };
    };
    const made = factoryCargo(factory, this.world);
    const inputs = worksInputs(this.world, factory).map((input) => cell(input.cargo, CARGO_INFO[input.cargo].name));
    const output = cell(made, CARGO_INFO[made].name);
    const link = (f: Factory) => el("button", { className: "link", onclick: () => this.controller.select({ kind: "factory", id: f.id }) }, [f.name]);
    const wanting = this.world.factories.filter((f) => f.kind === "steelWorks" && !f.closed);
    const wantedBy =
      made === "coal" || made === "ore"
        ? wanting.length > 0
          ? [cell(factoryCargo(wanting[0]!, this.world), "Steel works", wanting.flatMap((f, i) => [...(i > 0 ? [", "] : []), link(f)])).node]
          : []
        : works
          ? []
          : [cell("people", "Towns", ["build with it"]).node];
    const recipe = el("div", { className: "recipe" }, [
      ...inputs.flatMap((input, i) => [...(i > 0 ? [el("span", { className: "op" }, ["+"])] : []), input.node]),
      ...(inputs.length > 0 ? [el("span", { className: "op" }, ["→"])] : []),
      output.node,
      ...(wantedBy.length > 0 ? [el("span", { className: "op" }, ["→"]), ...wantedBy] : []),
    ]);
    const today = el("p", { className: "meta" });
    this.live = () => {
      const event = this.world.events.find((e) => e.factoryId === id);
      const cargo = factoryCargo(factory, this.world);
      const product = CARGO_INFO[cargo].name.toLowerCase();
      const rate = factoryOutput(this.world, factory);
      recipe.hidden = today.hidden = factory.closed;
      for (const [i, input] of worksInputs(this.world, factory).entries()) {
        const shown = inputs[i]!;
        shown.node.classList.toggle("short", input.short);
        shown.name.textContent = `${input.perTonne} t ${CARGO_INFO[input.cargo].name.toLowerCase()}`;
        shown.amount.textContent = `${input.held} t in the yard`;
      }
      if (works) output.name.textContent = `1 t ${product}`;
      output.amount.textContent = works ? `up to ${rate} t an hour` : `${rate} t an hour`;
      today.textContent = `${works ? `${worksEra(this.world).process} · ` : ""}Made today: ${factory.madeToday} t`;
      const issue = factoryIssue(this.world, factory);
      status.textContent = factory.closed
        ? "Closed for good: it has run out. Its yards keep what they hold"
        : event?.kind === "strike"
          ? `Stopped work until the end of ${this.world.dayName(Math.round(event.until / MINUTES_PER_DAY))}: no output`
          : yards.length === 0
            ? "Idle: no station collects from it"
            : yards.every((s) => s.stock[cargo] >= STOCKPILE_CAPACITY)
              ? "Yard full: output is lost until a freight train loads"
              : issue && issue.kind.startsWith("needs")
                ? issue.text
                : `${works ? "Making" : "Producing"} ${product}${event?.kind === "boom" ? `: double shifts until the end of ${this.world.dayName(Math.round(event.until / MINUTES_PER_DAY))}` : ""}`;
      const customers = this.world.factoryCustomers(factory);
      const target = factoryLevelFor(customers.length);
      size.hidden = outlook.hidden = factory.closed;
      size.textContent = `Level ${factory.level} of ${FACTORY_MAX_LEVEL} · ${customers.length === 0 ? "no customer supplied yet" : `supplies ${customers.join(", ")}`}`;
      outlook.textContent =
        factory.level > target
          ? `Cuts back to level ${factory.level - 1} at midnight: it is bigger than the ${customers.length === 1 ? "customer" : "customers"} its trains supply.`
          : factory.lossDays > 0
            ? `Output is piling up unused (${factory.lossDays} ${factory.lossDays === 1 ? "day" : "days"} in a row): run more or longer freight trains from it${factory.level > 1 ? `, or it cuts back after ${FACTORY_SHRINK_DAYS}` : ""}.`
            : factory.level < target
              ? `Grows to level ${factory.level + 1} at midnight if no more than ${FACTORY_LOSS_SHARE * 100}% of the day's output is lost: keep its yards emptied.`
              : factory.level === FACTORY_MAX_LEVEL
                ? "At its biggest."
                : works
                  ? `Each customer for its ${product} lets it grow a level, up to ${FACTORY_MAX_LEVEL}: a train that loads here and unloads at an interchange, for the eastern market, or at a town's freight station.`
                  : cargo === "coal" || cargo === "ore"
                    ? `Each steel works your freight trains take its ${product} to lets it grow a level, up to ${FACTORY_MAX_LEVEL}: a train that loads here and unloads at the works' freight station.`
                    : `Each town your freight trains take its ${product} to lets it grow a level, up to ${FACTORY_MAX_LEVEL}: a train that loads here and unloads at the town's freight station.`;
    };
    this.panel.append(
      el("h2", {}, [factory.name]),
      status,
      recipe,
      ...this.contractRows(this.world.requests.filter((r) => r.kind === "haul" && r.factoryId === id)),
      today,
      size,
      outlook,
      el("h3", {}, ["Delivers to"]),
      yards.length
        ? el(
            "ul",
            {},
            yards.map((s) =>
              el("li", {}, [
                el("button", { className: "link", onclick: () => this.controller.select({ kind: "station", id: s.id }) }, [s.name]),
              ]),
            ),
          )
        : el("p", { className: "hint" }, [
            "No freight station yet. Build one with any platform tile inside the orange outline (shown while the Station tool is selected); until then its output is lost.",
          ]),
      ...(factory.kind === "steelWorks" ? buyersSection(this.world, factory, (s) => this.controller.select(s)) : []),
    );
  }
}

/** "Biggest cost: track upkeep, $30,000 a day. " for a money warning, or nothing when there are no bills. */
function biggestBill(warning: FundsWarning): string {
  const top = warning.bills.bills[0];
  return top ? `Biggest cost: ${top.label}, ${formatMoney(top.amount)} a day. ` : "";
}

/** "Station (P): $50,000, then $2,000 a day to keep": a tool button's tooltip, at this year's prices. */
function toolTitle(world: World, tool: Tool, label: string, key: string): string {
  const name = `${label} (${key})`;
  if (world.money === null) return name;
  const day = (list: number) => formatMoney(world.upkeepPrice(list));
  switch (tool) {
    case "track": {
      const rail = world.defaultRail();
      return `${name}: ${formatMoney(world.connectionPrice("track", rail))} a tile, bridges ${formatMoney(world.connectionPrice("bridge", rail))} a span, tunnels ${formatMoney(world.price(COSTS.tunnel))} a tile; then ${day(UPKEEP_PER_TRACK_TILE)} a tile a day to keep`;
    }
    case "station":
      return `${name}: passenger ${formatMoney(world.price(COSTS.station))}, freight ${formatMoney(world.price(COSTS.freightStation))}; then ${day(UPKEEP_PER_STATION)} a day to keep`;
    case "signal":
      return `${name}: ${formatMoney(world.price(COSTS.signal))}`;
    case "business": {
      const cheapest = Math.min(...BUSINESS_KINDS.map((k) => BUSINESSES[k].price));
      return `${name}: from ${formatMoney(world.price(cheapest))}, with upkeep every hour`;
    }
    case "land":
      return `${name}: ${formatMoney(world.price(LAND_PRICE))} a tile, then ${day(UPKEEP_PER_PLOT)} a day to keep`;
    default:
      return name;
  }
}

/** "Prices: 59% of list in 1875, 55% in 1876…": the price level, for Finances. */
function priceLevelText(world: World): string {
  const year = world.calendarYear();
  const now = Math.round(priceLevel(year) * 100);
  const next = Math.round(priceLevel(year + 1) * 100);
  return `Prices: ${now}% of list in ${year}, ${next}% in ${year + 1}. Building, trains, running costs and upkeep follow the historical market each January; fares, freight pay and contract bonuses stay the same.`;
}

/** "You placed 3rd of 41 completed today (97 played).", or how many played for a run that was lost. */
function placeText(reply: ScoreReply): string {
  return reply.rank === null ? `${reply.played} played today.` : `You placed ${ordinal(reply.rank)} of ${reply.completed} completed today (${reply.played} played).`;
}

/** "Until midnight" from "until midnight". */
function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whether the player folded the checklist away; if they never chose, `fallback`. */
function readHintsOn(): boolean {
  try {
    return localStorage.getItem(HINTS_KEY) !== "0";
  } catch {
    return true;
  }
}

/** The Lesson tips switch, on unless the player turned it off. */
function readTipsOn(): boolean {
  try {
    return localStorage.getItem(LESSON_TIPS_KEY) !== "0";
  } catch {
    return true;
  }
}

function readHintsOff(): Set<Tool> {
  try {
    const kept = JSON.parse(localStorage.getItem(HINTS_OFF_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(kept) ? (kept.filter((t): t is Tool => typeof t === "string") as Tool[]) : []);
  } catch {
    return new Set();
  }
}

function readFolded(fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(GUIDE_FOLDED_KEY);
    return stored === null ? fallback : stored === "1";
  } catch {
    return fallback;
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function setFlag(key: string): void {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // Only a convenience: the tour shows again next time.
  }
}

/** "40 seats a car, normal speed" and so on. */

/** Colours for chart lines that have none of their own (towns). */
const PALETTE = ["#6ea2ff", "#ffc75f", "#7fe0a0", "#ff8a80", "#c79bff", "#5fd4e0", "#ff9f5f", "#e0e0e0"];
