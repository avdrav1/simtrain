import type { Graphics } from "pixi.js";

/** A rider waiting calmly: the crowd's green, and the colour of riders stepping aboard. */
export const CROWD_CALM = 0x8fe08f;
export const CROWD_RESTLESS = 0xffc04d;
export const CROWD_LEAVING = 0xff6b5b;
/** Riders who have just got off a train: a warm cream, so people arriving never read as a waiting crowd. */
export const CROWD_ARRIVED = 0xf3ead2;
const FIGURE_EDGE = 0x1b1f24;
/** Figures a full platform shows: the crowd fills the platform as it fills up. */
export const MAX_FIGURES = 30;
/** Below this zoom a figure is a dot: nobody walks, steps aboard or shuffles, and crowds only stand. */
export const WALK_ZOOM = 0.6;

/** One rider standing with their feet at (x, y): a body and a head, outlined dark; `headDx` turns the head aside. */
export function drawFigure(g: Graphics, x: number, y: number, color: number, alpha = 1, headDx = 0): void {
  g.roundRect(x - 2.5, y - 10, 5, 9, 1.5).fill({ color, alpha }).stroke({ width: 1, color: FIGURE_EDGE, alpha });
  g.circle(x + headDx, y - 12.5, 2.6).fill({ color, alpha }).stroke({ width: 1, color: FIGURE_EDGE, alpha });
}
