import { test, vi } from "vitest";
import { MOCK_WEATHER } from "./__fixtures__/mock-weather-data.ts";
import { assertSnapshot } from "../../test/snapshot-utils.ts";

vi.mock("./weather-api.ts", () => ({
  getWeatherDisplayData: vi.fn(() => Promise.resolve(MOCK_WEATHER)),
}));

test("weather app renders consistently", async () => {
  const { renderApp } = await import("./app.tsx");
  const actualPng = (await renderApp()).toPng();

  assertSnapshot(actualPng, "weather-app");
});
