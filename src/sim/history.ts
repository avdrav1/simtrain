/**
 * The single source of every historical number in the game: the price level, rail prices, how steel
 * works made iron and steel over the years, and the dates railroad and steel technology arrived.
 *
 * Sources:
 * - Price index: Warren–Pearson wholesale price index, all commodities, 1910–14 = 100. 1830–1849 from
 *   Historical Statistics of the US (1960), series E1; 1850–1894 annual means of FRED
 *   M0448AUSM323NNBR; 1895–1914 FRED M0448BUSM336NNBR × 1.46, chained at the 1890–94 overlap.
 * - Rails, $ per gross ton: iron 1847–1866 series E108 ("Iron rails, Eastern Pennsylvania mill");
 *   steel 1867 E108 ("Steel rails, Bessemer", New York); steel 1868–1915 annual means of FRED
 *   M04181US000PAM288NNBR.
 */

/** A month in history: [year, month], the month running 1–12. */
export type HistDate = readonly [year: number, month: number];

export const PRICE_INDEX: Readonly<Record<number, number>> = {
  1830: 91, 1831: 94, 1832: 96, 1833: 95, 1834: 90, 1835: 100, 1836: 114, 1837: 115, 1838: 110, 1839: 112,
  1840: 95, 1841: 92, 1842: 82, 1843: 75, 1844: 77, 1845: 83, 1846: 83, 1847: 90, 1848: 82, 1849: 82,
  1850: 84.0, 1851: 83.1, 1852: 88.4, 1853: 96.9, 1854: 108.2, 1855: 110.2, 1856: 104.7, 1857: 110.8, 1858: 93.4, 1859: 94.8,
  1860: 92.7, 1861: 88.6, 1862: 103.8, 1863: 133.2, 1864: 192.9, 1865: 185.3, 1866: 173.8, 1867: 162.4, 1868: 158.0, 1869: 150.9,
  1870: 134.6, 1871: 130.3, 1872: 135.8, 1873: 133.2, 1874: 125.5, 1875: 118.4, 1876: 110.4, 1877: 106.3, 1878: 90.8, 1879: 89.6,
  1880: 100.2, 1881: 102.8, 1882: 108.3, 1883: 100.5, 1884: 92.7, 1885: 85.0, 1886: 81.5, 1887: 84.5, 1888: 86.0, 1889: 81.3,
  1890: 81.9, 1891: 81.7, 1892: 76.4, 1893: 78.2, 1894: 70.0, 1895: 71.4, 1896: 67.9, 1897: 68.2, 1898: 70.8, 1899: 76.5,
  1900: 81.9, 1901: 80.7, 1902: 85.8, 1903: 87.0, 1904: 87.2, 1905: 87.7, 1906: 89.9, 1907: 95.2, 1908: 91.8, 1909: 99.0,
  1910: 102.8, 1911: 94.6, 1912: 100.9, 1913: 101.9, 1914: 99.4,
};
export const IRON_RAIL_PRICE: Readonly<Record<number, number>> = {
  1847: 69.38, 1848: 62.25, 1849: 53.88, 1850: 47.88, 1851: 45.63, 1852: 48.38, 1853: 77.25, 1854: 80.13, 1855: 62.88, 1856: 64.38,
  1857: 64.25, 1858: 50.0, 1859: 49.38, 1860: 48.0, 1861: 42.38, 1862: 41.75, 1863: 76.88, 1864: 126.0, 1865: 98.63, 1866: 86.75,
};
export const STEEL_RAIL_PRICE: Readonly<Record<number, number>> = {
  1867: 166.0, 1868: 158.5, 1869: 132.2, 1870: 106.8, 1871: 102.5, 1872: 111.9, 1873: 120.6, 1874: 94.3, 1875: 68.8, 1876: 59.2,
  1877: 45.6, 1878: 42.2, 1879: 48.2, 1880: 67.5, 1881: 61.1, 1882: 48.5, 1883: 37.8, 1884: 30.8, 1885: 28.5, 1886: 34.5,
  1887: 37.1, 1888: 29.8, 1889: 29.2, 1890: 31.8, 1891: 29.9, 1892: 30.0, 1893: 28.1, 1894: 24.0, 1895: 24.3, 1896: 28.0,
  1897: 18.8, 1898: 17.6, 1899: 28.1, 1900: 32.3, 1901: 27.3, 1902: 28.0, 1903: 28.0, 1904: 28.0, 1905: 28.0, 1906: 28.0,
  1907: 28.0, 1908: 28.0, 1909: 28.0, 1910: 28.0, 1911: 28.0, 1912: 28.0, 1913: 28.0, 1914: 28.0, 1915: 28.0,
};

const clamp = (y: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.floor(y)));

/** The wholesale price index for calendar year `y`, clamped to 1830–1914. */
export function index(y: number): number {
  return PRICE_INDEX[clamp(y, 1830, 1914)]!;
}

/** Dollars a ton of iron rail in `y`: the 1847 price before then, and after 1866 (when the series turns to steel) the 1866 price moved with the price index. */
export function ironRailPrice(y: number): number {
  if (y <= 1866) return IRON_RAIL_PRICE[clamp(y, 1847, 1866)]!;
  return Math.round((86.75 * index(y)) / index(1866) * 100) / 100;
}

/** Dollars a ton of steel rail in `y`, clamped to 1867–1915. */
export function steelRailPrice(y: number): number {
  return STEEL_RAIL_PRICE[clamp(y, 1867, 1915)]!;
}

/** The share of today's list prices things cost at the price index: 0.5 × index / 100. */
export const PRICE_SCALE = 0.5;

