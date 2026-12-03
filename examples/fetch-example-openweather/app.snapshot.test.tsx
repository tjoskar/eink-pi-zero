import { beforeAll, test, vi } from "vitest";
import { registerFont, registerIconFont, fontPath } from "@tjoskar/eink";
import { MOCK_WEATHER } from "./__fixtures__/mock-weather-data.ts";
import { assertSnapshot } from "../../test/snapshot-utils.ts";

vi.mock("./weather-api.ts", () => ({
  getWeatherDisplayData: vi.fn(() => Promise.resolve(MOCK_WEATHER)),
}));

beforeAll(() => {
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();
});

test("weather app renders consistently", async () => {
  const { renderApp } = await import("./app.tsx");
  const actualPng = (await renderApp()).toPng();

  assertSnapshot(actualPng, "weather-app");
});
