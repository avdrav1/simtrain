/**
 * The overview: a small map of the whole world in a corner, with the part on screen outlined. Tap or
 * drag on it to look there; a list jumps to any town. Shown by default on maps bigger than Normal.
 */
import { fromView, toView, viewTurns } from "../render/iso";
import type { World } from "../sim/world";
import type { Controller } from "./controller";
import { releaseOnChange } from "./keys";

const KEY = "simtrain.overview";
/** CSS pixels across; the map's diamond is half as tall. */
const WIDTH = 220;
const HEIGHT = WIDTH / 2;
/** Redraw the map picture at most this often, in milliseconds, as building goes on. */
const REDRAW_EVERY = 1000;
/** Maps wider than this show the overview unless it has been turned off. */
const BIG_MAP = 80;

const WATER = "#3b78c4";
const FOREST = "#3f7a34";
const GRASS = "#6fae4f";
const GROUND: Record<string, string> = { hill: "#86b35a", mountain: "#8a8072", rock: "#84a861", marsh: "#5d7a4c" };
const BUILDING = "#efe3c6";
const TRACK = "#2a2f35";
/** The railway's main line, in the grey of its own trains, apart from the player's track. */
const MAIN_LINE = "#8a96a3";
/** The rival railroad's line, in its oxblood. */
const RIVAL = "#7d2a3c";
const TOWN = "#ffd479";

export class Overview {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly base: HTMLCanvasElement;
  private readonly towns: HTMLSelectElement;
  private drawnVersion = -1;
  /** The way the map was turned when the picture was drawn. */
  private drawnTurns = -1;
  private drawnAt = 0;
  private shown: boolean;

  constructor(
    private readonly world: World,
    private readonly controller: Controller,
  ) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas = document.createElement("canvas");
    this.canvas.width = WIDTH * ratio;
    this.canvas.height = HEIGHT * ratio;
    this.canvas.style.width = `${WIDTH}px`;
    this.canvas.style.height = `${HEIGHT}px`;
    this.canvas.title = "Tap or drag to look at another part of the map";
    this.base = document.createElement("canvas");
    this.base.width = this.canvas.width;
    this.base.height = this.canvas.height;

    let dragging = false;
    const look = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const g = this.toGrid(((e.clientX - rect.left) / rect.width) * WIDTH, ((e.clientY - rect.top) / rect.height) * HEIGHT);
      this.controller.centerOn(Math.max(0, Math.min(world.width, g.x)), Math.max(0, Math.min(world.height, g.y)));
    };
    this.canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      look(e);
    });
    this.canvas.addEventListener("pointermove", (e) => dragging && look(e));
    this.canvas.addEventListener("pointerup", () => (dragging = false));
    this.canvas.addEventListener("pointercancel", () => (dragging = false));

    this.towns = document.createElement("select");
    this.towns.title = "Go to a town";
    releaseOnChange(this.towns);
    this.towns.addEventListener("change", () => {
      const town = world.towns.find((t) => t.id === Number(this.towns.value));
      if (town) controller.centerOn(town.x + 0.5, town.y + 0.5);
      this.towns.value = "";
    });
    const whole = document.createElement("button");
    whole.textContent = "Whole map";
    whole.title = "Zoom out to see all of the map";
    whole.addEventListener("click", () => controller.showWholeMap());
    const row = document.createElement("div");
    row.className = "overview-row";
    row.append(this.towns, whole);

    this.element = document.createElement("div");
    this.element.className = "overview";
    this.element.append(this.canvas, row);
    this.shown = Overview.wanted(world);
    this.element.hidden = !this.shown;
  }

  /** Whether the overview is on: as last chosen, or else on for big maps. */
  static wanted(world: World): boolean {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved !== null) return saved === "1";
    } catch {
      // Storage blocked: fall back to the map's size.
    }
    return world.width > BIG_MAP;
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Turns the overview on or off, and remembers the choice. Returns whether it is now on. */
  toggle(): boolean {
    this.shown = !this.shown;
    this.element.hidden = !this.shown;
    try {
      localStorage.setItem(KEY, this.shown ? "1" : "0");
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
    return this.shown;
  }

  /** Per frame: the map picture when the world has changed (now and then), and the outline of the view. */
  update(): void {
    if (!this.shown) return;
    const now = performance.now();
    if ((this.drawnVersion !== this.world.version && now - this.drawnAt > REDRAW_EVERY) || this.drawnTurns !== viewTurns()) {
      this.drawBase();
      this.fillTowns();
      this.drawnVersion = this.world.version;
      this.drawnTurns = viewTurns();
      this.drawnAt = now;
    }
    const ctx = this.canvas.getContext("2d")!;
    const ratio = this.canvas.width / WIDTH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.beginPath();
    for (const [i, c] of this.controller.viewCorners().entries()) {
      const p = this.toPixel(c.x, c.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  /** Grid point to overview pixel: the map's diamond, turned as the main view is, fills the canvas. */
  private toPixel(gx: number, gy: number): { x: number; y: number } {
    const k = WIDTH / (this.world.width + this.world.height);
    // On its side, the map's view height is its width.
    const tall = viewTurns() % 2 === 0 ? this.world.height : this.world.width;
    const v = toView(gx, gy);
    return { x: (v.x - v.y + tall) * k, y: (v.x + v.y) * (k / 2) };
  }

  private toGrid(px: number, py: number): { x: number; y: number } {
    const k = WIDTH / (this.world.width + this.world.height);
    const tall = viewTurns() % 2 === 0 ? this.world.height : this.world.width;
    const a = px / k - tall;
    const b = (2 * py) / k;
    return fromView((a + b) / 2, (b - a) / 2);
  }

  private drawBase(): void {
    const { width, height, terrain, track, buildingOf, mainLine } = this.world;
    const ctx = this.base.getContext("2d")!;
    const ratio = this.base.width / WIDTH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.base.width, this.base.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const k = WIDTH / (width + height);
    // Each tile as a small square at its middle: big enough to leave no gaps.
    const size = Math.max(1 / ratio, k * 1.05);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const t = y * width + x;
        ctx.fillStyle =
          track[t] !== 0
            ? mainLine.has(t)
              ? MAIN_LINE
              : TRACK
            : this.world.rivalAt(t)
              ? RIVAL
              : buildingOf[t]! >= 0
              ? BUILDING
              : terrain[t] === "water"
                ? WATER
                : terrain[t] === "forest"
                  ? FOREST
                  : (GROUND[terrain[t]!] ?? GRASS);
        const p = this.toPixel(x + 0.5, y + 0.5);
        ctx.fillRect(p.x - size / 2, p.y - size / 4, size, size / 2);
      }
    }
    ctx.fillStyle = TOWN;
    ctx.strokeStyle = "#1b1f24";
    ctx.lineWidth = 1;
    for (const town of this.world.towns) {
      const p = this.toPixel(town.x + 0.5, town.y + 0.5);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private fillTowns(): void {
    if (this.towns.options.length === this.world.towns.length + 1) return;
    const first = document.createElement("option");
    first.value = "";
    first.textContent = "Go to town…";
    const options = [...this.world.towns]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => {
        const o = document.createElement("option");
        o.value = String(t.id);
        o.textContent = t.name;
        return o;
      });
    this.towns.replaceChildren(first, ...options);
  }
}
