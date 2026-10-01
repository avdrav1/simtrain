import { MINUTES_PER_DAY, formatClock, formatDateTime, parseDepartures } from "../sim/time";
import { MAX_CARS, type Stop, type Train } from "../sim/train";
import { COSTS, type GoalStatus, type World, trainCost, trainRefund } from "../sim/world";
import type { Controller, Tool, UiState } from "./controller";
import { formatMoney } from "./format";

const TOOLS: Array<{ tool: Tool; label: string; key: string }> = [
  { tool: "select", label: "Select", key: "Q" },
  { tool: "track", label: "Track", key: "T" },
  { tool: "station", label: "Station", key: "S" },
  { tool: "bulldoze", label: "Bulldoze", key: "B" },
  { tool: "train", label: "Train", key: "N" },
];
const SPEEDS = [1, 2, 4, 8];
const MESSAGE_MS = 4000;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function describeTrain(world: World, train: Train): string {
  const stop = train.stops[train.stopIndex];
  const name = stop ? (world.stations.get(stop.stationId)?.name ?? "?") : "";
  switch (train.status) {
    case "idle":
      return "Idle — add stops to its timetable";
    case "running":
      return `Running to ${name}`;
    case "blocked": {
      const other = world.trains.find((t) => t.id === train.blockedBy);
      if (other?.status === "blocked" && other.blockedBy === train.id) {
        return `Deadlocked head-on with ${other.name} — add a passing loop or change a timetable`;
      }
      return `Waiting for ${other?.name ?? "the line ahead"} (to ${name})`;
    }
    case "dwelling":
      return `At ${name}, departs ${formatClock(train.departAt)}`;
    case "noRoute":
      return `No route to ${name} — connect the track`;
  }
}

/** Whole-game commands the HUD offers; main.ts owns how they are carried out. */
export interface GameActions {
  save(): void;
  exportFile(): void;
  importFile(file: File): void;
  newGame(): void;
}

/** HTML toolbar, clock and the side panel for the selected train or station. */
export class Hud {
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly pauseButton: HTMLButtonElement;
  private readonly axisButton: HTMLButtonElement;
  private readonly carsSelect: HTMLSelectElement;
  private readonly clock: HTMLSpanElement;
  private readonly funds: HTMLSpanElement;
  private readonly goalChip: HTMLButtonElement;
  private readonly hint: HTMLDivElement;
  private readonly message: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly modal: HTMLDivElement;
  private statusLine: HTMLElement | null = null;
  /** What the panel was last built for; rebuilt when this changes. */
  private panelKey = "";
  /** Goal status last seen, so the end screen shows once, when it changes. */
  private seenGoalStatus: GoalStatus | null;

  constructor(
    private readonly world: World,
    private readonly ui: UiState,
    private readonly controller: Controller,
    private readonly actions: GameActions,
    root: HTMLElement,
  ) {
    const toolbar = el("div", { className: "toolbar" });
    for (const { tool, label, key } of TOOLS) {
      const button = el("button", { title: `${label} (${key})`, onclick: () => controller.setTool(tool) }, [
        label,
        el("kbd", {}, [key]),
      ]);
      this.toolButtons.set(tool, button);
      toolbar.append(button);
    }
    this.axisButton = el("button", {
      title: "Station direction (R)",
      onclick: () => {
        ui.stationAxis = ui.stationAxis === "x" ? "y" : "x";
      },
    });
    this.carsSelect = el(
      "select",
      { title: "Cars per new train", onchange: () => (ui.cars = Number(this.carsSelect.value)) },
      Array.from({ length: MAX_CARS }, (_, i) => el("option", { value: String(i + 1) }, [`${i + 1} car${i ? "s" : ""}`])),
    );
    this.carsSelect.value = String(ui.cars);
    toolbar.append(el("span", { className: "sep" }), this.axisButton, this.carsSelect, el("span", { className: "sep" }));

    this.pauseButton = el("button", { title: "Pause (Space)", onclick: () => (ui.paused = !ui.paused) });
    toolbar.append(this.pauseButton);
    for (const speed of SPEEDS) {
      const button = el("button", {
        onclick: () => {
          ui.speed = speed;
          ui.paused = false;
        },
      }, [`${speed}×`]);
      this.speedButtons.set(speed, button);
      toolbar.append(button);
    }
    this.clock = el("span", { className: "clock" });
    this.funds = el("span", { className: "funds", title: "Cash in hand. There is no income yet." });
    this.goalChip = el("button", { className: "goal", title: "Show the goal", onclick: () => this.showIntro() });
    toolbar.append(this.clock, this.funds, this.goalChip, el("span", { className: "sep" }));

    const fileInput = el("input", {
      type: "file",
      accept: "application/json,.json",
      hidden: true,
      onchange: () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (file) actions.importFile(file);
      },
    });
    toolbar.append(
      el("button", { title: "Save now (the game also saves itself every 30 seconds)", onclick: () => actions.save() }, ["Save"]),
      el("button", { title: "Download this game as a file", onclick: () => actions.exportFile() }, ["Export"]),
      el("button", { title: "Load a game from a file", onclick: () => fileInput.click() }, ["Import"]),
      el("button", { title: "Start again on a new map", onclick: () => actions.newGame() }, ["New game"]),
      fileInput,
    );

