import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { setRequest, type RequestFn } from "@tjoskar/eink";
import { MOCK_SMHI_WARNINGS, warningsOverTheHouse } from "../../__fixtures__/smhi-warnings.ts";
import { overrideConfig } from "../../config.ts";
import { getWeatherWarning } from "./weather-warning-data.ts";

// The cache lives in memory: each test starts empty, and a test can fill it.
const { cacheFiles, isCache } = vi.hoisted(() => ({
  cacheFiles: new Map<string, string>(),
  isCache: (path: unknown) => typeof path === "string" && path.includes(".cache"),
}));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    mkdirSync: (path: string, ...rest: any[]) =>
      isCache(path) ? undefined : (actual.mkdirSync as any)(path, ...rest),
    existsSync: (path: string) => (isCache(path) ? cacheFiles.has(path) : actual.existsSync(path)),
    readFileSync: (path: string, ...rest: any[]) =>
      isCache(path) ? cacheFiles.get(path) : (actual.readFileSync as any)(path, ...rest),
    writeFileSync: (path: string, data: string, ...rest: any[]) =>
      isCache(path)
        ? void cacheFiles.set(path, data)
        : (actual.writeFileSync as any)(path, data, ...rest),
  };
});

/** undefined: SMHI answers 503. */
let response: unknown;

const fakeFetch: RequestFn = async (input) => {
  const url = input instanceof Request ? input.url : input.toString();
  if (!url.includes("opendata-download-warnings.smhi.se")) throw new Error(`Unexpected ${url}`);
  if (response === undefined) return new Response("down", { status: 503 });
  return Response.json(response);
};

/** Saturday 2026-03-07 at `hour`:`minute`, local time; days ahead with `day`. */
const at = (hour: number, minute = 0, day = 0) => new Date(2026, 2, 7 + day, hour, minute);

let restoreRequest: () => void;
let silence: Array<{ mockRestore(): void }>;

beforeAll(() => {
  overrideConfig({ weatherLat: "59.3293", weatherLon: "18.0686", apiTimeout: 1000 });
  restoreRequest = setRequest(fakeFetch);
});

afterAll(() => restoreRequest());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(14, 30));
  cacheFiles.clear();
  response = MOCK_SMHI_WARNINGS;
  silence = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];
});

afterEach(() => {
  vi.useRealTimers();
  for (const spy of silence) spy.mockRestore();
});

