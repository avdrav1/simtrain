import type { Graphics } from "pixi.js";

/** A rider waiting calmly: the crowd's green, and the colour of riders stepping aboard. */
export const CROWD_CALM = 0x8fe08f;
export const CROWD_RESTLESS = 0xffc04d;
export const CROWD_LEAVING = 0xff6b5b;
const FIGURE_EDGE = 0x1b1f24;

/** One rider standing with their feet at (x, y): a body and a head, outlined dark. */
export function drawFigure(g: Graphics, x: number, y: number, color: number, alpha = 1): void {
  g.roundRect(x - 2.5, y - 10, 5, 9, 1.5).fill({ color, alpha }).stroke({ width: 1, color: FIGURE_EDGE, alpha });
  g.circle(x, y - 12.5, 2.6).fill({ color, alpha }).stroke({ width: 1, color: FIGURE_EDGE, alpha });
}
