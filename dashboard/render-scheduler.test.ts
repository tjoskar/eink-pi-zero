import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRenderScheduler } from "./render-scheduler.ts";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);
const SECOND = 1_000;
const HOUR = 3_600_000;

/**
 * A fake panel. `events` records what reached it, in order: `clear` and
 * `show <frame>`. A frame is the number of its build. Builds and draws end at
 * once unless `holdBuilds`/`holdDraws`; held ones end with `endBuild()`.
 */
function setup() {
  const events: string[] = [];
  let builds = 0;
  const heldBuilds: (() => void)[] = [];
  const panel = {
    events,
    get builds() {
      return builds;
    },
    holdBuilds: false,
    holdDraws: false,
    failBuild: false,
    failShow: false,
    failClear: false,
    endBuild: () => heldBuilds.shift()?.(),
  };
  const renders = createRenderScheduler<number>({
    async build() {
      const frame = ++builds;
      if (panel.holdBuilds) await new Promise<void>((resolve) => heldBuilds.push(resolve));
      if (panel.failBuild) throw new Error("build failed");
      return frame;
    },
    show(frame) {
      events.push(`show ${frame}`);
      if (panel.failShow) return Promise.reject(new Error("draw failed"));
      return panel.holdDraws ? new Promise(() => {}) : Promise.resolve();
    },
    clear() {
      events.push("clear");
      return panel.failClear ? Promise.reject(new Error("clear failed")) : Promise.resolve();
    },
  });
  return { panel, renders };
}

/** Let pending promises (builds, draws) settle without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** Start with the broker's retained messages already in. */
async function started(start = at(30, 12)) {
  vi.setSystemTime(start);
  const scheduler = setup();
  await scheduler.renders.start(Promise.resolve());
  await settle();
  scheduler.panel.events.length = 0;
  return scheduler;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// Startup gate

test("changes before start render nothing; start renders once when the broker is ready", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();
  const { promise: ready, resolve } = Promise.withResolvers<void>();

  const starting = renders.start(ready);
  renders.want("MQTT");
  renders.want("engine heater");
  await vi.advanceTimersByTimeAsync(4 * SECOND);
  expect(panel.events).toEqual([]);

  resolve();
  await starting;
  await settle();
  expect(panel.events).toEqual(["clear", "show 1"]);

  await vi.advanceTimersByTimeAsync(10 * SECOND);
  expect(panel.builds).toBe(1); // the retained messages are in that frame
});

test("start renders after 5 s without the broker", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();

  const starting = renders.start(new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(4_999);
  expect(panel.builds).toBe(0);

  await vi.advanceTimersByTimeAsync(1);
  await starting;
  await settle();
  expect(panel.events).toEqual(["clear", "show 1"]);
});

// Debounce

test("MQTT changes render once, 3 s after the last one", async () => {
  const { panel, renders } = await started();

  renders.want("MQTT");
  await vi.advanceTimersByTimeAsync(2 * SECOND);
  renders.want("MQTT");
  await vi.advanceTimersByTimeAsync(2_999);
  expect(panel.events).toEqual([]);

  await vi.advanceTimersByTimeAsync(1);
  expect(panel.events).toEqual(["show 2"]);
});

test("the engine heater renders at once, and a waiting MQTT change still renders after it", async () => {
  const { panel, renders } = await started();

  renders.want("MQTT");
  renders.want("engine heater");
  await settle();
  expect(panel.events).toEqual(["show 2"]);

  await vi.advanceTimersByTimeAsync(3 * SECOND);
  expect(panel.events).toEqual(["show 2", "show 3"]);
});

// Coalescing

test("renders wanted during a build build once more after it; frames go over in order", async () => {
  const { panel, renders } = await started();
  panel.holdBuilds = true;

  renders.want("engine heater");
  renders.want("engine heater");
  renders.want("engine heater");
  await settle();
  expect(panel.builds).toBe(2); // never overlapping

  panel.endBuild();
  await settle();
  expect(panel.builds).toBe(3);

  panel.endBuild();
  await settle();
  expect(panel.builds).toBe(3); // nothing wanted during the rerun
  expect(panel.events).toEqual(["show 2", "show 3"]);
});

