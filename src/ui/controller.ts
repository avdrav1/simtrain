import { toGrid, toScreen } from "../render/iso";
import type { Overlay, Renderer } from "../render/renderer";
import { type Dir, E, N, S, W } from "../sim/dir";
import { type Tool, offers } from "../sim/campaign";
import { CAR_LENGTH, type TrainKind, pointBehindHead } from "../sim/train";
import { type Axis, COSTS, HILL_SPEED, LOOP_MIN_SPAN, type LoopSuggestion, type RailKind, World } from "../sim/world";
import { DISTRICT_RADIUS } from "../sim/growth";
import { MODELS, type ModelId, modelSummary } from "../sim/models";
import { BUSINESSES, type BusinessKind, LAND_PRICE } from "../sim/business";
import { UPKEEP_PER_PLOT, UPKEEP_PER_STATION } from "../sim/economy";
import { formatMoney } from "./format";
import { PAN_KEYS, keyOf, panDirection } from "./keys";
import { LEVEL_KEY, type TrackPlans, landDragTag, levelNote, trackTag, worthLevel } from "./tracktag";
import type { Sound } from "./sound";
import type { IconName } from "./icons";

export type Selection =
  | { kind: "train"; id: number }
  | { kind: "station"; id: number }
  | { kind: "factory"; id: number }
  | { kind: "town"; id: number }
  | { kind: "business"; id: number }
  | { kind: "plot"; id: number }
  | { kind: "trains"; id: 0 }
  | { kind: "finances"; id: 0 }
  | { kind: "lines"; id: 0 }
  | { kind: "population"; id: 0 }
  | { kind: "years"; id: 0 }
  | { kind: "history"; id: 0 }
  | { kind: "milestones"; id: 0 }
  | { kind: "rival"; id: 0 }
  | null;

/** UI state shared between the canvas controller and the HTML HUD. */
export interface UiState {
  tool: Tool;
  stationKind: "passenger" | "freight";
  /** Index into STATION_TURNS. */
  stationTurn: number;
  cars: number;
  trainKind: TrainKind;
  /** Model chosen for new trains of each kind. */
  models: Record<TrainKind, ModelId>;
  /** Rails the Track tool lays, while both are on sale. */
  rail: RailKind;
  /** What a Track drag lays: track the cheapest way, track that goes round hills where it can, or a passing loop beside the track dragged along. */
  trackMode: "track" | "level" | "loop";
  /** A passing loop the game has suggested for a stuck train, shown on the map until it is built or let go. */
  pendingLoop: (LoopSuggestion & { trainId: number }) | null;
  /** What the Business tool builds. */
  businessKind: BusinessKind;
  speed: number;
  paused: boolean;
  selection: Selection;
  message: { text: string; at: number; kind: "info" | "good" | "error" } | null;
  /** What the current tool would do and cost at the cursor: a short line, or why not. */
  hint: string | null;
  /** The tool's prices and keys, shown as chips after the hint's line. */
  hintChips: HintChip[];
  /** The hint says why the tool can't do it here, which shows even when the tool's hints are hidden. */
  hintReason: boolean;
}

/** A part of a tool hint: an icon or a key, then a price or a few words ("$2,328 a tile", "[E] Level"). */
export interface HintChip {
  icon?: IconName;
  key?: string;
  text: string;
}

/** The furthest out you can zoom on a normal map; on a bigger one, far enough to see all of it. */
const MIN_ZOOM = 0.35;
/** Screen pixels of the map that always stay in view, however far it is dragged. */
const KEEP_IN_VIEW = 120;
const MAX_ZOOM = 2.5;
const PAN_SPEED = 700;
/** Grid distance within which a click picks a train car. */
const PICK_RADIUS = 0.7;
/** Screen pixels a finger may wander and still count as a tap rather than a drag. */
const TAP_SLOP = 10;
/** Radians two fingers must twist together to turn the map a quarter turn. */
const TWIST_TURN = Math.PI / 4;
/** Real milliseconds a tapped status marker keeps showing what it means. */
const TAP_TIP_MS = 4000;
/** Screen pixels round a fingertip within which a tap picks a train or a station. */
const FINGER_REACH = 22;
/** A touch screen, where the tool hints don't name keys; and a screen too narrow for the track tag's three full lines. */
const media = (query: string) => (typeof matchMedia === "function" ? matchMedia(query) : { matches: false });
const COARSE = media("(pointer: coarse)");
const NARROW = media("(max-width: 600px)");

/** "Click", or "Tap" on a touch screen, to start a tool hint. */
const CLICK = COARSE.matches ? "Tap" : "Click";
/** A hint chip's key, on a screen with a keyboard. */
const keycap = (key: string): { key?: string } => (COARSE.matches ? {} : { key: key.toUpperCase() });

export const TOOL_KEYS: Record<string, Tool> = { q: "select", t: "track", p: "station", g: "signal", b: "bulldoze", h: "business", l: "land" };

/** Orientations R cycles through: platform axis and, for a freight station, the side its yard is on. */
export const STATION_TURNS: ReadonlyArray<{ axis: Axis; yard: Dir }> = [
  { axis: "x", yard: N },
  { axis: "y", yard: E },
  { axis: "x", yard: S },
  { axis: "y", yard: W },
];

/** How long a station added to a timetable stays outlined on the map, in milliseconds. */
const FLASH_MS = 1500;

