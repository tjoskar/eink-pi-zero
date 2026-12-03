/**
 * Shared utilities for pixel-based snapshot tests.
 *
 * Compares a rendered PNG against a reference image using pixelmatch.
 * On mismatch, writes *.actual.png and *.diff.png next to the reference
 * for visual inspection.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

export interface SnapshotOptions {
  /** Directory to store reference/actual/diff PNGs */
  snapshotsDir: string;
  /** Base name without extension (e.g. "weather-app") */
  name: string;
  /** pixelmatch threshold (0–1). Default: 0.1 */
  threshold?: number;
  /** Maximum allowed pixel differences. Default: 0 */
  maxDiffPixels?: number;
}

/**
 * Compare a rendered PNG buffer against a stored reference image.
 *
 * - UPDATE_SNAPSHOTS=1: writes the buffer as the (new) reference.
 * - No reference: throws, so a renamed or deleted reference can't pass
 *   silently. Create it with `pnpm test:snapshot:update`.
 * - Otherwise: pixel-compares and throws on mismatch.
 */
export function assertSnapshot(actualPng: Buffer, opts: SnapshotOptions): void {
  const { snapshotsDir, name, threshold = 0.1, maxDiffPixels = 0 } = opts;

  const refPath = join(snapshotsDir, `${name}.png`);
  const actualPath = join(snapshotsDir, `${name}.actual.png`);
  const diffPath = join(snapshotsDir, `${name}.diff.png`);

  mkdirSync(snapshotsDir, { recursive: true });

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
    {
      threshold,
    },
  );

  if (numDiffPixels > maxDiffPixels) {
    writeFileSync(actualPath, new Uint8Array(actualPng));
    writeFileSync(diffPath, new Uint8Array(PNG.sync.write(diff)));
    throw new Error(
      `Image mismatch: ${numDiffPixels} pixels differ (max ${maxDiffPixels}).\n` +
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
