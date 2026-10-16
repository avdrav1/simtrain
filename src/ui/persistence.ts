import { deserializeWorld, serializeWorld } from "../sim/save";
import type { Result, World } from "../sim/world";

const SAVE_KEY = "simtrain.save";
/** Where an autosave this build cannot read is parked, so starting a new game never destroys it. */
const UNREADABLE_KEY = "simtrain.save.unreadable";

export function saveToBrowser(world: World): Result {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(serializeWorld(world)));
    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, reason: `Could not save: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The saved game, an error explaining why it cannot be used, or null when nothing is saved. */
export function loadFromBrowser(): Result<World> | null {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    json = undefined;
  }
  const result = deserializeWorld(json);
  if (!result.ok) {
    localStorage.setItem(UNREADABLE_KEY, raw);
    localStorage.removeItem(SAVE_KEY);
  }
  return result;
}

export function downloadSave(world: World): void {
  const blob = new Blob([JSON.stringify(serializeWorld(world))], { type: "application/json" });
  const day = Math.floor(world.time / 1440) + 1;
  downloadBlob(blob, `carnegie-day${day}.json`);
}

/** Hands `blob` to the browser as a download called `name`. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

/** Validates a save file and, if it is good, makes it the browser save. Nothing changes on failure. */
export async function importSaveFile(file: File): Promise<Result> {
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    return { ok: false, reason: "That file is not a Carnegie save file" };
  }
  const result = deserializeWorld(json);
  if (!result.ok) return result;
  return saveToBrowser(result.value);
}