    this.hint = el("div", { className: "hint-bar" });
    this.message = el("div", { className: "message" });
    this.panel = el("div", { className: "panel", hidden: true });
    this.modal = el("div", { className: "modal-backdrop", hidden: true });
    root.append(toolbar, this.hint, this.message, this.panel, this.modal);
    this.seenGoalStatus = world.goal?.status ?? null;
  }

  private openModal(title: string, paragraphs: Array<string | Node>, buttons: HTMLButtonElement[]): void {
    this.ui.paused = true;
    this.modal.replaceChildren(
      el("div", { className: "modal" }, [
        el("h1", {}, [title]),
        ...paragraphs.map((p) => (typeof p === "string" ? el("p", {}, [p]) : p)),
        el("div", { className: "modal-actions" }, buttons),
      ]),
    );
    this.modal.hidden = false;
  }

  private closeModal(resume: boolean): void {
    this.modal.hidden = true;
    if (resume) this.ui.paused = false;
  }

  /** The goal briefing: shown at the start of a new game and from the goal chip. */
  showIntro(): void {
    const goal = this.world.goal;
    if (!goal) return;
    const names = this.world.towns.map((t) => t.name);
    const list = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    this.openModal(
      "Connect the towns",
      [
        `Link ${list} by rail before the end of Day ${goal.deadlineDay}.`,
        "A town counts as connected once one of your trains runs between it and another town. A station serves a town when it is within the outlined area around it (shown while the Station tool is selected).",
        `You have ${formatMoney(goal.startingFunds)} and no income yet. Track costs ${formatMoney(COSTS.track)} a tile (+${formatMoney(COSTS.clearing)} to clear woods), stations ${formatMoney(COSTS.station)}, a 1-car train ${formatMoney(trainCost(1))}. Removing a train refunds half its price; demolition refunds nothing.`,
        "The clock is stopped while this is open. You can build while paused.",
      ],
      [el("button", { className: "primary", onclick: () => this.closeModal(goal.status === "playing") }, ["Start"])],
    );
  }

  private showEnd(status: GoalStatus): void {
    const goal = this.world.goal!;
    const when = goal.endedAt === null ? "" : formatDateTime(goal.endedAt);
    const total = this.world.towns.length;
    const body =
      status === "won"
        ? [`Every town is connected, on ${when}, with ${formatMoney(this.world.money ?? 0)} left of ${formatMoney(goal.startingFunds)}.`]
        : [`Time ran out at the end of Day ${goal.deadlineDay} with ${goal.connected.length} of ${total} towns connected.`];
    this.openModal(status === "won" ? "All towns connected!" : "Time's up", [...body, "You can keep playing this map without a goal, or start a new one."], [
      el("button", { onclick: () => this.closeModal(true) }, ["Keep playing"]),
      el("button", { className: "primary", onclick: () => this.actions.newGame() }, ["New game"]),
    ]);
  }

  private goalText(): string {
    const goal = this.world.goal;
    if (!goal) return "";
    const progress = `${goal.connected.length}/${this.world.towns.length} towns`;
    if (goal.status === "won") return `✓ Won · ${progress}`;
    if (goal.status === "lost") return `✗ Time's up · ${progress}`;
    const left = goal.deadlineDay * MINUTES_PER_DAY - this.world.time;
    const days = Math.floor(left / MINUTES_PER_DAY);
    const hours = Math.floor((left % MINUTES_PER_DAY) / 60);
    return `${progress} · ${days}d ${hours}h left`;
  }

  update(): void {
    for (const [tool, button] of this.toolButtons) button.classList.toggle("active", this.ui.tool === tool);
    for (const [speed, button] of this.speedButtons) {
      button.classList.toggle("active", !this.ui.paused && this.ui.speed === speed);
    }
    this.pauseButton.textContent = this.ui.paused ? "▶ Resume" : "⏸ Pause";
    this.pauseButton.classList.toggle("active", this.ui.paused);
    this.axisButton.textContent = this.ui.stationAxis === "x" ? "Station ↘ (R)" : "Station ↙ (R)";
    this.axisButton.hidden = this.ui.tool !== "station";
    this.carsSelect.hidden = this.ui.tool !== "train";
    this.clock.textContent = formatDateTime(this.world.time);
    this.funds.textContent = this.world.money === null ? "" : formatMoney(this.world.money);
    this.funds.hidden = this.world.money === null;
    this.goalChip.textContent = this.goalText();
    this.goalChip.hidden = this.world.goal === null;
    this.hint.textContent = this.ui.hint ?? "";
    this.hint.hidden = !this.ui.hint;

    const status = this.world.goal?.status ?? null;
    if (status !== this.seenGoalStatus) {
      this.seenGoalStatus = status;
      if (status === "won" || status === "lost") this.showEnd(status);
    }

    const msg = this.ui.message;
    const visible = msg !== null && performance.now() - msg.at < MESSAGE_MS;
    this.message.textContent = visible ? msg.text : "";
    this.message.hidden = !visible;

    this.syncPanel();
  }

  private syncPanel(): void {
    const sel = this.ui.selection;
    if (sel?.kind === "train" && !this.world.trains.some((t) => t.id === sel.id)) this.controller.select(null);
    if (sel?.kind === "station" && !this.world.stations.has(sel.id)) this.controller.select(null);
    const current = this.ui.selection;
    const key = current ? `${current.kind}:${current.id}:${this.world.version}` : "";
    if (key !== this.panelKey) {
      this.panelKey = key;
      this.panel.replaceChildren();
      this.statusLine = null;
      this.panel.hidden = current === null;
      if (current?.kind === "train") this.buildTrainPanel(current.id);
      if (current?.kind === "station") this.buildStationPanel(current.id);
    }
    if (current?.kind === "train" && this.statusLine) {
      const train = this.world.trains.find((t) => t.id === current.id);
      if (train) this.statusLine.textContent = describeTrain(this.world, train);
    }
  }

  private buildTrainPanel(id: number): void {
    const train = this.world.trains.find((t) => t.id === id);
    if (!train) return;
    const stations = [...this.world.stations.values()];
    this.statusLine = el("div", { className: "status" });
    const draft: Array<{ stationId: number; dwell: string; departures: string }> = train.stops.map((s) => ({
      stationId: s.stationId,
      dwell: String(s.dwell),
      departures: s.departures.map(formatClock).join(", "),
    }));

    const apply = (): void => {
      const stops: Stop[] = [];
      for (const [i, row] of draft.entries()) {
        const departures = parseDepartures(row.departures);
        const dwell = Number(row.dwell);
        if (departures === null) {
          this.controller.say(`Stop ${i + 1}: departures must be HH:MM times, e.g. 06:00, 06:30`);
          return;
        }
        if (row.dwell.trim() === "" || !Number.isFinite(dwell) || dwell < 0) {
          this.controller.say(`Stop ${i + 1}: dwell must be zero or more minutes`);
          return;
        }
        stops.push({ stationId: row.stationId, dwell, departures });
      }
      const result = this.world.setTimetable(train.id, stops);
      if (!result.ok) this.controller.say(result.reason);
    };

    const rows = el("div", { className: "stops" });
    draft.forEach((row, i) => {
      const select = el(
        "select",
        {
          onchange: () => {
            row.stationId = Number(select.value);
            apply();
          },
        },
        stations.map((s) => el("option", { value: String(s.id) }, [s.name])),
      );
      select.value = String(row.stationId);
      const dwell = el("input", {
        type: "number",
        min: "0",
        step: "1",
        value: row.dwell,
        title: "Minimum minutes at the platform",
        onchange: () => {
          row.dwell = dwell.value;
          apply();
        },
      });
      const deps = el("input", {
        type: "text",
        value: row.departures,
        placeholder: "any time",
        title: "Departure times (HH:MM, comma separated). Blank: leave after the dwell.",
        onchange: () => {
          row.departures = deps.value;
          apply();
        },
      });
      const move = (delta: number) => () => {
        const j = i + delta;
        if (j < 0 || j >= draft.length) return;
        [draft[i], draft[j]] = [draft[j]!, draft[i]!];
        apply();
      };
      const current = i === train.stopIndex ? "current" : "";
      rows.append(
        el("div", { className: `stop ${current}` }, [
          el("span", { className: "idx" }, [String(i + 1)]),
          select,
          el("label", {}, ["dwell ", dwell, " min"]),
          el("label", { className: "deps" }, ["depart ", deps]),
          el("button", { title: "Move up", onclick: move(-1) }, ["↑"]),
          el("button", { title: "Move down", onclick: move(1) }, ["↓"]),
          el("button", {
            title: "Remove stop",
            onclick: () => {
              draft.splice(i, 1);
              apply();
            },
          }, ["✕"]),
        ]),
      );
    });

    const addStop = el("button", {
      disabled: stations.length === 0,
      onclick: () => {
        const last = draft.at(-1)?.stationId;
        const next = stations.find((s) => s.id !== last) ?? stations[0];
        if (!next) return;
        draft.push({ stationId: next.id, dwell: "1", departures: "" });
        apply();
      },
    }, ["+ Add stop"]);

    const swatch = el("span", { className: "swatch" });
    swatch.style.background = `#${train.color.toString(16).padStart(6, "0")}`;
    this.panel.append(
      el("h2", {}, [swatch, train.name]),
      el("div", { className: "meta" }, [`${train.cars} car${train.cars > 1 ? "s" : ""}`]),
      this.statusLine,
      el("h3", {}, ["Timetable"]),
      el("p", { className: "hint" }, ["Stops run in order and repeat. The train leaves at the first listed time after its dwell, or straight away if none are listed."]),
      rows,
      addStop,
      el("div", { className: "actions" }, [
        el("button", {
          className: "danger",
          onclick: () => {
            const result = this.world.removeTrain(train.id);
            if (result.ok && this.world.money !== null) this.controller.say(`${train.name} sold for ${formatMoney(result.value)}`);
            this.controller.select(null);
          },
        }, [this.world.money === null ? "Remove train" : `Sell train (${formatMoney(trainRefund(train.cars))})`]),
      ]),
    );
  }

  private buildStationPanel(id: number): void {
    const station = this.world.stations.get(id);
    if (!station) return;
    const name = el("input", {
      type: "text",
      value: station.name,
      onchange: () => {
        const result = this.world.renameStation(station.id, name.value);
        if (!result.ok) {
          this.controller.say(result.reason);
          name.value = station.name;
        }
      },
    });
    const serving = this.world.trains.filter((t) => t.stops.some((s) => s.stationId === id));
    this.panel.append(
      el("h2", {}, [station.name]),
      el("label", { className: "field" }, ["Name ", name]),
      el("p", { className: "hint" }, [
        station.townId === null
          ? "Not near any town, so trains calling here do not count towards the goal."
          : `Serves ${this.world.towns.find((t) => t.id === station.townId)?.name ?? "?"}.`,
      ]),
      el("h3", {}, ["Trains calling here"]),
      serving.length
        ? el(
            "ul",
            {},
            serving.map((t) =>
              el("li", {}, [
                el("button", { className: "link", onclick: () => this.controller.select({ kind: "train", id: t.id }) }, [
                  t.name,
                ]),
              ]),
            ),
          )
        : el("p", { className: "hint" }, ["None yet. Use the Train tool (N) on this station, then add stops."]),
    );
  }
}
