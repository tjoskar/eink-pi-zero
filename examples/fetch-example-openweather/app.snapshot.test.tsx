import { test, vi } from "vitest";
import { Canvas, render } from "@tjoskar/eink";
import { MOCK_WEATHER } from "./__fixtures__/mock-weather-data.ts";
import { assertSnapshot } from "../../test/snapshot-utils.ts";

vi.mock("./weather-api.ts", () => ({
  getWeatherDisplayData: vi.fn(() => Promise.resolve(MOCK_WEATHER)),
}));

test("weather app renders consistently", async () => {
  const { App } = await import("./app.tsx");
  const canvas = new Canvas(800, 480, { mode: "mono" });
  await render(<App />, canvas);

  assertSnapshot(canvas.toPng(), "weather-app");
});
