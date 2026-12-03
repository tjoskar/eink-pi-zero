/**
 * The hardware layer, black box: only the public API, on top of a simulated
 * kernel (`driver/syscalls.fake.ts`) and fake timers. Nothing here knows
 * about the driver's internals, so a rewrite of them can reuse these tests.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GPIO_V2_LINE_FLAG_INPUT, GPIO_V2_LINE_FLAG_OUTPUT } from "./driver/abi.ts";
import { golden, panelView } from "./driver/golden.fake.ts";
import { kernel, type Op } from "./driver/syscalls.fake.ts";
import {
  Canvas,
  initHardware,
  REFRESH_LOOP_EXIT_CODE,
  STOP_GRACE_MS,
  type Hardware,
  type HardwareOptions,
  type RenderMode,
} from "./mod.ts";

vi.mock("./driver/syscalls.ts", () => import("./driver/syscalls.fake.ts"));

const RST = 17;
const PWR = 18;
const BUSY = 24;
const DC = 25;
const LED = 13;
const BUTTON = 21;

/** A canvas showing a fixture PNG (800x480). */
async function fixture(name: string, mode: RenderMode = "mono"): Promise<Canvas> {
  const canvas = new Canvas(800, 480, { mode });
  await canvas.drawImage(
    new URL(`driver/__fixtures__/${name}`, import.meta.url).pathname,
    0,
    0,
    800,
    480,
  );
  return canvas;
}

function solid(gray: number, mode: RenderMode = "mono"): Canvas {
  const canvas = new Canvas(800, 480, { mode });
  canvas.ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
  canvas.ctx.fillRect(0, 0, 800, 480);
  return canvas;
}
const WHITE = solid(255);

/** Cleaned up after each test. */
let initialized: Hardware | null = null;
let exit: ReturnType<typeof vi.spyOn>;
let kill: ReturnType<typeof vi.spyOn>;

async function init(options: HardwareOptions = { mode: "mono" }): Promise<Hardware> {
  initialized = await initHardware(options);
  return initialized;
}

/** Advance fake time until `promise` settles (at most 2 hours). */
async function run<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  const done = () => (settled = true);
  promise.then(done, done);
  await runUntil(() => settled);
  return promise;
}

/** Advance fake time until `done()` is true (at most 2 hours). */
async function runUntil(done: () => boolean): Promise<void> {
  for (let ms = 0; !done(); ms += 50) {
    if (ms > 2 * 3_600_000) throw new Error("condition not met within 2 hours");
    await vi.advanceTimersByTimeAsync(50);
  }
}

/** Commands sent (DC low), without the status polls (0x71). */
const commands = (ops: Op[]) =>
  ops.flatMap((op) =>
    op.op === "spi" && op.dc === 0 && op.bytes[0] !== 0x71 ? [op.bytes[0]] : [],
  );

/** Each refresh's first byte of the 0x10 and 0x13 planes. */
function refreshedPlanes(ops: Op[]): [number, number][] {
  const out: [number, number][] = [];
  let next: "p10" | "p13" | null = null;
  let p10 = -1;
  for (const op of ops) {
    if (op.op !== "spi") continue;
    if (op.dc === 0) next = op.bytes[0] === 0x10 ? "p10" : op.bytes[0] === 0x13 ? "p13" : null;
    else if (next === "p10") {
      p10 = op.bytes[0];
      next = null;
    } else if (next === "p13") {
      out.push([p10, op.bytes[0]]);
      next = null;
    }
  }
  return out;
}

const lineTimes = (line: number, value: 0 | 1) =>
  kernel.log.flatMap((op) =>
    op.op === "set" && op.line === line && op.value === value ? [op.t] : [],
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-27T12:00:00Z") });
  kernel.reset();
  exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  kill = vi.spyOn(process, "kill").mockImplementation(() => true);
});

