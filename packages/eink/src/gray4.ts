/**
 * The four gray levels of the `gray4` render mode, shared by the canvas
 * (which dithers images) and the driver (which quantizes the whole frame).
 */

/** The four levels as gray values: black, dark gray, light gray, white. */
export const GRAY4_LEVELS = [0, 85, 170, 255] as const;

/** Pillow's RGB to L (Convert.c L24, rounded). Gray in, the same gray out. */
export const luminance = (r: number, g: number, b: number) =>
  (r * 19595 + g * 38470 + b * 7471 + 0x8000) >>> 16;

/** Index (0–3) of the level nearest to a luminance; values outside 0–255 clamp. */
export const nearestLevel = (l: number) => (l < 42.5 ? 0 : l < 127.5 ? 1 : l < 212.5 ? 2 : 3);

/**
 * Floyd–Steinberg dither RGBA pixels (width x height) in place to the four
 * levels, on their luminance. Every pixel comes out an opaque gray level.
 */
export function ditherGray4(rgba: Uint8ClampedArray, width: number, height: number): void {
  // Error carried to this row and the next, offset by one so x - 1 needs no check.
  let row = new Float32Array(width + 2);
  let next = new Float32Array(width + 2);
  for (let y = 0; y < height; y++) {
    next.fill(0);
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const wanted = luminance(rgba[p], rgba[p + 1], rgba[p + 2]) + row[x + 1];
      const value = GRAY4_LEVELS[nearestLevel(wanted)];
      const error = wanted - value;
      row[x + 2] += (error * 7) / 16;
      next[x] += (error * 3) / 16;
      next[x + 1] += (error * 5) / 16;
      next[x + 2] += error / 16;
      rgba[p] = rgba[p + 1] = rgba[p + 2] = value;
      rgba[p + 3] = 255;
    }
    [row, next] = [next, row];
  }
}

/** Every pixel of RGBA to its nearest level, as the panel shows a `gray4` frame. */
export function quantizeGray4(rgba: Uint8Array | Uint8ClampedArray): void {
  for (let p = 0; p < rgba.length; p += 4) {
    const value = GRAY4_LEVELS[nearestLevel(luminance(rgba[p], rgba[p + 1], rgba[p + 2]))];
    rgba[p] = rgba[p + 1] = rgba[p + 2] = value;
    rgba[p + 3] = 255;
  }
}
