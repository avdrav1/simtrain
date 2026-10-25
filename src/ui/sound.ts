/**
 * Sound effects, synthesised with Web Audio so there are no files to load, and the music, one
 * long track streamed from `public/music`. Browsers (iOS Safari above all) only let a page make
 * sound after the player touches it, so the audio context is created, and the music started, on
 * the first tap, click or key press.
 */

export type Effect =
  | "track"
  | "station"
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
/** Where the music had got to, kept for this tab so a restart or the next map carries on from there. */
const MUSIC_AT_KEY = "simtrain.music.at";
const MUSIC_SRC = "/music/assembler.m4a";
/** The track is mastered to about -16 LUFS; this sits it under the effects. */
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

  constructor() {
    this.muted = readMuted();
    this.music = readMusic();
    const unlock = () => this.unlock();
    for (const type of ["pointerdown", "touchend", "keydown"]) addEventListener(type, unlock, { capture: true });
    // No music from a tab in the background.
    document.addEventListener("visibilitychange", () => this.syncMusic());
    addEventListener("pagehide", () => {
      if (!this.track) return;
      try {
        sessionStorage.setItem(MUSIC_AT_KEY, String(this.track.currentTime));
      } catch {
        // Only a convenience: the music starts from the top instead.
      }
    });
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

  /** Plays or pauses the music to match the switch and whether the tab is in view; the track is only fetched once it is wanted. */
  private syncMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.music || document.visibilityState !== "visible") {
      this.track?.pause();
      return;
    }
    if (!this.track || !this.musicGain) {
      const track = new Audio(MUSIC_SRC);
      track.loop = true;
      try {
        const at = Number(sessionStorage.getItem(MUSIC_AT_KEY));
        if (at > 0) track.currentTime = at;
      } catch {
        // Start from the top.
      }
      // Through the audio context, not the element's own volume, which iOS ignores.
      const gain = ctx.createGain();
      ctx.createMediaElementSource(track).connect(gain).connect(ctx.destination);
      this.track = track;
      this.musicGain = gain;
    }
    if (!this.track.paused) return;
    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0, now);
    this.musicGain.gain.linearRampToValueAtTime(MUSIC_VOLUME, now + MUSIC_FADE_S);
    // Refused without a tap (a tab coming back into view on iOS); the next tap tries again.
    this.track.play().catch(() => {});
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
        // Hammer blows, then a ratchet.
        for (let i = 0; i < 3; i++) this.thud(now + i * 0.16, 0.9);
        for (let i = 0; i < 6; i++) this.burst(now + 0.5 + i * 0.035, 0.02, 3000, 0.25);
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

  /** A hammer on timber: a falling low note and a knock. */
  private thud(at: number, level: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(160, at);
    osc.frequency.exponentialRampToValueAtTime(60, at + 0.12);
    env.gain.setValueAtTime(0.4 * level, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
    osc.connect(env).connect(this.out!);
    osc.start(at);
    osc.stop(at + 0.2);
    this.burst(at, 0.04, 900, 0.4 * level, 1.5);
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