afterEach(async () => {
  if (initialized) await run(initialized.cleanup());
  initialized = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// --- The sequences the panel sees ---

// The gray4 fixture holds only the four exact levels (0, 85, 170, 255). Other
// grays are deliberately mapped to the nearest level, where Python's driver
// truncates to the top two bits instead.
test("gray4 is byte for byte what the Python driver sends", async () => {
  const hardware = await init();
  const canvas = await fixture("gray4.png", "gray4");
  kernel.log = [];
  await run(hardware.render(canvas));
  expect(panelView(kernel.log)).toBe(golden("gray4"));
});

// Byte for byte what the Python driver sends for each init.
test("mono renders cycle: the first clears, then 5 fast and 1 normal", async () => {
  const hardware = await init();
  const seen: string[] = [];
  for (let i = 0; i < 7; i++) {
    kernel.log = [];
    await run(hardware.render(await fixture("mono.png")));
    const view = panelView(kernel.log);
    seen.push(["mono-clear", "mono-normal", "mono-fast"].find((g) => golden(g) === view) ?? "?");
  }
  expect(seen).toEqual(["mono-clear", ...Array(5).fill("mono-fast"), "mono-normal"]);
});

test("clear draws a white normal refresh and logs it as a clear", async () => {
  const hardware = await init();
  const log = vi.spyOn(console, "log");
  await run(hardware.clear());
  const cleared = panelView(kernel.log);
  for (let i = 1; i < 6; i++) await run(hardware.render(WHITE)); // fast
  kernel.log = [];
  await run(hardware.render(WHITE)); // every 6th render is normal
  expect(cleared).toBe(panelView(kernel.log));
  expect(log).toHaveBeenCalledWith("[hardware] Render #0 complete (clear)");
  expect(log).toHaveBeenCalledWith("[hardware] Render #6 complete (normal)");
});

test("a Clear waiting for the refresh guard is not replaced by a render", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE));
  const drawn: string[] = [];
  const cleared = hardware.clear().then(() => drawn.push("clear"));
  const rendered = hardware.render(solid(0)).then(() => drawn.push("render"));
  kernel.log = [];
  await run(Promise.all([cleared, rendered]));

  // Two refreshes, each resolving only its own promise: first white, then black.
  expect(drawn).toEqual(["clear", "render"]);
  expect(refreshedPlanes(kernel.log)).toEqual([
    [0xff, 0x00], // white (mono sends the inverted frame first)
    [0x00, 0xff], // black
  ]);
});

test("renders while a Clear waits: the Clear, then only the latest frame", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE));
  const log = vi.spyOn(console, "log");
  const cleared = hardware.clear();
  const replaced = hardware.render(solid(0, "gray4"));
  const latest = hardware.render(solid(85, "gray4"));
  kernel.log = [];
  await run(Promise.all([cleared, replaced, latest]));

  expect(refreshedPlanes(kernel.log)).toEqual([
    [0xff, 0x00], // the Clear: white mono
    [0x00, 0xff], // dark gray in gray4; black was replaced before its turn
  ]);
  expect(log).toHaveBeenCalledWith("[hardware] Render #1 complete (clear)");
  expect(log).toHaveBeenCalledWith("[hardware] Render #2 complete (gray4)");
});

test("SPI runs in mode 0 with 8 bits at 4 MHz, in transfers of at most 4096 bytes", async () => {
  const hardware = await init();
  await run(hardware.render(await fixture("mono.png")));
  expect(kernel.spi).toEqual({ mode: 0, bits: 8, speedHz: 4_000_000 });
  const transfers = kernel.log.filter((op) => op.op === "spi");
  expect(transfers.length).toBeGreaterThan(0);
  for (const t of transfers) {
    expect(t.bytes.length).toBeLessThanOrEqual(4096);
    expect([t.speedHz, t.bits]).toEqual([4_000_000, 8]);
  }
});

test("DC is set right before every SPI transfer", async () => {
  const hardware = await init();
  await run(hardware.render(await fixture("gray4.png", "gray4")));
  kernel.log.forEach((op, i) => {
    if (op.op !== "spi") return;
    const before = kernel.log[i - 1];
    expect(before).toMatchObject({ op: "set", line: DC, value: op.dc });
  });
});

