/**
 * Pointers drawn over the game: a short tour that points at the HUD one control at a time, and a
 * single pointer during play at the place the next step of the goal happens.
 */

/** What a pointer points at: HUD elements (their combined box) or a point on screen. */
export type Target = HTMLElement[] | { x: number; y: number };

export interface TourStop {
  title: string;
  text: string;
  /** Looked up every frame, since the HUD reflows and the camera moves. Null: a card in the middle. */
  target: () => Target | null;
  /** Run when this stop opens, e.g. to bring a town into view. */
  enter?: () => void;
}

/** Room between a pointer's bubble and what it points at. */
const GAP = 14;
/** Padding round a highlighted element. */
const PAD = 6;
/** Radius of the highlight round a point on the map. */
export const SPOT_RADIUS = 56;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, children: Array<Node | string> = []) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function boxOf(target: Target): DOMRect | null {
  if (!Array.isArray(target)) return new DOMRect(target.x - SPOT_RADIUS, target.y - SPOT_RADIUS, SPOT_RADIUS * 2, SPOT_RADIUS * 2);
  const rects = target.filter((e) => e.isConnected && !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return new DOMRect(left - PAD, top - PAD, right - left + 2 * PAD, bottom - top + 2 * PAD);
}

/** Whether two boxes overlap. */
function meets(a: { left: number; top: number; right: number; bottom: number }, b: DOMRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Puts `bubble` beside `box`, below it if there is room and above it otherwise, kept on screen, with
 * its arrow lined up on the box's centre. Where below would cover one of `clear` (the tool's choices
 * under the toolbar, the checklist), it goes to the right of `island` (the toolbar group the target
 * is in, so the rest of the group stays readable) instead, when there is room there and that covers none.
 */
function place(bubble: HTMLElement, arrow: HTMLElement, box: DOMRect, clear: readonly DOMRect[] = [], island: DOMRect = box): void {
  const w = bubble.offsetWidth;
  const h = bubble.offsetHeight;
  const margin = 8;
  const centre = box.left + box.width / 2;
  const left = Math.max(margin, Math.min(innerWidth - w - margin, centre - w / 2));
  const belowTop = Math.min(box.bottom + GAP, innerHeight - h - margin);
  const middle = box.top + box.height / 2;
  const side = { left: island.right + GAP, top: Math.max(margin, Math.min(innerHeight - h - margin, middle - h / 2)) };
  const right =
    clear.some((r) => meets({ left, top: belowTop, right: left + w, bottom: belowTop + h }, r)) &&
    side.left + w <= innerWidth - margin &&
    !clear.some((r) => meets({ ...side, right: side.left + w, bottom: side.top + h }, r));
  bubble.classList.toggle("right", right);
  if (right) {
    bubble.style.left = `${side.left}px`;
    bubble.style.top = `${side.top}px`;
    bubble.classList.remove("below", "above");
    arrow.style.left = "";
    arrow.style.top = `${Math.max(10, Math.min(h - 10, middle - side.top))}px`;
    return;
  }
  const below = box.bottom + GAP + h <= innerHeight - margin || box.top - GAP - h < margin;
  const top = below ? belowTop : box.top - GAP - h;
  bubble.style.left = `${left}px`;
  bubble.style.top = `${Math.max(margin, top)}px`;
  bubble.classList.toggle("below", below);
  bubble.classList.toggle("above", !below);
  arrow.style.left = `${Math.max(14, Math.min(w - 14, centre - left))}px`;
  arrow.style.top = "";
}

/** Called when a tour closes: whether it was seen to the end, and the stop it closed on (counting from 0). */
type TourDone = (completed: boolean, stop: number) => void;

export class Coach {
  private readonly layer: HTMLDivElement;
  /** Darkens everything but the target; its box is the target's. */
  private readonly spot: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly cardArrow: HTMLDivElement;
  private readonly cardBody: HTMLDivElement;
  /** The in-play pointer: a small bubble and a pulsing ring, neither of which takes clicks. */
  private readonly hint: HTMLDivElement;
  private readonly hintArrow: HTMLDivElement;
  private readonly hintText: HTMLSpanElement;
  private readonly hintRing: HTMLDivElement;
  private tour: { stops: TourStop[]; index: number; done: TourDone } | null = null;

  /** `keepClear`: HUD elements the in-play pointer moves aside for rather than cover. */
  constructor(root: HTMLElement, private readonly keepClear: readonly HTMLElement[] = []) {
    this.spot = el("div", "coach-spot");
    this.cardArrow = el("div", "coach-arrow");
    this.cardBody = el("div", "coach-body");
    this.card = el("div", "coach-card", [this.cardArrow, this.cardBody]);
    this.layer = el("div", "coach", [this.spot, this.card]);
    this.layer.hidden = true;
    this.hintArrow = el("div", "coach-arrow");
    this.hintText = el("span", "");
    this.hint = el("div", "coach-hint", [this.hintArrow, this.hintText]);
    this.hintRing = el("div", "coach-ring");
    this.hint.hidden = true;
    this.hintRing.hidden = true;
    root.append(this.hintRing, this.hint, this.layer);
  }

  get touring(): boolean {
    return this.tour !== null;
  }

  startTour(stops: TourStop[], done: TourDone): void {
    this.tour = { stops, index: 0, done };
    this.layer.hidden = false;
    this.show();
  }

  /** `completed`: the player went through to the last stop rather than skipping. */
  private finish(completed: boolean): void {
    const tour = this.tour;
    this.tour = null;
    this.layer.hidden = true;
    tour?.done(completed, tour.index);
  }

  private go(delta: number): void {
    const tour = this.tour;
    if (!tour) return;
    tour.index += delta;
    if (tour.index >= tour.stops.length) this.finish(true);
    else this.show();
  }

  private show(): void {
    const tour = this.tour!;
    const stop = tour.stops[tour.index]!;
    stop.enter?.();
    const last = tour.index === tour.stops.length - 1;
    const button = (label: string, className: string, onclick: () => void) => {
      const b = el("button", className, [label]);
      b.onclick = onclick;
      return b;
    };
    this.cardBody.replaceChildren(
      el("h2", "", [stop.title]),
      el("p", "", [stop.text]),
      el("div", "coach-actions", [
        // A single card is a tip, not a tour: no count, and a plain "Got it".
        el("span", "coach-count", [tour.stops.length > 1 ? `${tour.index + 1} of ${tour.stops.length}` : ""]),
        ...(last ? [] : [button("Skip", "link", () => this.finish(false))]),
        ...(tour.index > 0 ? [button("Back", "", () => this.go(-1))] : []),
        button(tour.stops.length === 1 ? "Got it" : last ? "Let's go" : "Next", "primary", () => this.go(1)),
      ]),
    );
  }

  /**
   * Per frame: keeps the tour's highlight on its target, and points at `hint` during play. The hint
   * is hidden while the tour runs.
   */
  update(hint: { target: Target; text: string } | null): void {
    const stop = this.tour?.stops[this.tour.index];
    if (stop) {
      const target = stop.target();
      const box = target ? boxOf(target) : null;
      this.card.classList.toggle("centred", !box);
      this.spot.classList.toggle("round", !!target && !Array.isArray(target));
      if (box) {
        Object.assign(this.spot.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
        place(this.card, this.cardArrow, box);
      } else {
        Object.assign(this.spot.style, { left: "50%", top: "50%", width: "0px", height: "0px" });
        this.card.style.left = "";
        this.card.style.top = "";
      }
    }
    const box = hint && !this.tour ? boxOf(hint.target) : null;
    this.hint.hidden = !box;
    this.hintRing.hidden = !box;
    if (!hint || !box) return;
    if (this.hintText.textContent !== hint.text) this.hintText.textContent = hint.text;
    this.hintRing.classList.toggle("round", !Array.isArray(hint.target));
    Object.assign(this.hintRing.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const clear = this.keepClear.filter((e) => !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    const island = Array.isArray(hint.target) ? hint.target[0]?.closest(".group, .toolbar")?.getBoundingClientRect() : undefined;
    place(this.hint, this.hintArrow, box, clear, island);
  }
}
