import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { setRequest, type RequestFn } from "@tjoskar/eink";
import { MOCK_TIBBER_RESPONSE } from "../../__fixtures__/mock-api-responses.ts";
import { overrideConfig } from "../../config.ts";
import { getElectricityData } from "./electricity-api.ts";

// The cache lives in memory and starts empty in each test, so every call fetches.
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

/** How long Tibber takes to answer, in ms. */
let answerAfter = 0;

/** Tibber answers after `answerAfter` ms, unless the request is aborted first. */
const slowTibber: RequestFn = (input, init) => {
  const url = input instanceof Request ? input.url : input.toString();
  if (!url.includes("tibber.com")) throw new Error(`Unexpected ${url}`);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(Response.json(MOCK_TIBBER_RESPONSE)), answerAfter);
    init?.signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(init.signal?.reason);
    });
  });
};

let restoreRequest: () => void;
let silence: Array<{ mockRestore(): void }>;

beforeAll(() => {
  overrideConfig({ tibberToken: "test-token" });
  restoreRequest = setRequest(slowTibber);
});

afterAll(() => restoreRequest());

beforeEach(() => {
  cacheFiles.clear();
  silence = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];
});

afterEach(() => {
  for (const spy of silence) spy.mockRestore();
});

test("Tibber may take longer than 1 s, within API_TIMEOUT (a cold start on the Pi)", async () => {
  overrideConfig({ apiTimeout: 2_000 });
  answerAfter = 1_100;
  expect((await getElectricityData())?.prices.length).toBeGreaterThan(0);
});

test("Tibber slower than API_TIMEOUT is given up on", async () => {
  overrideConfig({ apiTimeout: 20 });
  answerAfter = 500;
  const started = performance.now();
  expect(await getElectricityData()).toBeNull();
  expect(performance.now() - started).toBeLessThan(400);
});