// Every golden sequence ends with deep sleep and the power off; DC is not in them.
test("after a render, power, RST and DC are low", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE));
  expect([kernel.levels.get(PWR), kernel.levels.get(RST), kernel.levels.get(DC)]).toEqual([
    0, 0, 0,
  ]);
});

test("a gray4 canvas is always a full 4-gray refresh, also as the first render", async () => {
  const hardware = await init();
  kernel.log = [];
  await run(hardware.render(solid(255, "gray4")));
  const first = commands(kernel.log);
  kernel.log = [];
  await run(hardware.render(solid(255, "gray4")));
  expect(commands(kernel.log)).toEqual(first);
  expect(first.filter((c) => c === 0x12)).toHaveLength(1); // one refresh, no clear
});

test("on a gray4 canvas every pixel goes to the nearest of the four levels", async () => {
  const hardware = await init();
  for (const gray of [30, 100, 140, 230]) await run(hardware.render(solid(gray, "gray4")));
  expect(refreshedPlanes(kernel.log)).toEqual([
    [0xff, 0xff], // black
    [0x00, 0xff], // dark gray
    [0xff, 0x00], // light gray
    [0x00, 0x00], // white
  ]);
});

test("the canvas is drawn as it was when render was called", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE));
  const canvas = solid(255, "gray4");
  const render = hardware.render(canvas); // waits for the refresh guard
  canvas.ctx.fillStyle = "black";
  canvas.ctx.fillRect(0, 0, 800, 480);
  await run(render);
  expect(refreshedPlanes(kernel.log).at(-1)).toEqual([0x00, 0x00]); // white
});

// --- show(): build, then draw ---

/** The gray of every frame built so far, in build order. */
let built: number[] = [];

/**
 * A full-panel frame of one gray. With `until`, its build waits for it, like
 * an app's component waiting for a fetch.
 */
async function Gray({ gray, until }: { gray: number; until?: Promise<void> }) {
  built.push(gray);
  await until;
  return <view width={800} height={480} background={`rgb(${gray}, ${gray}, ${gray})`} />;
}

/** A frame whose build fails. */
function Broken(): never {
  throw new Error("no data");
}

/** A build that waits until `release()`. */
function slowBuild() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { until: promise, release: resolve };
}

// The planes in gray4 (see "on a gray4 canvas every pixel goes to the nearest of the four levels").
const PLANES = {
  white: [0x00, 0x00],
  lightGray: [0xff, 0x00],
  darkGray: [0x00, 0xff],
  black: [0xff, 0xff],
};

beforeEach(() => {
  built = [];
});

test("show builds a panel-sized frame in the mode from initHardware and draws it", async () => {
  const hardware = await init({ mode: "gray4" });
  const log = vi.spyOn(console, "log");
  await run(hardware.show(<Gray gray={85} />));
  expect(refreshedPlanes(kernel.log)).toEqual([PLANES.darkGray]);
  expect(log).toHaveBeenCalledWith("[hardware] Render #0 complete (gray4)");
});

test("initHardware needs a render mode", async () => {
  await expect(initHardware({} as HardwareOptions)).rejects.toThrow(/mode must be/);
  expect(kernel.requested.size).toBe(0);
});

test("shows during a build build once more after it, so the frame drawn last is the newest", async () => {
  const hardware = await init({ mode: "gray4" });
  const first = slowBuild();
  const shown = [
    hardware.show(<Gray gray={255} until={first.until} />),
    hardware.show(<Gray gray={0} />),
    hardware.show(<Gray gray={170} />),
  ];
  await vi.advanceTimersByTimeAsync(10_000);
  expect(built).toEqual([255]); // never two builds at once

  first.release();
  await run(Promise.all(shown)); // the replaced show resolves with the newer frame

  expect(built).toEqual([255, 170]); // the shows during the build coalesced
  expect(refreshedPlanes(kernel.log)).toEqual([PLANES.white, PLANES.lightGray]);
});

