import { type EventName, MAX_BODY_BYTES, MAX_EVENTS, MAX_STRING, type Props, type TelemetryEvent } from "./batch";
import { MAX_REPORT_BYTES, type Report, testerTag } from "./playtest";
import { rememberSource } from "./source";

/** The commit the game was built from: `pnpm deploy:pages` sets VITE_BUILD. */
const BUILD: string = import.meta.env.VITE_BUILD || "local";

const ENDPOINT = "/api/events";
const REPORT_ENDPOINT = "/api/reports";
/** "1" or "0": the player's choice in Settings → Share play statistics. */
const ENABLED_KEY = "simtrain.telemetry";
/** The tester tag this browser carries, set by a `?tester=` link. */
const TESTER_KEY = "simtrain.tester";
/** Queued events go out at least this often, so a crash or a killed tab loses little. */
const FLUSH_MS = 60_000;
/** Distinct errors reported per visit; a fault in the frame loop would otherwise repeat sixty times a second. */
const MAX_ERRORS = 5;
/** Browsers report this layout warning as an error; it is not a crash. */
const IGNORED_ERRORS = [/^ResizeObserver loop/];
/** A heartbeat goes out this often while the page is visible. */
const HEARTBEAT_MS = 5 * 60_000;

/**
 * The tester tag this browser carries. A `?tester=NAME` link sets it (and `?tester=off` clears it),
 * remembered from then on, so every later visit from the browser is tagged too; the parameter is then
 * dropped from the address, leaving the rest of the link for the game.
 */
function rememberTester(): string | null {
  const url = new URL(location.href);
  const raw = url.searchParams.get("tester");
  let given: string | null | undefined;
  if (raw !== null) {
    given = testerTag(raw);
    url.searchParams.delete("tester");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  try {
    if (given === null) localStorage.removeItem(TESTER_KEY);
    else if (given !== undefined) localStorage.setItem(TESTER_KEY, given);
    return testerTag(localStorage.getItem(TESTER_KEY) ?? "") ?? null;
  } catch {
    // Storage blocked: the tag lasts this visit only.
    return given ?? null;
  }
}

/** On unless the player turned it off, or (for anyone but a tester) the browser asks sites not to track. */
function initiallyEnabled(tester: string | null): boolean {
  try {
    const stored = localStorage.getItem(ENABLED_KEY);
    if (stored !== null) return stored === "1";
  } catch {
    // Storage blocked: fall back to the browser's own signal.
  }
  // Opening a tester link is asking to be followed.
  if (tester !== null) return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl !== true && navigator.doNotTrack !== "1";
}

/** `text` gzipped, as base64. */
async function gzipBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Anonymous play statistics: what happened in the game, posted in batches to /api/events
 * (functions/api/events.ts) and kept in D1. A visit is a random id made when the page loads and
 * never stored, so visits can't be tied together, except a playtester's: a `?tester=` link tags
 * the browser, and every batch carries the tag. Only a built game posts; under the Vite dev server
 * each batch is logged to the console instead. Problem reports go to /api/reports.
 */
class Telemetry {
  private readonly session = crypto.randomUUID();
  /** The tester tag this browser carries, or null. */
  readonly tester = rememberTester();
  /** Where the visit came from: a `?ref=` link, the trailer, another site (see source.ts). */
  readonly source = rememberSource();
  private queue: TelemetryEvent[] = [];
  private on = initiallyEnabled(this.tester);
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
    const body = new Blob([JSON.stringify({ session: this.session, build: BUILD, tester: this.tester, events })], { type: "application/json" });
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

  /**
   * Sends a problem report: the player's note, the state of play and the device (`context`), and,
   * unless left out, the game's save file (`save`, as JSON). Sent whether or not play statistics are
   * on: the player asked for it. Resolves to null once it is in, or to why it couldn't be sent.
   */
  async report(note: string, context: Props, save: string | null): Promise<string | null> {
    const fields: Report["context"] = {};
    for (const [key, value] of Object.entries(context)) fields[key] = typeof value === "string" ? value.slice(0, 200) : value;
    const report: Report = { session: this.session, build: BUILD, tester: this.tester, note, context: fields, save: save === null ? null : await gzipBase64(save) };
    const body = JSON.stringify(report);
    if (body.length > MAX_REPORT_BYTES) return "This game is too big to send; untick “Send my game” and try again.";
    if (import.meta.env.DEV) {
      console.debug("report", { ...report, save: report.save && `${report.save.length} characters` });
      return null;
    }
    try {
      const response = await fetch(REPORT_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      return response.ok ? null : `The report wasn't accepted (error ${response.status}).`;
    } catch {
      return "The report couldn't be sent: check your connection and try again.";
    }
  }
}

export const telemetry = new Telemetry();
