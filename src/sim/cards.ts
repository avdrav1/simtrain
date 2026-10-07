/**
 * A run's cards: a run is a goal game that lasts a set number of years, with one card to pick of
 * three at the start and after each year's close. A card is a perk, a trade-off, or a deal (money
 * now for a lasting penalty), and lasts the whole run. Pure data plus pure functions; the world
 * applies the combined modifiers where each thing is reckoned. Every number here is a balance choice.
 */
import { createRng } from "./rng";

/** Years a run lasts: it is complete at the close of this year. */
export const RUN_YEARS = 5;
/** Targets a year must meet, of its three, for the run to go on. */
export const RUN_TARGETS_NEEDED = 2;

export type CardKind = "perk" | "policy" | "problem";

export const KIND_LABEL: Readonly<Record<CardKind, string>> = { perk: "Perk", policy: "Trade-off", problem: "Deal" };

/** What a run's cards change: multipliers (1 = unchanged) and switches. */
export interface CardMods {
  fares: number;
  freight: number;
  running: number;
  upkeep: number;
  riders: number;
  tax: number;
  storeyCost: number;
  output: number;
  targets: number;
  fairFullPace: boolean;
}

export const NO_MODS: Readonly<CardMods> = {
  fares: 1,
  freight: 1,
  running: 1,
  upkeep: 1,
  riders: 1,
  tax: 1,
  storeyCost: 1,
  output: 1,
  targets: 1,
  fairFullPace: false,
};

export const CARD_IDS = [
  "season-tickets",
  "freight-contracts",
  "efficient-engines",
  "track-gang",
  "investor",
  "tax-break",
  "express-fares",
  "modest-targets",
  "deferred-maintenance",
  "boomtowns",
  "double-shifts",
  "builders-merchant",
  "rival-coaches",
  "strict-inspectors",
  "land-rent",
  "bond-issue",
  "mill-quotas",
  "hard-bargain",
] as const;

export type CardId = (typeof CARD_IDS)[number];

export interface Card {
  id: CardId;
  kind: CardKind;
  name: string;
  text: string;
  /** Dollars paid in when it is picked. */
  grant: number;
  mods: Partial<CardMods>;
}

