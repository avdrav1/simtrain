/**
 * A contract or offer as a row, for the checklist and the town's and factory's panels: what it is (a
 * link to whoever asks), how far it has got once taken on, its terms, and, while on offer, Accept and
 * Not now. And the play statistics' `offer` events.
 */
import { FACTORY_SIZE } from "../sim/industry";
import { DECLINE_COOLDOWN_DAYS, type TownRequest, requestProgress, requestSource, requestTerms, requestTitle, sandboxOffers } from "../sim/requests";
import type { World } from "../sim/world";
import { telemetry } from "../telemetry/client";
import type { Controller } from "./controller";
import { icon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * The row for `r`: in the checklist (`link`) its title shows whoever asks on the map; `brief` puts an
 * offer among what a phone shows without Show more. `live` keeps its progress up to date.
 */
export function contractRow(world: World, controller: Controller, r: TownRequest, options: { link: boolean; brief: boolean }): { node: HTMLLIElement; live: () => void } {
  const factory = r.kind === "haul" ? world.factories.find((f) => f.id === r.factoryId) : undefined;
  const town = world.towns.find((t) => t.id === r.townId);
  const title = requestTitle(world, r);
  const look = () => {
    if (factory) {
      controller.centerOn(factory.x + FACTORY_SIZE / 2, factory.y + FACTORY_SIZE / 2);
      controller.select({ kind: "factory", id: factory.id });
    } else if (town) {
      controller.centerOn(town.x + 0.5, town.y + 0.5);
      controller.select({ kind: "town", id: town.id });
    }
  };
  const item = el("li", { className: `request offer${options.brief && !r.accepted ? " brief" : ""}` }, [
    icon(r.cargo && (r.kind === "haul" || r.kind === "deliver") ? r.cargo : "people"),
    options.link
      ? el("button", { className: "link title", title: factory ? "Look at this factory" : "Look at this town", onclick: look }, [title])
      : el("span", { className: "title" }, [title]),
  ]);
  let live = () => {};
  if (r.accepted) {
    const progress = el("p", {});
    item.append(progress);
    live = () => {
      const text = requestProgress(world, r);
      if (progress.textContent !== text) progress.textContent = text;
    };
  }
  item.append(el("p", { className: "request-terms" }, [requestTerms(world, r)]));
  if (!r.accepted) {
    const actions = el("div", { className: "offer-actions" }, [
      el("button", {
        className: "primary accept",
        onclick: () => {
          const result = world.acceptRequest(r.id);
          if (!result.ok) return controller.refuse(result.reason);
          controller.sound.play("step");
          controller.say(`✓ Contract accepted: ${title}`);
          telemetry.track("offer", { kind: r.kind, action: "accepted" });
        },
      }, ["Accept"]),
    ]);
    // Only the world's offers on a sandbox map can be turned down; a town's contract elsewhere just lapses.
    if (sandboxOffers(world)) {
      actions.append(
        el("button", {
          className: "link decline",
          onclick: () => {
            const result = world.declineRequest(r.id);
            if (!result.ok) return controller.refuse(result.reason);
            controller.say(`Declined: ${requestSource(world, r)} won't ask again for ${DECLINE_COOLDOWN_DAYS} months`);
            telemetry.track("offer", { kind: r.kind, action: "declined" });
          },
        }, ["Not now"]),
      );
    }
    item.append(actions);
  }
  live();
  return { node: item, live };
}

/**
 * Sends `offer` events for what the HUD didn't do itself: an offer made (shown), and a contract taken
 * on that is over, met or ended (its time up, or its factory closed). Accepted and declined are sent
 * from the buttons. What is open when the game loads counts as seen already.
 */
export class OfferWatch {
  private seen: Map<number, TownRequest> | null = null;
  private checkedVersion = -1;

  /** Each frame: only a change to the world (an offer made, taken up or settled) can change what is open. */
  check(world: World): void {
    if (world.version === this.checkedVersion) return;
    this.checkedVersion = world.version;
    const now = new Map(world.requests.map((r) => [r.id, r]));
    const seen = this.seen;
    this.seen = now;
    if (!seen) return;
    for (const [id, r] of now) {
      if (!seen.has(id) && !r.accepted) telemetry.track("offer", { kind: r.kind, action: "shown" });
    }
    for (const [id, r] of seen) {
      // An offer gone is declined (sent already) or let lapse.
      if (now.has(id) || !r.accepted) continue;
      telemetry.track("offer", { kind: r.kind, action: met(world, r) ? "met" : "ended" });
    }
  }
}

/** Whether a contract just settled was met, from what it last held. */
function met(world: World, r: TownRequest): boolean {
  if (r.kind === "petition") return r.progress >= 1;
  if (r.kind === "link") return r.townId !== null && r.toTownId !== null && (world.links().get(r.townId)?.has(r.toTownId) ?? false);
  return r.progress >= r.amount;
}
