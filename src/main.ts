import { Application, RendererType } from "pixi.js";
import { Renderer } from "./render/renderer";
import { DEFAULT_SCENARIO, MAP_SIZES, SHOWCASE_FUNDS, type ScenarioConfig, createScenario, createShowcase } from "./sim/scenario";
import { CAMPAIGN, createCampaignLevel, createMission } from "./sim/campaign";
import { MISSION_IDS, type MissionId } from "./sim/mission";
import { FACTORY_SIZE } from "./sim/industry";
import { RUN_YEARS } from "./sim/cards";
import { createRun } from "./sim/run";
import type { World } from "./sim/world";
import type { Train } from "./sim/train";
import { deserializeWorld, serializeWorld } from "./sim/save";
import { INTRO_SEEDS, createIntroWorld } from "./sim/intro";
import { Controller, type UiState } from "./ui/controller";
import { formatMoney } from "./ui/format";
import { Hud } from "./ui/hud";
import { ARTIST, Sound } from "./ui/sound";
import { downloadBlob, downloadSave, importSaveFile, loadFromBrowser, saveToBrowser } from "./ui/persistence";
import { playerStations } from "./ui/objectives";
import { parseSize, parseStartYear } from "./ui/scenario";
import { rememberStart, restartQuery } from "./ui/restart";
import { mapSalt } from "./sim/requests";
import { DEFAULT_START_YEAR, DEVELOPED_START_YEAR, MINUTES_PER_DAY } from "./sim/time";
import { telemetry } from "./telemetry/client";
import { dailySeed, utcDay } from "./leaderboard/shared";
import { dailyEntry, mapNumber, startQuery } from "./ui/progress";
import { INTRO_SCENERY_TIME, Intro } from "./ui/intro";
import "./style.css";

/** Fixed simulation step in game minutes; keeps a train from skipping a tile in one step. */
const STEP_MINUTES = 0.25;
/** Game minutes per real second at 1× speed: a game day lasts 12 real minutes. */
const MINUTES_PER_SECOND = 2;
/** Cap on catch-up work after a stalled frame (tab in background, debugger pause). */
const MAX_STEPS_PER_FRAME = 400;
/**
 * The clock keeps real time down to this frame time, in seconds: a long stall (a tab in the background)
 * counts as this much and no more. Pixi's own frame time stops at 0.1 s (10 fps), which slowed the
 * clock whenever a busy view (a whole big map) drew slower than that.
 */
const MAX_FRAME_SECONDS = 1;
const AUTOSAVE_MS = 30_000;
/** How long the intro's map may take in its worker before it is built here instead. */
const INTRO_WORKER_MS = 20_000;
/**
 * Game speed behind the intro. Its camera rides along with the trains, so the land goes by at their
 * speed: at 2× about 130 screen pixels a second, an easy pan, where 4× is a rush.
 */
const INTRO_SPEED = 2;

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

/**
 * `?seed=N` starts a fresh game on that map; `?showcase` (optionally with a seed) starts one with the
 * towns already joined by rail and fed materials, to watch them grow; `?showcase=developed` starts
 * one whose towns have already grown. Showcases run on money like any game: `&money=N` sets how much
 * they start with, `&money=free` makes building free with no money at all. Otherwise the browser save is
 * resumed. The parameters are then dropped from the address so a refresh resumes the game rather
 * than starting it over.
 */
/**
 * Builds a map with `make`, on an island map if `islands` asks for one, falling back to any map when
 * none is near the seed; with a line to add to the start notice either way.
 */
function islandAware<T extends { world: World }>(
  make: (config: ScenarioConfig) => T,
  islands: boolean,
  base: ScenarioConfig = DEFAULT_SCENARIO,
): T & { islandNotice: string } {
  if (!islands) return { ...make(base), islandNotice: "" };
  try {
    return { ...make({ ...base, islandTown: true }), islandNotice: " One town is across the water: bridges reach it." };
  } catch {
    return { ...make(base), islandNotice: " There is no island map near this seed, so this one has none." };
  }
}

