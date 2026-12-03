import { test, expect, afterEach } from "vitest";
import { fetchJson, setRequest } from "./request.ts";

let restore = () => {};
afterEach(() => restore());

/** A fetch that never answers, and rejects when its signal aborts. */
function hangingFetch(): typeof fetch {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    });
}

test("fetchJson with a timeout still aborts on the caller's signal", async () => {
  restore = setRequest(hangingFetch());
  const controller = new AbortController();
  const result = fetchJson("http://example.invalid", {
    timeout: 60_000,
    signal: controller.signal,
    label: "test",
  });
  controller.abort();
  expect(await result).toBeNull();
});

test("fetchJson with a caller's signal still times out", async () => {
  restore = setRequest(hangingFetch());
  const controller = new AbortController();
  const result = fetchJson("http://example.invalid", {
    timeout: 10,
    signal: controller.signal,
    label: "test",
  });
  expect(await result).toBeNull();
});
