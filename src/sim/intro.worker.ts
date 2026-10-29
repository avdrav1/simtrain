/**
 * Builds the intro's map off the main thread, so the poster stays smooth while it is laid out: given
 * a seed, it answers with the world as a save (see main.ts, introWorld).
 */
import { createIntroWorld } from "./intro";
import { serializeWorld } from "./save";

onmessage = ({ data }: MessageEvent<number>) => postMessage(serializeWorld(createIntroWorld(data)));
