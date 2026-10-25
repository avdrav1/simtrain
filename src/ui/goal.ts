/**
 * A goal in words, whatever it asks: linking the towns, carrying riders, delivering timber and stone,
 * giving riders a train soon after they reach the platform, or making steel. The HUD's panel, chip,
 * briefing, welcome card and end card all say it this way.
 */
import { CAMPAIGN } from "../sim/campaign";
import { PROMPT_WAIT, type World } from "../sim/world";
import { formatMoney } from "./format";

/** How far a goal has got: so many of so many, and what is counted ("riders", "t of steel"). */
export interface GoalCount {
  done: number;
  target: number;
  unit: string;
}

export function goalCount(world: World): GoalCount {
  const goal = world.goal!;
  if (goal.steel) return { done: goal.steel.made, target: goal.steel.target, unit: "t of steel" };
  if (goal.quota) return { done: goal.quota.done, target: goal.quota.target, unit: goal.quota.kind === "materials" ? "t of timber and stone" : "riders" };
  return { done: goal.connected.length, target: world.towns.length, unit: "towns" };
}

/** "Ashford, Bexley and Carville". */
export function townList(world: World): string {
  const names = world.towns.map((t) => t.name);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The goal as one sentence: "Carry 1,500 riders to their towns by the end of May 1856." */
export function goalSentence(world: World): string {
  const goal = world.goal!;
  const by = `by the end of ${world.dayName(goal.deadlineDay)}`;
  if (goal.steel) return `Make ${goal.steel.target} t of steel ${by}, on the ${formatMoney(goal.startingFunds)} you start with.`;
  if (goal.quota?.kind === "riders") return `Carry ${goal.quota.target.toLocaleString("en-US")} riders to the towns they're going to, ${by}.`;
  if (goal.quota?.kind === "materials") return `Deliver ${goal.quota.target.toLocaleString("en-US")} t of timber and stone to the towns, ${by}.`;
  if (goal.quota?.kind === "prompt") return `Give ${goal.quota.target.toLocaleString("en-US")} riders a train within ${PROMPT_WAIT} minutes of reaching the platform, ${by}.`;
  return `Link ${townList(world)} by rail before the end of ${world.dayName(goal.deadlineDay)}.`;
}

/** What counts, in a line under the panel's meter. */
export function goalNote(world: World): string {
  const goal = world.goal!;
  if (goal.steel) return "Steel counts the hour the works make it, from the coal and iron ore in their yard.";
  if (goal.quota?.kind === "riders") return "A rider counts on getting off in the town they were going to.";
  if (goal.quota?.kind === "materials") return "Timber and stone count as they're unloaded at a town's freight station.";
  if (goal.quota?.kind === "prompt") return `A rider counts on boarding, if they waited ${PROMPT_WAIT} minutes or less. Those who waited longer still ride and pay, but don't count.`;
  return "A town counts once one of your trains runs between it and another town.";
}

/**
 * Whether the goal shows as a panel (the goal in a sentence, a meter, money and time, the map's tips
 * and its stars) rather than the first-line checklist: on a mission, on any goal but linking the
 * towns, and on every campaign map after the first, which has taught the first line already.
 */
export function goalPanel(world: World): boolean {
  const goal = world.goal;
  if (!goal || world.run) return false;
  return world.mission !== null || goal.steel !== undefined || goal.quota !== undefined || (world.campaign !== null && world.campaign.level > 0 && CAMPAIGN[world.campaign.level] !== undefined);
}
