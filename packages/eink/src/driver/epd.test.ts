/**
 * Epd on its own, for what the hardware layer never does (so
 * `hardware.test.ts` cannot reach it). Same simulated kernel.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Epd } from "./epd.ts";
import { kernel } from "./syscalls.fake.ts";

vi.mock("./syscalls.ts", () => import("./syscalls.fake.ts"));

const spiFiles = () => [...kernel.files.values()].filter((f) => f.kind === "spi").length;

beforeEach(() => {
  vi.useFakeTimers();
  kernel.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

test("init twice without sleep() is an error and keeps the one SPI open", async () => {
  const epd = new Epd();
  try {
    const first = epd.init("fast");
    await vi.runAllTimersAsync();
    await first;

    await expect(epd.init("fast")).rejects.toThrow("panel is already powered on");
    expect(spiFiles()).toBe(1);

    const sleep = epd.sleep();
    await vi.runAllTimersAsync();
    await sleep;
    expect(spiFiles()).toBe(0);
  } finally {
    epd.release();
  }
});