test("a build does not wait for the draw", async () => {
  const { panel, renders } = await started();
  panel.holdDraws = true;

  renders.want("engine heater");
  await settle();
  renders.want("engine heater");
  await settle();

  expect(panel.events).toEqual(["show 2", "show 3"]);
});

// The daily Clear

test("the first render each day from 05:00 starts with a Clear, and only that one", async () => {
  const { panel, renders } = await started(at(29, 14));
  const renderAt = async (time: Date) => {
    vi.setSystemTime(time);
    renders.want("engine heater");
    await settle();
  };

  await renderAt(at(29, 23, 59));
  await renderAt(at(30, 0, 30)); // night: no Clear
  await renderAt(at(30, 4, 59));
  await renderAt(at(30, 5));
  await renderAt(at(30, 5, 10));
  await renderAt(at(31, 9));

  expect(panel.events).toEqual([
    "show 2",
    "show 3",
    "show 4",
    "clear",
    "show 5",
    "show 6",
    "clear",
    "show 7",
  ]);
});

test("started at night, the morning does not clear again the same day", async () => {
  const { panel, renders } = await started(at(30, 2)); // the start's own Clear
  vi.setSystemTime(at(30, 6));
  renders.want("engine heater");
  await settle();
  vi.setSystemTime(at(31, 5));
  renders.want("engine heater");
  await settle();

  expect(panel.events).toEqual(["show 2", "clear", "show 3"]);
});

test("a failed Clear is logged, not retried that day, and the frame still shows", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { panel, renders } = await started(at(29, 14));
  panel.failClear = true;

  vi.setSystemTime(at(30, 6));
  renders.want("engine heater");
  await settle();
  renders.want("engine heater");
  await settle();

  expect(panel.events).toEqual(["clear", "show 2", "show 3"]);
  expect(error).toHaveBeenCalledWith("Clear failed", expect.any(Error));
});

// The hourly refresh and the night pause

test("the hourly refresh renders every hour, except at night", async () => {
  const { panel } = await started(at(30, 21, 30));

  await vi.advanceTimersByTimeAsync(HOUR); // 22:30
  await vi.advanceTimersByTimeAsync(HOUR); // 23:30
  expect(panel.builds).toBe(3);

  await vi.advanceTimersByTimeAsync(5 * HOUR); // 00:30 … 04:30
  expect(panel.builds).toBe(3);

  await vi.advanceTimersByTimeAsync(HOUR); // 05:30, the day's Clear
  expect(panel.builds).toBe(4);
  expect(panel.events.slice(-2)).toEqual(["clear", "show 4"]);
});

test("MQTT and the engine heater still render at night", async () => {
  const { panel, renders } = await started(at(30, 2));

  renders.want("engine heater");
  renders.want("MQTT");
  await vi.advanceTimersByTimeAsync(3 * SECOND);

  expect(panel.events).toEqual(["show 2", "show 3"]);
});

// Errors

test("a failed build is logged, not thrown, and the next render builds again", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { panel, renders } = await started();

  panel.failBuild = true;
  renders.want("engine heater");
  await settle();
  expect(error).toHaveBeenCalledWith("Failed to build frame", expect.any(Error));

  panel.failBuild = false;
  renders.want("engine heater");
  await settle();
  expect(panel.events).toEqual(["show 3"]);
});

test("a failed draw is logged, not thrown", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { panel, renders } = await started();

  panel.failShow = true;
  renders.want("engine heater");
  await settle();

  expect(panel.events).toEqual(["show 2"]);
  expect(error).toHaveBeenCalledWith("Failed to draw frame", expect.any(Error));
});

// Stop and render-once

test("after stop nothing renders: no waiting MQTT change, no hourly refresh, no heater", async () => {
  const { panel, renders } = await started();

  renders.want("MQTT");
  renders.stop();
  renders.want("engine heater");
  await vi.advanceTimersByTimeAsync(2 * HOUR);

  expect(panel.builds).toBe(1);
});

test("once clears, then resolves when the frame is drawn", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();

  await renders.once();

  expect(panel.events).toEqual(["clear", "show 1"]);
});

test("once rejects when the build fails", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();
  panel.failBuild = true;

  await expect(renders.once()).rejects.toThrow("build failed");
});