/** Turns pointer and keyboard input into camera moves and World commands. */
export class Controller {
  private hover: { x: number; y: number } | null = null;
  /** Where the mouse rests, or a finger last tapped (until `until`, real time), in client pixels: a status marker there shows what it means. */
  private pointer: { x: number; y: number; until: number } | null = null;
  /** A station just added to a timetable, outlined on the map until `until` (real time) so the player sees where it is. */
  private flash: { stationId: number; start: number; until: number } | null = null;
  private trackStart: { x: number; y: number } | null = null;
  private bulldozing = false;
  private lastBulldozed = -1;
  /** Whether this bulldozing drag has taken something away yet: the rest of the drag joins it, so one Undo puts back the lot. */
  private bulldozed = false;
  /** What the track taken up in this bulldozing drag has brought back. */
  private refunded = 0;
  /** Plots sold in this bulldozing drag, and what they fetched. */
  private plotsSold = 0;
  private landSold = 0;
  /** A drag of the Land tool: the last tile tried, the plots bought and their cost, and the last refusal. */
  private buying = false;
  private lastBought = -1;
  private boughtCount = 0;
  private boughtCost = 0;
  private buyRefusal: string | null = null;
  /** The Track tool's last routes, the cheapest and the level one, for the drag and the state of the map they were planned on. */
  private planned: { key: string; plans: TrackPlans } | null = null;
  /** The loop a Track drag in loop mode would lay, for the drag and the state of the map it was planned on. */
  private plannedLoop: { key: string; plan: ReturnType<World["planLoop"]> } | null = null;
  private pan: { x: number; y: number } | null = null;
  private readonly keys = new Set<string>();
  /** Fingers (or pens) on the canvas, by pointer id, at their latest screen position. */
  private readonly touches = new Map<number, { x: number; y: number }>();
  /**
   * The one finger working the current tool. Nothing is built until it lifts, so putting a second
   * finger down to pan or zoom cancels it. `panning` is a one-finger drag with the Select tool.
   */
  private touch: { id: number; x: number; y: number; tile: { x: number; y: number } | null; panning: boolean } | null =
    null;
  /**
   * On a touch screen, track or a station shown where the finger lifted, with its price, built only
   * when the player presses Build (`confirm`). A new drag or tap replaces it (a tap with Track drops
   * it); moving the map with two fingers keeps it.
   */
  private proposal: { tool: "track" | "station"; start: { x: number; y: number }; end: { x: number; y: number } } | null = null;
  /**
   * What the proposal would build, for the HUD's Build bar: what it says, its price, whether it can be built, where its ends
   * are on screen (client pixels), and a key that changes when the proposal does.
   */
  proposed: { text: string; price: string | null; ok: boolean; ends: Array<{ x: number; y: number }>; key: string } | null = null;

  /** Whether a finger is working a tool on the map. */
  get fingerDown(): boolean {
    return this.touch !== null && !this.touch.panning;
  }
  /** Two-finger pan, pinch and twist: the fingers' last midpoint, spread and angle. */
  private pinch: { x: number; y: number; spread: number; angle: number } | null = null;
  /** How far the fingers have twisted since the map last turned, in radians, clockwise positive. */
  private twist = 0;

