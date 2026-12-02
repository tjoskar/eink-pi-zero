import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { memoryCacheStore, setCacheStore, setRequest, type RequestFn } from "@tjoskar/eink";
import { cachedJson } from "./cached-json.ts";

interface Body {
  value: number;
}

const isBody = (data: unknown): data is Body => typeof (data as Body | null)?.value === "number";

const FILE = "test.json";
let store = memoryCacheStore();

/** Put `data` in the cache, written now (`fresh`) or a day ago. */
function seed(data: unknown, fresh = true) {
  const timestamp = Date.now() / 1000 - (fresh ? 0 : 86_400);
  store.write(FILE, JSON.stringify({ timestamp, data }));
}

/** What is cached now, or undefined. */
const cached = () => JSON.parse(store.read(FILE) ?? "{}").data;

/** What the API answers; undefined: HTTP 503. */
let answer: unknown;
let requests = 0;

const fakeFetch: RequestFn = async () => {
  requests++;
  if (answer === undefined) return new Response("down", { status: 503 });
  return Response.json(answer);
};

let restoreRequest: () => void;
let restoreCache: () => void;

beforeAll(() => {
  restoreRequest = setRequest(fakeFetch);
});

afterAll(() => restoreRequest());

beforeEach(() => {
  requests = 0;
  store = memoryCacheStore();
  restoreCache = setCacheStore(store);
});

afterEach(() => restoreCache());

const get = () =>
  cachedJson({
    cache: { file: FILE, ttlSeconds: 3600 },
    label: "Test",
    url: "https://example.test/",
    isValid: isBody,
  });

test("a fresh cache is used without a request", async () => {
  answer = { value: 2 };
  seed({ value: 1 });
  expect(await get()).toEqual({ value: 1 });
  expect(requests).toBe(0);
});

test("without a fresh cache, the response is fetched and cached", async () => {
  answer = { value: 2 };
  seed({ value: 1 }, false);
  expect(await get()).toEqual({ value: 2 });
  expect(cached()).toEqual({ value: 2 });
});

test("an invalid response falls back to the stale cache and leaves it in place", async () => {
  answer = { errors: [{ message: "boom" }], data: null };
  seed({ value: 1 }, false);
  expect(await get()).toEqual({ value: 1 });
  expect(cached()).toEqual({ value: 1 });
});

test("a failed request falls back to the stale cache", async () => {
  answer = undefined;
  seed({ value: 1 }, false);
  expect(await get()).toEqual({ value: 1 });
});

test("an invalid cache entry is never used", async () => {
  answer = undefined;
  seed({ value: "1" });
  expect(await get()).toBeNull();
  expect(requests).toBe(1);
});

test("null when the request fails and nothing is cached", async () => {
  answer = undefined;
  expect(await get()).toBeNull();
});
