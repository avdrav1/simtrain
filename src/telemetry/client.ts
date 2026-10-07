import { type EventName, MAX_BODY_BYTES, MAX_EVENTS, MAX_STRING, type Props, type TelemetryEvent } from "./batch";

/** The commit the game was built from: `pnpm deploy:pages` sets VITE_BUILD. */
const BUILD: string = import.meta.env.VITE_BUILD || "local";

const ENDPOINT = "/api/events";
/** "1" or "0": the player's choice in Settings → Share play statistics. */
const ENABLED_KEY = "simtrain.telemetry";
/** Queued events go out at least this often, so a crash or a killed tab loses little. */
const FLUSH_MS = 60_000;
/** Distinct errors reported per visit; a fault in the frame loop would otherwise repeat sixty times a second. */
const MAX_ERRORS = 5;
/** Browsers report this layout warning as an error; it is not a crash. */
const IGNORED_ERRORS = [/^ResizeObserver loop/];
/** A heartbeat goes out this often while the page is visible. */
const HEARTBEAT_MS = 5 * 60_000;

/** On unless the player turned it off, or the browser asks sites not to track. */
function initiallyEnabled(): boolean {
  try {
    const stored = localStorage.getItem(ENABLED_KEY);
    if (stored !== null) return stored === "1";
  } catch {
    // Storage blocked: fall back to the browser's own signal.
  }
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl !== true && navigator.doNotTrack !== "1";
}

/**
 * Anonymous play statistics: what happened in the game, posted in batches to /api/events
 * (functions/api/events.ts) and kept in D1. A visit is a random id made when the page loads and
 * never stored, so visits can't be tied together. Only a built game posts; under the Vite dev
 * server each batch is logged to the console instead.
 */
class Telemetry {
  private readonly session = crypto.randomUUID();
  private queue: TelemetryEvent[] = [];
  private on = initiallyEnabled();
  private readonly errors = new Set<string>();

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
    if (!on) this.queue = [];
    try {
      localStorage.setItem(ENABLED_KEY, on ? "1" : "0");
    } catch {
      // Not remembered: next visit goes back to the default.
    }
  }

  track(name: EventName, props: Props = {}): void {
    if (!this.on) return;
    const trimmed: Props = {};
    for (const [key, value] of Object.entries(props)) trimmed[key] = typeof value === "string" ? value.slice(0, MAX_STRING) : value;
    this.queue.push({ name, t: Math.round(performance.now()), props: trimmed });
    if (this.queue.length >= MAX_EVENTS) this.flush();
  }

  flush(): void {
    const events = this.queue;
    this.queue = [];
    if (!this.on || events.length === 0) return;
    for (let i = 0; i < events.length; i += MAX_EVENTS) this.send(events.slice(i, i + MAX_EVENTS));
  }

  /**
   * Reports uncaught errors, flushes on a timer and when the tab is hidden, and says when the page
   * is left; `summary` gives the state of the game to go with that.
   */
  start(summary: () => Props): void {
    addEventListener("error", (e) => this.error(e.message, e.error));
    addEventListener("unhandledrejection", (e) => this.error("Unhandled rejection", e.reason));
    setInterval(() => this.flush(), FLUSH_MS);
    setInterval(() => {
      if (document.visibilityState === "visible") this.track("heartbeat", { seconds: Math.round(performance.now() / 1000), ...summary() });
    }, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.flush();
    });
    addEventListener("pagehide", () => {
      this.track("session_end", { seconds: Math.round(performance.now() / 1000), ...summary() });
      this.flush();
    });
  }

  private error(message: string, cause: unknown): void {
    if (IGNORED_ERRORS.some((r) => r.test(message))) return;
    if (this.errors.has(message) || this.errors.size >= MAX_ERRORS) return;
    this.errors.add(message);
    const stack = cause instanceof Error ? (cause.stack ?? "") : String(cause);
    this.track("error", { message, stack });
    this.flush();
  }

  /** Sends one batch, halving it until it fits the endpoint's size limit. */
  private send(events: TelemetryEvent[]): void {
    const body = new Blob([JSON.stringify({ session: this.session, build: BUILD, events })], { type: "application/json" });
    if (body.size > MAX_BODY_BYTES) {
      if (events.length === 1) return;
      const half = Math.ceil(events.length / 2);
      this.send(events.slice(0, half));
      this.send(events.slice(half));
      return;
    }
    if (import.meta.env.DEV) console.debug("telemetry", events);
    else navigator.sendBeacon(ENDPOINT, body);
  }
}

export const telemetry = new Telemetry();
