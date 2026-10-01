import { Application } from "pixi.js";
import { Renderer } from "./render/renderer";
import { generateTerrain } from "./sim/terrain";
import { World } from "./sim/world";
import { Controller, type UiState } from "./ui/controller";
import { Hud } from "./ui/hud";
import "./style.css";

const MAP_SIZE = 80;
/** Fixed simulation step in game minutes; keeps a train from skipping a tile in one step. */
const STEP_MINUTES = 0.25;
/** Game minutes per real second at 1× speed: a game day lasts 12 real minutes. */
const MINUTES_PER_SECOND = 2;
/** Cap on catch-up work after a stalled frame (tab in background, debugger pause). */
const MAX_STEPS_PER_FRAME = 400;

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") ?? 1985);
const world = new World(MAP_SIZE, MAP_SIZE, generateTerrain(MAP_SIZE, MAP_SIZE, Number.isFinite(seed) ? seed : 1985));

const app = new Application();
await app.init({ resizeTo: window, background: "#1a2229", antialias: true, autoDensity: true, resolution: devicePixelRatio });
document.getElementById("game")!.append(app.canvas);

const ui: UiState = { tool: "track", stationAxis: "x", cars: 2, speed: 1, paused: false, selection: null, message: null };
const renderer = new Renderer(world);
app.stage.addChild(renderer.camera);
const controller = new Controller(world, renderer, ui, app.canvas);
controller.centerOn(MAP_SIZE / 2, MAP_SIZE / 2);
const hud = new Hud(world, ui, controller, document.getElementById("hud")!);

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

// Exposed for debugging from the browser console.
Object.assign(window, { world });
