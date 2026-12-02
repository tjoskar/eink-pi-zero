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

    this.#reset();
  }

  /** @deprecated Use `new Canvas(width, height, options)`. */
  static create(width: number, height: number, options: CanvasOptions): Canvas {
    return new Canvas(width, height, options);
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

  /**
   * Clear the canvas to white, and reset the fill and stroke color to black,
   * the line width to 1 and the font.
   *
   * @deprecated A new canvas is already white: create one per frame.
   */
  clear(): void {
    this.#reset();
  }

  #reset(): void {
    // Fill with white
    this.ctx.fillStyle = "white";
    this.ctx.fillRect(0, 0, this.width, this.height);

    // Reset to black for drawing
    this.ctx.fillStyle = "black";
    this.ctx.strokeStyle = "black";
    this.ctx.lineWidth = 1;
    this.ctx.font = "16px sans-serif";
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

  // Forwarders to `ctx`, kept for 1.0 callers.

  /** @deprecated Use `ctx.fillText()`. */
  fillText(text: string, x: number, y: number): void {
    this.ctx.fillText(text, x, y);
  }
  /** @deprecated Set `ctx.font`. */
  setFont(font: string): void {
    this.ctx.font = font;
  }
  /** @deprecated Set `ctx.fillStyle`. */
  setFillColor(color: string): void {
    this.ctx.fillStyle = color;
  }
  /** @deprecated Use `ctx.fillRect()`. */
  fillRect(x: number, y: number, width: number, height: number): void {
    this.ctx.fillRect(x, y, width, height);
  }
  /** @deprecated Use `ctx.strokeRect()`. */
  strokeRect(x: number, y: number, width: number, height: number): void {
    this.ctx.strokeRect(x, y, width, height);
  }
  /** @deprecated Use `ctx.beginPath()`. */
  beginPath(): void {
    this.ctx.beginPath();
  }
  /** @deprecated Use `ctx.moveTo()`. */
  moveTo(x: number, y: number): void {
    this.ctx.moveTo(x, y);
  }
  /** @deprecated Use `ctx.lineTo()`. */
  lineTo(x: number, y: number): void {
    this.ctx.lineTo(x, y);
  }
  /** @deprecated Use `ctx.stroke()`. */
  stroke(): void {
    this.ctx.stroke();
  }
  /** @deprecated Set `ctx.textBaseline`. */
  setTextBaseline(baseline: CanvasTextBaseline): void {
    this.ctx.textBaseline = baseline;
  }
  /** @deprecated Set `ctx.textAlign`. */
  setTextAlign(align: CanvasTextAlign): void {
    this.ctx.textAlign = align;
  }
  /** @deprecated Use `ctx.fill()`. */
  fill(): void {
    this.ctx.fill();
  }
  /** @deprecated Set `ctx.strokeStyle`. */
  setStrokeColor(color: string): void {
    this.ctx.strokeStyle = color;
  }
  /** @deprecated Set `ctx.lineWidth`. */
  setLineWidth(width: number): void {
    this.ctx.lineWidth = width;
  }
  /** @deprecated Use `ctx.arc()`. */
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void {
    this.ctx.arc(x, y, radius, startAngle, endAngle);
  }
}