test("a build does not wait for the draw; the latest built frame replaces a waiting one", async () => {
  const hardware = await init({ mode: "gray4" });
  kernel.busyAfter.set(0x12, 5_000); // the first refresh takes 5 s
  const drawing = hardware.show(<Gray gray={255} />);
  await runUntil(() => kernel.log.some((op) => op.op === "spi" && op.bytes[0] === 0x12));

  const replaced = hardware.show(<Gray gray={0} />);
  const latest = hardware.show(<Gray gray={85} />);
  await vi.advanceTimersByTimeAsync(0);
  expect(built).toEqual([255, 0, 85]); // built while the panel still draws the first

  await run(Promise.all([drawing, replaced, latest]));
  expect(refreshedPlanes(kernel.log)).toEqual([PLANES.white, PLANES.darkGray]);
});

test("render during a build takes its turn after the frame being built", async () => {
  const hardware = await init({ mode: "gray4" });
  const slow = slowBuild();
  const shown = hardware.show(<Gray gray={255} until={slow.until} />);
  const rendered = hardware.render(solid(0, "gray4"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(kernel.log.some((op) => op.op === "spi")).toBe(false);

  slow.release();
  await run(Promise.all([shown, rendered]));
  expect(refreshedPlanes(kernel.log)).toEqual([PLANES.white, PLANES.black]);
});

test("a Clear asked for before a show is drawn before its frame", async () => {
  const hardware = await init({ mode: "gray4" });
  await run(hardware.show(<Gray gray={0} />)); // so the next ones wait for the refresh guard
  kernel.log = [];
  const slow = slowBuild();
  const cleared = hardware.clear();
  const shown = hardware.show(<Gray gray={170} until={slow.until} />);
  slow.release();
  await run(Promise.all([cleared, shown]));
  expect(refreshedPlanes(kernel.log)).toEqual([
    [0xff, 0x00], // the Clear: white mono
    PLANES.lightGray,
  ]);
});

test("a failing build is logged and rejects its show; the next show builds again", async () => {
  const hardware = await init({ mode: "gray4" });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(run(hardware.show(<Broken />))).rejects.toThrow("no data");
  expect(error).toHaveBeenCalledWith("[hardware] Failed to build the frame:", expect.any(Error));
  expect(kernel.log.some((op) => op.op === "spi")).toBe(false);

  await run(hardware.show(<Gray gray={0} />));
  expect(refreshedPlanes(kernel.log)).toEqual([PLANES.black]);
});

test("a show that fails may be ignored: it is logged, never an unhandled rejection", async () => {
  const hardware = await init({ mode: "gray4" });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  void hardware.show(<Broken />);
  kernel.busyAfter.set(0x12, Infinity);
  void hardware.show(<Gray gray={0} />);
  await runUntil(() => error.mock.calls.length === 2);
  expect(error.mock.calls.map(([message]) => message)).toEqual([
    "[hardware] Failed to build the frame:",
    "[hardware] Render #0 failed (gray4):",
  ]);
});

test("cleanup while a frame is being built rejects its show, and it is never drawn", async () => {
  const hardware = await init({ mode: "gray4" });
  const slow = slowBuild();
  const building = hardware.show(<Gray gray={0} until={slow.until} />);
  const waiting = hardware.show(<Gray gray={85} />);
  await run(hardware.cleanup());
  initialized = null;
  slow.release();
  await expect(building).rejects.toThrow(/cleaned up/);
  await expect(waiting).rejects.toThrow(/cleaned up/);
  expect(built).toEqual([0]);
  expect(kernel.log.some((op) => op.op === "spi")).toBe(false);
});

// --- BUSY ---

test("BUSY is polled with a pause between reads, with a status command before each", async () => {
  const hardware = await init();
  kernel.busyAfter.set(0x12, 1000);
  await run(hardware.render(WHITE));
  const refresh = kernel.log.findIndex(
    (op) => op.op === "spi" && op.dc === 0 && op.bytes[0] === 0x12,
  );
  const afterRefresh = kernel.log.slice(refresh);
  const reads = afterRefresh.filter((op) => op.op === "get" && op.line === BUSY);
  expect(reads.length).toBeGreaterThan(1);
  reads.slice(1).forEach((op, i) => expect(op.t).toBeGreaterThan(reads[i].t)); // no tight loop
  afterRefresh.forEach((op, i) => {
    if (op.op === "get" && op.line === BUSY) {
      expect(afterRefresh[i - 1]).toMatchObject({ op: "spi", dc: 0, bytes: Uint8Array.of(0x71) });
    }
  });
});

test("a panel stuck BUSY fails the render after 30 s and its power goes off at once", async () => {
  const hardware = await init();
  kernel.busyAfter.set(0x12, Infinity);
  kernel.log = [];
  const render = hardware.render(WHITE);
  await expect(run(render)).rejects.toThrow(/BUSY after 30 s/);
  const refreshAt = kernel.log.find(
    (op) => op.op === "spi" && op.bytes[0] === 0x12 && op.dc === 0,
  )!.t;
  // No sleep commands (they would wait for BUSY another 30 s), just power off.
  expect(lineTimes(PWR, 0).at(-1)! - refreshAt).toBeGreaterThanOrEqual(30_000);
  expect(lineTimes(PWR, 0).at(-1)! - refreshAt).toBeLessThan(31_000);
  expect(commands(kernel.log).at(-1)).toBe(0x12);
  expect([kernel.levels.get(PWR), kernel.levels.get(RST), kernel.levels.get(DC)]).toEqual([
    0, 0, 0,
  ]);

  // The next render starts from scratch and works once the panel answers.
  kernel.busyAfter.clear();
  kernel.busyUntil = 0;
  await run(hardware.render(WHITE));
});

// --- Cleanup ---

test("a signal mid-render waits for the current step, then sleeps the panel and releases everything", async () => {
  const hardware = await init();
  hardware.setLed(LED, true);
  kernel.busyAfter.set(0x04, 500); // power on takes a while
  const render = hardware.render(WHITE);
  await runUntil(() => kernel.log.some((op) => op.op === "get" && op.line === BUSY));

  process.emit("SIGTERM");
  await runUntil(() => kernel.requested.size === 0);

  await expect(render).rejects.toThrow(/render stopped/);
  // Init ran to its end, no refresh started, then deep sleep. Never interleaved.
  expect(commands(kernel.log)).toEqual([
    0x06, 0x01, 0x04, 0x00, 0x61, 0x15, 0x50, 0x60, 0x50, 0x02, 0x07,
  ]);
  expect([kernel.levels.get(PWR), kernel.levels.get(RST), kernel.levels.get(DC)]).toEqual([
    0, 0, 0,
  ]);
  expect(kernel.levels.get(LED)).toBe(0);
  expect(kernel.requested.size).toBe(0);
});

test("stopped resolves at a signal, before the cleanup that follows has ended", async () => {
  const hardware = await init();
  let stopped = false;
  void hardware.stopped.then(() => (stopped = true));
  kernel.busyAfter.set(0x12, 3_000);
  hardware.render(WHITE).catch(() => {});
  await runUntil(() => kernel.log.some((op) => op.op === "spi" && op.bytes[0] === 0x12));
  await vi.advanceTimersByTimeAsync(1_000);
  expect(stopped).toBe(false);

  process.emit("SIGINT");
  await vi.advanceTimersByTimeAsync(0);
  expect(stopped).toBe(true);
  expect(kernel.requested.size).toBeGreaterThan(0); // the refresh is still running
  await runUntil(() => kernel.requested.size === 0);
});

test("stopped resolves on cleanup() too", async () => {
  const hardware = await init();
  const cleanedUp = hardware.cleanup();
  await expect(hardware.stopped).resolves.toBeUndefined();
  await run(cleanedUp);
  expect(kill).not.toHaveBeenCalled(); // no signal, nothing to raise
});

test("after a signal and cleanup, the process gets STOP_GRACE_MS to end, then the signal is raised again", async () => {
  const listenersBefore = process.listenerCount("SIGHUP");
  await init();
  expect(process.listenerCount("SIGHUP")).toBe(listenersBefore + 1);

  process.emit("SIGHUP");
  await runUntil(() => kernel.requested.size === 0);
  expect(process.listenerCount("SIGHUP")).toBe(listenersBefore); // our handler is gone

  await vi.advanceTimersByTimeAsync(STOP_GRACE_MS - 100);
  expect(kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(kill).toHaveBeenCalledWith(process.pid, "SIGHUP");
  expect(STOP_GRACE_MS).toBe(5_000);
});

test("on process exit mid-render, power, RST, DC and LEDs go low at once", async () => {
  const before = new Set(process.listeners("exit"));
  const hardware = await init();
  const onExit = process.listeners("exit").find((l) => !before.has(l))!;
  hardware.setLed(LED, true);
  kernel.busyAfter.set(0x12, 3000);
  hardware.render(WHITE).catch(() => {});
  await runUntil(
    () =>
      kernel.levels.get(PWR) === 1 &&
      kernel.log.some((op) => op.op === "spi" && op.bytes[0] === 0x12),
  );

  onExit(0);

  expect([
    kernel.levels.get(PWR),
    kernel.levels.get(RST),
    kernel.levels.get(DC),
    kernel.levels.get(LED),
  ]).toEqual([0, 0, 0, 0]);
  expect(kernel.requested.size).toBe(0);
});

test("BUSY is only ever requested as an input", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE));
  const requests = kernel.log.filter((op) => op.op === "request" && op.lines.includes(BUSY));
  expect(requests).toHaveLength(1);
  for (const op of requests) {
    if (op.op !== "request") continue;
    expect(op.flags & GPIO_V2_LINE_FLAG_INPUT).toBe(GPIO_V2_LINE_FLAG_INPUT);
    expect(op.flags & GPIO_V2_LINE_FLAG_OUTPUT).toBe(0n);
  }
});

