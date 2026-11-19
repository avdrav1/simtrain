/**
 * Sound effects, synthesised with Web Audio so there are no files to load, and the music: a
 * soundtrack of tracks streamed one at a time from `public/music`, in a shuffled order. Browsers
 * (iOS Safari above all) only let a page make sound after the player touches it, so the audio
 * context is created, and the music started, on the first tap, click or key press.
 */

/** A track of the soundtrack: its file under `public/music`, without the extension, and its title. */
export interface Track {
  file: string;
  title: string;
}

/** The soundtrack, all by avdrav; each file is AAC 96 kbps, trimmed of trailing silence and levelled to -16 LUFS. */
export const TRACKS: readonly Track[] = [
  { file: "assembler", title: "Assembler" },
  { file: "amma", title: "Amma" },
  { file: "arc", title: "Arc" },
  { file: "buildings", title: "Buildings" },
  { file: "din-din-dub", title: "Din Din Dub (feat. Suhail S)" },
  { file: "four-synths", title: "Four Synths" },
  { file: "freight", title: "Freight" },
  { file: "glacier", title: "Glacier" },
  { file: "hussle-drap", title: "Hussle Drap" },
  { file: "janina", title: "Janina" },
  { file: "moonlight", title: "Moonlight" },
  { file: "muddy-water", title: "Muddy Water" },
  { file: "only-love", title: "There's Only Love in My Heart" },
  { file: "ovaltine", title: "Ovaltine" },
  { file: "progress", title: "Progress" },
  { file: "rituals", title: "Rituals" },
  { file: "scaffold", title: "Scaffold" },
  { file: "trudge", title: "Trudge" },
  { file: "vaporizer", title: "Vaporizer" },
];

export const ARTIST = "avdrav";
/** The track the soundtrack opens with. */
const OPENING = "freight";

/**
 * How the soundtrack starts on a page: the home screen's Freight from the top (`opening`); a fresh
 * shuffle from the top for a game that has just begun (`fresh`); or where the tab left off (`resume`).
 */
export type MusicStart = "opening" | "fresh" | "resume";
/** Set as the home screen leaves for a game, so the game's page starts a fresh shuffle rather than carrying Freight on. */
const MUSIC_FRESH_KEY = "simtrain.music.fresh";

export type Effect =
  | "track"
  | "station"
  | "land"
  | "train"
  | "bulldoze"
  | "error"
  | "tick"
  | "step"
  | "connected"
  | "won"
  | "lost"
  | "coin"
  | "payoff"
  | "era";