/** How this page's game came about, for the play statistics: "menu" is the start menu (the intro) with no saved game. */
type StartKind = "new" | "resumed" | "campaign" | "mission" | "run" | "daily" | "showcase" | "showcase-developed" | "menu";

/** The start menu, shown when the page opens without a link to a particular game. */
interface StartMenu {
  /** Whether the world behind it is the saved game, to continue. */
  saved: boolean;
  /** Why a saved game couldn't be read, if it couldn't. */
  problem: string | null;
}

interface Started {
  world: World;
  fresh: boolean;
  notice: string | null;
  kind: StartKind;
  seed: number | null;
  menu: StartMenu | null;
  /** The world is the intro's scenery (see src/sim/intro.ts). */
  intro: boolean;
}

/**
 * The game a link or the saved game starts, or, with neither (or a save that can't be read), the
 * reason the save couldn't be read: the intro's scenery is then built, off the main thread (see introWorld).
 */
function startingWorld(): Started | { problem: string | null } {
  const params = new URLSearchParams(location.search);
  const seedParam = params.get("seed");
  const seed = seedParam !== null && Number.isFinite(Number(seedParam)) ? Number(seedParam) : randomSeed();
  // &islands asks for a map with a town on an island, which only a bridge reaches.
  const islands = params.has("islands");
  // ?campaign=N: the campaign's Nth map.
  const campaignParam = Number(params.get("campaign"));
  if (Number.isInteger(campaignParam) && campaignParam >= 1 && campaignParam <= CAMPAIGN.length) {
    history.replaceState(null, "", location.pathname);
    const level = CAMPAIGN[campaignParam - 1]!;
    return { world: createCampaignLevel(campaignParam - 1), fresh: true, notice: `${mapNumber(campaignParam - 1)}: ${level.name}. ${level.blurb}`, kind: "campaign", seed: null, menu: null, intro: false };
  }
  // ?mission=steel: a mission, one map that teaches one thing.
  const missionParam = params.get("mission");
  if (missionParam !== null && (MISSION_IDS as readonly string[]).includes(missionParam)) {
    history.replaceState(null, "", location.pathname);
    const id = missionParam as MissionId;
    return { world: createMission(id), fresh: true, notice: null, kind: "mission", seed: null, menu: null, intro: false };
  }
  // ?daily: today's daily run, the same map and cards for everyone (UTC days).
  if (params.has("daily")) {
    history.replaceState(null, "", location.pathname);
    const day = utcDay(new Date());
    return {
      world: createRun(dailySeed(day), { daily: day }),
      fresh: false,
      notice: `Today's run, ${day}: the same map and cards for everyone. Pick your first card.${dailyEntry(day) ? " Your first run today is already in; this one is practice." : ""}`,
      kind: "daily",
      seed: dailySeed(day),
      menu: null,
      intro: false,
    };
  }
  // ?run&seed=N: a five-year run on that map, with a card to pick at the start and after each year; &heat=N for a harder one.
  if (params.has("run")) {
    history.replaceState(null, "", location.pathname);
    return { world: createRun(seed, { heat: Number(params.get("heat") ?? 0) }), fresh: false, notice: `A ${RUN_YEARS}-year run: pick your first card.`, kind: "run", seed, menu: null, intro: false };
  }
  if (params.has("showcase")) {
    history.replaceState(null, "", location.pathname);
    const developed = params.get("showcase") === "developed";
    // &money=N starts it with N dollars; &money=free makes building free and turns money off.
    const moneyParam = params.get("money");
    const funds =
      moneyParam === "free" ? null : moneyParam !== null && Number.isFinite(Number(moneyParam)) ? Math.round(Number(moneyParam)) : SHOWCASE_FUNDS;
    const size = parseSize(params.get("size"));
    const startYear = parseStartYear(params.get("year"), developed ? DEVELOPED_START_YEAR : DEFAULT_START_YEAR);
    const { world, unserved, islandNotice } = islandAware((config) => createShowcase(seed, config, developed, funds), islands, { ...MAP_SIZES[size], startYear });
    const missed = unserved.length > 0 ? ` (no room for a freight line to ${unserved.join(", ")})` : "";
    const lines = Math.ceil(world.trains.filter((t) => t.kind === "passenger").length / 2);
    const split = lines > 1 ? ` On a map this size the ${world.towns.length} towns are on ${lines} separate passenger lines.` : "";
    const money = funds === null ? "Building is free" : `You have ${formatMoney(funds)} to run it with`;
    return {
      world,
      fresh: false,
      kind: developed ? "showcase-developed" : "showcase",
      seed,
      menu: null,
      intro: false,
      notice: developed
        ? `Showcase: the towns have grown up round their stations, joined by rail for passengers and freight from the factories${missed}. ${money}; press 8× to watch them keep growing.${split}${islandNotice}`
        : `Showcase: the towns are joined by rail and freight trains bring them materials from the factories${missed}. ${money}; press 8× to watch the towns grow.${split}${islandNotice}`,
    };
  }
  if (seedParam !== null) {
    history.replaceState(null, "", location.pathname);
    // &size=small|large|huge: a smaller or bigger map, with fewer or more towns.
    const size = parseSize(params.get("size"));
    const startYear = parseStartYear(params.get("year"), DEFAULT_START_YEAR);
    // &rival=off: no rival railroad once the goal is over.
    const rival = params.get("rival") !== "off";
    const { world, islandNotice } = islandAware((config) => ({ world: createScenario(seed, config) }), islands, { ...MAP_SIZES[size], startYear, rival });
    const sized = size === "normal" ? "" : ` A ${size} map: ${world.towns.length} towns.`;
    return { world, fresh: true, notice: (sized + islandNotice).trim() || null, kind: "new", seed, menu: null, intro: false };
  }
  // No link to a particular game: the intro (or the start menu without it), over the saved game if there
  // is one, else over a map to look at that is never saved.
  const saved = loadFromBrowser();
  if (saved?.ok) return { world: saved.value, fresh: false, notice: null, kind: "resumed", seed: null, menu: { saved: true, problem: null }, intro: false };
  return { problem: saved ? `Your saved game couldn't be opened (${saved.reason}), so start a new one.` : null };
}