test("a render that fails while powering on still ends with the power off", async () => {
  const hardware = await init();
  kernel.spiIgnoresConfig = true;
  await expect(run(hardware.render(WHITE))).rejects.toThrow(/SPI config did not stick/);
  expect(lineTimes(PWR, 1)).toHaveLength(1);
  expect([kernel.levels.get(PWR), kernel.levels.get(RST), kernel.levels.get(DC)]).toEqual([
    0, 0, 0,
  ]);
  expect(kernel.log.some((op) => op.op === "spi")).toBe(false); // nothing sent to the panel
});

test("lines held by another app: a clear error, and nothing is left requested", async () => {
  kernel.heldByOthers.add(PWR);
  await expect(initHardware({ mode: "mono" })).rejects.toThrow(
    "GPIO lines busy: another app owns the panel",
  );
  expect(kernel.requested.size).toBe(0);
});

test("a canvas that is not 800x480 is rejected at once, without waking the panel", async () => {
  const hardware = await init();
  await expect(hardware.render(new Canvas(480, 800, { mode: "mono" }))).rejects.toThrow(
    /480x800, the panel is 800x480/,
  );
  expect(kernel.log.some((op) => op.op === "spi")).toBe(false);
});

test("only one initHardware at a time; after cleanup it can be called again", async () => {
  const first = await init();
  await expect(initHardware({ mode: "mono" })).rejects.toThrow(/already called/);
  await run(first.cleanup());
  await expect(first.render(WHITE)).rejects.toThrow(/already cleaned up/);
  const second = await init();
  await run(second.render(WHITE));
});

