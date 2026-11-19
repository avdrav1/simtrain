import { Container, Graphics, Rectangle, type Renderer as PixiRenderer, Text } from "pixi.js";
import { type Dir, E, N, S, W, bit, edgesOf, opposite } from "../sim/dir";
import { metalBuyers } from "../sim/buyers";
import { CARGOES, type Cargo, FACTORY_CATCHMENT, FACTORY_SIZE, type Factory, factoryCargo, stockText } from "../sim/industry";
import { MODELS } from "../sim/models";
import { CAR_LENGTH, type Train, WAGON_CAPACITY, pointBehindHead, segPoint } from "../sim/train";
import { INTERCHANGE_REACH, type Station, type Town, type World } from "../sim/world";
import { type MarkerSpot, type MarkerTarget, Markers } from "./markers";
import { drawBuilding, drawBusiness } from "./buildings";
import { BUSINESSES, BUSINESS_REACH } from "../sim/business";
import { NIGHT_TINT, daylight, multiply, skyTint } from "./daylight";
import { BARE, type Leaves, type Season, iced, mix, seasonAt, seasonal, snowCapped } from "./seasons";
import { minuteOfDay } from "../sim/time";
import { USES } from "../sim/growth";
import { TILE_H, TILE_W, fromView, project, setView, toScreen, toView, viewBox, viewDir, viewTurns } from "./iso";
import { Effects, LABEL_FONT } from "./effects";
import { BRASS, ENGINE_LOOKS, ENGINE_SLOT, type BoxFill, type EngineDetail, engineBoxes, engineFrame, engineWheels } from "./engines";
import { CARGO_COLORS, CUBE_COLORS } from "./colors";
import { CROWD_CALM, CROWD_LEAVING, CROWD_RESTLESS } from "./figures";
import { TrainMotion } from "./motion";
import { People } from "./people";
import { CANOPY_HEIGHT, CANOPY_POST, Lights } from "./lights";
import { drawPetitions } from "./offers";
import { wornIron } from "../sim/era";
import { drawRivalStations, drawRivalTrack } from "./rival";

export interface Overlay {
  hover: number | null;
  preview: number[];
  previewValid: boolean;
  /** A station about to be placed: its platform tiles and, for a freight station, its yard, drawn as a ghost station. */
  previewStation?: { platform: number[]; yard: number[]; freight: boolean } | null;
  /** Outline each town's and factory's catchment, so the player can see where a station will count. */
  showCatchments: boolean;
  /** Shade the open land near the player's passenger stations, where businesses can go. */
  showBusinessLand: boolean;
  /** A track drag, tile by tile in order, drawn as a ghost of the line it would lay. */
  previewPath: ReadonlyArray<readonly [number, number]>;
  /** What the preview would cost, or why it can't be built, shown beside its far end (or beside the cursor's tile). */
  previewLabel: string | null;
  selectedTrainId: number | null;
  selectedStationId: number | null;
  selectedFactoryId: number | null;
  selectedPlotId: number | null;
  /** Where the pointer rests, or a finger last tapped, in the camera's pixels: a status marker there shows what it means. */
  pointer: Pt | null;
  /** A finger is down: the price goes well above what it would build, out from under the fingertip. */
  liftLabel?: boolean;
  /** A station just added to a timetable, outlined in a pulse; `t` runs from 0 to 1 over the pulse. */
  flash?: { stationId: number; t: number } | null;
}

type Pt = { x: number; y: number };

/** The gold a station just added to a timetable flashes in. */
const FLASH_COLOR = 0xffd34d;
/** Screen pixels a price goes up above what it would build while a finger is down, clear of the fingertip. */
const LABEL_LIFT = 64;
/** Screen pixels the price tag keeps from the edges of the screen, and the widest it gets before its lines wrap. */
const LABEL_MARGIN = 8;
const LABEL_WRAP = 340;
/** Screen pixels tall of the ▲ marking each hill a track drag climbs. */
const HILL_MARK = 7;

/** Zoomed out beyond this, town names stop shrinking; beyond the second, station names are hidden. */
const LABEL_ZOOM = 0.6;
const STATION_LABEL_ZOOM = 0.3;
/** Zoomed in this far, engines show their wheels, domes and cowcatchers and coaches their windows; out past the second, an engine is two plain boxes. */
const ENGINE_DETAIL_ZOOM = 1.4;
const ENGINE_SIMPLE_ZOOM = 0.7;
/** Screen pixels round the view a train may be and still be drawn: its height, and a curve bowing out past its ends. */
const TRAIN_CULL_MARGIN = 64;
/** Tiles along each side of a block of the map, drawn and shown on its own. */
const CHUNK = 16;
/** Pixels the tallest thing on a tile (a city block, a chimney) may stand above it. */
const OBJECT_RISE = 160;
/** Longest side of a picture of the whole map, in pixels. */
const MAX_PICTURE = 4096;
const TERRAIN_CODE: Record<string, number> = { grass: 1, water: 2, forest: 3, hill: 4, mountain: 5, rock: 6, marsh: 7 };

interface Chunk {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ground: Graphics;
  objects: Graphics;
  night: Graphics;
  /** Fingerprints of what was last drawn, so unchanged blocks aren't drawn again. */
  groundSig: number;
  objectSig: number;
  nightDirty: boolean;
  /** Its extent on the map, in the camera's pixels, for culling. */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Previews: what can be built, what can't, and spans that will be bridges. */
const PREVIEW_OK = 0xffffff;
const PREVIEW_BAD = 0xff4d4d;
/** A station's ghost: a station house on its platform (a goods shed on a freight yard), walls and roof. */
const GHOST_HOUSE_WALL = 0xe6d8b8;
const GHOST_HOUSE_ROOF = 0x9a4f3c;
const GHOST_SHED_WALL = 0xa8875a;
const GHOST_SHED_ROOF = 0x5b5247;
const PREVIEW_BRIDGE = 0xffb300;
/** Open land where a business could go, shaded while the Business tool is on. */
const BUSINESS_LAND = 0xf2b134;
/** The player's plots of land: the business-land gold, with wooden stakes at the corners. */
const PLOT_COLOR = 0xf2b134;
const PLOT_STAKE = 0x7a5a3c;
const GRASS = [0x6fae4f, 0x69a84b, 0x74b354];
const WATER = [0x3b78c4, 0x3772bd, 0x407fcb];
const FOREST_FLOOR = 0x4f8a3a;
const HILL_GROUND = [0x86b35a, 0x8ab85f, 0x7fae55];
const HILL_TOP = 0x9cc46b;
const MOUNTAIN_GROUND = 0x8a8072;
const MOUNTAIN_LIGHT = 0xa39886;
const MOUNTAIN_DARK = 0x6d6457;
const SNOW = 0xf2f4f6;
const SNOW_SHADE = 0xd3d9df;
const ROCK_GROUND = [0x7fa45c, 0x84a861];
const STONE = 0x9a9a94;
const STONE_DARK = 0x77776f;
const MARSH_GROUND = [0x5d7a4c, 0x587546];
const REED = 0x8a8f4e;
const PORTAL = 0x2a2622;
const PORTAL_RIM = 0x9b9284;
/** Evergreen firs, the same all year; broadleaf trees take their colours from the season. */
const FIR: Leaves = [0x2e6128, 0x3f7a34];
const BALLAST = 0x8c8174;
const BRIDGE_DECK = 0x7a5a3c;
const BRIDGE_EDGE = 0x55402b;
const BRIDGE_PIER = 0x8d8a84;
const SLEEPER = 0x5a4636;
const RAIL = 0xd4d7dc;
/** Worn iron rails. */
const RUST_RAIL = 0xb5653a;
/** The railway's main line: dark cinder ballast edged in the grey of the railway's own trains, and darker sleepers, so it reads apart from the player's track. */
const MAIN_LINE_BALLAST = 0x4c4743;
const MAIN_LINE_EDGE = 0x8a96a3;
const MAIN_LINE_SLEEPER = 0x2b2420;
const PLATFORM = 0xbdb9ad;
const PLATFORM_EDGE = 0x8f8b80;
const FREIGHT_PLATFORM = 0xb8a582;
const YARD = 0x9a917c;
const YARD_EDGE = 0x7a7262;
const FACTORY_WALL_LIGHT = 0xb0704f;
const FACTORY_WALL_DARK = 0x8a5238;
const FACTORY_ROOF = 0x5d636b;
const CHIMNEY_LIGHT = 0x9a9ea5;
const CHIMNEY_DARK = 0x767b82;
const CHIMNEY_TOP = 0x3d4247;
/** The molten top of a blast furnace, bright by day and night. */
const FURNACE_GLOW = 0xe8742a;
/** A closed factory's walls: weathered grey, with no chimney. */
const CLOSED_WALL_LIGHT = 0x8d8a86;
const CLOSED_WALL_DARK = 0x6b6864;
const MATERIALS = 0xc9a46b;
/** Materials are drawn as plain white cubes, as in A-Train: one per this many tonnes, rounded up. */
const TONNES_PER_CUBE = 10;
/** Cube edge, in tiles, and height, in pixels. */
const CUBE_SIZE = 0.3;
const CUBE_HEIGHT = 10;
const CUBE_EDGE = 0x8f979f;
/** Where cubes sit in a yard tile: a 2×2 grid, stacked in layers. */
const CUBE_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [0.28, 0.28],
  [0.72, 0.28],
  [0.28, 0.72],
  [0.72, 0.72],
];
/** Pixels above a platform's centre that its name sits, clear of a full stockpile behind it. */
const STATION_LABEL_RISE = 50;
const TOWN_OUTLINE = 0xfff2c4;
/** The dark edge under every catchment outline, so cream, orange and blue read on snow, grass and sand alike. */
const OUTLINE_SHADOW = 0x1b1f24;
const FACTORY_OUTLINE = 0xffb562;
const DEPOT_OUTLINE = 0x9ecbff;
/** An upgraded station's canopy over its platform: grey for a waiting room, warm for a concourse; and its posts. */
const CANOPY_WAITING_ROOM = 0x8fa3b3;
const CANOPY_CONCOURSE = 0xc9a66b;
/** Pixel height of a car body above the rails. */
const CAR_HEIGHT = 7;
/** Freight wagons are open and lower than passenger cars. */
const WAGON_HEIGHT = 4;
/** How far, in tiles from its entry edge, an exit's last track tile is drawn: on past the map edge. */
const EXIT_OVERHANG = 1.8;
const CAR_HALF_WIDTH = 0.2;
const CAR_GAP = 0.08;
/** How far each rail sits from the track centreline, in tiles. */
const RAIL_OFFSET = 0.1;

/** Cheap per-tile hash so ground colour varies without storing anything. */
function tileNoise(tile: number): number {
  let h = Math.imul(tile ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) % 997;
}

