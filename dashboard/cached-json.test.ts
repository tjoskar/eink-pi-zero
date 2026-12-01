import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { setRequest, type RequestFn } from "@tjoskar/eink";
import { cachedJson, type JsonCache } from "./cached-json.ts";

interface Body {
  value: number;
}

const isBody = (data: unknown): data is Body => typeof (data as Body | null)?.value === "number";

/** An in-memory cache; `fresh` decides whether a plain read sees the entry. */
function memoryCache(entry: Body | null = null, fresh = true) {
  const cache = {
    entry,
    fresh,
    read: (allowStale = false) => (allowStale || cache.fresh ? cache.entry : null),
    write: vi.fn((data: Body) => {
      cache.entry = data;
      cache.fresh = true;
    }),
  };
  return cache satisfies JsonCache<Body>;
}

/** What the API answers; undefined: HTTP 503. */
let answer: unknown;
let requests = 0;

const fakeFetch: RequestFn = async () => {
  requests++;
  if (answer === undefined) return new Response("down", { status: 503 });
  return Response.json(answer);
};

let restoreRequest: () => void;
let silence: Array<{ mockRestore(): void }>;

beforeAll(() => {
  restoreRequest = setRequest(fakeFetch);
});

afterAll(() => restoreRequest());

beforeEach(() => {
  requests = 0;
  silence = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];
});

afterEach(() => {
  for (const spy of silence) spy.mockRestore();
});

const get = (cache: JsonCache<Body>) =>
  cachedJson({ cache, label: "Test", url: "https://example.test/", isValid: isBody });

test("a fresh cache is used without a request", async () => {
  answer = { value: 2 };
  expect(await get(memoryCache({ value: 1 }))).toEqual({ value: 1 });
  expect(requests).toBe(0);
});

test("without a fresh cache, the response is fetched and cached", async () => {
  answer = { value: 2 };
  const cache = memoryCache({ value: 1 }, false);
  expect(await get(cache)).toEqual({ value: 2 });
  expect(cache.write).toHaveBeenCalledWith({ value: 2 });
});

test("an invalid response falls back to the stale cache and leaves it in place", async () => {
  answer = { errors: [{ message: "boom" }], data: null };
  const cache = memoryCache({ value: 1 }, false);
  expect(await get(cache)).toEqual({ value: 1 });
  expect(cache.write).not.toHaveBeenCalled();
});

test("a failed request falls back to the stale cache", async () => {
  answer = undefined;
  expect(await get(memoryCache({ value: 1 }, false))).toEqual({ value: 1 });
});

test("an invalid cache entry is never used", async () => {
  answer = undefined;
  const cache = memoryCache({ value: "1" } as unknown as Body);
  expect(await get(cache)).toBeNull();
  expect(requests).toBe(1);
});

test("null when the request fails and nothing is cached", async () => {
  answer = undefined;
  expect(await get(memoryCache())).toBeNull();
});
