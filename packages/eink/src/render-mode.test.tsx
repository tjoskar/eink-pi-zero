/**
 * Render modes on the canvas, black box: `render()` and `Canvas` only.
 * What reaches the panel in each mode is tested in `hardware.test.ts`.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterAll, expect, test } from "vitest";
import { Canvas, render, type RenderMode } from "./mod.ts";

const LEVELS = [0, 85, 170, 255];
const dir = mkdtempSync(join(tmpdir(), "eink-"));
afterAll(() => rmSync(dir, { recursive: true }));
let files = 0;

/** A PNG file of one gray, or of a left-to-right black-to-white gradient. */
function pngFile(width: number, height: number, gray: number | "gradient"): string {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const value = gray === "gradient" ? Math.round((x / (width - 1)) * 255) : gray;
      png.data.set([value, value, value, 255], p);
    }
  }
  const path = join(dir, `image-${files++}.png`);
  writeFileSync(path, PNG.sync.write(png));
  return path;
}

/** The red channel (all pixels are gray) of a box on the canvas. */
function grays(canvas: Canvas, x0: number, y0: number, x1: number, y1: number): number[] {
  const { data, width } = canvas.getImageData();
  const out: number[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) out.push(data[(y * width + x) * 4]);
  }
  return out;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

async function drawImage(mode: RenderMode, src: string): Promise<Canvas> {
  const canvas = new Canvas(100, 60, { mode });
  await render(
    <view background="#646464" padding={20}>
      <image src={src} width={60} height={20} />
    </view>,
    canvas,
  );
  return canvas;
}

test("a canvas has no default render mode", () => {
  // @ts-expect-error: the mode is required
  expect(() => new Canvas(10, 10)).toThrow(/mode must be "mono" or "gray4"/);
  // @ts-expect-error: only mono and gray4 exist
  expect(() => Canvas.create(10, 10, { mode: "color" })).toThrow(/mode must be/);
  expect(Canvas.create(10, 10, { mode: "gray4" }).mode).toBe("gray4");
});

test("on a gray4 canvas an image is dithered to the four levels, keeping its tone", async () => {
  const canvas = await drawImage("gray4", pngFile(60, 20, 128));
  const image = grays(canvas, 20, 20, 80, 40);
  expect(new Set(image)).toEqual(new Set([85, 170])); // a mix, not one flat level
  expect(mean(image)).toBeCloseTo(128, -1);

  const gradient = grays(await drawImage("gray4", pngFile(60, 20, "gradient")), 20, 20, 80, 40);
  expect(gradient.every((v) => LEVELS.includes(v))).toBe(true);
  expect(new Set(gradient)).toEqual(new Set(LEVELS));
});

test("on a gray4 canvas everything outside images is left for the panel to quantize", async () => {
  const canvas = await drawImage("gray4", pngFile(60, 20, 128));
  // The background around the image keeps its exact gray (100).
  expect(new Set(grays(canvas, 0, 0, 100, 20))).toEqual(new Set([100]));
  expect(new Set(grays(canvas, 0, 40, 100, 60))).toEqual(new Set([100]));
});

test("on a mono canvas an image is drawn as it is", async () => {
  const canvas = await drawImage("mono", pngFile(60, 20, 128));
  expect(new Set(grays(canvas, 20, 20, 80, 40))).toEqual(new Set([128]));
});
