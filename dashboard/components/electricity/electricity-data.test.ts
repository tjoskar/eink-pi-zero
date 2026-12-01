import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { setRequest, type RequestFn } from "@tjoskar/eink";
import { MOCK_TIBBER_RESPONSE } from "../../__fixtures__/mock-api-responses.ts";
import { overrideConfig } from "../../config.ts";
import { getElectricityData, isPriceCacheFresh, processResponse } from "./electricity-data.ts";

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

/** Saturday 2026-03-07 at `hour`:`minute`, local time, the fixture's day. */
const at = (hour: number, minute = 0) => new Date(2026, 2, 7, hour, minute);

/** A copy of the fixture with other consumption nodes. */
function withNodes(nodes: Array<{ cost: number | null; consumption: number | null }>) {
  const response = structuredClone(MOCK_TIBBER_RESPONSE);
  response.data.viewer.homes[0].consumption.nodes = nodes as any;
  return response;
}

describe("processResponse", () => {
  test("highlights the hour now falls in, with its price and level", () => {
    const data = processResponse(MOCK_TIBBER_RESPONSE, at(14, 30).getTime());
    const entry = MOCK_TIBBER_RESPONSE.data.viewer.homes[0].currentSubscription.priceInfo.today[14];
    expect(data?.prices).toHaveLength(48);
    expect(data?.highlightIndex).toBe(14);
    expect(data?.currentPrice).toBe(Math.trunc(entry.total * 100));
    expect(entry.level).toBe("EXPENSIVE");
    expect(data?.levelLabel).toBe("Dyrt");
  });

  test("tomorrow's prices count, and the last one covers an hour", () => {
    const tomorrow11pm = new Date(2026, 2, 8, 23, 59).getTime();
    expect(processResponse(MOCK_TIBBER_RESPONSE, tomorrow11pm)?.highlightIndex).toBe(47);
    const dayAfter = new Date(2026, 2, 9, 0, 0).getTime();
    expect(processResponse(MOCK_TIBBER_RESPONSE, dayAfter)?.highlightIndex).toBe(-1);
  });

  test("no current hour: no label and no price", () => {
    const data = processResponse(MOCK_TIBBER_RESPONSE, new Date(2026, 2, 1).getTime());
    expect(data?.highlightIndex).toBe(-1);
    expect(data?.levelLabel).toBe("");
    expect(data?.currentPrice).toBeNull();
  });

  test("a day missing either value is dropped from both, so costs stay under their bars", () => {
    const data = processResponse(
      withNodes([
        { consumption: 8, cost: 12 },
        { consumption: 9, cost: null },
        { consumption: null, cost: 11 },
        { consumption: 7, cost: 10 },
        { consumption: null, cost: null },
      ]),
    );
    expect(data?.consumption).toEqual([8, 7]);
    expect(data?.consumptionCosts).toEqual([12, 10]);
  });

  test("no homes: null", () => {
    expect(processResponse({ data: { viewer: { homes: [] } } })).toBeNull();
  });
});

/** Cached at `cachedAt`, checked at `now`. */
const fresh = (data: typeof MOCK_TIBBER_RESPONSE, cachedAt: Date, now: Date) =>
  isPriceCacheFresh({ timestamp: cachedAt.getTime() / 1000, data }, now);

describe("isPriceCacheFresh", () => {
  const withoutTomorrow = structuredClone(MOCK_TIBBER_RESPONSE);
  withoutTomorrow.data.viewer.homes[0].currentSubscription.priceInfo.tomorrow = [];

  test("today's prices with tomorrow's: fresh for the rest of the day", () => {
    expect(fresh(MOCK_TIBBER_RESPONSE, at(14), at(23, 59))).toBe(true);
  });

  test("after midnight: stale, though less than a day old", () => {
    expect(fresh(MOCK_TIBBER_RESPONSE, at(16), new Date(2026, 2, 8, 0, 5))).toBe(false);
  });

  test("morning without tomorrow's prices: fresh", () => {
    expect(fresh(withoutTomorrow, at(6), at(12, 59))).toBe(true);
  });

  test("afternoon without tomorrow's prices: stale after 5 minutes", () => {
    expect(fresh(withoutTomorrow, at(10), at(13))).toBe(false);
    expect(fresh(withoutTomorrow, at(16), at(16, 4))).toBe(true);
    expect(fresh(withoutTomorrow, at(16), at(16, 6))).toBe(false);
  });

  test("compares calendar days, so a 23-hour DST day works", () => {
    // Sweden moves to summer time on 2026-03-29: that day is 23 hours long.
    const day = structuredClone(MOCK_TIBBER_RESPONSE);
    const priceInfo = day.data.viewer.homes[0].currentSubscription.priceInfo;
    priceInfo.today[0].startsAt = new Date(2026, 2, 29).toISOString();
    expect(fresh(day, new Date(2026, 2, 29, 0, 30), new Date(2026, 2, 29, 23, 30))).toBe(true);
    expect(fresh(day, new Date(2026, 2, 29, 0, 30), new Date(2026, 2, 30, 0, 10))).toBe(false);
  });
});

describe("getElectricityData", () => {
  /** What Tibber answers with HTTP 200. */
  let answer: unknown;
  let requests = 0;

  const fakeTibber: RequestFn = async (input) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (!url.includes("tibber.com")) throw new Error(`Unexpected ${url}`);
    requests++;
    return Response.json(answer);
  };

  let restoreRequest: () => void;
  let silence: Array<{ mockRestore(): void }>;

  beforeAll(() => {
    overrideConfig({ tibberToken: "test-token" });
    restoreRequest = setRequest(fakeTibber);
  });

  afterAll(() => restoreRequest());

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at(10));
    cacheFiles.clear();
    requests = 0;
    answer = MOCK_TIBBER_RESPONSE;
    silence = [
      vi.spyOn(console, "error").mockImplementation(() => {}),
      vi.spyOn(console, "log").mockImplementation(() => {}),
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const spy of silence) spy.mockRestore();
  });

  test("fetches, then uses the cache", async () => {
    expect((await getElectricityData())?.highlightIndex).toBe(10);
    expect((await getElectricityData())?.highlightIndex).toBe(10);
    expect(requests).toBe(1);
  });

  test("refetches after midnight", async () => {
    await getElectricityData();
    vi.setSystemTime(new Date(2026, 2, 8, 0, 30));
    await getElectricityData();
    expect(requests).toBe(2);
  });

  test("a GraphQL error keeps the last good cache, however old", async () => {
    await getElectricityData();

    // A day later the cache is stale, and Tibber answers 200 with an error.
    vi.setSystemTime(new Date(2026, 2, 8, 11));
    answer = { errors: [{ message: "Too many requests" }], data: null };

    for (let i = 0; i < 2; i++) {
      const data = await getElectricityData();
      expect(data?.prices).toHaveLength(48);
      expect(data?.highlightIndex).toBe(24 + 11);
    }
    expect(requests).toBe(3);
  });

  test("a GraphQL error with nothing cached: null", async () => {
    answer = { errors: [{ message: "Unauthorized" }], data: null };
    expect(await getElectricityData()).toBeNull();
  });
});