/**
 * The intro's scenery for `seed`, built in a worker so the poster keeps moving meanwhile; here on the
 * main thread if the worker can't be made, fails or takes too long; and if even that fails, a plain map.
 */
async function introWorld(seed: number): Promise<World> {
  performance.mark("intro-world");
  const built = await new Promise<World | null>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./sim/intro.worker.ts", import.meta.url), { type: "module" });
    } catch {
      resolve(null);
      return;
    }
    const done = (world: World | null) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(world);
    };
    const timer = setTimeout(() => done(null), INTRO_WORKER_MS);
    worker.onmessage = ({ data }: MessageEvent<unknown>) => {
      const result = deserializeWorld(data);
      done(result.ok ? result.value : null);
    };
    worker.onerror = () => done(null);
    worker.postMessage(seed);
  });
  if (built) {
    performance.measure("intro world (worker)", "intro-world");
    return built;
  }
  // Let the poster paint before the main thread is busy for a few seconds.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  performance.mark("intro-world-here");
  try {
    return createIntroWorld(seed);
  } catch {
    return createScenario(randomSeed());
  } finally {
    performance.measure("intro world (main thread)", "intro-world-here");
  }
}

// &cheat=money on a link to a new game: the Unlimited money cheat. Read before startingWorld() tidies the address.
const startParams = new URLSearchParams(location.search);
const cheat = startParams.get("cheat") === "money";
const linked = startingWorld();
/** Set while leaving the page on purpose, so the outgoing game does not overwrite what replaces it. */
let leaving = false;
/** Starts the game `query` links to, asking first when `replacing` a game: the intro's Play and the New game dialog's Start. */
const start = (query: string, replacing = true) => {
  if (replacing && !confirm("Start this scenario? The current game will be replaced.")) return;
  leaving = true;
  intro?.leaving();
  location.search = query;
};
// Made before the intro's map is awaited, so the first tap or key press (the intro's Begin) starts the music.
const sound = new Sound();
// The intro, on the page's static markup, from before the map is ready: on opening the page with no link
// to a game. Without its markup (it is in index.html), the start menu stands in, as before it.
const menuStart = "problem" in linked || linked.menu !== null;
const intro = menuStart && document.getElementById("intro") ? new Intro({ saved: !("problem" in linked), sound, play: () => start(startQuery(), false) }) : null;
if (!intro) document.documentElement.classList.remove("intro", "intro-saved", "intro-quiet");
// Say what is playing as each track starts; while the intro is up, its credit says it instead.
sound.onTrack = (track) => (intro?.active ? intro.credit(track) : controller.say(`♪ ${track.title} · ${ARTIST}`));
// Freight as the page opens, where the browser allows sound before a tap; else from the first tap.
// The home screen plays Freight from the top; a game that has just begun, a random track from the top.
sound.tryStart(intro ? "opening" : "resume");
let started: Started;
if ("problem" in linked) {
  const scenery = intro ? INTRO_SEEDS[Math.floor(Math.random() * INTRO_SEEDS.length)]! : randomSeed();
  started = {
    world: intro ? await introWorld(scenery) : createScenario(scenery),
    fresh: false,
    notice: null,
    kind: "menu",
    seed: scenery,
    menu: { saved: false, problem: linked.problem },
    intro: intro !== null,
  };
} else started = linked;
const { world, fresh, kind, seed, menu } = started;
// A new game's link, so Restart this map can follow it again once startingWorld() has tidied the address.
if (kind === "new") rememberStart(`?${startParams}`, world);
// Not for a resumed game, nor a run or a mission, whose money is the challenge, nor a showcase on Free, which has no money to cheat with.
if (cheat && kind !== "resumed" && kind !== "menu" && kind !== "run" && kind !== "daily" && kind !== "mission" && world.money !== null) world.unlimitedMoney = true;
const notice = world.unlimitedMoney && cheat ? `${started.notice ?? ""} Unlimited money is on.`.trim() : started.notice;