function shade(color: number, factor: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((color & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

/**
 * The tile rectangle (x1, y1 exclusive) a town's catchment square covers: its centre tile and
 * World.catchment tiles each way, which grows with the town.
 */
export function catchmentRect(world: World, town: Town): { x0: number; y0: number; x1: number; y1: number } {
  const r = world.catchment(town);
  return { x0: town.x - r, y0: town.y - r, x1: town.x + r + 1, y1: town.y + r + 1 };
}

/**
 * Draws the world in isometric projection. Static layers (terrain, track, stations) are rebuilt only
 * when World.version changes, buildings also when World.buildingsVersion does; trains, stockpiles
 * and the tool overlay are redrawn every frame.
 */
export class Renderer {
  readonly camera = new Container();
  /** The ground, in blocks (see Chunk). */
  private readonly terrainLayer = new Container();
  private readonly stationLayer = new Graphics();
  private readonly trackLayer = new Graphics();
  /** The player's plots of land, on the ground. */
  private readonly plotLayer = new Graphics();
  /** Trees and houses. Tall things only hide what is behind them, so they sit above all flat layers. */
  /** Open land where a business could go, on the ground under trees and buildings; drawn every frame while the Business tool is on. */
  private readonly landLayer = new Graphics();
  private readonly objectLayer = new Container();
  /**
   * The same trees, buildings and factories drawn for the night: darkened, with lit windows. It fades
   * in over the day's drawing as night falls, so windows light up while the order of things in front
   * and behind stays right. Drawn only when needed.
   */
  private readonly nightObjectLayer = new Container();
  /** The map in blocks of CHUNK×CHUNK tiles, back to front: each drawn on its own, and only when on screen. */
  private readonly chunks: Chunk[] = [];
  /**
   * The evening's lights: when each building's windows come on, the filter that fades the night
   * drawing in as one picture while dusk or dawn lasts (plain alpha would fade each shape on its
   * own, so buildings behind would show through the ones in front) and lights the windows in their
   * turn, and the platform lamps (see lights.ts).
   */
  private readonly lights: Lights;
  /** Whether the map darkens at night; the Game menu turns it off. */
  nightShading = true;
  /** Whether the land changes through the year; Settings turns it off, leaving it summer. */
  seasons = true;
  /**
   * The intro's scenery: no names, status badges or takings over the map, and a fixed look (game time for
   * season and light), or with `time` null the game's own (the intro over a saved game). Null in a game.
   */
  scenery: { time: number | null } | null = null;
  /** The season the static layers were last drawn for. */
  private season: Season = seasonAt(0, false);
  /** Stockpiled materials; redrawn every frame because stock changes without World.version moving. */
  private readonly materialLayer = new Graphics();
  private readonly overlayLayer = new Graphics();
  /** Riders waiting on platforms; redrawn every frame. */
  private readonly crowdLayer = new Graphics();
  private readonly trainLayer = new Graphics();
  private readonly labelLayer = new Container();
  /** The cost of the track or building previewed, beside it; kept the same size whatever the zoom. */
  private readonly previewText = new Text({
    text: "",
    style: { fontFamily: LABEL_FONT, fontSize: 15, fontWeight: "700", fill: 0xffffff, stroke: { color: 0x1b1f24, width: 5 } },
  });
  private drawnVersion = -1;
  private drawnBuildings = -1;
  /** World.wornCount the track was drawn for: rust shows as iron wears. */
  private drawnWorn = 0;
  /** The selection changed: only the stations, which show the selected one, need drawing again. */
  private selectionDirty = false;
  /** Town names (and their people) keep a readable size however far out the map is zoomed; station names hide when far out. */
  private townLabels: Text[] = [];
  /** Each town's people under its name, and the figure it shows; it follows the town every frame. */
  private peopleLabels: Array<{ town: Town; label: Text; shown: number }> = [];
  private stationLabels: Text[] = [];
  /** Stockpile labels under each freight station; their text follows the stock every frame. */
  private stockLabels: Array<{ station: Station; label: Text }> = [];
  /** What is wrong at towns, stations and factories, as badges by their names. */
  private readonly markers: Markers;
  /** Where each status marker goes (keyed `kind:id`), and a count of the times they were placed. */
  private markerSpots = new Map<string, MarkerSpot>();
  private markersPlaced = 0;
  /** Brief things on the map: takings rising over stations, above the map and its names. */
  private readonly effects: Effects;
  /** Riders walking between their town and its platforms, and getting off trains (see people.ts). */
  private readonly people: People;
  /** Whether the game is paused, and how fast it runs: people walking on real time stand still with it, and hurry when it is sped up. */
  paused = false;
  speed = 1;
  /** Trains drawn between the sim's steps, so they glide rather than jump (see motion.ts); main.ts feeds it. */
  readonly motion = new TrainMotion();

  constructor(private readonly world: World) {
    this.effects = new Effects(world);
    this.people = new People(world);
    this.lights = new Lights(world);
    this.markers = new Markers(world);
    this.camera.addChild(
      this.terrainLayer,
      this.stationLayer,
      this.trackLayer,
      this.plotLayer,
      this.landLayer,
      this.objectLayer,
      this.nightObjectLayer,
      this.effects.sites,
      this.materialLayer,
      this.crowdLayer,
      this.people.layer,
      this.effects.walkers,
      this.lights.lampLayer,
      this.overlayLayer,
      this.trainLayer,
      this.labelLayer,
      this.markers.layer,
      // Above the names, so a float rising through a station's name can be read.
      this.effects.floats,
      this.previewText,
    );
    this.previewText.anchor.set(0, 1);
    const { width, height } = world;
    setView(0, width, height);
    for (let cy = 0; cy < height; cy += CHUNK) {
      for (let cx = 0; cx < width; cx += CHUNK) {
        this.chunks.push({
          x0: cx,
          y0: cy,
          x1: Math.min(width, cx + CHUNK),
          y1: Math.min(height, cy + CHUNK),
          ground: new Graphics(),
          objects: new Graphics(),
          night: new Graphics(),
          groundSig: -1,
          objectSig: -1,
          nightDirty: true,
          minX: 0,
          maxX: 0,
          minY: 0,
          maxY: 0,
        });
      }
    }
    this.layoutChunks();
  }

  /** Lights windows in their turn at dusk where the map is drawn with WebGL (see Lights.stage). */
  stageLights(webgl: boolean): void {
    this.lights.stage(webgl);
  }

  /** Quarter turns clockwise the map is turned on screen, 0–3. */
  get turns(): number {
    return viewTurns();
  }

  /** Turns the map to be seen from another side: `turns` quarter turns clockwise from its own way up. */
  rotate(turns: number): void {
    setView(turns, this.world.width, this.world.height);
    this.layoutChunks();
    this.invalidate();
  }

  /** Puts the blocks where the view shows them, back to front, to be drawn afresh. */
  private layoutChunks(): void {
    for (const c of this.chunks) {
      const corners = [toScreen(c.x0, c.y0), toScreen(c.x1, c.y0), toScreen(c.x1, c.y1), toScreen(c.x0, c.y1)];
      c.minX = Math.min(...corners.map((p) => p.x));
      c.maxX = Math.max(...corners.map((p) => p.x));
      // Trees, buildings and chimneys stand up above their tiles.
      c.minY = Math.min(...corners.map((p) => p.y)) - OBJECT_RISE;
      c.maxY = Math.max(...corners.map((p) => p.y));
      c.groundSig = -1;
      c.objectSig = -1;
      c.nightDirty = true;
    }
    // Nearer blocks overlap farther ones, as tiles do within a block.
    const near = (c: Chunk) => viewBox(c.x0, c.y0, c.x1, c.y1);
    this.chunks.sort((a, b) => {
      const [p, q] = [near(a), near(b)];
      return p.x0 + p.y0 - (q.x0 + q.y0) || p.x0 - q.x0;
    });
    this.terrainLayer.removeChildren();
    this.objectLayer.removeChildren();
    this.nightObjectLayer.removeChildren();
    for (const c of this.chunks) {
      this.terrainLayer.addChild(c.ground);
      this.objectLayer.addChild(c.objects);
      this.nightObjectLayer.addChild(c.night);
    }
  }

  /** The part of the map on screen, in world pixels, widened by `margin` screen pixels all round. */
  private viewRect(margin = 0): { left: number; top: number; right: number; bottom: number } {
    const scale = this.camera.scale.x || 1;
    const left = -this.camera.x / scale - margin / scale;
    const top = -this.camera.y / scale - margin / scale;
    return { left, top, right: left + (window.innerWidth + 2 * margin) / scale, bottom: top + (window.innerHeight + 2 * margin) / scale };
  }

  /** Shows only the blocks on screen, and draws a block's night picture the first time it is needed. */
  private cull(night: boolean): void {
    const { left, top, right, bottom } = this.viewRect();
    for (const c of this.chunks) {
      const visible = c.maxX >= left && c.minX <= right && c.maxY >= top && c.minY <= bottom;
      c.ground.visible = visible;
      c.objects.visible = visible;
      c.night.visible = visible && night;
      if (visible && night && c.nightDirty) {
        this.drawObjectsInto(c.night, c, NIGHT_TINT);
        c.nightDirty = false;
      }
    }
  }

  private tileCorners(tile: number): Pt[] {
    const x = tile % this.world.width;
    const y = Math.floor(tile / this.world.width);
    return [toScreen(x, y), toScreen(x + 1, y), toScreen(x + 1, y + 1), toScreen(x, y + 1)];
  }

  render(overlay: Overlay): void {
    const scenery = this.scenery;
    const season = scenery?.time != null ? seasonAt(scenery.time, true) : seasonAt(this.world.time, this.seasons);
    if (season.month !== this.season.month) {
      // A new month: the ground and everything on it take its colours.
      this.season = season;
      this.invalidate();
    }
    // A town whose lighting changed has its night drawing redone (drawn when next on screen).
    this.lights.plan.refresh(this.world, (x0, y0, x1, y1) => {
      for (const c of this.chunks) if (c.x0 < x1 && c.x1 > x0 && c.y0 < y1 && c.y1 > y0) c.nightDirty = true;
    });
    if (this.drawnVersion !== this.world.version || this.drawnWorn !== this.world.wornCount) {
      this.drawnWorn = this.world.wornCount;
      this.drawGround();
      this.drawObjects();
      this.drawStations(overlay.selectedStationId);
      this.drawTrack();
      this.drawPlots();
      this.drawnVersion = this.world.version;
      this.drawnBuildings = this.world.buildingsVersion;
      this.selectionDirty = false;
    } else if (this.drawnBuildings !== this.world.buildingsVersion) {
      this.drawObjects();
      this.drawnBuildings = this.world.buildingsVersion;
    }
    if (this.selectionDirty) {
      this.drawStations(overlay.selectedStationId);
      this.selectionDirty = false;
    }
    const zoom = this.camera.scale.x || 1;
    this.drawSky(zoom);
    // Scenery is a picture: no names, status badges or takings over it.
    for (const layer of [this.labelLayer, this.markers.layer, this.effects.floats]) if (layer.visible === (scenery !== null)) layer.visible = scenery === null;
    this.drawMaterials();
    this.people.frame(performance.now(), zoom, this.paused, this.speed);
    this.drawCrowds();
    this.people.update(this.viewRect(128));
    this.drawSignals();
    this.drawOverlay(overlay);
    drawPetitions(this.overlayLayer, this.world, zoom);
    this.drawTrains(overlay.selectedTrainId, zoom);
    this.effects.update(performance.now(), zoom);
    const grow = zoom < LABEL_ZOOM ? LABEL_ZOOM / zoom : 1;
    for (const label of this.townLabels) if (label.scale.x !== grow) label.scale.set(grow);
    for (const label of this.stationLabels) label.visible = zoom >= STATION_LABEL_ZOOM;
    this.markers.update(this.markerSpots, this.markersPlaced, zoom, grow, zoom >= STATION_LABEL_ZOOM, overlay.pointer);
    for (const people of this.peopleLabels) {
      const now = this.world.population(people.town);
      if (now === people.shown) continue;
      people.shown = now;
      people.label.text = `${now.toLocaleString("en-US")} people`;
    }
    for (const { station, label } of this.stockLabels) {
      const text = stockText(station.stock);
      if (label.text !== text) label.text = text;
      label.visible = text !== "";
    }
  }

  /** The town, station or factory whose status marker is at `p`, in the camera's pixels, if any. */
  markerAt(p: Pt): MarkerTarget | undefined {
    const zoom = this.camera.scale.x || 1;
    return this.markers.targetAt(p, zoom < LABEL_ZOOM ? LABEL_ZOOM / zoom : 1);
  }

  /**
   * Shades the map for the time of day: the ground, track, stations, materials, riders and trains
   * take the sky's tint, and the night drawing of the buildings fades in. Tool previews and labels
   * stay as they are, so they can be read at night.
   */
  private drawSky(zoom: number): void {
    // The intro's scenery keeps its own fixed hour and month whatever the settings; a game follows its clock.
    const fixed = this.scenery?.time ?? null;
    const minute = minuteOfDay(fixed ?? this.world.time);
    const month = fixed !== null ? seasonAt(fixed, true).month : this.season.month;
    const light = fixed !== null || this.nightShading ? daylight(minute, month) : 1;
    this.lights.setClock(minute, month);
    this.shadeFor(light);
    this.lights.update(light, this.viewRect(128), zoom);
  }

  /** Shades the map for `light`, from 0 at night to 1 by day (see drawSky). */
  private shadeFor(light: number): void {
    const tint = skyTint(light);
    for (const layer of [this.terrainLayer, this.stationLayer, this.trackLayer, this.plotLayer, this.objectLayer, this.materialLayer, this.crowdLayer, this.effects.walkers, this.trainLayer]) {
      if (layer.tint !== tint) layer.tint = tint;
    }
    // People walking take the tint in their colours, so riders getting off can take less of it.
    this.people.sky(tint);
    const dark = 1 - light;
    this.cull(dark > 0);
    this.nightObjectLayer.visible = dark > 0;
    const fading = dark > 0 && dark < 1;
    const filter = fading ? this.lights.filterFor(dark) : null;
    if ((this.nightObjectLayer.filters?.[0] ?? null) !== filter) this.nightObjectLayer.filters = filter ? [filter] : [];
    this.objectLayer.visible = dark < 1;
  }

  /**
   * The whole map as a picture, in daylight, without tool previews or the moment's effects: drawn at
   * full size, or smaller to keep it within MAX_PICTURE pixels a side. The view is put back as it was;
   * the next render() shows only the blocks on screen again and shades them for the hour.
   */
  picture(pixi: PixiRenderer): HTMLCanvasElement {
    const { x, y } = this.camera.position;
    const scale = this.camera.scale.x;
    const hidden = [this.overlayLayer, this.landLayer, this.previewText, this.effects.floats, this.effects.sites, this.effects.walkers, this.people.layer, this.lights.lampLayer, this.markers.tip].filter((d) => d.visible);
    this.camera.position.set(0, 0);
    this.camera.scale.set(1);
    for (const d of hidden) d.visible = false;
    // Daylight first: shading culls the blocks to the screen, and every block is wanted.
    this.shadeFor(1);
    for (const c of this.chunks) {
      c.ground.visible = true;
      c.objects.visible = true;
      c.night.visible = false;
    }
    this.objectLayer.visible = true;
    this.nightObjectLayer.visible = false;
    for (const label of this.townLabels) label.scale.set(1);
    for (const label of this.stationLabels) label.visible = true;
    // Every platform's crowd, standing still, not just the ones on screen; the next frame draws them as before.
    this.drawCrowds(true);
    this.drawSignals();
    const { width, height } = this.world;
    const corners = [toScreen(0, 0), toScreen(width, 0), toScreen(width, height), toScreen(0, height)];
    const left = Math.min(...corners.map((p) => p.x)) - 40;
    const right = Math.max(...corners.map((p) => p.x)) + 40;
    const top = Math.min(...corners.map((p) => p.y)) - OBJECT_RISE - 60;
    const bottom = Math.max(...corners.map((p) => p.y)) + 40;
    const frame = new Rectangle(left, top, right - left, bottom - top);
    const resolution = Math.min(1, MAX_PICTURE / Math.max(frame.width, frame.height));
    const canvas = pixi.extract.canvas({ target: this.camera, frame, resolution, clearColor: "#1a2229" }) as HTMLCanvasElement;
    this.camera.position.set(x, y);
    this.camera.scale.set(scale);
    for (const d of hidden) d.visible = true;
    return canvas;
  }

  /** Forces every static layer to redraw next frame. */
  invalidate(): void {
    this.drawnVersion = -1;
    this.drawnBuildings = -1;
  }

  /** The selection changed: redraw what shows it. */
  invalidateSelection(): void {
    this.selectionDirty = true;
  }

  /** Redraws the ground of the blocks whose terrain has changed. */
  private drawGround(): void {
    const { width, terrain } = this.world;
    for (const c of this.chunks) {
      let sig = 0x811c9dc5 ^ (this.season.month + 2);
      for (let y = c.y0; y < c.y1; y++) {
        for (let x = c.x0; x < c.x1; x++) sig = Math.imul(sig ^ TERRAIN_CODE[terrain[y * width + x]!]!, 16777619);
      }
      if (sig === c.groundSig) continue;
      c.groundSig = sig;
      const g = c.ground.clear();
      for (let y = c.y0; y < c.y1; y++) {
        for (let x = c.x0; x < c.x1; x++) {
          const tile = y * width + x;
          const n = tileNoise(tile);
          const kind = terrain[tile];
          const color =
            kind === "water"
              ? iced(WATER[n % 3]!, this.season)
              : seasonal(
                  kind === "forest"
                    ? FOREST_FLOOR
                    : kind === "hill"
                      ? HILL_GROUND[n % 3]!
                      : kind === "mountain"
                        ? MOUNTAIN_GROUND
                        : kind === "rock"
                          ? ROCK_GROUND[n % 2]!
                          : kind === "marsh"
                            ? MARSH_GROUND[n % 2]!
                            : GRASS[n % 3]!,
                  this.season,
                  n,
                );
          g.poly(this.tileCorners(tile)).fill(color);
        }
      }
    }
  }

  /** Trees, houses and factories: redraws the blocks where any have changed. */
  drawObjects(): void {
    const { width, terrain, buildingOf, buildingLevel, buildingUse, businessOf, factoryOf } = this.world;
    for (const c of this.chunks) {
      let sig = 0x811c9dc5 ^ (this.season.month + 2);
      for (let y = c.y0; y < c.y1; y++) {
        for (let x = c.x0; x < c.x1; x++) {
          const t = y * width + x;
          sig = Math.imul(sig ^ TERRAIN_CODE[terrain[t]!]!, 16777619);
          sig = Math.imul(sig ^ (buildingOf[t]! >= 0 ? (buildingLevel[t]! + 1) * 4 + buildingUse[t]! : 0), 16777619);
          sig = Math.imul(sig ^ businessOf[t]!, 16777619);
          sig = Math.imul(sig ^ factoryOf[t]!, 16777619);
          const factory = this.world.factories[factoryOf[t]! - 1];
          sig = Math.imul(sig ^ (factory ? (factory.closed ? 0 : factory.level) : 0), 16777619);
          sig = Math.imul(sig ^ (this.occupied(t) ? 1 : 0), 16777619);
        }
      }
      if (sig === c.objectSig) continue;
      c.objectSig = sig;
      this.drawObjectsInto(c.objects, c);
      c.nightDirty = true;
    }
  }

  /** Whether track, a platform or a yard is on `tile`. */
  private occupied(tile: number): boolean {
    return this.world.track[tile] !== 0 || this.world.stationOf[tile] !== -1 || this.world.yardOf[tile] !== -1;
  }

  /**
   * Draws a block's trees, buildings and factories into `layer`, back-to-front in diagonal order as
   * the view shows them, so nearer ones overlap farther ones; darkened by `nightTint` for the night
   * drawing. Buildings and businesses are drawn in view space, so their lit faces face the viewer
   * whichever way the map is turned.
   */
  private drawObjectsInto(layer: Graphics, chunk: Chunk, nightTint?: number): void {
    const { width, terrain } = this.world;
    const paint = nightTint === undefined ? (c: number) => c : (c: number) => multiply(c, nightTint);
    const objects = layer.clear();
    const businesses = new Map(this.world.businesses.map((b) => [b.id, b]));
    const { x0, y0, x1, y1 } = viewBox(chunk.x0, chunk.y0, chunk.x1, chunk.y1);
    for (let diag = x0 + y0; diag <= x1 + y1 - 2; diag++) {
      for (let vx = Math.max(x0, diag - (y1 - 1)); vx <= Math.min(x1 - 1, diag - y0); vx++) {
        const vy = diag - vx;
        const g = fromView(vx + 0.5, vy + 0.5);
        const x = Math.floor(g.x);
        const y = Math.floor(g.y);
        const tile = y * width + x;
        const business = businesses.get(this.world.businessOf[tile]!);
        if (business) {
          // Drawn once, at its nearest tile, so it overlaps everything behind its whole footprint.
          const size = BUSINESSES[business.kind].size;
          const b = viewBox(business.x, business.y, business.x + size, business.y + size);
          if (vx === b.x1 - 1 && vy === b.y1 - 1) drawBusiness(objects, b.x0, b.y0, business.kind, this.season, nightTint, nightTint === undefined ? undefined : this.lights.plan.lampFor(tile));
          continue;
        }
        if (this.world.buildingOf[tile]! >= 0) {
          drawBuilding(objects, vx, vy, tile, this.world.buildingLevel[tile]!, USES[this.world.buildingUse[tile]!]!, this.season, nightTint, nightTint === undefined ? undefined : this.lights.plan.lampFor(tile));
          continue;
        }
        const factory = this.world.factories[this.world.factoryOf[tile]! - 1];
        if (factory) {
          // Drawn once, at its nearest tile, so it overlaps everything behind its whole footprint.
          const f = viewBox(factory.x, factory.y, factory.x + FACTORY_SIZE, factory.y + FACTORY_SIZE);
          if (vx === f.x1 - 1 && vy === f.y1 - 1) this.drawFactory(objects, factory, paint);
          continue;
        }
        const ground = terrain[tile];
        if (ground === "mountain") {
          this.drawPeak(objects, x, y, tile, paint);
          continue;
        }
        // Hill, rock and marsh keep their ground colour under track and stations, but nothing that would hide them.
        if ((ground === "hill" || ground === "rock" || ground === "marsh") && this.occupied(tile)) continue;
        if (ground === "hill") {
          drawMound(objects, x, y, tileNoise(tile), (c) => paint(seasonal(c, this.season, tileNoise(tile))));
          continue;
        }
        if (ground === "rock") {
          drawStones(objects, x, y, tileNoise(tile), paint);
          continue;
        }
        if (ground === "marsh") {
          drawReeds(objects, x, y, tileNoise(tile), (c) => paint(seasonal(c, this.season, tileNoise(tile))));
          continue;
        }
        if (ground !== "forest") continue;
        const n = tileNoise(tile);
        const { leaves, blossom } = this.season;
        for (const [i, [ox, oy]] of (
          [
            [0.3, 0.35],
            [0.7, 0.4],
            [0.45, 0.72],
          ] as const
        ).entries()) {
          const base = toScreen(x + ox + ((n % 7) - 3) * 0.02, y + oy);
          const h = 14 + (n % 5);
          // Two trees in five are broadleaf, which turn with the seasons; the rest are evergreen firs.
          const pick = (n * (i + 3) + i) % 5;
          const tone: Leaves = pick >= 2 ? FIR : blossom && pick === 0 ? blossom : leaves[(n + i) % leaves.length]!;
          const [dark, light] = tone;
          // Bare branches make a slimmer tree than leaves do.
          const half = tone === BARE ? 4 : 6;
          objects.poly([base.x - half, base.y, base.x + half, base.y, base.x, base.y - h]).fill(paint(dark));
          objects.poly([base.x, base.y, base.x + half, base.y, base.x, base.y - h]).fill(paint(light));
          if (this.season.snow < 0.4) continue;
          // Snow on the top of the tree.
          const top = { x: base.x, y: base.y - h };
          const edge = (dx: number) => ({ x: top.x + dx * half * 0.4, y: top.y + h * 0.4 });
          const [l, r] = [edge(-1), edge(1)];
          objects.poly([l.x, l.y, r.x, r.y, top.x, top.y]).fill(paint(snowCapped(dark, this.season)));
          objects.poly([top.x, l.y, r.x, r.y, top.x, top.y]).fill(paint(snowCapped(light, this.season)));
        }
      }
    }
  }

  /**
   * An axis-aligned box from grid corner (x0, y0) to (x1, y1), standing `base` pixels up and `h` tall.
   * Only the two walls facing the viewer are visible: the view's south-west and south-east.
   */
  private drawBox(g: Graphics, x0: number, y0: number, x1: number, y1: number, base: number, h: number, colors: [number, number, number]): void {
    const [light, dark, roof] = colors;
    const v = viewBox(x0, y0, x1, y1);
    const north = project(v.x0, v.y0);
    const east = project(v.x1, v.y0);
    const south = project(v.x1, v.y1);
    const west = project(v.x0, v.y1);
    const lo = base;
    const hi = base + h;
    g.poly([west.x, west.y - lo, south.x, south.y - lo, south.x, south.y - hi, west.x, west.y - hi]).fill(light);
    g.poly([south.x, south.y - lo, east.x, east.y - lo, east.x, east.y - hi, south.x, south.y - hi]).fill(dark);
    g.poly([north.x, north.y - hi, east.x, east.y - hi, south.x, south.y - hi, west.x, west.y - hi]).fill(roof);
  }

  /**
   * A mountain tile: a rocky peak, snow-capped where it is tallest. Where a tunnel comes out of it,
   * the portal is drawn on that side: under the peak at the back, over it at the front.
   */
  private drawPeak(g: Graphics, x: number, y: number, tile: number, paint: (c: number) => number): void {
    const n = tileNoise(tile);
    const h = 26 + (n % 17);
    const v = viewBox(x, y, x + 1, y + 1);
    const west = project(v.x0, v.y1);
    const south = project(v.x1, v.y1);
    const east = project(v.x1, v.y0);
    const north = project(v.x0, v.y0);
    const apex = toScreen(x + 0.5 + ((n % 5) - 2) * 0.04, y + 0.5);
    apex.y -= h;
    const portals = this.portals(tile);
    for (const p of portals) if (p.back) this.drawPortal(g, x, y, p.dir, paint);
    // Back faces show only past the peak's shoulders; the two faces towards the viewer, lit and shaded.
    g.poly([north.x, north.y, east.x, east.y, apex.x, apex.y]).fill(paint(MOUNTAIN_LIGHT));
    g.poly([north.x, north.y, west.x, west.y, apex.x, apex.y]).fill(paint(MOUNTAIN_DARK));
    g.poly([west.x, west.y, south.x, south.y, apex.x, apex.y]).fill(paint(MOUNTAIN_DARK));
    g.poly([south.x, south.y, east.x, east.y, apex.x, apex.y]).fill(paint(MOUNTAIN_LIGHT));
    if (h > this.season.capFrom) {
      const cap = (p: { x: number; y: number }) => ({ x: apex.x + (p.x - apex.x) * this.season.cap, y: apex.y + (p.y - apex.y) * this.season.cap });
      const [cw, cs, ce] = [cap(west), cap(south), cap(east)];
      g.poly([cw.x, cw.y, cs.x, cs.y, apex.x, apex.y]).fill(paint(SNOW_SHADE));
      g.poly([cs.x, cs.y, ce.x, ce.y, apex.x, apex.y]).fill(paint(SNOW));
    }
    for (const p of portals) if (!p.back) this.drawPortal(g, x, y, p.dir, paint);
  }

  /** The sides of a mountain tile where a tunnel's track comes out onto open ground. */
  private portals(tile: number): Array<{ dir: Dir; back: boolean }> {
    const mask = this.world.track[tile]!;
    if (mask === 0) return [];
    const out: Array<{ dir: Dir; back: boolean }> = [];
    for (const d of [N, E, S, W] as const) {
      if ((mask & bit(d)) === 0) continue;
      const beyond = this.world.neighbor(tile, d);
      if (beyond >= 0 && this.world.terrain[beyond] === "mountain") continue;
      // Sides the view has at its north and west face away from the viewer.
      const facing = viewDir(d);
      out.push({ dir: d, back: facing === N || facing === W });
    }
    return out;
  }

  /** A tunnel mouth: a dark arch in a stone rim, standing on the tile edge `dir`. */
  private drawPortal(g: Graphics, x: number, y: number, dir: Dir, paint: (c: number) => number): void {
    const [ax, ay, bx, by] =
      dir === N ? [x + 0.25, y, x + 0.75, y] : dir === S ? [x + 0.25, y + 1, x + 0.75, y + 1] : dir === E ? [x + 1, y + 0.25, x + 1, y + 0.75] : [x, y + 0.25, x, y + 0.75];
    const a = toScreen(ax, ay);
    const b = toScreen(bx, by);
    const rise = 16;
    const rim = 3;
    g.poly([a.x - rim, a.y + 1, b.x + rim, b.y + 1, b.x + rim, b.y - rise - rim, a.x - rim, a.y - rise - rim]).fill(paint(PORTAL_RIM));
    g.poly([a.x, a.y, b.x, b.y, b.x, b.y - rise + 3, (a.x + b.x) / 2, (a.y + b.y) / 2 - rise, a.x, a.y - rise + 3]).fill(paint(PORTAL));
  }

  /**
   * A factory over its whole footprint, by kind. A mine is a headframe over its shaft, a winding
   * shed and spoil heaps of what it digs, more of them at each level. A steel works is a long shed
   * with a blast furnace at its front corner and a stack on its roof per level. Anything else is a
   * brick shed, taller at each level, with a chimney a level along its back edge as the view shows it.
   * A closed one keeps its weathered grey walls and has no chimney, stack or headframe.
   */
  private drawFactory(g: Graphics, factory: Factory, paint: (c: number) => number): void {
    const inset = 0.12;
    const closed = factory.closed;
    const walls: [number, number, number] = [
      paint(closed ? CLOSED_WALL_LIGHT : FACTORY_WALL_LIGHT),
      paint(closed ? CLOSED_WALL_DARK : FACTORY_WALL_DARK),
      paint(snowCapped(FACTORY_ROOF, this.season)),
    ];
    const chimney: [number, number, number] = [paint(CHIMNEY_LIGHT), paint(CHIMNEY_DARK), paint(CHIMNEY_TOP)];
    // Laid out in view space, so the back edge and front corner are the ones the viewer sees.
    const v = viewBox(factory.x, factory.y, factory.x + FACTORY_SIZE, factory.y + FACTORY_SIZE);
    switch (factory.kind) {
      case "colliery":
      case "coalMine":
      case "ironMine": {
        const spoil = paint(CARGO_COLORS[factoryCargo(factory, this.world)][1]);
        // Spoil heaps from the back corner out along the two back edges, one more at each level.
        const heaps: Array<[number, number]> = [
          [0.45, 0.45],
          [1.05, 0.35],
          [0.35, 1.05],
          [1.6, 0.4],
        ];
        for (const [hx, hy] of heaps.slice(0, Math.max(1, factory.level))) this.drawCone(g, v.x0 + hx, v.y0 + hy, 0.3, 16, spoil);
        if (!closed) this.drawHeadframe(g, v.x0 + 1.4, v.y0 + 1.0, paint(CHIMNEY_DARK));
        // The winding shed: one tile wide, along the front of the footprint.
        this.drawViewBox(g, v.x0 + inset, v.y1 - 1 + inset, v.x1 - inset, v.y1 - inset, 0, 12, walls);
        return;
      }
      case "steelWorks": {
        const height = 22 + 5 * (factory.level - 1);
        // A long shed over the back of the footprint, leaving the front corner for the furnace.
        this.drawViewBox(g, v.x0 + inset, v.y0 + inset, v.x1 - inset, v.y0 + 1.15, 0, height, walls);
        if (closed) return;
        for (let i = 0; i < factory.level; i++) {
          const x0 = v.x0 + inset + 0.15 + 0.4 * i;
          this.drawViewBox(g, x0, v.y0 + inset + 0.15, x0 + 0.24, v.y0 + inset + 0.39, height, 38, chimney);
        }
        this.drawFurnace(g, v.x1 - inset - 0.32, v.y1 - inset - 0.32, paint);
        return;
      }
      default: {
        const height = 16 + 5 * (factory.level - 1);
        this.drawViewBox(g, v.x0 + inset, v.y0 + inset, v.x1 - inset, v.y1 - inset, 0, height, walls);
        if (closed) return;
        for (let i = 0; i < factory.level; i++) {
          this.drawViewBox(g, v.x0 + inset + 0.15 + 0.4 * i, v.y0 + inset + 0.15, v.x0 + inset + 0.45 + 0.4 * i, v.y0 + inset + 0.45, height, 22, chimney);
        }
      }
    }
  }

  /** `drawBox` for a box given in view space. */
  private drawViewBox(g: Graphics, vx0: number, vy0: number, vx1: number, vy1: number, base: number, h: number, colors: [number, number, number]): void {
    const a = fromView(vx0, vy0);
    const b = fromView(vx1, vy1);
    this.drawBox(g, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), base, h, colors);
  }

  /** A heap of spoil `h` pixels high, `r` tiles across its foot, centred on view point (vx, vy). */
  private drawCone(g: Graphics, vx: number, vy: number, r: number, h: number, color: number): void {
    const p = project(vx, vy);
    // A circle of r tiles on the ground shows as an ellipse this wide and deep.
    const rx = r * TILE_W * Math.SQRT1_2;
    const ry = r * TILE_H * Math.SQRT1_2;
    g.ellipse(p.x, p.y, rx, ry).fill(color);
    g.poly([p.x - rx, p.y, p.x, p.y + ry, p.x + rx, p.y, p.x, p.y - h]).fill(color);
  }

  /** A pit headframe over view point (vx, vy): two posts leaning together, the winding wheel on top. */
  private drawHeadframe(g: Graphics, vx: number, vy: number, color: number): void {
    const p = project(vx, vy);
    const top = { x: p.x, y: p.y - 34 };
    const spread = 0.28;
    const left = project(vx - spread, vy + spread);
    const right = project(vx + spread, vy - spread);
    g.moveTo(left.x, left.y).lineTo(top.x, top.y).lineTo(right.x, right.y).stroke({ width: 2.5, color });
    // A cross-brace halfway up, and the rope down the shaft.
    g.moveTo((left.x + top.x) / 2, (left.y + top.y) / 2)
      .lineTo((right.x + top.x) / 2, (right.y + top.y) / 2)
      .stroke({ width: 1.5, color });
    g.moveTo(top.x, top.y).lineTo(p.x, p.y).stroke({ width: 1, color });
    g.circle(top.x, top.y - 4, 4).stroke({ width: 1.5, color });
  }

  /** A blast furnace on view point (vx, vy): a cylinder 0.22 tiles round and 30 pixels high, glowing on top. */
  private drawFurnace(g: Graphics, vx: number, vy: number, paint: (c: number) => number): void {
    const p = project(vx, vy);
    const rx = 0.22 * TILE_W * Math.SQRT1_2;
    const ry = 0.22 * TILE_H * Math.SQRT1_2;
    const h = 30;
    g.ellipse(p.x, p.y, rx, ry).fill(paint(CHIMNEY_DARK));
    g.rect(p.x - rx, p.y - h, rx, h).fill(paint(CHIMNEY_LIGHT));
    g.rect(p.x, p.y - h, rx, h).fill(paint(CHIMNEY_DARK));
    g.ellipse(p.x, p.y - h, rx, ry).fill(FURNACE_GLOW);
  }

  private drawStations(selectedId: number | null): void {
    const g = this.stationLayer.clear();
    for (const label of this.labelLayer.removeChildren()) label.destroy();
    this.townLabels = [];
    this.peopleLabels = [];
    this.stationLabels = [];
    this.stockLabels = [];
    // Status markers sit left of station and factory names, and above town names.
    const spots = new Map<string, MarkerSpot>();
    const besideName = (label: Text, lift: number): MarkerSpot => ({ x: label.x - label.width / 2 - 12, y: label.y - lift, lift: 0, grows: false });
    for (const factory of this.world.factories) {
      const anchor = toScreen(factory.x + FACTORY_SIZE / 2, factory.y + FACTORY_SIZE / 2);
      const label = new Text({
        text: factory.closed ? `${factory.name} (closed)` : factory.name,
        style: { fontFamily: LABEL_FONT, fontSize: 14, fontWeight: "700", fill: FACTORY_OUTLINE, stroke: { color: 0x1b1f24, width: 5 } },
      });
      label.anchor.set(0.5, 1);
      // Above the shed, which stands taller at each level.
      label.position.set(anchor.x, anchor.y - 50 - 5 * (factory.level - 1));
      this.labelLayer.addChild(label);
      this.stationLabels.push(label);
      spots.set(`factory:${factory.id}`, besideName(label, 10));
    }
    const connected = new Set(this.world.goal?.connected ?? []);
    for (const town of this.world.towns) {
      const done = connected.has(town.id);
      const anchor = toScreen(town.x + 0.5, town.y + 0.5);
      const label = new Text({
        text: done ? `✓ ${town.name}` : town.name,
        style: {
          fontFamily: LABEL_FONT,
          fontSize: 16,
          fontWeight: "700",
          fill: done ? 0x9dff9d : 0xfff2c4,
          stroke: { color: 0x1b1f24, width: 5 },
        },
      });
      label.anchor.set(0.5, 1);
      label.position.set(anchor.x, anchor.y - 34);
      this.labelLayer.addChild(label);
      this.townLabels.push(label);
      // Where the service dot always sat: as high again above the name as the name above the town, rising as the name grows.
      spots.set(`town:${town.id}`, { x: anchor.x, y: anchor.y - 34, lift: 34, grows: true });
      const people = new Text({
        text: `${this.world.population(town).toLocaleString("en-US")} people`,
        style: { fontFamily: LABEL_FONT, fontSize: 13, fontWeight: "600", fill: 0xe8e8e8, stroke: { color: 0x1b1f24, width: 4 } },
      });
      people.anchor.set(0.5, 0);
      people.position.set(anchor.x, anchor.y - 33);
      this.labelLayer.addChild(people);
      this.townLabels.push(people);
      this.peopleLabels.push({ town, label: people, shown: this.world.population(town) });
    }
    /** Screen boxes of the station names placed so far. */
    const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    for (const station of this.world.stations.values()) {
      const selected = station.id === selectedId;
      for (const tile of station.tiles) {
        // An exit is plain line running off the map, not a platform; it only shows when selected.
        if (station.exit !== null) {
          if (selected) g.poly(this.tileCorners(tile)).stroke({ width: 2, color: 0xffffff });
          continue;
        }
        g.poly(this.tileCorners(tile))
          .fill(station.kind === "freight" ? FREIGHT_PLATFORM : PLATFORM)
          .stroke({ width: selected ? 2 : 1, color: selected ? 0xffffff : PLATFORM_EDGE });
      }
      for (const tile of station.yard) {
        g.poly(this.tileCorners(tile))
          .fill(YARD)
          .stroke({ width: selected ? 2 : 1, color: selected ? 0xffffff : YARD_EDGE });
      }
      const mid = station.tiles[Math.floor(station.tiles.length / 2)]!;
      const anchor = toScreen((mid % this.world.width) + 0.5, Math.floor(mid / this.world.width) + 0.5);
      const label = new Text({
        text: station.name,
        style: { fontFamily: LABEL_FONT, fontSize: 13, fontWeight: "600", fill: 0xffffff, stroke: { color: 0x1b1f24, width: 4 } },
      });
      label.anchor.set(0.5, 1);
      // High enough to clear a full stockpile stacked behind the platform, and higher still if
      // that would cover the name of a station alongside (an interchange next to its depot).
      const half = Math.max(label.width, 60) / 2;
      const tall = station.kind === "freight" ? 32 : 16;
      let rise = STATION_LABEL_RISE;
      const clash = () =>
        placed.some(
          (b) => anchor.x - half < b.x1 && anchor.x + half > b.x0 && anchor.y - rise - tall < b.y1 && anchor.y - rise > b.y0,
        );
      while (clash()) rise += 16;
      placed.push({ x0: anchor.x - half, x1: anchor.x + half, y0: anchor.y - rise - tall, y1: anchor.y - rise });
      label.position.set(anchor.x, anchor.y - rise);
      this.labelLayer.addChild(label);
      spots.set(`station:${station.id}`, besideName(label, 9));
      if (station.kind !== "freight") continue;
      const stock = new Text({
        text: "",
        style: { fontFamily: LABEL_FONT, fontSize: 12, fontWeight: "700", fill: MATERIALS, stroke: { color: 0x1b1f24, width: 4 } },
      });
      // Above the name: below the platform it would run into factory labels.
      stock.anchor.set(0.5, 1);
      stock.position.set(anchor.x, anchor.y - rise - 16);
      this.labelLayer.addChild(stock);
      this.stockLabels.push({ station, label: stock });
    }
    this.stationLabels.push(...drawRivalStations(g, this.labelLayer, this.world));
    this.markerSpots = spots;
    this.markersPlaced++;
  }

  /** Each plot: its tile inset a little, edged in gold, with a stake at each corner. */
  private drawPlots(): void {
    const g = this.plotLayer.clear();
    for (const plot of this.world.plots) {
      const corners = this.tileCorners(plot.tile);
      const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
      const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
      const inset = corners.map((p) => ({ x: p.x + (cx - p.x) * 0.12, y: p.y + (cy - p.y) * 0.12 }));
      g.poly(inset).fill({ color: PLOT_COLOR, alpha: 0.22 }).stroke({ width: 1.5, color: PLOT_COLOR, alpha: 0.9 });
      for (const p of inset) g.moveTo(p.x, p.y).lineTo(p.x, p.y - 5).stroke({ width: 2, color: PLOT_STAKE });
    }
  }

  private drawTrack(): void {
    const g = this.trackLayer.clear();
    const { width, track } = this.world;
    const pieces: Array<{ tile: number; entry: Dir; exit: Dir; to: number }> = [];
    for (let tile = 0; tile < track.length; tile++) {
      // Inside a tunnel the track can't be seen.
      if (this.world.terrain[tile] === "mountain") continue;
      const edges = edgesOf(track[tile]!);
      if (edges.length === 1) {
        const station = this.world.stations.get(this.world.stationOf[tile]!);
        // A straight piece extrapolates linearly past t = 1, so an exit's line carries on past the map edge.
        const offMap = station?.exit === opposite(edges[0]!) && this.world.neighbor(tile, station.exit) < 0;
        // Otherwise a dead end: half a tile of track ending at a buffer stop.
        pieces.push({ tile, entry: edges[0]!, exit: opposite(edges[0]!), to: offMap ? EXIT_OVERHANG : 0.5 });
      }
      for (let i = 0; i < edges.length; i++) {
        for (let j = i + 1; j < edges.length; j++) pieces.push({ tile, entry: edges[i]!, exit: edges[j]!, to: 1 });
      }
    }
    // The railway's pieces: on the main line, and at a crossing only the piece running along it, not the player's across.
    const mainLine = this.world.mainLine;
    const along = (tile: number, d: Dir) => {
      const n = this.world.neighbor(tile, d);
      return n < 0 || mainLine.has(n);
    };
    const railway = (p: { tile: number; entry: Dir; exit: Dir }) =>
      mainLine.has(p.tile) && (track[p.tile] !== 0b1111 || (along(p.tile, p.entry) && along(p.tile, p.exit)));
    const samples = pieces.map((p) => {
      const pts: Array<{ p: Pt; n: Pt }> = [];
      const steps = p.entry === opposite(p.exit) ? 2 : 8;
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * p.to;
        const a = segPoint(width, p, Math.max(0, t - 0.01));
        const b = segPoint(width, p, Math.min(Math.max(1, p.to), t + 0.01));
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        pts.push({ p: segPoint(width, p, t), n: { x: -(b.y - a.y) / len, y: (b.x - a.x) / len } });
      }
      return { piece: p, pts, railway: railway(p) };
    });

    const polyline = (pts: Pt[]) => {
      const first = toScreen(pts[0]!.x, pts[0]!.y);
      g.moveTo(first.x, first.y);
      for (const q of pts.slice(1)) {
        const s = toScreen(q.x, q.y);
        g.lineTo(s.x, s.y);
      }
    };

    // Bridges: a timber deck on stone piers under the track wherever it crosses water.
    for (let tile = 0; tile < track.length; tile++) {
      if (track[tile] === 0 || this.world.terrain[tile] !== "water") continue;
      const x = tile % width;
      const y = Math.floor(tile / width);
      const alongX = (track[tile]! & (bit(E) | bit(W))) !== 0;
      const [x0, x1, y0, y1] = alongX ? [x, x + 1, y + 0.18, y + 0.82] : [x + 0.18, x + 0.82, y, y + 1];
      const v = viewBox(x0, y0, x1, y1);
      const corners = [project(v.x0, v.y0), project(v.x1, v.y0), project(v.x1, v.y1), project(v.x0, v.y1)];
      // A pier under the middle of the span, down into the water.
      const mid = toScreen(x + 0.5, y + 0.5);
      g.poly([mid.x - 4, mid.y, mid.x + 4, mid.y, mid.x + 4, mid.y + 12, mid.x - 4, mid.y + 12]).fill(BRIDGE_PIER);
      // The deck's near edge, then its top.
      const near = v.x1 - v.x0 > v.y1 - v.y0 ? [corners[3]!, corners[2]!] : [corners[1]!, corners[2]!];
      g.poly(corners.flatMap((c) => [c.x, c.y])).fill(BRIDGE_DECK);
    }

    // The rival's line first: where yours crosses it, your piece lies on top.
    drawRivalTrack(g, this.world);
    for (const { pts } of samples.filter((s) => s.railway)) polyline(pts.map((q) => q.p));
    g.stroke({ width: 14, color: MAIN_LINE_EDGE, cap: "round", join: "round" });
    for (const { pts } of samples.filter((s) => s.railway)) polyline(pts.map((q) => q.p));
    g.stroke({ width: 10, color: MAIN_LINE_BALLAST, cap: "round", join: "round" });
    for (const { pts } of samples.filter((s) => !s.railway)) polyline(pts.map((q) => q.p));
    g.stroke({ width: 11, color: BALLAST, cap: "round", join: "round" });

    for (const main of [false, true]) {
      for (const { pts } of samples.filter((s) => s.railway === main)) {
        for (let s = 0; s < pts.length; s += pts.length > 3 ? 2 : 1) {
          const { p, n } = pts[s]!;
          const a = toScreen(p.x + n.x * 0.17, p.y + n.y * 0.17);
          const b = toScreen(p.x - n.x * 0.17, p.y - n.y * 0.17);
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        }
        if (pts.length === 3) {
          // Straight pieces only sample their ends; add sleepers between.
          const mid = pts[1]!;
          for (const f of [-0.25, 0.25]) {
            const dir = { x: mid.n.y, y: -mid.n.x };
            const c = { x: mid.p.x + dir.x * f, y: mid.p.y + dir.y * f };
            const a = toScreen(c.x + mid.n.x * 0.17, c.y + mid.n.y * 0.17);
            const b = toScreen(c.x - mid.n.x * 0.17, c.y - mid.n.y * 0.17);
            g.moveTo(a.x, a.y).lineTo(b.x, b.y);
          }
        }
      }
      g.stroke({ width: 2.5, color: main ? MAIN_LINE_SLEEPER : SLEEPER });
    }

    // Worn iron, once the steel rails card has come, rusts until it is relaid (see sim/era.ts).
    const worn = new Set(wornIron(this.world));
    for (const rust of [false, true]) {
      for (const side of [1, -1]) {
        for (const { piece, pts } of samples) {
          if (worn.has(piece.tile) !== rust) continue;
          polyline(pts.map(({ p, n }) => ({ x: p.x + n.x * RAIL_OFFSET * side, y: p.y + n.y * RAIL_OFFSET * side })));
        }
      }
      g.stroke({ width: 1.5, color: rust ? RUST_RAIL : RAIL });
    }

    for (const { piece, pts } of samples) {
      if (piece.to >= 1) continue;
      const { p, n } = pts[pts.length - 1]!;
      const a = toScreen(p.x + n.x * 0.2, p.y + n.y * 0.2);
      const b = toScreen(p.x - n.x * 0.2, p.y - n.y * 0.2);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    g.stroke({ width: 4, color: 0xc0392b });
  }

  /**
   * A canopy over an upgraded station's platform, and riders waiting on a platform as figures, in
   * proportion to how full it is (a full platform shows MAX_FIGURES), coloured by how long the longest
   * has waited: green, then amber, then red as they near giving up, or when some have just given up.
   * The figures stand in fixed slots, and the hour's riders walk there from town (see people.ts);
   * only platforms on screen are drawn. Each town's service shows in its status marker (see
   * markers.ts), which also says what a crowd means when pointed at. `whole` draws every platform's
   * crowd, all standing, for a picture of the map.
   */
  private drawCrowds(whole = false): void {
    const g = this.crowdLayer.clear();
    // A roof over each platform tile of an upgraded station, on two posts at its front corners.
    for (const station of this.world.stations.values()) {
      if (station.kind !== "passenger" || station.level < 1) continue;
      const color = station.level === 1 ? CANOPY_WAITING_ROOM : CANOPY_CONCOURSE;
      for (const tile of station.tiles) {
        const corners = this.tileCorners(tile);
        const front = [...corners].sort((a, b) => b.y - a.y).slice(0, 2);
        for (const p of front) g.moveTo(p.x, p.y).lineTo(p.x, p.y - CANOPY_HEIGHT);
        g.stroke({ width: 2, color: CANOPY_POST });
        g.poly(corners.flatMap((p) => [p.x, p.y - CANOPY_HEIGHT])).fill({ color, alpha: 0.85 });
      }
    }
    const crowds: typeof this.markers.crowds = [];
    const view = this.viewRect(64);
    for (const station of this.world.stations.values()) {
      if (station.kind !== "passenger" || station.waiting.length === 0) continue;
      // Off screen, nobody need be drawn: the platform's ends, and the figures standing up from it.
      const a = this.tileCorners(station.tiles[0]!);
      const b = this.tileCorners(station.tiles[station.tiles.length - 1]!);
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const corners of [a, b]) {
        for (const p of corners) {
          x0 = Math.min(x0, p.x);
          x1 = Math.max(x1, p.x);
          y0 = Math.min(y0, p.y);
          y1 = Math.max(y1, p.y);
        }
      }
      if (!whole && (x1 < view.left || x0 > view.right || y1 < view.top || y0 - 20 > view.bottom)) continue;
      const count = this.world.waitingAt(station);
      const waited = (this.world.time - station.waiting[0]!.since) / this.world.patience(station);
      const lost = this.effects.recentlyLost(station.id, performance.now());
      const color = waited >= 0.8 || lost ? CROWD_LEAVING : waited < 0.5 ? CROWD_CALM : CROWD_RESTLESS;
      // What the figures mean, for pointing at them: how many wait and how close they are to giving up.
      const riders = `${count.toLocaleString("en-US")} ${count === 1 ? "rider" : "riders"}`;
      const mood = lost ? `${riders} waiting; some just gave up` : waited >= 0.8 ? `${riders} waiting, about to give up` : waited < 0.5 ? `${riders} waiting for a train` : `${riders} waiting, growing impatient`;
      const crowd = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, text: count >= this.world.waitingRoom(station) ? `${mood}. Platform full` : mood };
      this.people.drawStanding(g, station, color, crowd, whole);
      if (crowd.x0 <= crowd.x1) crowds.push(crowd);
    }
    this.markers.crowds = crowds;
  }

  /** Each signal as a post beside the track with a lamp: red while a train is in the track it guards. */
  private drawSignals(): void {
    const g = this.crowdLayer;
    const w = this.world.width;
    for (const tile of this.world.signals) {
      const [x, y] = [tile % w, Math.floor(tile / w)];
      // Beside the track, on the side nearer the viewer.
      const v = viewBox(x, y, x + 1, y + 1);
      const alongViewX = ((this.world.track[tile]! & 0b1010) !== 0) === (viewTurns() % 2 === 0);
      const p = alongViewX ? project(v.x0 + 0.5, v.y0 + 0.85) : project(v.x0 + 0.85, v.y0 + 0.5);
      g.rect(p.x - 1, p.y - 16, 2, 16).fill(0x3a3f45);
      g.roundRect(p.x - 3.5, p.y - 24, 7, 10, 2).fill(0x22262b);
      g.circle(p.x, p.y - 19, 2.5).fill(this.world.signalRed(tile) ? 0xff4b3e : 0x4dff6a);
    }
  }

  private drawOverlay(overlay: Overlay): void {
    const g = this.overlayLayer.clear();
    // White for what can be built, red for what can't: both stand out on grass, woods and water alike.
    const color = overlay.previewValid ? PREVIEW_OK : PREVIEW_BAD;
    const ghost = overlay.previewStation;
    if (ghost) this.drawGhostStation(g, ghost, overlay.previewValid);
    for (const tile of ghost ? [] : overlay.preview) {
      g.poly(this.tileCorners(tile))
        .fill({ color, alpha: overlay.previewValid ? 0.2 : 0.35 })
        .stroke({ width: 1.5, color, alpha: 0.9 });
    }
    this.drawGhostTrack(g, overlay);
    // Never thinner on screen than at zoom 1, so outlines stay readable zoomed out.
    const zoom = this.camera.scale.x || 1;
    const px = 1 / Math.min(1, zoom);
    const outline = (x0: number, y0: number, x1: number, y1: number, color: number) => {
      const corners = [toScreen(x0, y0), toScreen(x1, y0), toScreen(x1, y1), toScreen(x0, y1)];
      g.poly(corners).stroke({ width: 5 * px, color: OUTLINE_SHADOW, alpha: 0.45 });
      g.poly(corners).stroke({ width: 2.5 * px, color, alpha: 0.95 });
    };
    const factoryCatchment = (f: Factory) => {
      const reach = FACTORY_CATCHMENT;
      outline(f.x - reach, f.y - reach, f.x + FACTORY_SIZE + reach, f.y + FACTORY_SIZE + reach, FACTORY_OUTLINE);
    };
    // Drawn each frame from the town as it stands, so a square steps out as soon as the town grows past it.
    const townCatchment = (town: Town) => {
      const r = catchmentRect(this.world, town);
      // A grown square by the edge stops at it, not out over the dark beyond the map.
      outline(Math.max(0, r.x0), Math.max(0, r.y0), Math.min(this.world.width, r.x1), Math.min(this.world.height, r.y1), TOWN_OUTLINE);
    };
    // Where a freight station takes materials from the railway's depot.
    const depotReach = (depot: Station) => {
      const xs = depot.tiles.map((t) => t % this.world.width);
      const ys = depot.tiles.map((t) => Math.floor(t / this.world.width));
      const r = INTERCHANGE_REACH;
      outline(Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + 1 + r, Math.max(...ys) + 1 + r, DEPOT_OUTLINE);
    };
    if (overlay.showCatchments) {
      for (const town of this.world.towns) townCatchment(town);
      for (const factory of this.world.factories) if (!factory.closed) factoryCatchment(factory);
      for (const depot of this.world.depots()) depotReach(depot);
    }
    const land = this.landLayer.clear();
    if (overlay.showBusinessLand) {
      const { width } = this.world;
      const shaded = new Set<number>();
      for (const station of this.world.stations.values()) {
        if (station.kind !== "passenger" || station.townId === null || station.tiles.some((t) => this.world.mainLine.has(t))) continue;
        for (const t of station.tiles) {
          const sx = t % width;
          const sy = Math.floor(t / width);
          for (let oy = -BUSINESS_REACH; oy <= BUSINESS_REACH; oy++) {
            for (let ox = -BUSINESS_REACH; ox <= BUSINESS_REACH; ox++) {
              if (Math.hypot(ox, oy) > BUSINESS_REACH) continue;
              const tile = this.world.index(sx + ox, sy + oy);
              if (tile < 0 || shaded.has(tile) || !this.world.isOpenLand(tile)) continue;
              shaded.add(tile);
              land.poly(this.tileCorners(tile)).fill({ color: BUSINESS_LAND, alpha: 0.35 });
            }
          }
        }
      }
    }
    // A selected factory shows its catchment even when the Station tool is not drawing them all.
    const selected = this.world.factories.find((f) => f.id === overlay.selectedFactoryId);
    if (selected && !selected.closed && !overlay.showCatchments) factoryCatchment(selected);
    // A steel works, or a yard collecting from it, outlines where its metal sells (see metalBuyers).
    const yard = overlay.selectedStationId === null ? undefined : this.world.stations.get(overlay.selectedStationId);
    const works = selected?.kind === "steelWorks" ? selected : yard && this.world.worksOf(yard);
    if (works && !overlay.showCatchments) {
      for (const buyer of metalBuyers(this.world, works)) {
        if (buyer.town) townCatchment(buyer.town);
        if (buyer.depot) depotReach(buyer.depot);
      }
    }
    const plot = this.world.plots.find((p) => p.id === overlay.selectedPlotId);
    if (plot) g.poly(this.tileCorners(plot.tile)).stroke({ width: 2, color: 0xffffff });
    if (overlay.hover !== null) {
      g.poly(this.tileCorners(overlay.hover)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.8 });
    }
    this.drawFlash(g, overlay.flash ?? null);
  }

  /** A stop just added to a timetable: its platform (and yard) washed in gold and outlined, beating three times and fading out. */
  private drawFlash(g: Graphics, flash: { stationId: number; t: number } | null): void {
    const station = flash ? this.world.stations.get(flash.stationId) : undefined;
    if (!flash || !station) return;
    const beat = 0.5 - 0.5 * Math.cos(flash.t * Math.PI * 2 * 3);
    const fade = 1 - flash.t * flash.t;
    for (const tile of [...station.tiles, ...station.yard]) {
      g.poly(this.tileCorners(tile))
        .fill({ color: FLASH_COLOR, alpha: 0.35 * beat * fade })
        .stroke({ width: 2 + 2 * beat, color: FLASH_COLOR, alpha: (0.5 + 0.5 * beat) * fade });
    }
  }

  /**
   * A station about to be placed, drawn as a pale station rather than tiles like a track preview: its platform
   * (and a freight station's yard, in the yard's colour) with a station house on the middle of the platform, or a
   * goods shed on the middle of the yard, all edged white, or tinted red where it can't go.
   */
  private drawGhostStation(g: Graphics, ghost: NonNullable<Overlay["previewStation"]>, valid: boolean): void {
    const paint = (c: number) => (valid ? c : mix(c, PREVIEW_BAD, 0.55));
    const edge = valid ? PREVIEW_OK : PREVIEW_BAD;
    const floor = (tiles: number[], fill: number) => {
      for (const tile of tiles) {
        g.poly(this.tileCorners(tile)).fill({ color: paint(fill), alpha: 0.7 }).stroke({ width: 1.5, color: edge, alpha: 0.9 });
      }
    };
    floor(ghost.platform, ghost.freight ? FREIGHT_PLATFORM : PLATFORM);
    floor(ghost.yard, YARD);
    const freight = ghost.freight && ghost.yard.length > 0;
    const tiles = freight ? ghost.yard : ghost.platform;
    if (tiles.length === 0) return;
    // The building: a box on the middle tile, inset from its edges, with a darker roof.
    const corners = this.tileCorners(tiles[Math.floor(tiles.length / 2)]!);
    const cx = corners.reduce((sum, p) => sum + p.x, 0) / 4;
    const cy = corners.reduce((sum, p) => sum + p.y, 0) / 4;
    const inset = freight ? 0.18 : 0.3;
    const base = corners.map((p) => ({ x: p.x + (cx - p.x) * inset, y: p.y + (cy - p.y) * inset }));
    const height = freight ? 14 : 12;
    const up = (p: Pt) => ({ x: p.x, y: p.y - height });
    // The two walls facing the viewer meet at the base's lowest corner.
    const front = base.reduce((best, p, i) => (p.y > base[best]!.y ? i : best), 0);
    const left = base[(front + 3) % 4]!;
    const right = base[(front + 1) % 4]!;
    const low = base[front]!;
    const wall = freight ? GHOST_SHED_WALL : GHOST_HOUSE_WALL;
    const alpha = 0.85;
    g.poly([left, low, up(low), up(left)]).fill({ color: paint(shade(wall, 0.82)), alpha });
    g.poly([low, right, up(right), up(low)]).fill({ color: paint(wall), alpha });
    g.poly(base.map(up)).fill({ color: paint(freight ? GHOST_SHED_ROOF : GHOST_HOUSE_ROOF), alpha });
    // Its outline: the walls' feet, then round the roof.
    g.poly([left, low, right, up(right), up(base[(front + 2) % 4]!), up(left)]).stroke({ width: 1.5, color: edge, alpha: 0.9 });
    g.moveTo(low.x, low.y).lineTo(low.x, low.y - height).stroke({ width: 1, color: edge, alpha: 0.6 });
  }

  /** A track drag drawn as the line it would lay, dark-edged so it shows on any ground, with its ends marked and its cost. */
  private drawGhostTrack(g: Graphics, overlay: Overlay): void {
    const path = overlay.previewPath;
    if (path.length === 0) {
      this.placePreviewLabel(overlay, this.previewAnchor(overlay));
      return;
    }
    const centre = ([x, y]: readonly [number, number]) => toScreen(x + 0.5, y + 0.5);
    const points = path.map(centre);
    if (points.length > 1) {
      g.moveTo(points[0]!.x, points[0]!.y);
      for (const p of points.slice(1)) g.lineTo(p.x, p.y);
      g.stroke({ width: 9, color: 0x000000, alpha: 0.55, cap: "round", join: "round" });
      for (let i = 0; i + 1 < path.length; i++) {
        const water = [path[i]!, path[i + 1]!].some(([x, y]) => {
          const t = this.world.terrain[this.world.index(x, y)];
          return t === "water" || t === "mountain";
        });
        const color = !overlay.previewValid ? PREVIEW_BAD : water ? PREVIEW_BRIDGE : PREVIEW_OK;
        g.moveTo(points[i]!.x, points[i]!.y).lineTo(points[i + 1]!.x, points[i + 1]!.y).stroke({ width: 4, color, cap: "round" });
      }
    }
    for (const p of [points[0]!, points.at(-1)!]) {
      g.circle(p.x, p.y, 5).fill(overlay.previewValid ? PREVIEW_OK : PREVIEW_BAD).stroke({ width: 2, color: 0x1b1f24 });
    }
    // Each hill it climbs gets a small ▲, a readable size at any zoom; platforms are level.
    const zoom = this.camera.scale.x || 1;
    const h = HILL_MARK / zoom;
    path.forEach(([x, y], i) => {
      const t = this.world.index(x, y);
      if (t < 0 || this.world.terrain[t] !== "hill" || this.world.stationOf[t] !== -1) return;
      const p = points[i]!;
      g.poly([p.x, p.y - h / 2, p.x + h * 0.6, p.y + h / 2, p.x - h * 0.6, p.y + h / 2])
        .fill(0xffd9a0)
        .stroke({ width: 1.5 / zoom, color: 0x1b1f24 });
    });
    this.placePreviewLabel(overlay, points.at(-1)!);
  }

  /** Where a tool's price goes without a track drag: by the right-hand corner of what it would build, or of the tile under the cursor. */
  private previewAnchor(overlay: Overlay): Pt | null {
    const tiles = overlay.preview.length > 0 ? overlay.preview : overlay.hover !== null ? [overlay.hover] : [];
    let best: Pt | null = null;
    for (const tile of tiles) {
      for (const corner of this.tileCorners(tile)) if (!best || corner.x > best.x) best = corner;
    }
    return best;
  }

  /** The preview's price (or why not) beside `at`, a readable size at any zoom, pink when it can't be built. */
  private placePreviewLabel(overlay: Overlay, at: Pt | null): void {
    const label = this.previewText;
    label.visible = overlay.previewLabel !== null && at !== null;
    if (!label.visible) return;
    if (label.text !== overlay.previewLabel) label.text = overlay.previewLabel!;
    const fill = overlay.previewValid ? 0xffffff : 0xffb4b4;
    if (label.style.fill !== fill) label.style.fill = fill;
    const zoom = this.camera.scale.x || 1;
    // Long tags wrap to fit the screen.
    const wrap = Math.min(LABEL_WRAP, window.innerWidth - 4 * LABEL_MARGIN);
    if (!label.style.wordWrap || label.style.wordWrapWidth !== wrap) {
      label.style.wordWrap = true;
      label.style.wordWrapWidth = wrap;
    }
    label.scale.set(1 / zoom);
    const lift = overlay.liftLabel ? LABEL_LIFT : 0;
    label.position.set(at!.x + 10 / zoom, at!.y - (8 + lift) / zoom);
    // Kept on screen: to the left of the point when it would run off the right, and down from the top edge.
    const box = label.getBounds();
    if (box.right > window.innerWidth - LABEL_MARGIN) {
      label.x = at!.x - 10 / zoom - label.width;
      const left = label.getBounds().left;
      if (left < LABEL_MARGIN) label.x += (LABEL_MARGIN - left) / zoom;
    }
    if (box.top < LABEL_MARGIN) label.y += (LABEL_MARGIN - box.top) / zoom;
  }

  private drawTrains(selectedId: number | null, zoom: number): void {
    const g = this.trainLayer.clear();
    const { width } = this.world;
    const detail: EngineDetail = zoom >= ENGINE_DETAIL_ZOOM ? "full" : zoom >= ENGINE_SIMPLE_ZOOM ? "mid" : "simple";
    const view = this.viewRect(TRAIN_CULL_MARGIN);
    const depthOf = (p: Pt) => {
      const v = toView(p.x, p.y);
      return v.x + v.y;
    };
    // Each car, and each train's engine and tender, drawn back to front.
    const items: Array<{ depth: number; train: Train; car: number }> = [];
    for (const real of [...this.world.trains, ...this.world.rivalTrains]) {
      if (real.status === "away") continue;
      const train = this.motion.drawn(real);
      const length = train.cars * CAR_LENGTH;
      const head = pointBehindHead(width, train, 0);
      const tail = pointBehindHead(width, train, length);
      const [a, b] = [toScreen(head.x, head.y), toScreen(tail.x, tail.y)];
      if (Math.max(a.x, b.x) < view.left || Math.min(a.x, b.x) > view.right || Math.max(a.y, b.y) < view.top || Math.min(a.y, b.y) > view.bottom) continue;
      items.push({ depth: 2 * (depthOf(head) + depthOf(pointBehindHead(width, train, ENGINE_SLOT))), train, car: -1 });
      for (let i = 0; i < train.cars; i++) {
        const [s0, s1] = this.carSpan(train, i);
        items.push({ depth: 2 * (depthOf(pointBehindHead(width, train, s0)) + depthOf(pointBehindHead(width, train, s1))), train, car: i });
      }
    }
    items.sort((p, q) => p.depth - q.depth);
    for (const { train, car } of items) {
      if (car < 0) this.drawEngine(g, train, detail, train.id === selectedId);
      else this.drawCar(g, train, car, detail === "full", train.id === selectedId);
    }
  }

  /** Where car `i` runs, in tiles behind the head: the cars share what the engine leaves of the train's length. */
  private carSpan(train: Train, i: number): [number, number] {
    const each = (train.cars * CAR_LENGTH - ENGINE_SLOT) / train.cars;
    return [ENGINE_SLOT + i * each + CAR_GAP / 2, ENGINE_SLOT + (i + 1) * each - CAR_GAP / 2];
  }

  /** Whether the stretch from s0 to s1 tiles behind the head is in a tunnel, out of sight. */
  private inTunnel(train: Train, s0: number, s1: number): boolean {
    const p = pointBehindHead(this.world.width, train, (s0 + s1) / 2);
    const mid = this.world.index(Math.floor(p.x), Math.floor(p.y));
    return mid >= 0 && this.world.terrain[mid] === "mountain";
  }

  /**
   * A box along the track, from s0 to s1 tiles behind the head and `half` a tile either side of it,
   * from z0 to z1 pixels up: only the walls facing the viewer, then the top. Returns its base corners,
   * its top, and the near long side's base edge (for windows and wheels).
   */
  private boxAlong(g: Graphics, train: Train, s0: number, s1: number, half: number, z0: number, z1: number, top: number, side: number): { top: Pt[]; near: [Pt, Pt] } {
    const { width } = this.world;
    const front = pointBehindHead(width, train, s0);
    const back = pointBehindHead(width, train, s1);
    const len = Math.hypot(front.x - back.x, front.y - back.y) || 1;
    const nx = (-(front.y - back.y) / len) * half;
    const ny = ((front.x - back.x) / len) * half;
    const base = [toScreen(front.x + nx, front.y + ny), toScreen(front.x - nx, front.y - ny), toScreen(back.x - nx, back.y - ny), toScreen(back.x + nx, back.y + ny)];
    const cx = (base[0]!.x + base[1]!.x + base[2]!.x + base[3]!.x) / 4;
    const cy = (base[0]!.y + base[1]!.y + base[2]!.y + base[3]!.y) / 4;
    for (let k = 0; k < 4; k++) {
      const a = base[k]!;
      const b = base[(k + 1) % 4]!;
      // The edge's outward normal on screen: a wall faces the viewer when it points down the screen.
      let px = b.y - a.y;
      let py = a.x - b.x;
      if (px * ((a.x + b.x) / 2 - cx) + py * ((a.y + b.y) / 2 - cy) < 0) [px, py] = [-px, -py];
      if (py <= 0) continue;
      g.poly([a.x, a.y - z0, b.x, b.y - z0, b.x, b.y - z1, a.x, a.y - z1]).fill(side);
    }
    const topPts = base.map((c) => ({ x: c.x, y: c.y - z1 }));
    g.poly(topPts).fill(top);
    // The long sides are base[1]–base[2] and base[3]–base[0]; the nearer has the larger screen y.
    const near: [Pt, Pt] = base[1]!.y + base[2]!.y > base[3]!.y + base[0]!.y ? [base[1]!, base[2]!] : [base[0]!, base[3]!];
    return { top: topPts, near };
  }

  /** One car: a coach with its roof (and a row of windows, close up), or an open wagon with its load as cubes. */
  private drawCar(g: Graphics, train: Train, i: number, close: boolean, selected: boolean): void {
    const [s0, s1] = this.carSpan(train, i);
    if (this.inTunnel(train, s0, s1)) return;
    const { width } = this.world;
    const freight = train.kind === "freight";
    const height = freight ? WAGON_HEIGHT : CAR_HEIGHT;
    const box = this.boxAlong(g, train, s0, s1, CAR_HALF_WIDTH, 0, height, freight ? shade(train.color, 0.35) : train.color, shade(train.color, 0.7));
    if (selected) g.poly(box.top).stroke({ width: 2, color: 0xffffff });
    if (!freight && close) {
      const [a, b] = box.near;
      const at = (f: number, z: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f - z });
      const w = [at(0.08, 4), at(0.92, 4), at(0.92, 5.5), at(0.08, 5.5)];
      g.poly(w).fill({ color: 0xf2e6c4, alpha: 0.8 });
    }
    if (!freight || train.cargoKind === null) return;
    const perWagon = Math.floor(MODELS[train.model].perCar * this.world.freightCarFactor());
    const load = Math.min(perWagon, Math.max(0, train.cargo - i * perWagon));
    // Spread over the wagon, as many in a row as fit without overlapping.
    const cubes = Math.min(Math.ceil(load / TONNES_PER_CUBE), Math.max(1, Math.floor((s1 - s0) / 0.25)));
    const front = pointBehindHead(width, train, s0);
    const back = pointBehindHead(width, train, s1);
    for (let j = 0; j < cubes; j++) {
      const f = (j + 0.5) / cubes;
      this.drawCube(g, front.x + (back.x - front.x) * f, front.y + (back.y - front.y) * f, height - 2, CARGO_COLORS[train.cargoKind]);
    }
  }

  /**
   * A train's engine and tender at its head, in its model's look (see engines.ts), cab and tender in
   * the line's colour. The frame goes first; then the boxes from the far end of the engine to the
   * near, each from the bottom up; the near side's wheels last.
   */
  private drawEngine(g: Graphics, train: Train, detail: EngineDetail, selected: boolean): void {
    const { width } = this.world;
    const look = ENGINE_LOOKS[train.model];
    const colours: Record<BoxFill, number> = { boiler: look.boilerColor, line: train.color, frame: 0x2a2a2a, brass: BRASS, dark: 0x2a2a2a, red: 0x8a2b20 };
    const depth = (s: number) => {
      const p = pointBehindHead(width, train, s);
      const v = toView(p.x, p.y);
      return v.x + v.y;
    };
    const headNearer = depth(0) > depth(ENGINE_SLOT);
    const order = headNearer ? ["tender", "cab", "boiler", "pilot"] : ["pilot", "boiler", "cab", "tender"];
    const boxes = engineBoxes(train.model, detail).sort(
      (a, b) => order.indexOf(a.part) - order.indexOf(b.part) || a.z0 - b.z0 || (headNearer ? b.s0 - a.s0 : a.s0 - b.s0),
    );
    if (detail !== "simple") {
      const f = engineFrame();
      if (!this.inTunnel(train, f.s0, f.s1)) this.boxAlong(g, train, f.s0, f.s1, f.half, f.z0, f.z1, 0x2a2a2a, 0x1f1f1f);
    }
    for (const b of boxes) {
      if (this.inTunnel(train, b.s0, b.s1)) continue;
      const fill = colours[b.fill];
      const box = this.boxAlong(g, train, b.s0, b.s1, b.half, b.z0, b.z1, b.topFill ?? shade(fill, b.top ?? 1), shade(fill, 0.75));
      if (selected && b.outline) g.poly(box.top).stroke({ width: 2, color: 0xffffff });
    }
    if (detail !== "full") return;
    for (const w of engineWheels(train.model)) {
      if (this.inTunnel(train, w.s, w.s)) continue;
      const p = pointBehindHead(width, train, w.s);
      const q = pointBehindHead(width, train, Math.min(w.s + 0.02, train.cars * CAR_LENGTH));
      const len = Math.hypot(p.x - q.x, p.y - q.y) || 1;
      const nx = (-(p.y - q.y) / len) * w.half;
      const ny = ((p.x - q.x) / len) * w.half;
      const [a, b] = [toScreen(p.x + nx, p.y + ny), toScreen(p.x - nx, p.y - ny)];
      const c = a.y > b.y ? a : b;
      g.circle(c.x, c.y - w.r, w.r).fill(0x1c1c1c);
    }
  }

  /** One cube of cargo centred on grid point (x, y), its base `base` pixels up: pale for Stone, brown for Timber. */
  private drawCube(g: Graphics, x: number, y: number, base: number, colors: [number, number, number] = CUBE_COLORS): void {
    const half = CUBE_SIZE / 2;
    this.drawBox(g, x - half, y - half, x + half, y + half, base, CUBE_HEIGHT, colors);
    // Outline the visible edges so stacked and neighbouring cubes read as separate blocks.
    const top = base + CUBE_HEIGHT;
    const v = viewBox(x - half, y - half, x + half, y + half);
    const north = project(v.x0, v.y0);
    const east = project(v.x1, v.y0);
    const south = project(v.x1, v.y1);
    const west = project(v.x0, v.y1);
    g.poly([north.x, north.y - top, east.x, east.y - top, south.x, south.y - top, west.x, west.y - top])
      .moveTo(west.x, west.y - top)
      .lineTo(west.x, west.y - base)
      .lineTo(south.x, south.y - base)
      .lineTo(east.x, east.y - base)
      .lineTo(east.x, east.y - top)
      .moveTo(south.x, south.y - top)
      .lineTo(south.x, south.y - base)
      .stroke({ width: 0.75, color: CUBE_EDGE });
  }

  /** Each freight station's stockpile as cubes on its yard, filling a layer before stacking the next. */
  private drawMaterials(): void {
    const g = this.materialLayer.clear();
    const { width } = this.world;
    const cubes: Array<{ x: number; y: number; layer: number; cargo: Cargo }> = [];
    for (const station of this.world.stations.values()) {
      if (station.kind !== "freight") continue;
      const tiles = station.yard;
      const slots = tiles.length * CUBE_SLOTS.length;
      // Timber stacked first, then Stone.
      const kinds = CARGOES.flatMap((c) => Array.from({ length: Math.ceil(station.stock[c] / TONNES_PER_CUBE) }, () => c));
      kinds.forEach((cargo, i) => {
        if (slots === 0) return;
        const tile = tiles[Math.floor((i % slots) / CUBE_SLOTS.length)]!;
        const [ox, oy] = CUBE_SLOTS[i % CUBE_SLOTS.length]!;
        cubes.push({ x: (tile % width) + ox, y: Math.floor(tile / width) + oy, layer: Math.floor(i / slots), cargo });
      });
    }
    // Back to front as the view shows them, then bottom to top, so nearer and higher cubes overlap the rest.
    const depth = (c: { x: number; y: number }) => {
      const v = toView(c.x, c.y);
      return v.x + v.y;
    };
    cubes.sort((a, b) => depth(a) - depth(b) || a.layer - b.layer);
    for (const { x, y, layer, cargo } of cubes) this.drawCube(g, x, y, layer * CUBE_HEIGHT, CARGO_COLORS[cargo]);
  }
}

