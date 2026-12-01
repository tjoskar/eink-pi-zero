import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

/** The path of a file in the `.cache` directory, which is created if missing. */
export function cacheFilePath(filename: string): string {
  const cacheDir = join(process.cwd(), ".cache");
  mkdirSync(cacheDir, { recursive: true });
  return join(cacheDir, filename);
}

/** @deprecated Use `createCache()`, which also handles reading and freshness. */
export const getCachePath: (filename: string) => string = cacheFilePath;

/** Where `createCache()` keeps its entries: the text stored under each file name. */
export interface CacheStore {
  /** The stored text, or undefined when there is none. */
  read(file: string): string | undefined;
  write(file: string, text: string): void;
}

/** The default store: files in `.cache/` in the working directory. */
const fileStore: CacheStore = {
  read(file) {
    const path = cacheFilePath(file);
    return existsSync(path) ? readFileSync(path, "utf-8") : undefined;
  },
  write(file, text) {
    writeFileSync(cacheFilePath(file), text);
  },
};

/** A store in memory, empty at first. For tests: nothing touches the disk. */
export function memoryCacheStore(): CacheStore {
  const files = new Map<string, string>();
  return {
    read: (file) => files.get(file),
    write: (file, text) => void files.set(file, text),
  };
}

let store: CacheStore = fileStore;

/**
 * Replace the store every cache uses, also caches created before the call.
 * Returns a function that puts the previous store back.
 *
 * @example
 * ```typescript
 * beforeEach(() => setCacheStore(memoryCacheStore()));
 * ```
 */
export function setCacheStore(next: CacheStore): () => void {
  const prev = store;
  store = next;
  return () => {
    store = prev;
  };
}

interface CacheEnvelope<T> {
  timestamp: number;
  data: T;
}

export interface CacheOptions<T> {
  file: string;
  isFresh?: (entry: { timestamp: number; data: T }) => boolean;
  ttlSeconds?: number;
  label?: string;
}

export function createCache<T>(opts: CacheOptions<T>) {
  const { file } = opts;
  const label = opts.label ?? file;
  const isFresh =
    opts.isFresh ??
    (({ timestamp }: { timestamp: number }) =>
      Date.now() / 1000 - timestamp < (opts.ttlSeconds ?? 3600));

  return {
    read(allowStale = false): T | null {
      try {
        const text = store.read(file);
        if (text === undefined) return null;
        const envelope: CacheEnvelope<T> = JSON.parse(text);
        if (envelope.data == null) return null;
        if (allowStale || isFresh(envelope)) return envelope.data;
        return null;
      } catch (err) {
        console.error(`${label} cache read error:`, err);
        return null;
      }
    },
    write(data: T): void {
      try {
        const envelope: CacheEnvelope<T> = {
          timestamp: Date.now() / 1000,
          data,
        };
        store.write(file, JSON.stringify(envelope));
      } catch (err) {
        console.error(`${label} cache write error:`, err);
      }
    },
  };
}