/** The state of play, for the play statistics and problem reports. */
const playState = () => ({
  day: Math.floor(world.time / MINUTES_PER_DAY) + 1,
  money: world.money,
  goal: world.goal?.status ?? null,
  connected: world.goal?.connected.length ?? null,
  trains: world.trains.filter((t) => !t.railway).length,
  stations: playerStations(world).length,
  speed: ui.speed,
  paused: ui.paused,
  intro: intro?.active ? intro.stage : null,
});
telemetry.start(playState);
telemetry.track("session_start", {
  kind,
  seed,
  map: mapSalt(world),
  width: world.width,
  towns: world.towns.length,
  campaign: world.campaign ? world.campaign.level + 1 : null,
  mission: world.mission,
  run: world.run !== null,
  rival: world.rival !== null,
  cheat: world.unlimitedMoney,
  goal: world.goal?.status ?? null,
  day: Math.floor(world.time / MINUTES_PER_DAY) + 1,
  startYear: world.startYear,
  touch: matchMedia("(pointer: coarse)").matches,
  screen: `${innerWidth}x${innerHeight}`,
  // Where the visit came from: a ?ref= link, the trailer page, another site.
  ref: telemetry.source.ref,
  via: telemetry.source.via,
  referrer: telemetry.source.referrer,
  intro: intro !== null,
});

const app = new Application();
// Under the intro a phone's screen is drawn at no more than 1.5 times its CSS pixels, to keep the moving
// picture smooth: a game reloads before it is played (only Continue keeps it, until the next visit).
const resolution = intro && matchMedia("(pointer: coarse)").matches ? Math.min(devicePixelRatio, 1.5) : devicePixelRatio;
await app.init({ resizeTo: window, background: "#1a2229", antialias: true, autoDensity: true, resolution });
document.getElementById("game")!.append(app.canvas);

// Safari zooms the whole page on a pinch unless told not to; the game does its own zooming.
for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, (e) => e.preventDefault());

