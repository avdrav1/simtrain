import { Container, Graphics, GraphicsContext, GraphicsPath, Text } from "pixi.js";
import { type Service, serviceOf } from "../sim/economy";
import { type Issue, type IssueKind, type Issues, depotNote, mapIssues } from "../sim/status";
import type { World } from "../sim/world";
import { type IconName, PATHS } from "../ui/icons";
import { LABEL_FONT } from "./effects";

/** What a marker stands over: the panel tapping it opens. */
export type MarkerTarget = { kind: "town" | "station" | "factory"; id: number };

/** Where a marker goes, in the camera's pixels. `lift` is how much higher it rises per unit of label growth. */
export interface MarkerSpot {
  x: number;
  y: number;
  lift: number;
  /** Grows with the town names when zoomed far out; station and factory markers keep to their names' size. */
  grows: boolean;
}

const SERVICE_COLORS: Record<Service, number> = { good: 0x5fd35f, fair: 0xffc04d, poor: 0xff5b4d, none: 0x9aa0a6 };
const SERVICE_NAMES: Record<Service, string> = { good: "Good", fair: "Fair", poor: "Poor", none: "No" };
const INK = 0x1b1f24;
const LIGHT_INK = 0xf2f4f6;
const WARN = 0xffc04d;
const ALARM = 0xff5b4d;
const IDLE = 0x9aa0a6;
const SLASH = 0xc0392b;
/** Coal and ore, as their cubes are drawn in yards. */
const COAL = 0x3a3d42;
const ORE = 0x9c4a32;
/** Badges are drawn on the icons' 24-unit grid, centred on (12, 12), and shown at this scale. */
const ICON_SCALE = 0.6;
const BADGE_RADIUS = 17;
/** A town with Good service and nothing wrong keeps the plain dot it always had. */
const DOT_RADIUS = 10;
/** The depot's badge: smaller than a trouble badge, in the grey of the railway's main line, as it only says what the depot is for. */
const DEPOT_RADIUS = 13;
const DEPOT_GREY = 0x8a96a3;
/** An offer's tag and a contract's ring: the gold of the checklist's envelope. */
const OFFER_GOLD = 0xffd479;
/** Real milliseconds between fresh looks at what is wrong, between changes to the map. */
const REFRESH_MS = 1000;

/** The glyph each kind of trouble shows, and whether it is crossed out. */
const GLYPHS: Record<IssueKind, { icon: IconName; crossed: boolean }> = {
  noStation: { icon: "station", crossed: true },
  noTrain: { icon: "train", crossed: true },
  noLink: { icon: "track", crossed: true },
  crowded: { icon: "people", crossed: false },
  givingUp: { icon: "clock", crossed: false },
  slow: { icon: "clock", crossed: false },
  rising: { icon: "rising", crossed: false },
  needsCoal: { icon: "coal", crossed: false },
  needsOre: { icon: "ore", crossed: false },
  // Drawn as both, each in its half of the badge (see `badge`).
  needsCoalOre: { icon: "cargo", crossed: false },
  yardFull: { icon: "cargo", crossed: false },
  strike: { icon: "pause", crossed: false },
};

interface Marker {
  target: MarkerTarget;
  spot: MarkerSpot;
  issue: Issue | null;
  /** What the marker says when it isn't about trouble: the depot's. */
  note: string | null;
  /** Its radius on the icons' grid, for pointing at it. */
  radius: number;
  graphics: Graphics;
}

/**
 * The map's status markers: over each town its service, as a badge saying what keeps it from Good
 * (or the plain dot when nothing does), and beside a station's or factory's name a badge when
 * something there is wrong; and beside each depot's name a quiet badge saying what it is for. Pointing at one, or tapping it, shows what it means.
 */
