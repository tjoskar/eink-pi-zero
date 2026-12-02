import { test, expect } from "vitest";
import { calculateLayout } from "./yoga-engine.ts";
import type { LayoutStyle } from "./types.ts";

/** Lay out a 100×100 parent and return its children's boxes as [x, y, width, height]. */
function layout(style: LayoutStyle, children: LayoutStyle[]) {
  const node = { style, children: children.map((s) => ({ style: s, children: [] })) };
  const result = calculateLayout(node, { x: 0, y: 0, width: 100, height: 100 });
  return result.children.map(({ box }) => [box.x, box.y, box.width, box.height]);
}

test("unset style keys keep Yoga's defaults: no shrink, no wrap, stretch", () => {
  expect(layout({ direction: "row" }, [{ width: 80 }, { width: 80 }])).toEqual([
    [0, 0, 80, 100],
    [80, 0, 80, 100],
  ]);
});

test("every layout style key reaches Yoga", () => {
  const row: LayoutStyle = { direction: "row", align: "start" };
  expect(
    layout({ ...row, flexWrap: "wrap" }, [
      { width: 80, height: 10 },
      { width: 80, height: 10 },
    ]),
  ).toEqual([
    [0, 0, 80, 10],
    [0, 10, 80, 10],
  ]);
  expect(
    layout(row, [
      { width: 80, flexShrink: 1 },
      { width: 80, flexShrink: 1 },
    ]),
  ).toEqual([
    [0, 0, 50, 0],
    [50, 0, 50, 0],
  ]);
  expect(layout(row, [{ flex: 1 }, { flexGrow: 3 }])).toEqual([
    [0, 0, 25, 0],
    [25, 0, 75, 0],
  ]);
  expect(layout(row, [{ height: 10 }, { height: 10, alignSelf: "end" }])).toEqual([
    [0, 0, 0, 10],
    [0, 90, 0, 10],
  ]);
  expect(
    layout({}, [
      { minHeight: 30 },
      { maxWidth: 40 },
      { height: 200, maxHeight: 20 },
      { width: 10, minWidth: 20 },
    ]),
  ).toEqual([
    [0, 0, 100, 30],
    [0, 30, 40, 0],
    [0, 30, 100, 20],
    [0, 50, 20, 0],
  ]);
});
