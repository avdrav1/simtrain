import { telemetry } from "./telemetry/client";

/**
 * The trailer page (/trailer): its Play buttons carry the visit's source on to the game (`?ref=…&via=trailer`), and
 * the play statistics hear that the page was opened, the trailer started, a Play button pressed and the page left,
 * with how much was watched. Nothing else of the game's statistics runs here.
 */
const video = document.querySelector("video")!;
const { ref, referrer } = telemetry.source;

const game = new URLSearchParams({ via: "trailer" });
if (ref) game.set("ref", ref);
for (const play of document.querySelectorAll<HTMLAnchorElement>("a[data-play]")) {
  play.href = `/?${game}`;
  play.addEventListener("click", () => {
    telemetry.track("trailer_click", { ref, watched: watched(), button: play.dataset.play ?? null });
    telemetry.flush();
  });
}

/** Seconds of the trailer seen: the furthest it has played to. */
let furthest = 0;
const watched = () => Math.round(furthest);
video.addEventListener("timeupdate", () => {
  if (!video.seeking) furthest = Math.max(furthest, video.currentTime);
});
video.addEventListener("play", () => telemetry.track("trailer_play", { ref }), { once: true });

telemetry.track("trailer_view", {
  ref,
  referrer,
  touch: matchMedia("(pointer: coarse)").matches,
  screen: `${innerWidth}x${innerHeight}`,
});
telemetry.flush();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") telemetry.flush();
});
addEventListener("pagehide", () => {
  telemetry.track("trailer_end", { ref, watched: watched(), length: Math.round(video.duration) || null, seconds: Math.round(performance.now() / 1000) });
  telemetry.flush();
});
