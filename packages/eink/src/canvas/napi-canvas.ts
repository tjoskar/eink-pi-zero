/**
 * A simple wrapper around '@napi-rs/canvas'
 */
import {
  createCanvas,
  loadImage,
  type Canvas as NapiRsCanvas,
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
 *
 * @example
 * ```typescript
 * const canvas = new Canvas(800, 480, { mode: "mono" });
 * canvas.setFont("bold 24px sans-serif");
 * canvas.fillText("Hello World", 100, 100);
 *
 * // Save as PNG for preview
 * fs.writeFileSync("output.png", canvas.toPng());
 * ```
 */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly mode: RenderMode;

  private canvas: NapiRsCanvas;
  private ctx: SKRSContext2D;

  /** Cache for loaded images to avoid reloading */
  private imageCache: Map<string, Awaited<ReturnType<typeof loadImage>>> = new Map();

  constructor(width: number, height: number, options: CanvasOptions) {
    if (options?.mode !== "mono" && options?.mode !== "gray4") {
      throw new Error(`Canvas: mode must be "mono" or "gray4", got ${options?.mode}`);
    }
    this.width = width;
    this.height = height;
    this.mode = options.mode;
    this.canvas = createCanvas(width, height);
    this.ctx = this.canvas.getContext("2d");

    // Initialize with white background and black text
    this.clear();
  }

  static create(width: number, height: number, options: CanvasOptions): Canvas {
    return new Canvas(width, height, options);
  }

  /**
   * Draw filled text at the specified position.
   * Text is drawn with the current font and fill color.
   *
   * @param text - The text string to draw
   * @param x - X coordinate (left edge of text)
   * @param y - Y coordinate (baseline of text)
   */
  fillText(text: string, x: number, y: number): void {
    this.ctx.fillText(text, x, y);
  }

  /**
   * Set the font for subsequent text drawing.
   * Uses CSS font syntax.
   *
   * @param font - Font string, e.g., "bold 24px Arial" or "16px sans-serif"
   */
  setFont(font: string): void {
    this.ctx.font = font;
  }

  /**
   * Set the fill color for subsequent drawing operations.
   *
   * @param color - Color string, e.g., "black", "#333", "rgb(100,100,100)"
   */
  setFillColor(color: string): void {
    this.ctx.fillStyle = color;
  }

  /**
   * Draw a filled rectangle.
   *
   * @param x - X coordinate of top-left corner
   * @param y - Y coordinate of top-left corner
   * @param width - Rectangle width
   * @param height - Rectangle height
   */
  fillRect(x: number, y: number, width: number, height: number): void {
    this.ctx.fillRect(x, y, width, height);
  }

  /**
   * Draw a rectangle outline (stroke only, not filled).
   *
   * @param x - X coordinate of top-left corner
   * @param y - Y coordinate of top-left corner
   * @param width - Rectangle width
   * @param height - Rectangle height
   */
  strokeRect(x: number, y: number, width: number, height: number): void {
    this.ctx.strokeRect(x, y, width, height);
  }

  /**
   * Draw an image from a file path. On a `gray4` canvas the image's box is
   * then dithered to the four levels (with whatever shows through it).
   * Images are cached after first load for performance.
   * @throws Error if the image file cannot be loaded
   */
  async drawImage(
    imagePath: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<void> {
    const resolvedPath = path.resolve(imagePath);

    // Check cache first
    let image = this.imageCache.get(resolvedPath);

    if (!image) {
      if (!fs.existsSync(resolvedPath)) {
        console.warn(`[Canvas] Image not found: ${resolvedPath}`);
        return;
      }

      try {
        image = await loadImage(resolvedPath);
        this.imageCache.set(resolvedPath, image);
      } catch (error) {
        console.warn(`[Canvas] Failed to load image: ${resolvedPath}`, error);
        return;
      }
    }

    if (image) {
      this.ctx.drawImage(image, x, y, width, height);
      if (this.mode === "gray4") this.#ditherBox(x, y, width, height);
    }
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
   * Clear the canvas to white.
   */
  clear(): void {
    // Fill with white
    this.ctx.fillStyle = "white";
    this.ctx.fillRect(0, 0, this.width, this.height);

    // Reset to black for drawing
    this.ctx.fillStyle = "black";
    this.ctx.strokeStyle = "black";
    this.ctx.lineWidth = 1;
    this.ctx.font = "16px sans-serif";
  }

  /**
   * Get raw image data for screen driver processing.
   * Returns RGBA pixel data.
   */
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

  // ===========================================================================
  // Path/Line Drawing Methods
  // ===========================================================================

  /**
   * Begin a new path. Call before drawing lines.
   */
  beginPath(): void {
    this.ctx.beginPath();
  }

  /**
   * Move the pen to a position without drawing.
   *
   * @param x - X coordinate
   * @param y - Y coordinate
   */
  moveTo(x: number, y: number): void {
    this.ctx.moveTo(x, y);
  }

  /**
   * Draw a line from current position to the specified position.
   *
   * @param x - X coordinate to draw to
   * @param y - Y coordinate to draw to
   */
  lineTo(x: number, y: number): void {
    this.ctx.lineTo(x, y);
  }

  /**
   * Stroke the current path.
   */
  stroke(): void {
    this.ctx.stroke();
  }

  /**
   * Set the text baseline alignment.
   *
   * @param baseline - Baseline value, e.g., "top", "middle", "alphabetic"
   */
  setTextBaseline(baseline: CanvasTextBaseline): void {
    this.ctx.textBaseline = baseline;
  }

  /**
   * Set the horizontal text alignment.
   *
   * @param align - Alignment value, e.g., "left", "center", "right"
   */
  setTextAlign(align: CanvasTextAlign): void {
    this.ctx.textAlign = align;
  }

  /**
   * Save the drawing state (font, colors, line width, text alignment and
   * baseline) on a stack. `restore()` brings it back.
   */
  save(): void {
    this.ctx.save();
  }

  /**
   * Restore the drawing state saved by the matching `save()`.
   */
  restore(): void {
    this.ctx.restore();
  }

  /**
   * Fill the current path.
   */
  fill(): void {
    this.ctx.fill();
  }

  /**
   * Set the stroke color for lines.
   *
   * @param color - Color string, e.g., "black", "#333"
   */
  setStrokeColor(color: string): void {
    this.ctx.strokeStyle = color;
  }

  /**
   * Set the line width for strokes.
   *
   * @param width - Line width in pixels
   */
  setLineWidth(width: number): void {
    this.ctx.lineWidth = width;
  }

  /**
   * Draw an arc/curve.
   *
   * @param x - X coordinate of the arc's center
   * @param y - Y coordinate of the arc's center
   * @param radius - Radius of the arc
   * @param startAngle - Starting angle in radians
   * @param endAngle - Ending angle in radians
   */
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void {
    this.ctx.arc(x, y, radius, startAngle, endAngle);
  }
}

interface ImageData {
  /** RGBA pixel data, 4 bytes per pixel */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
