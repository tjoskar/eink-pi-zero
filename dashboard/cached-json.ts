/**
 * The Dashboard's way to get JSON from a web API: a fresh cache first, then
 * the API, and when that fails, the last good cached copy however old.
 *
 * Only data that passes `isValid` is used or cached, so an error body (e.g.
 * a GraphQL `{ errors, data: null }` with HTTP 200) never replaces a good cache.
 */

import { fetchJson } from "@tjoskar/eink";
import { config } from "./config.ts";

/** The part of the Framework's `createCache` used here. */
export interface JsonCache<T> {
  read(allowStale?: boolean): T | null;
  write(data: T): void;
}

export interface CachedJsonOptions<T> {
  cache: JsonCache<T>;
  /** Names the source in logs, e.g. "SMHI". */
  label: string;
  url: string;
  init?: RequestInit;
  isValid: (data: unknown) => data is T;
}

/** The response, or null when the API fails and nothing valid is cached. */
export async function cachedJson<T>(opts: CachedJsonOptions<T>): Promise<T | null> {
  const { cache, label, url, init, isValid } = opts;

  const cached = cache.read();
  if (isValid(cached)) return cached;

  const fetched = await fetchJson<unknown>(url, { ...init, timeout: config.apiTimeout, label });
  if (isValid(fetched)) {
    cache.write(fetched);
    return fetched;
  }
  if (fetched !== null) console.error(`${label} unexpected response`);

  const stale = cache.read(true);
  if (isValid(stale)) {
    console.log(`Using stale ${label} cache as fallback`);
    return stale;
  }
  return null;
}