export const CARDS: Readonly<Record<CardId, Card>> = {
  "season-tickets": { id: "season-tickets", kind: "perk", name: "Season tickets", text: "Fares bring in a fifth more.", grant: 0, mods: { fares: 1.2 } },
  "freight-contracts": {
    id: "freight-contracts",
    kind: "perk",
    name: "Freight contracts",
    text: "Towns pay 30% more for the materials you deliver.",
    grant: 0,
    mods: { freight: 1.3 },
  },
  "efficient-engines": { id: "efficient-engines", kind: "perk", name: "Efficient engines", text: "Trains cost a fifth less to run.", grant: 0, mods: { running: 0.8 } },
  "track-gang": { id: "track-gang", kind: "perk", name: "Track gang", text: "Track and stations cost 30% less to keep.", grant: 0, mods: { upkeep: 0.7 } },
  investor: { id: "investor", kind: "perk", name: "Investor", text: "$1,000,000 in the bank now.", grant: 1_000_000, mods: {} },
  "tax-break": { id: "tax-break", kind: "perk", name: "Tax break", text: "Corporate tax halved.", grant: 0, mods: { tax: 0.5 } },
  "express-fares": {
    id: "express-fares",
    kind: "policy",
    name: "Express fares",
    text: "Fares 35% higher, but 15% fewer people set out by train.",
    grant: 0,
    mods: { fares: 1.35, riders: 0.85 },
  },
  "modest-targets": {
    id: "modest-targets",
    kind: "policy",
    name: "Modest targets",
    text: "Each year's targets ask 30% less, but fares are 10% lower.",
    grant: 0,
    mods: { targets: 0.7, fares: 0.9 },
  },
  "deferred-maintenance": {
    id: "deferred-maintenance",
    kind: "policy",
    name: "Deferred maintenance",
    text: "Upkeep halved, but trains cost a fifth more to run.",
    grant: 0,
    mods: { upkeep: 0.5, running: 1.2 },
  },
  boomtowns: {
    id: "boomtowns",
    kind: "policy",
    name: "Boomtowns",
    text: "Towns with fair service grow at full pace, but tax is half as much again.",
    grant: 0,
    mods: { fairFullPace: true, tax: 1.5 },
  },
  "double-shifts": {
    id: "double-shifts",
    kind: "policy",
    name: "Double shifts",
    text: "Factories make half as much again, but upkeep is a fifth higher.",
    grant: 0,
    mods: { output: 1.5, upkeep: 1.2 },
  },
  "builders-merchant": {
    id: "builders-merchant",
    kind: "policy",
    name: "Builders' merchant",
    text: "Towns build with 40% less material, but you're paid a fifth less per tonne.",
    grant: 0,
    mods: { storeyCost: 0.6, freight: 0.8 },
  },
  "rival-coaches": {
    id: "rival-coaches",
    kind: "problem",
    name: "Rival coaches",
    text: "$1,500,000 now, but 15% fewer people set out by train.",
    grant: 1_500_000,
    mods: { riders: 0.85 },
  },
  "strict-inspectors": {
    id: "strict-inspectors",
    kind: "problem",
    name: "Strict inspectors",
    text: "$1,000,000 now, but trains cost a quarter more to run.",
    grant: 1_000_000,
    mods: { running: 1.25 },
  },
  "land-rent": {
    id: "land-rent",
    kind: "problem",
    name: "Land rent",
    text: "$1,200,000 now, but upkeep is half as much again.",
    grant: 1_200_000,
    mods: { upkeep: 1.5 },
  },
  "bond-issue": {
    id: "bond-issue",
    kind: "problem",
    name: "Bond issue",
    text: "$2,000,000 now, but each year's targets ask 30% more.",
    grant: 2_000_000,
    mods: { targets: 1.3 },
  },
  "mill-quotas": {
    id: "mill-quotas",
    kind: "problem",
    name: "Mill quotas",
    text: "$1,000,000 now, but factories make 30% less.",
    grant: 1_000_000,
    mods: { output: 0.7 },
  },
  "hard-bargain": {
    id: "hard-bargain",
    kind: "problem",
    name: "Hard bargain",
    text: "$1,200,000 now, but you're paid a quarter less per tonne delivered.",
    grant: 1_200_000,
    mods: { freight: 0.75 },
  },
};

const NUMERIC_MODS = ["fares", "freight", "running", "upkeep", "riders", "tax", "storeyCost", "output", "targets"] as const;

/** The cards' modifiers combined: multipliers multiply, a switch is on if any card turns it on. */
export function cardMods(cards: readonly CardId[]): CardMods {
  const mods: CardMods = { ...NO_MODS };
  for (const id of cards) {
    const card = CARDS[id].mods;
    for (const key of NUMERIC_MODS) mods[key] *= card[key] ?? 1;
    if (card.fairFullPace) mods.fairFullPace = true;
  }
  return mods;
}

const OFFER_KINDS: readonly CardKind[] = ["perk", "policy", "problem"];

/**
 * The cards to pick from next: one of each kind, none already taken, the same every time for the
 * same seed and cards taken. With six of each kind and at most four taken, no pool runs dry.
 */
export function drawOffer(seed: number, taken: readonly CardId[]): CardId[] {
  const rng = createRng((seed ^ Math.imul(taken.length + 1, 0x9e3779b1)) >>> 0);
  const offer: CardId[] = [];
  for (const kind of OFFER_KINDS) {
    const pool = CARD_IDS.filter((id) => CARDS[id].kind === kind && !taken.includes(id));
    if (pool.length > 0) offer.push(pool[Math.floor(rng() * pool.length)]!);
  }
  return offer;
}

export type RunEnd = "bankrupt" | "targets" | "goal";

/** A run in play or finished (World.run). */
export interface Run {
  /** The map's seed, also seeding the cards offered. */
  seed: number;
  /** Cards taken, in order; they last the whole run. */
  cards: CardId[];
  /** Cards waiting to be picked from; while set, the simulation stands still. */
  offer: CardId[] | null;
  status: "playing" | "won" | "lost";
  reason: RunEnd | null;
  endedAt: number | null;
  /** Net worth at the close of the final year; null unless won. */
  score: number | null;
}
