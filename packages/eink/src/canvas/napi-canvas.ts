/**
 * A simple wrapper around '@napi-rs/canvas'
 */
import {
  createCanvas,
  loadImage,
  type Canvas as NapiRsCanvas,
  type ImageData,
  type SKRSContext2D,
} from "@napi-rs/canvas";
import * as fs from "node:fs";
import * as path from "node:path";
import { ditherGray4 } from "../gray4.ts";

/**
 * How a canvas's image reaches the panel: `mono` (black and white; the whole
 * frame is dithered when sent) or `gray4` (four gray levels; images are
 * dithered as they are drawn, everything else goes to the nearest level).
 */
export type RenderMode = "mono" | "gray4";

export interface CanvasOptions {
  /** Required: every app chooses its render mode. */
  mode: RenderMode;
}

/**
 * What `render()` draws a JSX tree on. Draw on it directly with `ctx`, the
 * standard Canvas 2D context.
 *
 * @example
 * ```typescript
 * const canvas = new Canvas(800, 480, { mode: "mono" });
 * canvas.ctx.font = "bold 24px sans-serif";
 * canvas.ctx.fillText("Hello World", 100, 100);
 *
 * // Save as PNG for preview
 * fs.writeFileSync("output.png", canvas.toPng());
 * ```
 */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly mode: RenderMode;

  /**
   * The Canvas 2D context, for drawing directly. On a `gray4` canvas, draw
   * images with `canvas.drawImage()`: it dithers them to the four levels,
   * `ctx.drawImage()` does not.
   */
  readonly ctx: SKRSContext2D;

  private canvas: NapiRsCanvas;

  constructor(width: number, height: number, options: CanvasOptions) {
    if (options?.mode !== "mono" && options?.mode !== "gray4") {
      throw new Error(`Canvas: mode must be "mono" or "gray4", got ${options?.mode}`);
    }
    this.width = width;
    this.height = height;
    this.mode = options.mode;
    this.canvas = createCanvas(width, height);
    this.ctx = this.canvas.getContext("2d");

    // White, with black for drawing
    this.ctx.fillStyle = "white";
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.ctx.fillStyle = "black";
    this.ctx.strokeStyle = "black";
    this.ctx.lineWidth = 1;
    this.ctx.font = "16px sans-serif";
  }

  /**
   * Draw an image from a file path. On a `gray4` canvas the image's box is
   * then dithered to the four levels (with whatever shows through it). A
   * missing or unreadable file is logged and skipped.
   */
  async drawImage(
    imagePath: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<void> {
    const resolvedPath = path.resolve(imagePath);
    if (!fs.existsSync(resolvedPath)) {
      console.warn(`[Canvas] Image not found: ${resolvedPath}`);
      return;
    }

    let image: Awaited<ReturnType<typeof loadImage>>;
    try {
      image = await loadImage(resolvedPath);
    } catch (error) {
      console.warn(`[Canvas] Failed to load image: ${resolvedPath}`, error);
      return;
    }

    this.ctx.drawImage(image, x, y, width, height);
    if (this.mode === "gray4") this.#ditherBox(x, y, width, height);
  }

  /** Dither the pixels an image box covers (clipped to the canvas). */
  #ditherBox(x: number, y: number, width: number, height: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + width));
    const y1 = Math.min(this.height, Math.ceil(y + height));
    if (x1 <= x0 || y1 <= y0) return;
    const box = this.ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
    ditherGray4(box.data, box.width, box.height);
    this.ctx.putImageData(box, x0, y0);
  }

  /** The canvas's pixels: RGBA, 4 bytes per pixel. */
  getImageData(): ImageData {
    return this.ctx.getImageData(0, 0, this.width, this.height);
  }

  /**
   * Export canvas to PNG buffer.
   * Useful for development preview.
   */
  toPng(): Buffer {
    return this.canvas.toBuffer("image/png");
  }
}