/** The share of list prices everything the company pays costs in calendar year `y`: 0.50 in 1835, 0.59 in 1875, 0.41 in 1890. */
export function priceLevel(y: number): number {
  return Math.round(PRICE_SCALE * index(y)) / 100;
}

/** Rails: steel goes on sale, iron stops being made. New bridges are steel from the Eads Bridge on. */
export const STEEL_RAILS_ON_SALE: HistDate = [1867, 1];
export const IRON_RAILS_OFF_SALE: HistDate = [1884, 1];
export const STEEL_BRIDGES: HistDate = [1874, 7];

/** Big towns build steel-frame skyscrapers from this month (the Home Insurance Building). */
export const SKYSCRAPERS: HistDate = [1885, 1];
/** The Mesabi Range: iron mines dig half as much again. */
export const MESABI: HistDate = [1892, 10];

/** How a steel works turns ore and coal into metal, era by era. */
export interface WorksEra {
  /** The first month it applies; the first era applies from any start. */
  from: HistDate | null;
  process: string;
  product: "iron" | "steel";
  /** Tonnes of ore and coal for each tonne of product. */
  ore: number;
  coal: number;
  /** Tonnes an hour a works makes at each level. */
  perLevel: number;
}

export const WORKS_ERAS: readonly WorksEra[] = [
  { from: null, process: "Puddled wrought iron", product: "iron", ore: 2.0, coal: 3.0, perLevel: 3 },
  { from: [1865, 5], process: "Bessemer converters", product: "steel", ore: 2.0, coal: 2.5, perLevel: 5 },
  { from: [1875, 8], process: "Hard driving (Edgar Thomson)", product: "steel", ore: 2.0, coal: 2.0, perLevel: 7 },
  { from: [1886, 1], process: "Open hearth", product: "steel", ore: 1.8, coal: 1.6, perLevel: 8 },
];

/** The works era in force for a world: the latest whose month has come, else the first. */
export function worksEra(world: { reached(date: HistDate): boolean }): WorksEra {
  return [...WORKS_ERAS].reverse().find((e) => e.from === null || world.reached(e.from))!;
}

/** Railroad and steel technology, in date order, with the news line each makes. */
export const TECH = [
  { id: "bessemer", at: [1856, 8], text: "Henry Bessemer tells the British Association how to make steel by blowing air through molten iron." },
  {
    id: "bessemerUS",
    at: [1865, 5],
    text: "The first Bessemer steel in America is blown at Wyandotte and the first steel rails are rolled in Chicago. Steel works now make Steel.",
  },
  { id: "steelRails", at: [1867, 1], text: "Steel rails go on sale at about $166 a ton, twice the price of iron, but they outlast it many times over." },
  { id: "airBrake", at: [1869, 4], text: "George Westinghouse patents the air brake: trains can run faster and still stop." },
  { id: "steelBridges", at: [1874, 7], text: "The Eads Bridge opens at St. Louis, the first great bridge of steel. New bridges are built of steel." },
  { id: "hardDriving", at: [1875, 8], text: "Carnegie's Edgar Thomson Works at Braddock makes its first steel: works make more with less coal." },
  { id: "ironRailsEnd", at: [1884, 1], text: "Steel rails now cost less than iron: iron rails are no longer made." },
  {
    id: "skyscrapers",
    at: [1885, 1],
    text: "Chicago's Home Insurance Building, framed in iron and steel, is finished: big towns can build skyscrapers with Steel.",
  },
  { id: "openHearth", at: [1886, 1], text: "Homestead's open-hearth furnaces start up: works need less ore and coal for each ton." },
  { id: "mesabi", at: [1892, 10], text: "The first Mesabi Range ore is shipped from Minnesota: iron mines dig half as much again." },
  { id: "steelCars", at: [1897, 1], text: "Pressed-steel freight cars go into service: each car carries a quarter more." },
  {
    id: "safetyAct",
    at: [1900, 1],
    text: "The Safety Appliance Act's deadline passes: every car has air brakes and automatic couplers, and trains break down less.",
  },
  { id: "usSteel", at: [1901, 3], text: "J. P. Morgan forms U.S. Steel, buying out Andrew Carnegie." },
] as const satisfies ReadonlyArray<{ id: string; at: HistDate; text: string }>;

export type TechId = (typeof TECH)[number]["id"];

/** The month technology `id` arrives. */
export function techDate(id: TechId): HistDate {
  return TECH.find((t) => t.id === id)!.at;
}

/** Trains run this much faster once the air brake is in. */
export const AIR_BRAKE_SPEED = 1.1;
/** Pressed-steel freight cars carry this much more. */
export const STEEL_CAR_CAPACITY = 1.25;
/** Breakdowns are this likely once the Safety Appliance Act's deadline passes. */
export const SAFETY_BREAKDOWN = 0.7;
/** Iron mines dig this much more once Mesabi ore ships. */
export const MESABI_OUTPUT = 1.5;

/** The financial panics, each with the month it broke and what set it off (see era.ts). */
export const PANICS: ReadonlyArray<readonly [year: number, month: number, flavour: string]> = [
  [1837, 5, "New York banks stop paying out in gold and silver."],
  [1857, 8, "The Ohio Life Insurance and Trust Company fails."],
  [1873, 9, "Jay Cooke & Company fails and the New York exchange closes for ten days."],
  [1884, 5, "Grant & Ward collapses on Wall Street."],
  [1893, 5, "The Philadelphia and Reading Railroad goes bankrupt."],
  [1907, 10, "The Knickerbocker Trust Company fails."],
];
