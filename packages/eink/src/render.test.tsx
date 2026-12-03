import { test, expect, beforeAll, vi } from "vitest";
import { Canvas, render, registerFont, registerIconFont, fontPath, Icon } from "./mod.ts";
import type { JSXElement } from "./runtime/types.ts";

beforeAll(() => {
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");
  registerIconFont();
});

/** Columns (x) in row y that are darker than mid-grey. */
function darkColumns(canvas: Canvas, y: number): number[] {
  const { data, width } = canvas.getImageData();
  const columns: number[] = [];
  for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4] < 128) columns.push(x);
  }
  return columns;
}

/** Whether any pixel in the box is darker than mid-grey. */
function hasInk(canvas: Canvas, x0: number, y0: number, x1: number, y1: number): boolean {
  const { data, width } = canvas.getImageData();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (data[(y * width + x) * 4] < 128) return true;
    }
  }
  return false;
}

/** The canvas's pixels from column x0 to the right edge, row by row. */
function pixelsFrom(canvas: Canvas, x0: number): Buffer {
  const { data, width, height } = canvas.getImageData();
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    rows.push(Buffer.from(data.subarray((y * width + x0) * 4, (y + 1) * width * 4)));
  }
  return Buffer.concat(rows);
}

test("a text that is not the last child in a row gets the width of its text", async () => {
  const canvas = new Canvas(400, 40, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <text size={20} background="black">
        Hello
      </text>
      <text size={20}>world</text>
    </view>,
    canvas,
  );

  // "Hello" at 20px Noto Sans is roughly 50 px wide; its black background shows that width.
  const black = darkColumns(canvas, 2);
  expect(black[0]).toBe(0);
  expect(black.length).toBeGreaterThan(40);
  expect(black.length).toBeLessThan(60);
});

test("text wider than its box is cut with an ellipsis instead of overflowing", async () => {
  const long = "Wednesday Wednesday Wednesday";
  const cut = new Canvas(400, 40, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <text size={20} width={100}>
        {long}
      </text>
    </view>,
    cut,
  );

  // Nothing is drawn outside the 100 px box.
  expect(hasInk(cut, 100, 0, 400, 40)).toBe(false);
  // The text still fills most of the box, so it was shortened, not dropped.
  expect(hasInk(cut, 70, 0, 100, 40)).toBe(true);
  // It ends with "…": the last glyph only has ink low down at the baseline,
  // unlike the letters, which reach up to the x-height.
  const right = Math.max(...Array.from({ length: 24 }, (_, y) => darkColumns(cut, y)).flat());
  expect(hasInk(cut, right - 3, 15, right + 1, 24)).toBe(true);
  expect(hasInk(cut, right - 3, 0, right + 1, 14)).toBe(false);
});

test("an explicit width wins over the text's own width", async () => {
  const canvas = new Canvas(400, 40, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <text size={20} width={200} background="black">
        Hi
      </text>
      <text size={20}>there</text>
    </view>,
    canvas,
  );

  expect(darkColumns(canvas, 2)).toHaveLength(200);
});

test("an unknown font family is warned about once", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const canvas = new Canvas(400, 40, { mode: "mono" });
  const app = (
    <view direction="row">
      <text size={20} font="No Such Font">
        a
      </text>
      <text size={20} font="No Such Font">
        b
      </text>
    </view>
  );
  await render(app, canvas);
  await render(app, canvas);

  const fontWarnings = warn.mock.calls.filter((args) => String(args[0]).includes("No Such Font"));
  expect(fontWarnings).toHaveLength(1);
  warn.mockRestore();
});

test("text exactly as wide as its box is drawn whole, not cut over a sub-pixel", async () => {
  // Material Icons glyphs measure a hair wider than the 24 px box the Icon gets.
  const canvas = new Canvas(40, 40, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <Icon name="home" />
    </view>,
    canvas,
  );

  // The house's roof has ink in the top part of the box; an ellipsis would not.
  expect(hasInk(canvas, 0, 0, 24, 10)).toBe(true);
});

function Nothing() {
  return null;
}

async function NothingLater() {
  await Promise.resolve();
  return null;
}

/** A component that returns a component that renders nothing. */
function Wrapper() {
  return <NothingLater />;
}

function bar(label: string) {
  return (
    <text size={20} background="black" color="white">
      {label}
    </text>
  );
}

/** Pixels of `tree` rendered on a white mono canvas. */
async function pixels(tree: JSXElement, width: number, height: number): Promise<Buffer> {
  const canvas = new Canvas(width, height, { mode: "mono" });
  await render(tree, canvas);
  return Buffer.from(canvas.getImageData().data);
}

