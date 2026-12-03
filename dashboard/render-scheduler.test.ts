import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRenderScheduler } from "./render-scheduler.ts";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);
const SECOND = 1_000;
const HOUR = 3_600_000;

/**
 * A fake Framework. `events` records what reached it, in order: `clear` and
 * `show <frame>`, a frame being the number of its show. Building, drawing and
 * their order are the Framework's (`hardware.show()`), tested there.
 */
function setup() {
  const events: string[] = [];
  let shows = 0;
  const panel = {
    events,
    get shows() {
      return shows;
    },
    failShow: false,
    failClear: false,
  };
  const renders = createRenderScheduler({
    show() {
      events.push(`show ${++shows}`);
      return panel.failShow ? Promise.reject(new Error("show failed")) : Promise.resolve();
    },
    clear() {
      events.push("clear");
      return panel.failClear ? Promise.reject(new Error("clear failed")) : Promise.resolve();
    },
  });
  return { panel, renders };
}

/** Let pending promises settle without moving the clock. */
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
  expect(panel.shows).toBe(1); // the retained messages are in that frame
});

test("start renders after 5 s without the broker", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();

  const starting = renders.start(new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(4_999);
  expect(panel.shows).toBe(0);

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

test("a failed Clear is not retried that day, and the frame still shows", async () => {
  const { panel, renders } = await started(at(29, 14));
  panel.failClear = true;

  vi.setSystemTime(at(30, 6));
  renders.want("engine heater");
  await settle();
  renders.want("engine heater");
  await settle();

  expect(panel.events).toEqual(["clear", "show 2", "show 3"]);
});

// The hourly refresh and the night pause

test("the hourly refresh renders every hour, except at night", async () => {
  const { panel } = await started(at(30, 21, 30));

  await vi.advanceTimersByTimeAsync(HOUR); // 22:30
  await vi.advanceTimersByTimeAsync(HOUR); // 23:30
  expect(panel.shows).toBe(3);

  await vi.advanceTimersByTimeAsync(5 * HOUR); // 00:30 … 04:30
  expect(panel.shows).toBe(3);

  await vi.advanceTimersByTimeAsync(HOUR); // 05:30, the day's Clear
  expect(panel.shows).toBe(4);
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

test("a failed frame is not thrown (the Framework logs it), and the next render shows again", async () => {
  const { panel, renders } = await started();

  panel.failShow = true;
  renders.want("engine heater");
  await settle();

  panel.failShow = false;
  renders.want("engine heater");
  await settle();
  expect(panel.events).toEqual(["show 2", "show 3"]);
});

// Stop and render-once

test("after stop nothing renders: no waiting MQTT change, no hourly refresh, no heater", async () => {
  const { panel, renders } = await started();

  renders.want("MQTT");
  renders.stop();
  renders.want("engine heater");
  await vi.advanceTimersByTimeAsync(2 * HOUR);

  expect(panel.shows).toBe(1);
});

test("once clears, then resolves when the frame is drawn", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();

  await renders.once();

  expect(panel.events).toEqual(["clear", "show 1"]);
});

test("once rejects when the frame fails", async () => {
  vi.setSystemTime(at(30, 12));
  const { panel, renders } = setup();
  panel.failShow = true;

  await expect(renders.once()).rejects.toThrow("show failed");
});
