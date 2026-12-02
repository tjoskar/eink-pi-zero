/**
 * Shared utilities for pixel-based snapshot tests.
 *
 * Compares a rendered PNG against a reference image using pixelmatch.
 * On mismatch, writes *.actual.png and *.diff.png next to the reference
 * for visual inspection.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { expect } from "vitest";

/** pixelmatch threshold (0–1): how different a pixel may be and still match. */
const THRESHOLD = 0.1;
/** How many pixels may differ. */
const MAX_DIFF_PIXELS = 0;

/**
 * Compare a rendered PNG buffer against the reference image `<name>.png` in
 * the `__snapshots__` directory next to the running test file.
 *
 * - UPDATE_SNAPSHOTS=1: writes the buffer as the (new) reference.
 * - No reference: throws, so a renamed or deleted reference can't pass
 *   silently. Create it with `pnpm test:snapshot:update`.
 * - Otherwise: pixel-compares and throws on mismatch.
 */
export function assertSnapshot(actualPng: Buffer, name: string): void {
  const { testPath } = expect.getState();
  if (!testPath) throw new Error("assertSnapshot() must be called inside a test");
  const base = join(dirname(testPath), "__snapshots__", name);
  const refPath = `${base}.png`;
  const actualPath = `${base}.actual.png`;
  const diffPath = `${base}.diff.png`;

  mkdirSync(dirname(refPath), { recursive: true });

  // Update mode — save as reference
  if (process.env.UPDATE_SNAPSHOTS) {
    writeFileSync(refPath, new Uint8Array(actualPng));
    return;
  }

  if (!existsSync(refPath)) {
    writeFileSync(actualPath, new Uint8Array(actualPng));
    throw new Error(
      `Missing reference image: ${refPath}\n` +
        `  Actual: ${actualPath}\n` +
        `  Run \`pnpm test:snapshot:update\` to create it, then commit it.`,
    );
  }

  // Compare
  const actual = PNG.sync.read(actualPng);
  const reference = PNG.sync.read(readFileSync(refPath));
  const { width, height } = actual;
  const diff = new PNG({ width, height });

  const numDiffPixels = pixelmatch(
    new Uint8Array(reference.data),
    new Uint8Array(actual.data),
    new Uint8Array(diff.data),
    width,
    height,
    { threshold: THRESHOLD },
  );

  if (numDiffPixels > MAX_DIFF_PIXELS) {
    writeFileSync(actualPath, new Uint8Array(actualPng));
    writeFileSync(diffPath, new Uint8Array(PNG.sync.write(diff)));
    throw new Error(
      `Image mismatch: ${numDiffPixels} pixels differ (max ${MAX_DIFF_PIXELS}).\n` +
        `  Reference: ${refPath}\n` +
        `  Actual:    ${actualPath}\n` +
        `  Diff:      ${diffPath}`,
    );
  }

  // Clean up artifacts from previous failures
  for (const f of [actualPath, diffPath]) {
    if (existsSync(f)) unlinkSync(f);
  }
}
