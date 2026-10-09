/**
 * Businesses the railway company owns beside its passenger stations: shops, hotels and offices.
 * They earn from the riders arriving at the station they stand by, cost upkeep every hour whether
 * or not anyone comes, and are worth more as their town grows and is well served. Every number here
 * is a balance choice; tests pin the behaviour, not the values.
 */

import type { Service } from "./economy";

export type BusinessKind = "shop" | "hotel" | "office";

/** What the Business tool can buy: a business, or a plot of land. */
export type PropertyKind = BusinessKind | "land";

/** List price of one plot of land, at the year's price level like everything else. */
export const LAND_PRICE = 20_000;

export interface BusinessType {
  kind: BusinessKind;
  name: string;
  /** Tiles along each side: 1 or 2. */
  size: number;
  price: number;
  /** Charged every hour. */
  upkeep: number;
  /** Paid for each rider arriving at its station. */
  perRider: number;
  /** Paid for each tile each arriving rider rode. */
  perRiderTile: number;
  /** Paid each hour for every 10 people in its town. */
  perTenPeople: number;
  /** Jobs it offers its town: more people with work there (see World.jobs). */
  jobs: number;
  /** One line on what it is for. */
  blurb: string;
}

export const BUSINESSES: Readonly<Record<BusinessKind, BusinessType>> = {
  shop: {
    kind: "shop",
    name: "Shop",
    size: 1,
    price: 150_000,
    upkeep: 250,
    perRider: 40,
    perRiderTile: 0,
    perTenPeople: 0,
    jobs: 20,
    blurb: "Earns from every rider getting off",
  },
  hotel: {
    kind: "hotel",
    name: "Hotel",
    size: 1,
    price: 400_000,
    upkeep: 1_000,
    perRider: 0,
    perRiderTile: 2,
    perTenPeople: 0,
    jobs: 30,
    blurb: "Earns most from riders who came a long way",
  },
  office: {
    kind: "office",
    name: "Office",
    size: 2,
    price: 600_000,
    upkeep: 800,
    perRider: 20,
    perRiderTile: 0,
    perTenPeople: 8,
    jobs: 80,
    blurb: "Earns from riders and rent from a big town",
  },
};

export const BUSINESS_KINDS: readonly BusinessKind[] = ["shop", "hotel", "office"];

/** A business must have a tile within this many tiles (straight line) of a platform tile of one of the player's passenger stations. */
export const BUSINESS_REACH = 4;

/** Income is multiplied by this for its town's service. */
export const SERVICE_INCOME: Readonly<Record<Service, number>> = { good: 1.25, fair: 1, poor: 0.75, none: 1 };
/** Sale value is multiplied by this for its town's service. */
export const SERVICE_VALUE: Readonly<Record<Service, number>> = { good: 1.1, fair: 1, poor: 0.85, none: 1 };

export function isBusinessKind(kind: string): kind is BusinessKind {
  return kind in BUSINESSES;
}

/** What one station's riders brought in the last hour. */
export interface Arrivals {
  riders: number;
  /** Tiles they rode, all together. */
  riderTiles: number;
}

/**
 * What a business earns in an hour, before upkeep: its share of its station's arrivals (`share`
 * businesses of its kind stand by that station), plus rent from its town's people, times its
 * town's service.
 */
export function hourlyIncome(kind: BusinessKind, arrivals: Arrivals | null, population: number, service: Service, share = 1): number {
  const t = BUSINESSES[kind];
  const fromRiders = arrivals ? (t.perRider * arrivals.riders + t.perRiderTile * arrivals.riderTiles) / Math.max(1, share) : 0;
  const rent = arrivals ? t.perTenPeople * Math.floor(population / 10) : 0;
  return Math.round((fromRiders + rent) * SERVICE_INCOME[service]);
}

/**
 * What land bought for `price` would sell for: that price times its value, which follows its
 * town's size since it was bought (0.6 at nothing, 1 the same, up to 1.6 at 2.5 times) and its
 * service.
 */
export function landValue(price: number, populationNow: number, populationThen: number, service: Service): number {
  const growth = Math.min(2.5, populationNow / Math.max(1, populationThen));
  return Math.round(price * (0.6 + 0.4 * growth) * SERVICE_VALUE[service]);
}

/** What a business would sell for: its price times the value of its land (see landValue). */
export function saleValue(kind: BusinessKind, populationNow: number, populationThen: number, service: Service): number {
  return landValue(BUSINESSES[kind].price, populationNow, populationThen, service);
}