export class Markers {
  readonly layer = new Container();
  /** The marker's meaning beside it, while pointed at; a picture of the map leaves it out. */
  readonly tip = new Container();
  private readonly tipBox = new Graphics();
  private readonly tipText = new Text({ text: "", style: { fontFamily: LABEL_FONT, fontSize: 13, fontWeight: "600", fill: 0xffffff } });
  private readonly contexts = new Map<string, GraphicsContext>();
  private markers: Marker[] = [];
  /** Gold tags on towns and factories with an offer open, rings on those with a contract taken on; drawn with the markers but not tapped. */
  private offerTags: Array<{ spot: MarkerSpot; graphics: Graphics }> = [];
  private issues: Issues | null = null;
  private checkedVersion = -1;
  private checkedAt = 0;
  private placedAt = -1;

  constructor(private readonly world: World) {
    this.tip.addChild(this.tipBox, this.tipText);
    this.tip.visible = false;
    this.tipText.position.set(7, 4);
  }

  /**
   * Riders waiting on platforms, where their figures stand in the camera's pixels and what they mean;
   * set each frame as the figures are drawn.
   */
  crowds: Array<{ x0: number; x1: number; y0: number; y1: number; text: string }> = [];

  /**
   * Draws the markers at `spots` (keyed `kind:id`; `placed` changes whenever they move), sized for
   * `zoom` and the names' growth `grow`, with `names` false while station names are hidden; and the
   * meaning of the marker or waiting crowd at `pointer`, in the camera's pixels, if any.
   */
  update(spots: ReadonlyMap<string, MarkerSpot>, placed: number, zoom: number, grow: number, names: boolean, pointer: { x: number; y: number } | null): void {
    const now = performance.now();
    if (this.world.version !== this.checkedVersion || now - this.checkedAt >= REFRESH_MS || placed !== this.placedAt) {
      const issues = mapIssues(this.world);
      // A change to the map may change a town's service, and so its badge's colour, without changing what is wrong.
      if (placed !== this.placedAt || this.world.version !== this.checkedVersion || !sameIssues(issues, this.issues)) this.rebuild(issues, spots);
      this.issues = issues;
      this.checkedVersion = this.world.version;
      this.checkedAt = now;
      this.placedAt = placed;
    }
    for (const m of [...this.markers, ...this.offerTags]) {
      const g = m.spot.grows ? grow : 1;
      m.graphics.visible = m.spot.grows || names;
      m.graphics.scale.set(ICON_SCALE * g);
      m.graphics.position.set(m.spot.x, m.spot.y - m.spot.lift * g);
    }
    this.tip.visible = false;
    if (!pointer) return;
    const hit = this.hitAt(pointer, grow);
    if (hit) {
      const town = hit.target.kind === "town" ? this.world.towns.find((t) => t.id === hit.target.id) : undefined;
      const service = town && town.rating !== null ? `${SERVICE_NAMES[serviceOf(town.rating)]} service` : null;
      const text = [service, hit.issue?.text, hit.note].filter((line) => line).join("\n");
      const radius = hit.radius * ICON_SCALE * (hit.spot.grows ? grow : 1);
      this.showTip(text, hit.graphics.x + radius, hit.graphics.y, zoom);
      return;
    }
    const crowd = this.crowds.find((c) => pointer.x >= c.x0 && pointer.x <= c.x1 && pointer.y >= c.y0 && pointer.y <= c.y1);
    if (crowd) this.showTip(crowd.text, crowd.x1, (crowd.y0 + crowd.y1) / 2, zoom);
  }

  /** Shows `text` in the tip, to the right of (x, y) and centred on it, the same size whatever the zoom. */
  private showTip(text: string, x: number, y: number, zoom: number): void {
    if (this.tipText.text !== text) {
      this.tipText.text = text;
      this.tipBox.clear().roundRect(0, 0, this.tipText.width + 14, this.tipText.height + 8, 5).fill({ color: INK, alpha: 0.92 }).stroke({ width: 1, color: 0x5b636b });
    }
    this.tip.visible = true;
    this.tip.scale.set(1 / zoom);
    this.tip.position.set(x + 6 / zoom, y - (this.tipText.height + 8) / 2 / zoom);
  }