/** A component that renders nothing renders exactly like a tree without it. */
test.each([
  {
    name: "sync and async nulls in a column take no space and no gap",
    size: [300, 200],
    without: (
      <view direction="column" gap={12} padding={8} background="white">
        {bar("A")}
        {bar("B")}
        {bar("C")}
      </view>
    ),
    withNull: (
      <view direction="column" gap={12} padding={8} background="white">
        <Nothing />
        {bar("A")}
        <NothingLater />
        <Nothing />
        {bar("B")}
        {bar("C")}
        <NothingLater />
      </view>
    ),
  },
  {
    name: "a component returning a component that returns null",
    size: [200, 100],
    without: (
      <view direction="row" gap={20} background="white">
        <text size={20}>A</text>
        <text size={20}>B</text>
      </view>
    ),
    withNull: (
      <view direction="row" gap={20} background="white">
        <text size={20}>A</text>
        <Wrapper />
        <text size={20}>B</text>
      </view>
    ),
  },
  {
    name: "a null inside a text does not change its width",
    size: [200, 40],
    without: (
      <view direction="row" align="start" background="white">
        <text size={20} background="black" color="white">
          Hello
        </text>
      </view>
    ),
    withNull: (
      <view direction="row" align="start" background="white">
        <text size={20} background="black" color="white">
          Hello
          <NothingLater />
        </text>
      </view>
    ),
  },
])("null component: $name", async ({ size: [width, height], without, withNull }) => {
  expect(await pixels(withNull, width, height)).toEqual(await pixels(without, width, height));
});

test("each component is called once per render", async () => {
  const Counted = vi.fn(() => <text size={20}>Hi</text>);
  await render(
    <view>
      <Counted />
    </view>,
    new Canvas(100, 40, { mode: "mono" }),
  );
  expect(Counted).toHaveBeenCalledTimes(1);
});

test("a root component returning null is an error naming the component", async () => {
  await expect(render(<Nothing />, new Canvas(100, 40, { mode: "mono" }))).rejects.toThrow(
    "the root component <Nothing> returned null",
  );
  await expect(render(<NothingLater />, new Canvas(100, 40, { mode: "mono" }))).rejects.toThrow(
    "the root component <NothingLater> returned null",
  );
});

test("a text without size is as tall as the theme's default font, so the next text starts below it", async () => {
  const canvas = new Canvas(200, 60, { mode: "mono" });
  await render(
    <view direction="column" align="start">
      <text background="black">First</text>
      <text>Second</text>
    </view>,
    canvas,
  );

  // Default font size 16 → a 20 px line (16 × 1.2, rounded up): the first
  // text's black box fills rows 0–19, and the second text is drawn below it.
  expect(hasInk(canvas, 0, 0, 1, 20)).toBe(true);
  expect(darkColumns(canvas, 19)[0]).toBe(0);
  expect(darkColumns(canvas, 20)).toEqual([]);
  expect(hasInk(canvas, 0, 21, 200, 40)).toBe(true);
});

test("a line chart looks the same whether or not a text was drawn before it", async () => {
  const chart = (
    <linechart data={[3, 1, 4, 1, 5]} width={200} height={100} yLabelCount={3} xLabelCount={3} />
  );

  const alone = new Canvas(300, 100, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <view width={100} />
      {chart}
    </view>,
    alone,
  );

  const afterText = new Canvas(300, 100, { mode: "mono" });
  await render(
    <view direction="row" align="start">
      <text width={100} textAlign="center">
        Hi
      </text>
      {chart}
    </view>,
    afterText,
  );

  // Compare only the chart (x ≥ 100): the text's baseline and alignment must
  // not move the chart's labels.
  expect(pixelsFrom(afterText, 100).equals(pixelsFrom(alone, 100))).toBe(true);
});

/** Render a line chart alone on a mono canvas 20 px taller than the chart. */
async function renderChart(chart: JSXElement): Promise<Canvas> {
  const canvas = new Canvas(200, 120, { mode: "mono" });
  await render(<view>{chart}</view>, canvas);
  return canvas;
}

test("a line chart with one data point draws it at the left", async () => {
  const canvas = await renderChart(
    <linechart data={[5]} width={200} height={100} markedIndex={0} showAxisLines={false} />,
  );
  // The marked point sits at the bottom left; nothing else is drawn.
  expect(hasInk(canvas, 0, 90, 10, 110)).toBe(true);
  expect(hasInk(canvas, 10, 0, 200, 120)).toBe(false);
});

test("a line chart with one y label draws it at the bottom", async () => {
  const canvas = await renderChart(
    <linechart data={[3, 1, 4]} width={200} height={100} yLabelCount={1} showAxisLines={false} />,
  );
  expect(hasInk(canvas, 0, 90, 40, 120)).toBe(true);
});

test("a line chart with one x label draws it at the left", async () => {
  const canvas = await renderChart(
    <linechart data={[1, 1]} width={200} height={100} xLabelCount={1} showAxisLines={false} />,
  );
  // The line runs along y = 80; the label "0" sits below it in the label row.
  expect(hasInk(canvas, 0, 84, 20, 100)).toBe(true);
});

test("a line chart with no x labels uses its full height", async () => {
  const canvas = await renderChart(
    <linechart data={[0, 1]} width={200} height={100} xLabels={[]} showAxisLines={false} />,
  );
  // The line starts at the bottom left (y = 100), not 20 px higher.
  expect(hasInk(canvas, 0, 90, 20, 100)).toBe(true);
});