const ui: UiState = {
  // A finger dragging the map with Track picked would lay track, so touch starts on Select.
  tool: matchMedia("(pointer: coarse)").matches ? "select" : "track",
  // A map about freight (a mission, the campaign's Coal and ore) starts on freight stations and trains.
  stationKind: world.goal?.steel ? "freight" : "passenger",
  stationTurn: 0,
  cars: 1,
  trainKind: world.goal?.steel ? "freight" : "passenger",
  models: { passenger: world.defaultModel("passenger"), freight: world.defaultModel("freight") },
  rail: "steel",
  trackMode: "track",
  pendingLoop: null,
  businessKind: "shop",
  // The scenery runs lively; set here, so no speed_change is sent for it.
  speed: started.intro ? INTRO_SPEED : 1,
  // A saved game waits behind the intro until it is continued.
  paused: intro !== null && menu?.saved === true,
  selection: null,
  message: null,
  hint: null,
  hintChips: [],
  hintReason: false,
};
const renderer = new Renderer(world);
const NIGHT_KEY = "simtrain.nightShading";
const SEASONS_KEY = "simtrain.seasons";
try {
  renderer.nightShading = localStorage.getItem(NIGHT_KEY) !== "0";
  renderer.seasons = localStorage.getItem(SEASONS_KEY) !== "0";
} catch {
  // Storage blocked: night shading and seasons stay on.
}
// The scenery has a look of its own, whatever the settings say; a saved game under the intro keeps its own
// light and season, with the names and badges off the map until it is continued, so the title covers none.
if (started.intro) renderer.scenery = { time: INTRO_SCENERY_TIME };
else if (intro) renderer.scenery = { time: null };
app.stage.addChild(renderer.camera);
renderer.stageLights(app.renderer.type === RendererType.WEBGL);
const controller = new Controller(world, renderer, ui, app.canvas, sound);
// Start looking at what the goal is about: the works and mines on a goal of making steel, or the towns.
const focus = world.goal?.steel
  ? world.factories.filter((f) => ["steelWorks", "colliery", "coalMine", "ironMine"].includes(f.kind)).map((f) => ({ x: f.x + FACTORY_SIZE / 2, y: f.y + FACTORY_SIZE / 2 }))
  : world.towns.length > 0
    ? world.towns
    : [{ x: world.width / 2, y: world.height / 2 }];
const focusPoint = { x: focus.reduce((sum, t) => sum + t.x, 0) / focus.length, y: focus.reduce((sum, t) => sum + t.y, 0) / focus.length };
controller.centerOn(focusPoint.x, focusPoint.y);

function autosave(): void {
  // The map behind the start menu when there's no saved game is only scenery: never saved over nothing.
  if (leaving || (menu !== null && !menu.saved)) return;
  // A replay has the buildings as they stood days ago until it ends. `hud` is made below; this only runs once it is.
  if (hud.replaying) return;
  const result = saveToBrowser(world);
  if (!result.ok) controller.say(result.reason);
}