  constructor(
    private readonly world: World,
    private readonly renderer: Renderer,
    private readonly ui: UiState,
    private readonly canvas: HTMLCanvasElement,
    readonly sound: Sound,
  ) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => this.onDown(e));
    canvas.addEventListener("pointermove", (e) => this.onMove(e));
    canvas.addEventListener("pointerup", (e) => this.onUp(e));
    canvas.addEventListener("pointerleave", (e) => {
      this.hover = null;
      // A finger's tap leaves the canvas as it lifts; its marker's meaning stays up a while.
      if (e.pointerType === "mouse") this.pointer = null;
    });
    canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    window.addEventListener("keydown", (e) => this.onKey(e, true));
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    // A key let go while the page wasn't listening (another window, a menu) would otherwise keep the map moving.
    window.addEventListener("blur", () => this.keys.clear());
  }

  centerOn(gx: number, gy: number): void {
    const p = toScreen(gx, gy);
    const s = this.renderer.camera.scale.x;
    this.renderer.camera.position.set(this.canvas.clientWidth / 2 - p.x * s, this.canvas.clientHeight / 2 - p.y * s);
  }

  /** Outlines a station on the map for a moment, pulsing: where a stop just added to a timetable is. */
  flashStation(stationId: number): void {
    const now = performance.now();
    this.flash = { stationId, start: now, until: now + FLASH_MS };
    // Off screen, the map goes to it, or the flash goes unseen.
    const station = this.world.stations.get(stationId);
    const tile = station?.tiles[Math.floor(station.tiles.length / 2)];
    if (tile === undefined) return;
    const gx = (tile % this.world.width) + 0.5;
    const gy = Math.floor(tile / this.world.width) + 0.5;
    const p = this.screenPoint(gx, gy);
    const rect = this.canvas.getBoundingClientRect();
    if (p.x < rect.left || p.x > rect.right || p.y < rect.top || p.y > rect.bottom) {
      this.centerOn(gx, gy);
      this.keepInView();
    }
  }

  /** Moves the view by (dx, dy) screen pixels, as far as keepInView allows. */
  panBy(dx: number, dy: number): void {
    this.renderer.camera.position.set(this.renderer.camera.x + dx, this.renderer.camera.y + dy);
    this.keepInView();
  }

  /** The corners of the screen, in grid coordinates (may lie off the map): what the overview outlines. */
  viewCorners(): Array<{ x: number; y: number }> {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ].map(([x, y]) => {
      const p = this.renderer.camera.toLocal({ x: x!, y: y! });
      return toGrid(p.x, p.y);
    });
  }

  /** Where a grid point is on screen, in client pixels. */
  screenPoint(gx: number, gy: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const p = this.renderer.camera.toGlobal(toScreen(gx, gy));
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  /** Picks `tool`, unless this map keeps it back (see `offers`): then nothing changes. */
  setTool(tool: Tool): void {
    if (!offers(this.world, tool)) return;
    if (tool !== this.ui.tool) this.sound.play("tick");
    this.ui.tool = tool;
    this.trackStart = null;
    this.proposal = null;
  }

  /** Builds what a finger proposed (see `proposal`). */
  confirm(): void {
    const proposal = this.proposal;
    this.proposal = null;
    if (!proposal) return;
    if (proposal.tool === "station") this.placeStation(proposal.end);
    else {
      this.trackStart = proposal.start;
      this.finishTrack(proposal.end);
    }
  }

  /** Drops what a finger proposed, building nothing. */
  cancelProposal(): void {
    this.proposal = null;
  }

  select(selection: Selection): void {
    // A suggested loop belongs to the stuck train's panel: it goes when that panel does.
    if (this.ui.pendingLoop && (selection?.kind !== "train" || selection.id !== this.ui.pendingLoop.trainId)) this.ui.pendingLoop = null;
    this.ui.selection = selection;
    this.renderer.invalidateSelection();
  }

  say(text: string, kind: "info" | "good" | "error" = text.startsWith("✓") ? "good" : "info"): void {
    this.ui.message = { text, at: performance.now(), kind };
  }

  /** Says why something was refused, with a buzz. */
  refuse(reason: string): void {
    this.say(reason, "error");
    this.sound.play("error");
  }

  /** Per-frame work: keyboard panning, and keeping some of the map in view. */
  update(dtSeconds: number): void {
    const cam = this.renderer.camera.position;
    const d = PAN_SPEED * dtSeconds;
    const pan = panDirection(this.keys);
    cam.x -= pan.x * d;
    cam.y -= pan.y * d;
    this.keepInView();
  }

  /** The map's extent in the camera's own pixels: the whole diamond, whichever way it is turned. */
  private mapBounds(): { left: number; right: number; top: number; bottom: number } {
    const { width, height } = this.world;
    const corners = [toScreen(0, 0), toScreen(width, 0), toScreen(width, height), toScreen(0, height)];
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  /**
   * Turns the map a quarter turn, clockwise for 1 and anticlockwise for -1, keeping the same spot
   * under the screen point (clientX, clientY): the middle of the screen unless given.
   */
  rotate(by: 1 | -1, clientX?: number, clientY?: number): void {
    const cam = this.renderer.camera;
    const rect = this.canvas.getBoundingClientRect();
    const screen = { x: (clientX ?? rect.left + rect.width / 2) - rect.left, y: (clientY ?? rect.top + rect.height / 2) - rect.top };
    const local = cam.toLocal(screen);
    const ground = toGrid(local.x, local.y);
    this.renderer.rotate(this.renderer.turns + by);
    const p = toScreen(ground.x, ground.y);
    const s = cam.scale.x;
    cam.position.set(screen.x - p.x * s, screen.y - p.y * s);
    this.keepInView();
    this.sound.play("tick");
  }

  /** As far out as zooming goes: MIN_ZOOM, or out to the whole map where that is further. */
  minZoom(): number {
    const b = this.mapBounds();
    const fit = 0.92 * Math.min(this.canvas.clientWidth / (b.right - b.left), this.canvas.clientHeight / (b.bottom - b.top));
    return Math.min(MIN_ZOOM, fit);
  }

  /** Stops the map being dragged out of sight: a strip of it always stays on screen. */
  private keepInView(): void {
    const cam = this.renderer.camera;
    const s = cam.scale.x;
    const b = this.mapBounds();
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const keep = Math.min(KEEP_IN_VIEW, w / 2, h / 2);
    cam.x = Math.min(w - keep - b.left * s, Math.max(keep - b.right * s, cam.x));
    cam.y = Math.min(h - keep - b.top * s, Math.max(keep - b.bottom * s, cam.y));
  }

  /** Zooms out to show the whole map. */
  showWholeMap(): void {
    this.renderer.camera.scale.set(this.minZoom());
    this.centerOn(this.world.width / 2, this.world.height / 2);
  }

  overlay(): Overlay {
    let preview: number[] = [];
    let previewPath: ReadonlyArray<readonly [number, number]> = [];
    let previewLabel: string | null = null;
    let previewValid = true;
    let previewStation: Overlay["previewStation"] = null;
    let hint: string | null = null;
    let chips: HintChip[] = [];
    // With no finger down, a proposal waiting for Build shows as if the finger were still there.
    const proposal = this.touch ? null : this.proposal;
    const hover = this.hover ?? proposal?.end ?? null;
    const trackStart = this.trackStart ?? (proposal?.tool === "track" ? proposal.start : null);
    const world = this.world;
    switch (this.ui.tool) {
      case "track": {
        if (this.ui.trackMode === "loop") {
          ({ preview, previewPath, previewLabel, previewValid, hint, chips } = this.loopOverlay(trackStart, hover));
          break;
        }
        const rail = this.rail();
        const climb = `${Math.round(HILL_SPEED * 100)}%`;
        // While iron and steel are both made, the rails list in the tool's bar switches between them.
        const other = world.railsOnSale().find((r) => r !== rail);
        hint = "Drag to lay track";
        chips = [
          { icon: "track", text: `${rail[0]!.toUpperCase()}${rail.slice(1)} ${formatMoney(world.connectionPrice("track", rail))} a tile` },
          ...(other ? [{ text: `or ${other}: rails list` }] : []),
          { icon: "bridge", text: `${formatMoney(world.connectionPrice("bridge", rail))} a span` },
          { icon: "tunnel", text: `${formatMoney(world.price(COSTS.tunnel))} a tile` },
          { ...keycap(LEVEL_KEY), text: "Level: round hills" },
        ];
        if (!hover) break;
        const start = trackStart ?? hover;
        const plans = this.dragPlans(start, hover);
        const path = this.dragPath(start, hover);
        preview = path.map(([x, y]) => world.index(x, y)).filter((t) => t >= 0);
        // A single tile before dragging is just a cursor, not an error.
        if (path.length < 2) break;
        // While dragging, the tag by the track has the prices.
        chips = [];
        const reason = plans.refused ?? world.checkTrack(path, rail);
        const quote = world.trackQuote(path, rail);
        const cost = quote.cost;
        previewValid = reason === null;
        previewPath = path;
        const note = levelNote(world, plans, this.ui.trackMode === "level", rail);
        previewLabel = reason ?? (cost === 0 ? "Already built" : trackTag(world, quote, note.extra, note.still, NARROW.matches));
        const bridge = preview.some((t) => world.terrain[t] === "water");
        const tunnel = preview.some((t) => world.terrain[t] === "mountain");
        let names = "";
        if (reason === null && cost > 0) {
          const joined = new Set<string>();
          for (const [x, y] of [path[0]!, path.at(-1)!]) {
            const s = world.stations.get(world.stationOf[world.index(x, y)]!);
            if (s && s.kind !== "exit") joined.add(s.name);
          }
          if (joined.size > 0) names = `, joining ${[...joined].join(" and ")}`;
        }
        hint =
          reason ??
          (cost === 0
            ? "Already built"
            : `${path.length} tiles of ${rail} rail: ${formatMoney(cost)}${bridge ? `, bridging the water in ${world.bridgeMetal()} at ${formatMoney(world.connectionPrice("bridge", rail))} a span` : ""}${
                tunnel ? `, tunnelling through the mountain at ${formatMoney(world.price(COSTS.tunnel))} a tile` : ""
              }${quote.hillTiles > 0 ? `, ${quote.hillTiles} hill tile${quote.hillTiles > 1 ? "s" : ""} (trains climb at ${climb})` : ""}${names}`);
        break;
      }
      case "station": {
        const freight = this.ui.stationKind === "freight";
        hint = `${CLICK} to build a ${freight ? "freight station" : "station"}`;
        chips = [
          { icon: "station", text: formatMoney(world.price(freight ? COSTS.freightStation : COSTS.station)) },
          { icon: "clock", text: `${formatMoney(world.upkeepPrice(UPKEEP_PER_STATION))} a day` },
          ...(COARSE.matches ? [] : [{ key: "R", text: "Turn" }]),
        ];
        if (!hover) break;
        const { axis, yard } = STATION_TURNS[this.ui.stationTurn]!;
        const tiles = world.stationTiles(hover.x, hover.y, axis) ?? [];
        const yardTiles = freight ? tiles.map((t) => world.neighbor(t, yard)).filter((t) => t >= 0) : [];
        preview = [...tiles, ...yardTiles];
        previewStation = { platform: tiles, yard: yardTiles, freight };
        const reason = world.checkStation(hover.x, hover.y, axis, freight ? yard : null);
        previewValid = reason === null;
        previewLabel = this.priceTag(world.price(freight ? COSTS.freightStation : COSTS.station), world.upkeepPrice(UPKEEP_PER_STATION), "a day to keep");
        const town = world.townNear(tiles);
        const factory = freight ? world.factoryNear(tiles) : undefined;
        const depot = freight ? world.depotNear(tiles) : undefined;
        const servesTown = town && (freight ? `serves ${town.name}` : `serves ${town.name}, which can grow up to ${DISTRICT_RADIUS} tiles round it`);
        const serves = [servesTown, factory && `collects from ${factory.name}`, depot && `takes from ${depot.name}`]
          .filter(Boolean)
          .join(", ");
        hint = reason ?? `${freight ? "Freight station" : "Station"}: ${serves || (freight ? "not near any town, factory or depot" : "not near any town")}`;
        break;
      }
      case "train": {
        const model = this.ui.models[this.ui.trainKind];
        const stationId = hover ? world.stationOf[world.index(hover.x, hover.y)]! : -1;
        const reason = stationId < 0 ? null : world.checkTrain(stationId, this.ui.cars, this.ui.trainKind, model);
        const name = `${this.ui.cars}-car ${MODELS[model].name}`;
        hint = stationId < 0 ? `${CLICK} a station to buy a ${name}` : (reason ?? `Buy a ${name} here`);
        chips = [
          { icon: "train", text: formatMoney(world.trainPrice(this.ui.cars, model)) },
          ...(world.money === null ? [] : [{ icon: "clock" as const, text: `${formatMoney(world.runningPrice(this.ui.cars, model))} an hour` }]),
          { text: `${modelSummary(MODELS[model], this.ui.cars)}, ${MODELS[model].blurb.toLowerCase()}` },
        ];
        if (hover) {
          previewLabel = this.priceTag(world.trainPrice(this.ui.cars, model), world.runningPrice(this.ui.cars, model), "an hour to run");
          previewValid = stationId >= 0 && reason === null;
        }
        break;
      }
      case "signal": {
        hint = `${CLICK} track to add a signal`;
        chips = [{ icon: "signal", text: formatMoney(world.price(COSTS.signal)) }, { text: "Trains wait till the line ahead is clear" }];
        if (!hover) break;
        const reason = world.checkSignal(hover.x, hover.y);
        previewValid = reason === null;
        preview = [world.index(hover.x, hover.y)];
        previewLabel = this.priceTag(world.price(COSTS.signal));
        if (reason) hint = reason;
        break;
      }
      case "land": {
        const price = formatMoney(world.price(LAND_PRICE));
        hint = "Drag over shaded land to buy";
        chips = [
          { icon: "land", text: `${price} a tile` },
          { icon: "clock", text: `${formatMoney(world.price(UPKEEP_PER_PLOT))} a day` },
          { icon: "rising", text: "Worth more as the town grows" },
        ];
        if (!hover) break;
        const tile = world.index(hover.x, hover.y);
        preview = [tile];
        const reason = world.checkPlot(hover.x, hover.y);
        previewValid = reason === null;
        hint = reason ?? `Land ${price} by ${world.businessStation([tile])!.name}`;
        // While dragging, the tag keeps the tally of what this drag has bought so far, and what money another plot leaves;
        // pink once there isn't enough for one more.
        const upkeep = world.upkeepPrice(UPKEEP_PER_PLOT);
        const one = world.price(LAND_PRICE);
        if (this.buying && this.boughtCount > 0) {
          const tag = landDragTag(world, this.boughtCount, this.boughtCost, upkeep, one);
          previewLabel = tag.label;
          previewValid = tag.ok;
        } else {
          const quote = world.plotQuote(hover.x, hover.y);
          const resale = quote && reason === null ? `\nsells for ${formatMoney(quote.resale)} today, more as ${quote.townName} grows` : "";
          previewLabel = world.money === null ? null : `${formatMoney(one)}${resale}\n+${formatMoney(upkeep)} a day to keep`;
        }
        break;
      }
      case "business": {
        const kind = this.ui.businessKind;
        const type = BUSINESSES[kind];
        const price = formatMoney(world.price(type.price));
        hint = `${CLICK} shaded land to build a ${type.name.toLowerCase()}`;
        chips = [
          { icon: "business", text: price },
          { icon: "clock", text: `${formatMoney(world.price(type.upkeep))} an hour` },
          { text: type.blurb },
        ];
        if (!hover) break;
        preview = world.businessTiles(hover.x, hover.y, kind) ?? [];
        const reason = world.checkBusiness(hover.x, hover.y, kind);
        previewValid = reason === null;
        previewLabel = this.priceTag(world.price(type.price), world.price(type.upkeep), "an hour to keep");
        const station = world.businessStation(preview);
        if (reason) hint = reason;
        else if (station) hint = `${type.name} ${price} by ${station.name}`;
        break;
      }
      case "bulldoze":
        hint = `${CLICK} or drag to clear, free`;
        chips = [
          { icon: "track", text: `Track: ${Math.round(COSTS.trackRefund * 100)}% back` },
          { icon: "business", text: "Businesses, land: their worth" },
          { icon: "station", text: "Stations: nothing back" },
          { ...keycap("u"), text: "Undo" },
        ];
        break;
      case "select":
        break;
    }
    // A loop suggested for a stuck train shows where it would go, with its price, until it is built or let go.
    const pending = this.ui.pendingLoop;
    if (pending && preview.length === 0) {
      previewPath = pending.path;
      preview = pending.path.map(([x, y]) => world.index(x, y));
      const reason = world.checkTrack(pending.path, this.rail());
      previewValid = reason === null;
      previewLabel = reason ?? trackTag(world, world.trackQuote(pending.path, this.rail())) ?? "Passing loop";
    }
    this.ui.hint = hint;
    // Why the tool can't do it here stands alone.
    this.ui.hintChips = previewValid ? chips : [];
    this.ui.hintReason = !previewValid;
    // Track that is all there already has nothing to build.
    const buildable = previewValid && hint !== "Already built";
    this.proposed =
      proposal?.tool === this.ui.tool
        ? {
            text: hint ?? "",
            price: buildable ? (previewLabel?.split("\n")[0] ?? null) : null,
            ok: buildable,
            ends: [proposal.start, proposal.end].map((t) => this.screenPoint(t.x + 0.5, t.y + 0.5)),
            key: `${proposal.tool},${proposal.start.x},${proposal.start.y},${proposal.end.x},${proposal.end.y}`,
          }
        : null;
    const sel = this.ui.selection;
    return {
      // Only where a click builds or clears something: with Select, a white tile under the pointer read as a menu over the town.
      hover: hover && preview.length === 0 && this.ui.tool !== "select" ? world.index(hover.x, hover.y) : null,
      preview,
      previewValid,
      previewStation,
      showCatchments: this.ui.tool === "station",
      showBusinessLand: this.ui.tool === "business" || this.ui.tool === "land",
      previewPath,
      previewLabel,
      selectedTrainId: sel?.kind === "train" ? sel.id : null,
      selectedStationId: sel?.kind === "station" ? sel.id : null,
      selectedFactoryId: sel?.kind === "factory" ? sel.id : null,
      selectedPlotId: sel?.kind === "plot" ? sel.id : null,
      pointer: this.pointer && performance.now() < this.pointer.until ? this.localAt(this.pointer.x, this.pointer.y) : null,
      flash: this.flashNow(),
      // A finger covers what is under it: the price goes up out of its way.
      liftLabel: this.touch !== null,
    };
  }

  /** The station being flashed, with how far through the flash it is (0 to 1), or null once it is over. */
  private flashNow(): { stationId: number; t: number } | null {
    const f = this.flash;
    if (!f) return null;
    const now = performance.now();
    if (now >= f.until) {
      this.flash = null;
      return null;
    }
    return { stationId: f.stationId, t: (now - f.start) / (f.until - f.start) };
  }

  /**
   * The tag beside the cursor saying what the tool would cost: the price, with any big part of it named ("bridge $300,000"),
   * and on a second line what it adds to the bills. Nothing where money doesn't count.
   */
  private priceTag(cost: number, running = 0, per = "", parts: string[] = []): string | null {
    if (this.world.money === null) return null;
    const named = parts.filter(Boolean);
    const first = named.length > 0 ? `${formatMoney(cost)} (${named.join(", ")})` : formatMoney(cost);
    return running > 0 ? `${first}\n+${formatMoney(running)} ${per}` : first;
  }

  /** A point on the screen, in client pixels, in the camera's pixels. */
  private localAt(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return this.renderer.camera.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
  }

  private gridAt(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const local = this.localAt(e.clientX, e.clientY);
    return toGrid(local.x, local.y);
  }

  private tileAt(e: PointerEvent): { x: number; y: number } | null {
    const g = this.gridAt(e);
    const x = Math.floor(g.x);
    const y = Math.floor(g.y);
    return this.world.index(x, y) >= 0 ? { x, y } : null;
  }

  private onDown(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    if (e.pointerType !== "mouse") {
      this.touchDown(e);
      return;
    }
    if (e.button === 1 || e.button === 2) {
      this.pan = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    const tile = this.tileAt(e);
    switch (this.ui.tool) {
      case "select":
        this.pick(e);
        return;
      case "track":
        this.trackStart = tile;
        return;
      case "station":
        this.placeStation(tile);
        return;
      case "signal":
        this.placeSignal(tile);
        return;
      case "business":
        this.placeBusiness(tile);
        return;
      case "land":
        this.buying = true;
        this.lastBought = -1;
        this.buyAt(tile);
        return;
      case "bulldoze":
        this.bulldozing = true;
        this.lastBulldozed = -1;
        this.bulldozeAt(tile);
        return;
      case "train":
        this.placeTrain(tile);
        return;
    }
  }

  /** Takes back the last thing built, with its refund, or says why not. */
  undo(): void {
    const result = this.world.undo();
    if (!result.ok) {
      this.refuse(result.reason);
      return;
    }
    const { label, refund } = result.value;
    this.say(`Undid ${label}${refund > 0 ? `: ${formatMoney(refund)} back` : refund < 0 ? `: paid ${formatMoney(-refund)}` : ""}`);
    this.sound.play("bulldoze");
    this.trackStart = null;
    this.bulldozed = false;
    if (this.ui.selection?.kind === "station" && !this.world.stations.has(this.ui.selection.id)) this.select(null);
    if (this.ui.selection?.kind === "train" && !this.world.trains.some((t) => t.id === this.ui.selection!.id)) this.select(null);
  }

  private placeSignal(tile: { x: number; y: number } | null): void {
    if (!tile) return;
    const result = this.world.placeSignal(tile.x, tile.y);
    if (!result.ok) {
      this.refuse(result.reason);
      return;
    }
    this.say("Signal placed: trains wait here while the track beyond it has a train in it");
    this.sound.play("tick");
  }

  private placeBusiness(tile: { x: number; y: number } | null): void {
    if (!tile) return;
    const result = this.world.placeBusiness(tile.x, tile.y, this.ui.businessKind);
    if (!result.ok) {
      this.refuse(result.reason);
      return;
    }
    this.say(`Bought a ${BUSINESSES[result.value.kind].name.toLowerCase()}: it earns from riders arriving by ${this.world.businessStation(result.value.tiles)?.name ?? "its station"}`);
    this.sound.play("station");
  }

  /** Buys the plot at `tile` during a Land drag, once per tile; refusals are kept to say at the end if nothing was bought. */
  private buyAt(tile: { x: number; y: number } | null): void {
    if (!tile) return;
    const index = this.world.index(tile.x, tile.y);
    if (index === this.lastBought) return;
    this.lastBought = index;
    if (this.world.plotOf[index] !== -1) return;
    const result = this.world.buyPlot(tile.x, tile.y);
    if (!result.ok) {
      this.buyRefusal = result.reason;
      return;
    }
    this.boughtCount++;
    this.boughtCost += result.value.paid;
  }

  /** Ends a Land drag, saying what it bought, or why it bought nothing. */
  private endBuying(): void {
    if (!this.buying) return;
    this.buying = false;
    if (this.boughtCount > 0) {
      this.say(`Bought ${this.boughtCount} plot${this.boughtCount === 1 ? "" : "s"} for ${formatMoney(this.boughtCost)}`);
      this.sound.play("land");
    } else if (this.buyRefusal) {
      this.refuse(this.buyRefusal);
    }
    this.boughtCount = 0;
    this.boughtCost = 0;
    this.buyRefusal = null;
  }

  private placeStation(tile: { x: number; y: number } | null): void {
    if (!tile) return;
    const { axis, yard } = STATION_TURNS[this.ui.stationTurn]!;
    const result = this.world.placeStation(tile.x, tile.y, axis, this.ui.stationKind === "freight" ? yard : null);
    if (result.ok) {
      this.say(`Built ${result.value.name}`);
      this.sound.play("station");
    } else this.refuse(result.reason);
  }

  private placeTrain(tile: { x: number; y: number } | null): void {
    const stationId = tile ? this.world.stationOf[this.world.index(tile.x, tile.y)]! : -1;
    if (stationId < 0) {
      this.refuse("Tap a station to place a train");
      return;
    }
    const result = this.world.addTrain(stationId, this.ui.cars, this.ui.trainKind, this.ui.models[this.ui.trainKind]);
    if (!result.ok) {
      this.refuse(result.reason);
      return;
    }
    this.sound.play("train");
    this.setTool("select");
    this.select({ kind: "train", id: result.value.id });
    this.say(`${result.value.name} placed — add stops to its timetable`);
  }

  /** What the Track tool shows while it lays passing loops: the loop a drag along your track would lay, its price, or why not. */
  private loopOverlay(
    trackStart: { x: number; y: number } | null,
    hover: { x: number; y: number } | null,
  ): Pick<Overlay, "preview" | "previewPath" | "previewLabel" | "previewValid"> & { hint: string; chips: HintChip[] } {
    const world = this.world;
    const rail = this.rail();
    const empty = { preview: [], previewPath: [], previewLabel: null, previewValid: true, chips: [] };
    const intro = {
      hint: "Drag along your single track",
      chips: [
        { icon: "loop" as const, text: `${LOOP_MIN_SPAN + 1}+ straight tiles` },
        { icon: "track" as const, text: `${formatMoney(world.connectionPrice("track", rail))} a tile` },
        { text: "A second track where trains pass" },
      ],
    };
    if (!hover) return { ...empty, ...intro };
    if (!trackStart) return { ...empty, preview: [world.index(hover.x, hover.y)], ...intro };
    const plan = this.loopPlan(trackStart, hover);
    if ("reason" in plan) {
      const line = this.straightDrag(trackStart, hover);
      return { preview: line.map(([x, y]) => world.index(x, y)).filter((t) => t >= 0), previewPath: [], previewLabel: plan.reason, previewValid: false, hint: plan.reason, chips: [] };
    }
    const reason = world.checkTrack(plan.path, rail);
    const quote = world.trackQuote(plan.path, rail);
    return {
      preview: plan.path.map(([x, y]) => world.index(x, y)),
      previewPath: plan.path,
      previewLabel: reason ?? trackTag(world, quote),
      previewValid: reason === null,
      hint: reason ?? `Passing loop beside ${plan.path.length - 2} tiles of track: ${formatMoney(quote.cost)}`,
      chips: [],
    };
  }

  /** The tiles a loop drag runs along: from `start` straight along the drag's longer axis. */
  private straightDrag(start: { x: number; y: number }, end: { x: number; y: number }): Array<[number, number]> {
    return Math.abs(end.x - start.x) >= Math.abs(end.y - start.y) ? World.trackPath(start.x, start.y, end.x, start.y) : World.trackPath(start.x, start.y, start.x, end.y);
  }

  /** The passing loop a drag from `start` to `end` lays, kept while the drag and the map stay as they are. */
  private loopPlan(start: { x: number; y: number }, end: { x: number; y: number }): ReturnType<World["planLoop"]> {
    const key = `loop,${start.x},${start.y},${end.x},${end.y},${this.world.version},${this.world.buildingsVersion}`;
    if (this.plannedLoop?.key !== key) this.plannedLoop = { key, plan: this.world.planLoop(start.x, start.y, end.x, end.y) };
    return this.plannedLoop.plan;
  }

  /** The rails the Track tool lays: the ones picked while they are on sale, else the newest on sale. */
  private rail(): RailKind {
    return this.world.railsOnSale().includes(this.ui.rail) ? this.ui.rail : this.world.defaultRail();
  }

  /**
   * The track a drag from `start` to `end` lays: the cheapest route, or, with none nearby, the plain one along x then y to show
   * where (dragPlans' `refused` says why there is no route). An end released just beside a platform end runs onto that platform, so it joins it rather
   * than stopping one tile short.
   */
  private dragPath(start: { x: number; y: number }, end: { x: number; y: number }): Array<[number, number]> {
    const plans = this.dragPlans(start, end);
    return this.ui.trackMode === "level" ? (plans.level ?? plans.cheapest) : plans.cheapest;
  }

  /**
   * The cheapest route for a drag and, where that climbs onto new hill or Level track is picked, the level one: null when it
   * would be the same, or go over no fewer hills. Both are kept while the drag, the mode and the map stay as they are.
   */
  private dragPlans(start: { x: number; y: number }, end: { x: number; y: number }): TrackPlans {
    const level = this.ui.trackMode === "level";
    const key = `${level ? "level" : "track"},${start.x},${start.y},${end.x},${end.y},${this.world.version},${this.world.buildingsVersion}`;
    if (this.planned?.key !== key) {
      let refused: string | null = null;
      const plan = (opts: { level?: boolean }) => {
        const a = this.world.platformEndNear(start.x, start.y) ?? start;
        const b = this.world.platformEndNear(end.x, end.y) ?? end;
        const snapped = a.x !== b.x || a.y !== b.y ? this.world.planTrack(a.x, a.y, b.x, b.y, opts) : null;
        if (snapped) return snapped;
        const route = this.world.trackPlan(start.x, start.y, end.x, end.y, opts);
        if ("path" in route) return route.path;
        refused ??= route.reason;
        return World.trackPath(start.x, start.y, end.x, end.y);
      };
      const cheapest = plan({});
      const climbs = refused === null && this.world.trackQuote(cheapest).newHillTiles > 0;
      const round = worthLevel(this.world, cheapest, level || climbs ? plan({ level: true }) : null);
      this.planned = { key, plans: { cheapest, level: round, refused } };
    }
    return this.planned.plans;
  }

  private finishTrack(end: { x: number; y: number } | null): void {
    const start = this.trackStart;
    this.trackStart = null;
    if (!start || !end) return;
    if (this.ui.trackMode === "loop") {
      if (start.x === end.x && start.y === end.y) return;
      const result = this.world.layLoop(start.x, start.y, end.x, end.y, this.rail());
      if (!result.ok) this.refuse(result.reason);
      else {
        this.sound.play("track", LOOP_MIN_SPAN);
        this.say(`Passing loop laid${result.value > 0 ? `: ${formatMoney(result.value)}` : ""}`);
      }
      return;
    }
    const path = this.dragPath(start, end);
    if (path.length < 2) return;
    const refused = this.dragPlans(start, end).refused;
    if (refused) return this.refuse(refused);
    const result = this.world.layTrack(path, this.rail());
    if (!result.ok) this.refuse(result.reason);
    else if (result.value > 0 || this.world.money === null) this.sound.play("track", path.length);
  }

  /** Ends a bulldozing drag, saying what the land sold and the track taken up brought back. */
  private endBulldoze(): void {
    this.bulldozing = false;
    this.bulldozed = false;
    const parts: string[] = [];
    if (this.plotsSold > 0) parts.push(`Sold ${this.plotsSold} plot${this.plotsSold === 1 ? "" : "s"} for ${formatMoney(this.landSold)}`);
    if (this.refunded > 0) parts.push(`Took up track: ${formatMoney(this.refunded)} back`);
    if (parts.length > 0) this.say(parts.join("; "));
    this.refunded = 0;
    this.plotsSold = 0;
    this.landSold = 0;
  }

  // ---- touch: one finger works the tool on release, two fingers pan, pinch-zoom and twist to turn ----

  private touchDown(e: PointerEvent): void {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size >= 2) {
      // A second finger means the player wants to move the map, not build.
      this.cancelTouch();
      this.pinch = this.pinchNow();
      this.twist = 0;
      return;
    }
    const tile = this.tileAt(e);
    this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY, tile, panning: false };
    this.hover = tile;
    if (this.ui.tool === "track") this.trackStart = tile;
  }

  private touchMove(e: PointerEvent): void {
    const last = this.touches.get(e.pointerId);
    if (!last) return;
    const prev = { ...last };
    last.x = e.clientX;
    last.y = e.clientY;
    if (this.pinch) {
      const now = this.pinchNow();
      if (!now) return;
      const cam = this.renderer.camera.position;
      cam.x += now.x - this.pinch.x;
      cam.y += now.y - this.pinch.y;
      if (this.pinch.spread > 0) this.zoomAt(now.x, now.y, now.spread / this.pinch.spread);
      // Twisting the fingers far enough turns the map a quarter turn about them.
      this.twist += Math.atan2(Math.sin(now.angle - this.pinch.angle), Math.cos(now.angle - this.pinch.angle));
      if (Math.abs(this.twist) >= TWIST_TURN) {
        this.rotate(this.twist > 0 ? 1 : -1, now.x, now.y);
        this.twist = 0;
      }
      this.pinch = now;
      return;
    }
    const touch = this.touch;
    if (!touch || touch.id !== e.pointerId) return;
    const far = Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > TAP_SLOP;
    if (this.ui.tool === "select") {
      // Select has nothing to drag, so one finger moves the map.
      if (far) touch.panning = true;
      if (touch.panning) {
        const cam = this.renderer.camera.position;
        cam.x += e.clientX - prev.x;
        cam.y += e.clientY - prev.y;
      }
      return;
    }
    this.hover = this.tileAt(e) ?? this.hover;
    if (this.ui.tool === "bulldoze" && (this.bulldozing || far)) {
      if (!this.bulldozing) {
        this.bulldozing = true;
        this.lastBulldozed = -1;
        this.bulldozeAt(touch.tile);
      }
      this.bulldozeAt(this.hover);
    }
    if (this.ui.tool === "land" && (this.buying || far)) {
      if (!this.buying) {
        this.buying = true;
        this.lastBought = -1;
        this.buyAt(touch.tile);
      }
      this.buyAt(this.hover);
    }
  }

  private touchUp(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    const touch = this.touch;
    if (!touch || touch.id !== e.pointerId) return;
    this.touch = null;
    const tile = this.tileAt(e) ?? this.hover;
    switch (this.ui.tool) {
      case "select":
        if (!touch.panning) this.pick(e);
        break;
      case "track": {
        // Shown with its price, and laid when Build is pressed. A tap with no drag lays nothing, and drops what was shown.
        const start = this.trackStart;
        this.trackStart = null;
        this.proposal = start && tile && (start.x !== tile.x || start.y !== tile.y) ? { tool: "track", start, end: tile } : null;
        break;
      }
      case "station":
        if (tile) this.proposal = { tool: "station", start: tile, end: tile };
        break;
      case "signal":
        this.placeSignal(tile);
        break;
      case "business":
        this.placeBusiness(tile);
        break;
      case "land":
        if (!this.buying) this.buyAt(touch.tile);
        break;
      case "train":
        this.placeTrain(tile);
        break;
      case "bulldoze":
        if (!this.bulldozing) this.bulldozeAt(touch.tile);
        break;
    }
    this.endBulldoze();
    this.endBuying();
    // There is no hover without a finger down, so leave no cursor behind.
    this.hover = null;
  }

  /** Drops whatever the tool finger was about to do. */
  private cancelTouch(): void {
    this.touch = null;
    this.trackStart = null;
    this.endBulldoze();
    this.endBuying();
    this.hover = null;
  }

  private onCancel(e: PointerEvent): void {
    if (e.pointerType === "mouse") {
      this.pan = null;
      this.endBulldoze();
      this.endBuying();
      this.trackStart = null;
      return;
    }
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (this.touch?.id === e.pointerId) this.cancelTouch();
  }

  /** Midpoint, spread and angle of the first two fingers down. */
  private pinchNow(): { x: number; y: number; spread: number; angle: number } | null {
    const [a, b] = this.touches.values();
    if (!a || !b) return null;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  private onMove(e: PointerEvent): void {
    if (e.pointerType !== "mouse") {
      this.touchMove(e);
      return;
    }
    if (this.pan) {
      const cam = this.renderer.camera.position;
      cam.x += e.clientX - this.pan.x;
      cam.y += e.clientY - this.pan.y;
      this.pan = { x: e.clientX, y: e.clientY };
      return;
    }
    this.hover = this.tileAt(e);
    this.pointer = { x: e.clientX, y: e.clientY, until: Infinity };
    if (this.bulldozing) this.bulldozeAt(this.hover);
    if (this.buying) this.buyAt(this.hover);
  }

  private onUp(e: PointerEvent): void {
    if (e.pointerType !== "mouse") {
      this.touchUp(e);
      return;
    }
    this.pan = null;
    this.endBulldoze();
    this.endBuying();
    if (e.button !== 0 || this.ui.tool !== "track" || !this.trackStart) return;
    this.finishTrack(this.tileAt(e) ?? this.hover);
  }

  private bulldozeAt(tile: { x: number; y: number } | null): void {
    if (!tile) return;
    const index = this.world.index(tile.x, tile.y);
    if (index === this.lastBulldozed) return;
    this.lastBulldozed = index;
    const business = this.world.businesses.find((b) => b.id === this.world.businessOf[index]);
    const value = business && this.world.money !== null ? this.world.businessValue(business) : null;
    const before = this.world.money;
    const result = this.world.bulldoze(tile.x, tile.y, this.bulldozed);
    if (!result.ok) {
      this.refuse(result.reason);
      return;
    }
    if (result.value !== "nothing") this.bulldozed = true;
    if ((result.value === "track" || result.value === "station") && before !== null) this.refunded += this.world.money! - before;
    if (result.value === "plot" && before !== null) {
      this.landSold += this.world.money! - before;
      this.plotsSold++;
    }
    if (result.value === "plot" && this.ui.selection?.kind === "plot") this.select(null);
    if (result.value === "business" && business) {
      this.say(`Sold the ${BUSINESSES[business.kind].name.toLowerCase()}${value === null ? "" : ` for ${formatMoney(value)}`}`);
      this.sound.play("coin");
      if (this.ui.selection?.kind === "business") this.select(null);
    }
    if (result.value !== "nothing") this.sound.play("bulldoze");
    if (result.value === "station" && this.ui.selection?.kind === "station") this.select(null);
  }

  private pick(e: PointerEvent): void {
    // A finger has no hover: a tap on a status marker or a waiting crowd shows what it means for a while.
    if (e.pointerType !== "mouse") this.pointer = { x: e.clientX, y: e.clientY, until: performance.now() + TAP_TIP_MS };
    // A status marker floats above the map: tapping it opens what it stands over.
    const marker = this.renderer.markerAt(this.localAt(e.clientX, e.clientY));
    if (marker) {
      this.select(marker);
      return;
    }
    const g = this.gridAt(e);
    // A fingertip is wider than a mouse pointer: it reaches FINGER_REACH screen pixels round, at any zoom.
    const finger = e.pointerType !== "mouse";
    const far = this.localAt(e.clientX + FINGER_REACH, e.clientY);
    const reach = finger ? Math.max(PICK_RADIUS, Math.hypot(toGrid(far.x, far.y).x - g.x, toGrid(far.x, far.y).y - g.y)) : PICK_RADIUS;
    let best: { id: number; dist: number } | null = null;
    for (const train of this.world.trains) {
      if (train.status === "away") continue;
      for (let i = 0; i < train.cars; i++) {
        const c = pointBehindHead(this.world.width, this.renderer.motion.drawn(train), (i + 0.5) * CAR_LENGTH);
        const dist = Math.hypot(c.x - g.x, c.y - g.y);
        if (dist < reach && (!best || dist < best.dist)) best = { id: train.id, dist };
      }
    }
    // The rival's trains by the same rule; one of yours as near wins.
    let rival: number | null = null;
    for (const train of this.world.rivalTrains) {
      for (let i = 0; i < train.cars; i++) {
        const c = pointBehindHead(this.world.width, this.renderer.motion.drawn(train), (i + 0.5) * CAR_LENGTH);
        const dist = Math.hypot(c.x - g.x, c.y - g.y);
        if (dist < reach && (!best || dist < best.dist)) {
          best = null;
          rival = dist;
          break;
        }
      }
    }
    if (rival !== null) {
      this.select({ kind: "rival", id: 0 });
      return;
    }
    if (best) {
      this.select({ kind: "train", id: best.id });
      return;
    }
    const tile = this.world.index(Math.floor(g.x), Math.floor(g.y));
    // A tile is never both platform and yard, so the larger is the station on it, if any; a finger also
    // picks a station on a tile beside the one it touched, when it touched none.
    const stationAt = (t: number) => (t >= 0 ? Math.max(this.world.stationOf[t]!, this.world.yardOf[t]!) : -1);
    let stationId = stationAt(tile);
    if (finger && stationId < 0 && tile >= 0) {
      const near = [N, E, S, W].map((d) => stationAt(this.world.neighbor(tile, d))).filter((id) => id >= 0);
      if (near.length > 0) stationId = near[0]!;
    }
    const factoryId = tile >= 0 ? this.world.factoryOf[tile]! : -1;
    const townId = tile >= 0 ? this.world.buildingOf[tile]! : -1;
    const businessId = tile >= 0 ? this.world.businessOf[tile]! : -1;
    const plotId = tile >= 0 ? this.world.plotOf[tile]! : -1;
    this.select(
      businessId >= 0
        ? { kind: "business", id: businessId }
        : plotId >= 0
        ? { kind: "plot", id: plotId }
        : stationId >= 0
        ? { kind: "station", id: stationId }
        : factoryId >= 0
          ? { kind: "factory", id: factoryId }
          : townId >= 0
            ? { kind: "town", id: townId }
            : tile >= 0 && this.world.rivalAt(tile)
              ? { kind: "rival", id: 0 }
              : null,
    );
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  }

  private zoomAt(clientX: number, clientY: number, factor: number): void {
    const cam = this.renderer.camera;
    const rect = this.canvas.getBoundingClientRect();
    const screen = { x: clientX - rect.left, y: clientY - rect.top };
    const before = cam.toLocal(screen);
    const scale = Math.min(MAX_ZOOM, Math.max(this.minZoom(), cam.scale.x * factor));
    cam.scale.set(scale);
    cam.position.set(screen.x - before.x * scale, screen.y - before.y * scale);
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const key = keyOf(e);
    // Letting go always stops the map, wherever the focus has gone since the key went down.
    if (!down) {
      this.keys.delete(key);
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
    if (key in PAN_KEYS && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.keys.add(key);
      e.preventDefault();
      return;
    }
    if ((key === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey) || (key === "u" && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault();
      this.undo();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    const tool = TOOL_KEYS[key];
    if (tool) {
      this.setTool(tool);
    } else if (key === "n") {
      // N opens the Trains list; with it open, N again picks Buy a train. Neither where trains are kept back.
      if (!offers(this.world, "train")) return;
      if (this.ui.selection?.kind === "trains") this.setTool("train");
      else this.select({ kind: "trains", id: 0 });
    } else if (key === "m") {
      this.sound.setMuted(!this.sound.muted);
    } else if (key === "r") {
      this.ui.stationTurn = (this.ui.stationTurn + 1) % STATION_TURNS.length;
    } else if (key === LEVEL_KEY && this.ui.tool === "track") {
      this.ui.trackMode = this.ui.trackMode === "level" ? "track" : "level";
    } else if (key === " ") {
      this.ui.paused = !this.ui.paused;
      e.preventDefault();
    } else if (key === "escape") {
      this.setTool("select");
      this.select(null);
    } else if (key === "+" || key === "=" || key === "-") {
      const rect = this.canvas.getBoundingClientRect();
      this.zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, key === "-" ? 1 / 1.2 : 1.2);
    } else if (key === "," || key === "<" || key === "." || key === ">") {
      this.rotate(key === "," || key === "<" ? -1 : 1);
    }
  }
}
