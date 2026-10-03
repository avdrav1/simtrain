/**
 * Sound effects, synthesised with Web Audio so there are no files to load. Browsers (iOS Safari
 * above all) only let a page make sound after the player touches it, so the audio context is
 * created on the first tap, click or key press.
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
  | "coin";

const MUTED_KEY = "simtrain.sound.muted";
/** The same effect is not repeated faster than this, so dragging a bulldozer doesn't roar. */
const MIN_GAP_S = 0.09;
/** Fares come in all the time at speed; the till rings at most this often. */
const COIN_GAP_S = 0.8;
const VOLUME = 0.8;

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<Effect, number>();
  muted: boolean;

  constructor() {
    this.muted = readMuted();
    const unlock = () => this.unlock();
    for (const type of ["pointerdown", "touchend", "keydown"]) addEventListener(type, unlock, { capture: true });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch {
      // Only a convenience: sound is back on next time.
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
  }

  /** `size` scales effects that come in amounts, like the number of track tiles laid. */
  play(effect: Effect, size = 1): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.out || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - (this.last.get(effect) ?? -1) < (effect === "coin" ? COIN_GAP_S : MIN_GAP_S)) return;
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
        // A two-note horn.
        this.horn(now, 0.22, [330, 415]);
        this.horn(now + 0.28, 0.4, [277, 349]);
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

  private horn(at: number, length: number, freqs: number[]): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1400;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.12, at + 0.03);
    env.gain.setValueAtTime(0.12, at + length - 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    filter.connect(env).connect(this.out!);
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = f;
      osc.connect(filter);
      osc.start(at);
      osc.stop(at + length + 0.05);
    }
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