const MUTED_KEY = "simtrain.sound.muted";
const MUSIC_OFF_KEY = "simtrain.music.off";
/** The order the tracks are to play in and where the playing one had got to, kept for this tab so a restart or the next map carries on from there. */
const MUSIC_AT_KEY = "simtrain.music.at";
/** The tracks are levelled to -16 LUFS; this sits them under the effects. */
const MUSIC_VOLUME = 0.4;
const MUSIC_FADE_S = 2;
/** The same effect is not repeated faster than this, so dragging a bulldozer doesn't roar. */
const MIN_GAP_S = 0.09;
/** Fares come in all the time at speed; the till rings at most this often. */
const COIN_GAP_S = 0.8;
/** Several lines paying off in one burst at speed chime once. */
const PAYOFF_GAP_S = 2;
const VOLUME = 0.8;

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<Effect, number>();
  muted: boolean;
  music: boolean;
  private track: HTMLAudioElement | null = null;
  private musicGain: GainNode | null = null;
  /** The tracks still to play, the playing one first; reshuffled when it runs out. */
  private queue: string[] = [];
  private startMode: MusicStart = "resume";
  /** Told the title whenever a track starts, so the game can say what is playing. */
  onTrack: ((track: Track) => void) | null = null;
  /** Told whenever the music starts or stops being heard, so the intro can show its credit and switch. */
  onPlaying: (() => void) | null = null;
  /** The track cued and not yet announced: it is named once it is actually heard. */
  private toAnnounce: Track | null = null;

  constructor() {
    this.muted = readMuted();
    this.music = readMusic();
    const unlock = () => this.unlock();
    for (const type of ["pointerdown", "touchend", "keydown"]) addEventListener(type, unlock, { capture: true });
    // No music from a tab in the background.
    document.addEventListener("visibilitychange", () => this.syncMusic());
    addEventListener("pagehide", () => this.remember());
  }

  /** Whether the music is being heard right now. */
  get playing(): boolean {
    return this.track !== null && !this.track.paused && this.ctx?.state === "running";
  }

  /**
   * Tries to start the music as the page opens, before any tap. Browsers allow that on a site the
   * player has used before (Chrome) and refuse it on a first visit and on iOS; refused, the first tap,
   * click or key press starts it instead, as ever.
   */
  tryStart(mode: MusicStart = "resume"): void {
    this.startMode = mode;
    try {
      if (mode === "resume" && sessionStorage.getItem(MUSIC_FRESH_KEY) === "1") this.startMode = "fresh";
      sessionStorage.removeItem(MUSIC_FRESH_KEY);
    } catch {
      // Nothing kept: resume means a fresh shuffle anyway.
    }
    this.unlock();
  }

  /** The home screen is leaving for a game: the game's page starts a random track from the top. */
  leaveForGame(): void {
    try {
      sessionStorage.setItem(MUSIC_FRESH_KEY, "1");
    } catch {
      // Only a convenience: the game carries the home screen's track on instead.
    }
  }

  /** A game has begun on this page (Continue on the home screen): a random track from the top, now. */
  beginGame(): void {
    this.startMode = "fresh";
    if (!this.track) return;
    this.queue = shuffle(TRACKS.map((t) => t.file), this.lastPlayed);
    this.cue(0);
    if (this.music && document.visibilityState === "visible") this.track.play().catch(() => {});
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch {
      // Only a convenience: sound is back on next time.
    }
  }

  setMusic(on: boolean): void {
    this.music = on;
    try {
      localStorage.setItem(MUSIC_OFF_KEY, on ? "0" : "1");
    } catch {
      // Only a convenience: the music is back on next time.
    }
    this.syncMusic();
  }

  /** Plays or pauses the music to match the switch and whether the tab is in view; a track is only fetched once it is wanted. */
  private syncMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.music || document.visibilityState !== "visible") {
      this.track?.pause();
      return;
    }
    if (!this.track || !this.musicGain) {
      const track = new Audio();
      track.addEventListener("ended", () => this.advance());
      track.addEventListener("playing", () => {
        if (this.toAnnounce) {
          const started = this.toAnnounce;
          this.toAnnounce = null;
          this.onTrack?.(started);
        }
        this.onPlaying?.();
      });
      track.addEventListener("pause", () => this.onPlaying?.());
      // Through the audio context, not the element's own volume, which iOS ignores.
      const gain = ctx.createGain();
      ctx.createMediaElementSource(track).connect(gain).connect(ctx.destination);
      this.track = track;
      this.musicGain = gain;
      let at = 0;
      const all = TRACKS.map((t) => t.file);
      if (this.startMode === "opening") {
        // The home screen: Freight, whole, from the top; the rest in a random order should the player linger.
        this.queue = [OPENING, ...shuffle(all.filter((f) => f !== OPENING), null)];
      } else if (this.startMode === "fresh") {
        // A game has begun: a random track from the top, not Freight again straight after the home screen.
        this.queue = shuffle(all, OPENING);
      } else {
        try {
          const kept = JSON.parse(sessionStorage.getItem(MUSIC_AT_KEY) ?? "null") as { queue?: unknown; at?: unknown } | null;
          if (Array.isArray(kept?.queue)) this.queue = kept.queue.filter((f): f is string => TRACKS.some((t) => t.file === f));
          if (typeof kept?.at === "number" && kept.at > 0) at = kept.at;
        } catch {
          // Start the soundtrack afresh.
        }
      }
      this.cue(at);
    }
    if (!this.track.paused) return;
    const track = this.track;
    const gain = this.musicGain;
    const start = () => {
      if (this.ctx !== ctx || this.track !== track || !this.music || document.visibilityState !== "visible") return;
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(MUSIC_VOLUME, now + MUSIC_FADE_S);
      // Refused without a tap (a first visit, or a tab coming back into view on iOS); the next tap tries again.
      track.play().catch(() => {});
    };
    // The track plays through the context, so not before the context runs: a page that may not yet make
    // sound would otherwise play it silently, and the tap that allows sound would join the track partway.
    if (ctx.state === "running") start();
    else void ctx.resume().then(start, () => {});
  }

  /** Loads the track at the head of the queue, from `at` seconds in, filling the queue with a fresh shuffle if it has run out. */
  private cue(at: number): void {
    if (!this.queue.length) this.queue = shuffle(TRACKS.map((t) => t.file), this.lastPlayed);
    const file = this.queue[0]!;
    this.lastPlayed = file;
    const track = this.track!;
    track.src = `/music/${file}.m4a`;
    if (at > 0) track.currentTime = at;
    this.toAnnounce = TRACKS.find((t) => t.file === file)!;
    this.remember();
  }

  private lastPlayed: string | null = null;

  /** The track has ended: on to the next. */
  private advance(): void {
    this.queue.shift();
    this.cue(0);
    this.track!.play().catch(() => {});
  }

  /** Keeps the queue and how far the track has got, for this tab. */
  private remember(): void {
    if (!this.track) return;
    try {
      sessionStorage.setItem(MUSIC_AT_KEY, JSON.stringify({ queue: this.queue, at: this.track.currentTime }));
    } catch {
      // Only a convenience: the soundtrack starts afresh instead.
    }
  }

  private unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.out = this.ctx.createGain();
      this.out.gain.value = VOLUME;
      this.out.connect(this.ctx.destination);
      const length = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.syncMusic();
  }

  /** `size` scales effects that come in amounts, like the number of track tiles laid. */
  play(effect: Effect, size = 1): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.out || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - (this.last.get(effect) ?? -1) < (effect === "coin" ? COIN_GAP_S : effect === "payoff" ? PAYOFF_GAP_S : MIN_GAP_S)) return;
    this.last.set(effect, now);
    switch (effect) {
      case "track": {
        // A clank per sleeper laid, up to a handful.
        const clanks = Math.max(1, Math.min(6, Math.round(size / 2)));
        for (let i = 0; i < clanks; i++) this.clank(now + i * 0.11, 1 - i * 0.08);
        break;
      }
      case "station":
        // Hammer blows, each struck a little higher, a ratchet, then two bells rising: it's up.
        for (let i = 0; i < 3; i++) this.thud(now + i * 0.14, 0.9, 1 + i * 0.25);
        for (let i = 0; i < 5; i++) this.burst(now + 0.44 + i * 0.03, 0.02, 3000, 0.22);
        [784, 1175].forEach((f, i) => this.tone(now + 0.62 + i * 0.09, i === 1 ? 0.6 : 0.2, f, "sine", 0.2));
        break;
      case "land":
        // A stake knocked in, then a light rising pair of notes.
        this.burst(now, 0.04, 1400, 0.35, 2);
        [880, 1319].forEach((f, i) => this.tone(now + 0.06 + i * 0.08, i === 1 ? 0.4 : 0.15, f, "sine", 0.16));
        break;
      case "train":
        // A steam whistle greeting the engine: a short toot, then a longer one a fourth higher.
        this.whistle(now, 0.16, 392);
        this.whistle(now + 0.24, 0.5, 523);
        break;
      case "bulldoze":
        this.rumble(now, 0.35);
        break;
      case "error":
        this.tone(now, 0.09, 180, "square", 0.18);
        this.tone(now + 0.11, 0.14, 140, "square", 0.18);
        break;
      case "tick":
        this.burst(now, 0.015, 5000, 0.2);
        break;
      case "step":
        [660, 880].forEach((f, i) => this.tone(now + i * 0.09, 0.25, f, "sine", 0.25));
        break;
      case "connected":
        // A station bell.
        [988, 1319].forEach((f, i) => this.tone(now + i * 0.03, 0.9, f, "sine", 0.22));
        break;
      case "won":
        [523, 659, 784, 1047].forEach((f, i) => this.tone(now + i * 0.13, i === 3 ? 0.8 : 0.2, f, "triangle", 0.3));
        break;
      case "lost":
        [392, 330, 262].forEach((f, i) => this.tone(now + i * 0.2, 0.35, f, "triangle", 0.25));
        break;
      case "coin":
        // A cash register's bright two-note ding.
        this.tone(now, 0.08, 1976, "square", 0.06);
        this.tone(now + 0.07, 0.3, 2637, "square", 0.06);
        break;
      case "payoff":
        // The till's ding, then three bells rising, the last left to ring.
        this.tone(now, 0.08, 1976, "square", 0.06);
        this.tone(now + 0.07, 0.3, 2637, "square", 0.06);
        [1047, 1319, 1568].forEach((f, i) => this.tone(now + 0.12 + i * 0.08, i === 2 ? 0.9 : 0.3, f, "sine", 0.22));
        break;
      case "era":
        // Two soft notes, falling: history has something to say.
        [220, 165].forEach((f, i) => this.tone(now + i * 0.3, 0.3, f, "sine", 0.25));
        break;
    }
  }

  /** A note with a quick attack and an exponential fade. */
  private tone(at: number, length: number, freq: number, type: OscillatorType, gain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(env).connect(this.out!);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  /** A short band of noise: clicks, scrapes and ratchets. */
  private burst(at: number, length: number, freq: number, gain: number, q = 1): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(filter).connect(env).connect(this.out!);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length + 0.02);
  }

  /** Steel on steel: a ringing ping over a scrape. */
  private clank(at: number, level: number): void {
    this.burst(at, 0.05, 2500, 0.9 * level, 2);
    this.tone(at, 0.18, 1750 + Math.random() * 200, "triangle", 0.25 * level);
    this.tone(at, 0.12, 2900, "sine", 0.08 * level);
  }

  /** A hammer on timber: a falling low note and a knock; `pitch` raises the blow (1 is the plain one). */
  private thud(at: number, level: number, pitch = 1): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(160 * pitch, at);
    osc.frequency.exponentialRampToValueAtTime(60 * pitch, at + 0.12);
    env.gain.setValueAtTime(0.4 * level, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
    osc.connect(env).connect(this.out!);
    osc.start(at);
    osc.stop(at + 0.2);
    this.burst(at, 0.04, 900 * pitch, 0.4 * level, 1.5);
  }

  /**
   * A three-chime steam whistle: a major chord on `root` that scoops up to pitch as the steam comes
   * on and sags as it is shut off, over a breath of hiss.
   */
  private whistle(at: number, length: number, root: number): void {
    const ctx = this.ctx!;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(1, at + 0.04);
    env.gain.setValueAtTime(1, at + length - 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    env.connect(this.out!);
    for (const [ratio, gain] of [
      [1, 0.11],
      [1.25, 0.08],
      [1.5, 0.06],
    ]) {
      const osc = ctx.createOscillator();
      const level = ctx.createGain();
      level.gain.value = gain!;
      osc.type = "triangle";
      const f = root * ratio!;
      osc.frequency.setValueAtTime(f * 0.92, at);
      osc.frequency.exponentialRampToValueAtTime(f, at + 0.05);
      osc.frequency.setValueAtTime(f, at + length - 0.06);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, at + length);
      osc.connect(level).connect(env);
      osc.start(at);
      osc.stop(at + length + 0.05);
    }
    this.burst(at, length, 3000, 0.04, 0.6);
  }

  /** Low, falling noise: something coming down. */
  private rumble(at: number, length: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(900, at);
    filter.frequency.exponentialRampToValueAtTime(120, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.7, at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(filter).connect(env).connect(this.out!);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length + 0.02);
  }
}

/** The files in a random order, never opening with `avoid` (the track just played) when there is a choice. */
function shuffle(files: string[], avoid: string | null): string[] {
  const order = files.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  if (order.length > 1 && order[0] === avoid) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

function readMusic(): boolean {
  try {
    return localStorage.getItem(MUSIC_OFF_KEY) !== "1";
  } catch {
    return true;
  }
}