/** A hill tile: a low, lighter mound. */
function drawMound(g: Graphics, x: number, y: number, n: number, paint: (c: number) => number): void {
  const c = toScreen(x + 0.5, y + 0.5);
  const w = 22 + (n % 6);
  const h = 6 + (n % 4);
  g.poly([c.x - w, c.y + 4, c.x - w * 0.5, c.y - h * 0.7, c.x, c.y - h, c.x + w * 0.5, c.y - h * 0.7, c.x + w, c.y + 4]).fill(paint(HILL_TOP));
}

/** Rocky ground: a couple of grey stones. */
function drawStones(g: Graphics, x: number, y: number, n: number, paint: (c: number) => number): void {
  for (const [ox, oy, r] of [
    [0.32, 0.4, 5],
    [0.66, 0.62, 4],
  ] as const) {
    const c = toScreen(x + ox + ((n % 5) - 2) * 0.03, y + oy);
    const s = r + (n % 3);
    g.poly([c.x - s, c.y, c.x - s * 0.5, c.y - s * 0.9, c.x + s * 0.6, c.y - s * 0.8, c.x + s, c.y]).fill(paint(STONE));
    g.poly([c.x - s, c.y, c.x + s, c.y, c.x + s * 0.4, c.y + 2]).fill(paint(STONE_DARK));
  }
}

/** Marsh: tufts of reeds. */
function drawReeds(g: Graphics, x: number, y: number, n: number, paint: (c: number) => number): void {
  for (const [ox, oy] of [
    [0.3, 0.3],
    [0.65, 0.45],
    [0.4, 0.72],
  ] as const) {
    const c = toScreen(x + ox + ((n % 7) - 3) * 0.02, y + oy);
    for (const lean of [-3, 0, 3]) g.poly([c.x - 1, c.y, c.x + 1, c.y, c.x + lean, c.y - 9]).fill(paint(REED));
  }
}