describe("which warning applies to the house", () => {
  test("none in the real response: sea areas and another county never match", async () => {
    // 2026-11-29 17:00: every real area is active, so only the location keeps them out.
    vi.setSystemTime(new Date(2026, 10, 29, 17));
    expect(await getWeatherWarning()).toBeNull();
  });

  test("an active yellow warning over the house, with its end", async () => {
    response = warningsOverTheHouse({ level: "YELLOW", start: at(12), end: at(18) });
    expect(await getWeatherWarning()).toEqual({
      level: "Gul varning",
      description: "Kuling 14-17 m/s",
      when: "till 18:00",
      more: 0,
    });
  });

  test("an end on another day shows the weekday", async () => {
    response = warningsOverTheHouse({ level: "RED", start: at(12), end: at(6, 0, 1) });
    expect((await getWeatherWarning())?.when).toBe("till sön 06:00");
  });

  test("an active warning with no end shows no time", async () => {
    response = warningsOverTheHouse({ level: "ORANGE", start: at(12) });
    expect((await getWeatherWarning())?.when).toBeNull();
  });

  test("MESSAGE never shows", async () => {
    response = warningsOverTheHouse({ level: "MESSAGE", start: at(12) });
    expect(await getWeatherWarning()).toBeNull();
  });

  test("an upcoming warning shows from 24 h ahead, with its start", async () => {
    response = warningsOverTheHouse({ level: "YELLOW", start: at(14, 0, 1), end: at(20, 0, 1) });
    expect((await getWeatherWarning())?.when).toBe("från sön 14:00");

    response = warningsOverTheHouse({ level: "YELLOW", start: at(14, 31, 1) });
    cacheFiles.clear();
    expect(await getWeatherWarning()).toBeNull();
  });

  test("a warning past its end is gone", async () => {
    response = warningsOverTheHouse({ level: "RED", start: at(8), end: at(14, 30) });
    expect(await getWeatherWarning()).toBeNull();
  });

  test("several: the highest level, then the earliest, plus the rest as a count", async () => {
    response = warningsOverTheHouse(
      { level: "YELLOW", start: at(10), end: at(20), description: "Vind" },
      { level: "ORANGE", start: at(16), end: at(22), description: "Snöfall" },
      { level: "ORANGE", start: at(13), end: at(23), description: "Mycket kraftiga vindbyar" },
    );
    expect(await getWeatherWarning()).toEqual({
      level: "Orange varning",
      description: "Mycket kraftiga vindbyar",
      when: "till 23:00",
      more: 2,
    });
  });

  test("a hole in the polygon is outside", async () => {
    const withHole = warningsOverTheHouse({ level: "YELLOW", start: at(12) });
    const area = withHole.at(-1)!.warningAreas[0].area as {
      geometry: { coordinates: number[][][] };
    };
    area.geometry.coordinates.push([
      [18.0, 59.3],
      [18.1, 59.3],
      [18.1, 59.35],
      [18.0, 59.35],
      [18.0, 59.3],
    ]);
    response = withHole;
    expect(await getWeatherWarning()).toBeNull();
  });

  test("a MultiPolygon matches in any of its parts", async () => {
    const multi = warningsOverTheHouse({ level: "YELLOW", start: at(12) });
    const area = multi.at(-1)!.warningAreas[0].area as {
      geometry: { type: string; coordinates: unknown };
    };
    const far = [
      [
        [10, 55],
        [11, 55],
        [11, 56],
        [10, 55],
      ],
    ];
    area.geometry = { type: "MultiPolygon", coordinates: [far, area.geometry.coordinates] };
    response = multi;
    expect((await getWeatherWarning())?.level).toBe("Gul varning");
  });
});

describe("nested and malformed areas", () => {
  test("nested areas of one warning count once, at their highest level", async () => {
    // One warning: orange inside yellow, both over the house.
    response = warningsOverTheHouse([
      { level: "YELLOW", start: at(10), end: at(20), description: "Vind" },
      { level: "ORANGE", start: at(12), end: at(18), description: "Mycket kraftiga vindbyar" },
    ]);
    expect(await getWeatherWarning()).toEqual({
      level: "Orange varning",
      description: "Mycket kraftiga vindbyar",
      when: "till 18:00",
      more: 0,
    });
  });

  test("malformed geometry is outside, and other warnings still show", async () => {
    const bad = warningsOverTheHouse({ level: "RED", start: at(12) });
    bad.at(-1)!.warningAreas[0].area.geometry = { type: "Polygon", coordinates: [[1, 2], 3] };
    response = [...bad, ...warningsOverTheHouse({ level: "YELLOW", start: at(12) }).slice(-1)];
    expect((await getWeatherWarning())?.level).toBe("Gul varning");
  });
});

describe("when SMHI fails", () => {
  test("nothing shows with an empty cache", async () => {
    response = undefined;
    expect(await getWeatherWarning()).toBeNull();
  });

  test("the stale cache is used, but a warning past its end stays hidden", async () => {
    response = warningsOverTheHouse(
      { level: "ORANGE", start: at(12), end: at(16) },
      { level: "YELLOW", start: at(12), end: at(20) },
    );
    expect((await getWeatherWarning())?.level).toBe("Orange varning");

    response = undefined;
    vi.setSystemTime(at(17)); // the cache is stale after 30 min, the orange one over
    expect(await getWeatherWarning()).toEqual({
      level: "Gul varning",
      description: "Kuling 14-17 m/s",
      when: "till 20:00",
      more: 0,
    });
  });

  test("a response that is not a list is ignored", async () => {
    response = { error: "maintenance" };
    expect(await getWeatherWarning()).toBeNull();
  });
});
