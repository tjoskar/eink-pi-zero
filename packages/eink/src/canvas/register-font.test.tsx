/**
 * The fonts that ship with the Framework register themselves. Each test file
 * runs in its own module scope, so nothing is registered when this one starts.
 * That an `<Icon>` registers Material Icons by itself, `icon.test.tsx` shows:
 * it draws every icon without registering the font.
 */
import { afterEach, expect, test, vi } from "vitest";
import { Canvas, render, registerFont, fontPath, Icon } from "../mod.ts";

const registered = (log: { mock: { calls: unknown[][] } }, family: string) =>
  log.mock.calls.filter(([message]) =>
    String(message).startsWith(`[Fonts] Registered "${family}"`),
  );

afterEach(() => vi.restoreAllMocks());

test("Noto Sans registers itself on the first render, once", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  await render(<text>Hello</text>, new Canvas(200, 40, { mode: "mono" }));
  await render(<text>Hello</text>, new Canvas(200, 40, { mode: "mono" }));

  expect(registered(log, "Noto Sans")).toHaveLength(1);
  expect(registered(log, "Material Icons")).toHaveLength(0); // no Icon used
  expect(warn).not.toHaveBeenCalled(); // no unknown family
});

test("a font the app registered under a built-in family is kept", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  registerFont(fontPath("titan-one-regular.ttf"), "Material Icons");

  await render(<Icon name="home" />, new Canvas(40, 40, { mode: "mono" }));

  expect(registered(log, "Material Icons")).toEqual([
    [expect.stringContaining("titan-one-regular.ttf")],
  ]);
});
