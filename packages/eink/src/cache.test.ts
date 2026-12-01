import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, beforeEach, afterEach, vi } from "vitest";
import { createCache, memoryCacheStore, setCacheStore } from "./cache.ts";

let restoreStore: () => void;
beforeEach(() => {
  restoreStore = setCacheStore(memoryCacheStore());
});
afterEach(() => restoreStore());

test("read returns null when nothing is cached", () => {
  expect(createCache<string>({ file: "a.json" }).read()).toBeNull();
});

test("write then read returns the data", () => {
  const cache = createCache<{ name: string }>({ file: "a.json" });
  cache.write({ name: "hello" });
  expect(cache.read()).toEqual({ name: "hello" });
});

test("an expired entry is null, unless stale data is allowed", () => {
  const cache = createCache<string>({ file: "a.json", ttlSeconds: 0 });
  cache.write("stale data");
  expect(cache.read()).toBeNull();
  expect(cache.read(true)).toBe("stale data");
});

test.each([0, "", false])("keeps the falsy value %j", (value) => {
  const cache = createCache<number | string | boolean>({ file: "a.json" });
  cache.write(value);
  expect(cache.read()).toBe(value);
});

test("by default the cache is a file in .cache/ in the working directory", () => {
  restoreStore();
  const dir = mkdtempSync(join(tmpdir(), "eink-cache-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  try {
    const cache = createCache<string>({ file: "a.json" });
    expect(cache.read()).toBeNull();
    cache.write("on disk");
    expect(JSON.parse(readFileSync(join(dir, ".cache", "a.json"), "utf-8")).data).toBe("on disk");
    expect(cache.read()).toBe("on disk");
  } finally {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  }
});