// --- Refresh guard ---

test("a render asked for as soon as the previous one resolves is drawn too", async () => {
  const hardware = await init();
  await run(hardware.render(WHITE).then(() => hardware.render(solid(0))));
  expect(lineTimes(PWR, 1)).toHaveLength(2);
});

test("a render that comes too soon waits, and only the latest waiting frame is drawn", async () => {
  const hardware = await init();
  const first = hardware.render(solid(255, "gray4"));
  await vi.advanceTimersByTimeAsync(10);
  const replaced = hardware.render(solid(0, "gray4"));
  const latest = hardware.render(solid(170, "gray4"));
  await run(Promise.all([first, replaced, latest]));

  expect(refreshedPlanes(kernel.log)).toEqual([
    [0x00, 0x00], // white
    [0xff, 0x00], // light gray; black was replaced before its turn
  ]);
  const [, secondStart] = lineTimes(PWR, 1);
  const [firstEnd] = lineTimes(PWR, 0);
  expect(secondStart - firstEnd).toBeGreaterThanOrEqual(2000);
});

test("a render every 2 s: at most 3 a minute, then after 20 in an hour the process exits with 75", async () => {
  const hardware = await init();
  const loop = setInterval(() => hardware.render(solid(85, "gray4")).catch(() => {}), 2000);
  try {
    await runUntil(() => exit.mock.calls.length > 0);
  } finally {
    clearInterval(loop);
  }
  expect(exit).toHaveBeenCalledWith(REFRESH_LOOP_EXIT_CODE);
  expect(REFRESH_LOOP_EXIT_CODE).toBe(75);

  const starts = lineTimes(PWR, 1);
  const ends = lineTimes(PWR, 0);
  expect(starts).toHaveLength(20);
  for (const [i, start] of starts.entries()) {
    expect(starts.filter((t) => t > start - 60_000 && t <= start).length).toBeLessThanOrEqual(3);
    if (i > 0) expect(start - ends[i - 1]).toBeGreaterThanOrEqual(2000);
  }
  // Cleaned up before exiting.
  expect(kernel.requested.size).toBe(0);
  expect(kernel.levels.get(PWR)).toBe(0);
});