  /** What the marker at `p`, in the camera's pixels, stands over, if one is there. */
  targetAt(p: { x: number; y: number }, grow: number): MarkerTarget | undefined {
    return this.hitAt(p, grow)?.target;
  }

  private hitAt(p: { x: number; y: number }, grow: number): Marker | undefined {
    // The last drawn is on top.
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i]!;
      if (!m.graphics.visible) continue;
      const r = m.radius * ICON_SCALE * (m.spot.grows ? grow : 1) + 3;
      if (Math.hypot(p.x - m.graphics.x, p.y - m.graphics.y) <= r) return m;
    }
    return undefined;
  }

  private rebuild(issues: Issues, spots: ReadonlyMap<string, MarkerSpot>): void {
    for (const m of [...this.markers, ...this.offerTags]) m.graphics.destroy();
    this.layer.removeChildren();
    this.markers = [];
    this.offerTags = [];
    const add = (target: MarkerTarget, issue: Issue | null, context: GraphicsContext, note: string | null = null, radius = issue ? BADGE_RADIUS : DOT_RADIUS) => {
      const spot = spots.get(`${target.kind}:${target.id}`);
      if (!spot) return;
      const graphics = new Graphics(context);
      graphics.pivot.set(12, 12);
      this.layer.addChild(graphics);
      this.markers.push({ target, spot, issue, note, radius, graphics });
    };
    for (const town of this.world.towns) {
      const issue = issues.towns.get(town.id) ?? null;
      const fill = SERVICE_COLORS[serviceOf(town.rating)];
      if (issue) add({ kind: "town", id: town.id }, issue, this.badge(issue.kind, fill));
      else if (town.rating !== null) add({ kind: "town", id: town.id }, null, this.dot(fill));
    }
    for (const [id, issue] of issues.stations) add({ kind: "station", id }, issue, this.badge(issue.kind, issue.kind === "yardFull" ? ALARM : WARN));
    for (const depot of this.world.depots()) {
      if (!issues.stations.has(depot.id)) add({ kind: "station", id: depot.id }, null, this.depotBadge(), depotNote(this.world, depot), DEPOT_RADIUS);
    }
    for (const [id, issue] of issues.factories) {
      const fill = issue.kind === "strike" ? IDLE : issue.kind === "needsCoal" || issue.kind === "needsCoalOre" ? COAL : issue.kind === "needsOre" ? ORE : WARN;
      add({ kind: "factory", id }, issue, this.badge(issue.kind, fill));
    }
    // Over the markers: an offer's envelope at the top right, or a ring round one taken on.
    for (const r of this.world.requests) {
      const spot = spots.get(r.kind === "haul" ? `factory:${r.factoryId}` : `town:${r.townId}`);
      if (!spot || (r.accepted && r.kind !== "haul" && r.kind !== "petition")) continue;
      const graphics = new Graphics(r.accepted ? this.ring() : this.offerTag());
      graphics.pivot.set(12, 12);
      this.layer.addChild(graphics);
      this.offerTags.push({ spot, graphics });
    }
    this.tip.visible = false;
    this.layer.addChild(this.tip);
  }

  /** A gold tag half a badge across with an envelope on it, at the badge's top right. */
  private offerTag(): GraphicsContext {
    return this.cached("offer", () => {
      const r = BADGE_RADIUS * 0.5;
      const [x, y] = [12 + BADGE_RADIUS * 0.75, 12 - BADGE_RADIUS * 0.75];
      const c = new GraphicsContext().circle(x, y, r).fill(OFFER_GOLD).stroke({ width: 2.4, color: INK });
      const scale = 0.5;
      c.save();
      c.scale(scale).translate(x - 12 * scale, y - 12 * scale);
      for (const d of PATHS.offer) c.path(new GraphicsPath(d)).stroke({ width: 2.6, color: INK, cap: "round", join: "round" });
      c.restore();
      return c;
    });
  }

  /** A thin gold ring round the badge: a petition or haul taken on. */
  private ring(): GraphicsContext {
    return this.cached("contract", () => new GraphicsContext().circle(12, 12, BADGE_RADIUS + 3.5).stroke({ width: 2.2, color: OFFER_GOLD }));
  }

  /** The depot's badge: a small grey disc with a crate on it. */
  private depotBadge(): GraphicsContext {
    return this.cached("depot", () => {
      const c = new GraphicsContext().circle(12, 12, DEPOT_RADIUS).fill(DEPOT_GREY).stroke({ width: 3, color: INK });
      const scale = 0.68;
      c.save();
      c.scale(scale).translate(12 - 12 * scale, 12 - 12 * scale);
      for (const d of PATHS.cargo) c.path(new GraphicsPath(d)).stroke({ width: 2.8, color: INK, cap: "round", join: "round" });
      c.restore();
      return c;
    });
  }

  private dot(fill: number): GraphicsContext {
    return this.cached(`dot:${fill}`, () => new GraphicsContext().circle(12, 12, DOT_RADIUS).fill(fill).stroke({ width: 3.3, color: INK }));
  }

  /** A round badge in `fill` with the kind's glyph on it: coal and ore side by side, each on its half, when both are short. */
  private badge(kind: IssueKind, fill: number): GraphicsContext {
    return this.cached(`${kind}:${fill}`, () => {
      const c = new GraphicsContext().circle(12, 12, BADGE_RADIUS).fill(fill);
      if (kind === "needsCoalOre") {
        c.circle(12, 12, BADGE_RADIUS).fill(ORE);
        c.moveTo(12, 12 - BADGE_RADIUS).arc(12, 12, BADGE_RADIUS, -Math.PI / 2, Math.PI / 2, true).closePath().fill(COAL);
      }
      c.circle(12, 12, BADGE_RADIUS).stroke({ width: 3, color: INK });
      const dark = fill === COAL || fill === ORE || fill === ALARM || kind === "needsCoalOre";
      // At `scale` of full size, centred on (x, 12); strokes are drawn in the badge's units, so small glyphs keep a readable line.
      const glyph = (icon: IconName, x: number, scale: number, width: number) => {
        c.save();
        c.scale(scale).translate(x - 12 * scale, 12 - 12 * scale);
        for (const d of PATHS[icon]) c.path(new GraphicsPath(d)).stroke({ width, color: dark ? LIGHT_INK : INK, cap: "round", join: "round" });
        c.restore();
      };
      const { icon, crossed } = GLYPHS[kind];
      if (kind === "needsCoalOre") {
        glyph("coal", 4.5, 0.55, 1.8);
        glyph("ore", 19.5, 0.55, 1.8);
      } else glyph(icon, 12, 1, 2.4);
      if (crossed) c.moveTo(3.5, 3.5).lineTo(20.5, 20.5).stroke({ width: 5.5, color: fill, cap: "round" }).moveTo(3.5, 3.5).lineTo(20.5, 20.5).stroke({ width: 3, color: SLASH, cap: "round" });
      return c;
    });
  }

  private cached(key: string, make: () => GraphicsContext): GraphicsContext {
    let context = this.contexts.get(key);
    if (!context) this.contexts.set(key, (context = make()));
    return context;
  }
}

/** Whether two looks at the map found the same troubles, so the markers need not be drawn again. */
function sameIssues(a: Issues, b: Issues | null): boolean {
  if (!b) return false;
  for (const key of ["towns", "stations", "factories"] as const) {
    if (a[key].size !== b[key].size) return false;
    for (const [id, issue] of a[key]) {
      const other = b[key].get(id);
      if (other?.kind !== issue.kind || other.text !== issue.text) return false;
    }
  }
  return true;
}
