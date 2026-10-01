import { Application } from "pixi.js";
import { Renderer } from "./render/renderer";
import { generateTerrain } from "./sim/terrain";
import { World } from "./sim/world";
import { Controller, type UiState } from "./ui/controller";
import { Hud } from "./ui/hud";
import { downloadSave, importSaveFile, loadFromBrowser, saveToBrowser } from "./ui/persistence";
import "./style.css";

const MAP_SIZE = 80;
/** Fixed simulation step in game minutes; keeps a train from skipping a tile in one step. */
const STEP_MINUTES = 0.25;
/** Game minutes per real second at 1× speed: a game day lasts 12 real minutes. */
const MINUTES_PER_SECOND = 2;
/** Cap on catch-up work after a stalled frame (tab in background, debugger pause). */
const MAX_STEPS_PER_FRAME = 400;
const AUTOSAVE_MS = 30_000;

function newWorld(seed: number): World {
  return new World(MAP_SIZE, MAP_SIZE, generateTerrain(MAP_SIZE, MAP_SIZE, seed));
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

/**
 * `?seed=N` starts a fresh game on that map; otherwise the browser save is resumed. The seed is then
 * dropped from the address so a refresh resumes the game rather than starting it over.
 */
function startingWorld(): { world: World; notice: string | null } {
  const seedParam = new URLSearchParams(location.search).get("seed");
  if (seedParam !== null) {
    history.replaceState(null, "", location.pathname);
    const seed = Number(seedParam);
    return { world: newWorld(Number.isFinite(seed) ? seed : randomSeed()), notice: null };
  }
  const saved = loadFromBrowser();
  if (saved?.ok) return { world: saved.value, notice: "Resumed your saved game" };
  const notice = saved ? `Could not resume your saved game (${saved.reason}). Started a new one.` : null;
  return { world: newWorld(randomSeed()), notice };
}

const { world, notice } = startingWorld();

const app = new Application();
await app.init({ resizeTo: window, background: "#1a2229", antialias: true, autoDensity: true, resolution: devicePixelRatio });
document.getElementById("game")!.append(app.canvas);

const ui: UiState = { tool: "track", stationAxis: "x", cars: 2, speed: 1, paused: false, selection: null, message: null };
const renderer = new Renderer(world);
app.stage.addChild(renderer.camera);
const controller = new Controller(world, renderer, ui, app.canvas);
controller.centerOn(MAP_SIZE / 2, MAP_SIZE / 2);

/** Set while leaving the page on purpose, so the outgoing game does not overwrite what replaces it. */
let leaving = false;

function autosave(): void {
  if (leaving) return;
  const result = saveToBrowser(world);
  if (!result.ok) controller.say(result.reason);
}

const hud = new Hud(world, ui, controller, {
  save: () => {
    const result = saveToBrowser(world);
    controller.say(result.ok ? "Game saved" : result.reason);
  },
  exportFile: () => downloadSave(world),
  importFile: (file) => {
    void importSaveFile(file).then((result) => {
      if (!result.ok) {
        controller.say(result.reason);
        return;
      }
      leaving = true;
      location.reload();
    });
  },
  newGame: () => {
    if (!confirm("Start a new game on a new map? The current game will be replaced.")) return;
    leaving = true;
    location.search = `?seed=${randomSeed()}`;
  },
}, document.getElementById("hud")!);
if (notice) controller.say(notice);
// Persist straight away: a fresh ?seed game must replace the old save before any refresh can resume it.
autosave();

setInterval(autosave, AUTOSAVE_MS);
addEventListener("pagehide", autosave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") autosave();
});

let pending = 0;
app.ticker.add((ticker) => {
  const seconds = ticker.deltaMS / 1000;
  controller.update(seconds);
  if (!ui.paused) {
    pending += seconds * MINUTES_PER_SECOND * ui.speed;
    let steps = 0;
    while (pending >= STEP_MINUTES && steps < MAX_STEPS_PER_FRAME) {
      world.step(STEP_MINUTES);
      pending -= STEP_MINUTES;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) pending = 0;
  }
  renderer.render(controller.overlay());
  hud.update();
});

if (import.meta.env.DEV) Object.assign(window, { world });