test("the refresh limits can be overridden", async () => {
  const hardware = await init({ mode: "mono", refreshLimits: { perHour: 2 } });
  await run(hardware.render(WHITE));
  await run(hardware.render(WHITE));
  await expect(run(hardware.render(WHITE))).rejects.toThrow(/cleaned up/);
  expect(exit).toHaveBeenCalledWith(75);
  expect(lineTimes(PWR, 1)).toHaveLength(2);
});

// --- Button and LED ---

test("a button press calls back; edges are read without blocking", async () => {
  const hardware = await init();
  const pressed = vi.fn();
  hardware.onButtonPress(BUTTON, pressed);
  expect(kernel.log).toContainEqual(
    expect.objectContaining({ op: "request", lines: [BUTTON], debounceUs: 50_000 }),
  );
  expect(kernel.log).toContainEqual(
    expect.objectContaining({ op: "nonblocking", lines: [BUTTON] }),
  );

  kernel.press(BUTTON);
  kernel.press(BUTTON);
  await vi.advanceTimersByTimeAsync(100);
  expect(pressed).toHaveBeenCalledTimes(2);
});

test("the LED switches on, off and blinks, and is off after cleanup", async () => {
  const hardware = await init();
  hardware.setLed(LED, true);
  expect(kernel.levels.get(LED)).toBe(1);
  hardware.setLed(LED, false);
  expect(kernel.levels.get(LED)).toBe(0);

  hardware.setLed(LED, "blink");
  const levels: (0 | 1 | undefined)[] = [];
  for (let i = 0; i < 4; i++) {
    levels.push(kernel.levels.get(LED));
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(levels).toEqual([1, 0, 1, 0]);

  hardware.setLed(LED, true);
  await run(hardware.cleanup());
  expect(kernel.levels.get(LED)).toBe(0);
  expect(kernel.requested.size).toBe(0);
});

test("the panel's and SPI's pins cannot be used for a button or an LED", async () => {
  const hardware = await init();
  expect(() => hardware.setLed(PWR, true)).toThrow(/cannot be used/);
  expect(() => hardware.onButtonPress(BUSY, () => {})).toThrow(/cannot be used/);
  expect(() => hardware.setLed(8, true)).toThrow(/cannot be used/);
});