const hud = new Hud(world, ui, controller, {
  save: () => {
    const result = saveToBrowser(world);
    if (result.ok) controller.say("Game saved");
    else controller.say(result.reason, "error");
  },
  exportFile: () => downloadSave(world),
  exportPicture: (caption) => {
    const picture = renderer.picture(app.renderer);
    // The picture, with a strip under it for its caption.
    const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height + 40 });
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1a2229";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(picture, 0, 0);
    ctx.font = "600 16px Inter, system-ui, sans-serif";
    ctx.fillStyle = "#e9eef2";
    ctx.fillText(`Carnegie · ${caption}`, 16, canvas.height - 14);
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `carnegie-day${Math.floor(world.time / MINUTES_PER_DAY) + 1}.png`);
      else controller.say("Couldn't make the picture", "error");
    }, "image/png");
  },
  importFile: (file) => {
    void importSaveFile(file).then((result) => {
      if (!result.ok) {
        controller.say(result.reason);
        return;
      }
      leaving = true;
      intro?.leaving();
      location.reload();
    });
  },
  reportProblem: (note, withGame) => {
    // The dialog pauses the game, so `paused` would always say so.
    const { paused: _, ...state } = playState();
    return telemetry.report(
      note,
      {
        ...state,
        clock: world.formatDateTime(world.time),
        started: kind,
        seed,
        campaign: world.campaign ? world.campaign.level + 1 : null,
        mission: world.mission,
        selected: ui.selection ? `${ui.selection.kind} ${ui.selection.id}` : null,
        tool: ui.tool,
        screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}`,
        touch: matchMedia("(pointer: coarse)").matches,
        browser: navigator.userAgent,
      },
      withGame ? JSON.stringify(serializeWorld(world)) : null,
    );
  },
  newGame: () => {
    if (!confirm("Start a new game on a new map? The current game will be replaced.")) return;
    leaving = true;
    location.search = `?seed=${randomSeed()}`;
  },
  toggleNight: () => {
    renderer.nightShading = !renderer.nightShading;
    try {
      localStorage.setItem(NIGHT_KEY, renderer.nightShading ? "1" : "0");
    } catch {
      // Only a convenience: it is back on next time.
    }
    return renderer.nightShading;
  },
  nightShading: () => renderer.nightShading,
  toggleSeasons: () => {
    renderer.seasons = !renderer.seasons;
    try {
      localStorage.setItem(SEASONS_KEY, renderer.seasons ? "1" : "0");
    } catch {
      // Only a convenience: they are back on next time.
    }
    return renderer.seasons;
  },
  seasons: () => renderer.seasons,
  start,
  restart: (ask) => {
    const query = restartQuery(world);
    if (query === null || (ask && !confirm("Restart this map from the beginning? Everything you've done on it will be lost."))) return;
    leaving = true;
    location.search = query;
  },
}, document.getElementById("hud")!);
if (notice) controller.say(notice);
if (intro && menu) {
  intro.attach(world, renderer, controller, hud, ui, {
    problem: menu.problem,
    focus: focusPoint,
    onContinue: () => {
      renderer.scenery = null;
      sound.beginGame();
      ui.paused = false;
      controller.say("Welcome back");
    },
  });
} else if (menu) hud.showStartMenu(menu.saved, menu.problem);
if (fresh) hud.startTour();
// Persist straight away: a fresh ?seed game must replace the old save before any refresh can resume it.
autosave();

setInterval(autosave, AUTOSAVE_MS);
addEventListener("pagehide", autosave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") autosave();
});

let pending = 0;
function* trainsOf(w: World): Iterable<Train> {
  yield* w.trains;
  yield* w.rivalTrains;
}
app.ticker.add((ticker) => {
  const seconds = ticker.deltaMS / 1000;
  controller.update(seconds);
  // The intro's camera, after the controller's own keyboard panning so nothing moves it back.
  intro?.frame(seconds);
  if (!ui.paused) {
    // Uncapped, unlike deltaMS, so the clock doesn't fall behind real time when frames are slow.
    pending += Math.min(ticker.elapsedMS / 1000, MAX_FRAME_SECONDS) * MINUTES_PER_SECOND * ui.speed;
    let steps = 0;
    while (pending >= STEP_MINUTES && steps < MAX_STEPS_PER_FRAME) {
      // The frame's last step: trains are drawn from where it finds them to where it leaves them.
      const last = pending < 2 * STEP_MINUTES || steps === MAX_STEPS_PER_FRAME - 1;
      if (last) renderer.motion.before(trainsOf(world));
      world.step(STEP_MINUTES);
      if (last) renderer.motion.after(trainsOf(world));
      pending -= STEP_MINUTES;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) pending = 0;
  }
  renderer.paused = ui.paused;
  renderer.speed = ui.speed;
  // How far real time has got towards the next step: trains are drawn that far along their last one.
  renderer.motion.fraction = Math.min(1, pending / STEP_MINUTES);
  renderer.render(controller.overlay());
  // Nothing of the game's (year reports, offers, messages) comes up over the intro.
  if (!intro?.active) hud.update();
});

if (import.meta.env.DEV) Object.assign(window, { world, renderer, controller, ui });
