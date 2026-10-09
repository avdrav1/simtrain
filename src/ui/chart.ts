/**
 * A small line or bar chart drawn as SVG, for the History and Population tabs: tidy axis ticks, a zero
 * line when values go below it, and a readout of the point under the finger or pointer.
 */

export interface Series {
  name: string;
  /** Any CSS colour, including design tokens such as `var(--good)`. */
  colour: string;
  /** One value a point (a day or an hour), null where there is none. */
  values: Array<number | null>;
}

export interface ChartOptions {
  series: Series[];
  /** One label a point, shown in the readout. */
  labels: string[];
  /** Full values in the readout. */
  format: (n: number) => string;
  /** Short values on the axis. */
  short?: (n: number) => string;
  /** Bars instead of lines (first series only): green above zero, red below. */
  bars?: boolean;
  /** Whether the axis reaches down (or up) to zero; without it, it spans only the values, so small changes show. Default true. */
  fromZero?: boolean;
  /** Values are whole numbers (people): no ticks between them. */
  whole?: boolean;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const W = 600;
const H = 220;
const LEFT = 58;
const RIGHT = 10;
const TOP = 10;
const BOTTOM = 14;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Round, evenly spaced ticks covering lo..hi: steps of 1, 2 or 5 times a power of ten, and at least `minStep`. */
export function ticks(lo: number, hi: number, most = 4, minStep = 0): number[] {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / most;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(minStep, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!);
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  if (out.at(-1)! < hi) out.push(out.at(-1)! + step);
  return out;
}

/** 1.2M, 350k, 40 and so on. */
export function compact(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (a >= 1_000_000) return `${sign}${+(a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
  if (a >= 1_000) return `${sign}${+(a / 1_000).toFixed(a >= 10_000 ? 0 : 1)}k`;
  return `${sign}${Math.round(a)}`;
}

export function chart(options: ChartOptions): HTMLElement {
  const { series, labels, format, bars = false, fromZero = true, whole = false } = options;
  const short = options.short ?? compact;
  const n = labels.length;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const lo = fromZero || all.length === 0 ? Math.min(0, ...all) : Math.min(...all);
  const hi = fromZero || all.length === 0 ? Math.max(0, ...all) : Math.max(...all);
  const marks = ticks(lo, hi, 4, whole ? 1 : 0);
  const min = marks[0]!;
  const max = marks.at(-1)!;
  const plotW = W - LEFT - RIGHT;
  const plotH = H - TOP - BOTTOM;
  const y = (v: number) => TOP + plotH - ((v - min) / (max - min)) * plotH;
  const slot = plotW / Math.max(n, 1);
  const x = (i: number) => LEFT + slot * (i + 0.5);

  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart-svg", role: "img" });
  for (const m of marks) {
    root.append(svg("line", { x1: LEFT, x2: W - RIGHT, y1: y(m), y2: y(m), class: m === 0 ? "zero" : "grid" }));
    const label = svg("text", { x: LEFT - 8, y: y(m) + 4, "text-anchor": "end", class: "tick" });
    label.textContent = short(m);
    root.append(label);
  }

  if (bars && series[0]) {
    const width = Math.max(1, slot * 0.7);
    series[0].values.forEach((v, i) => {
      if (v === null || v === 0) return;
      root.append(svg("rect", {
        x: x(i) - width / 2,
        y: Math.min(y(v), y(0)),
        width,
        height: Math.max(1, Math.abs(y(v) - y(0))),
        rx: Math.min(3, width / 3),
        fill: v > 0 ? "var(--good)" : "var(--bad)",
      }));
    });
  } else {
    for (const s of series) {
      let d = "";
      let pen = false;
      s.values.forEach((v, i) => {
        if (v === null) {
          pen = false;
          return;
        }
        d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
        pen = true;
      });
      if (d) root.append(svg("path", { d, stroke: s.colour, class: "series" }));
      // A lone point (one day of history) shows as a dot.
      if (n === 1 && s.values[0] != null) root.append(svg("circle", { cx: x(0), cy: y(s.values[0]), r: 4, fill: s.colour }));
    }
  }

  const guide = svg("line", { x1: 0, x2: 0, y1: TOP, y2: TOP + plotH, class: "guide", visibility: "hidden" });
  root.append(guide);

  const readout = document.createElement("div");
  readout.className = "chart-readout";
  const show = (i: number) => {
    const parts = series
      .filter((s) => s.values[i] != null)
      .map((s) => {
        const item = document.createElement("span");
        const dot = document.createElement("i");
        dot.style.background = bars ? (s.values[i]! < 0 ? "var(--bad)" : "var(--good)") : s.colour;
        item.append(dot, `${series.length > 1 ? `${s.name} ` : ""}${format(s.values[i]!)}`);
        return item;
      });
    const day = document.createElement("b");
    day.textContent = labels[i] ?? "";
    readout.replaceChildren(day, ...parts);
  };
  const pick = (e: PointerEvent) => {
    const box = root.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.floor((px - LEFT) / slot)));
    guide.setAttribute("x1", String(x(i)));
    guide.setAttribute("x2", String(x(i)));
    guide.setAttribute("visibility", "visible");
    show(i);
  };
  root.addEventListener("pointerdown", pick);
  root.addEventListener("pointermove", pick);
  root.addEventListener("pointerleave", () => {
    guide.setAttribute("visibility", "hidden");
    show(n - 1);
  });
  if (n > 0) show(n - 1);

  const wrap = document.createElement("div");
  wrap.className = "chart";
  wrap.append(readout, root);
  return wrap;
}
