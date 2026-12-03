/**
 * Yoga Layout Engine
 *
 * A flexbox layout engine powered by yoga-layout (WebAssembly).
 * Provides full flexbox support including:
 * - Row and column direction
 * - Flex grow/shrink
 * - Flex wrap
 * - Gap between children
 * - Padding
 * - Min/max dimensions
 * - Cross-axis alignment (align)
 * - Main-axis distribution (justify)
 *
 * @see https://yogalayout.dev/
 */

import Yoga, {
  Align,
  FlexDirection,
  Wrap,
  Justify,
  Edge,
  Gutter,
  MeasureMode,
  type Node as YogaNode,
} from "yoga-layout";

import type { LayoutNode, LayoutBox, LayoutResult, LayoutStyle } from "./types.ts";

type Value<K extends keyof LayoutStyle> = NonNullable<LayoutStyle[K]>;

const ALIGN = {
  start: Align.FlexStart,
  center: Align.Center,
  end: Align.FlexEnd,
  stretch: Align.Stretch,
} satisfies Record<Value<"align">, Align>;

const ALIGN_SELF = { auto: Align.Auto, ...ALIGN } satisfies Record<Value<"alignSelf">, Align>;

const JUSTIFY = {
  start: Justify.FlexStart,
  center: Justify.Center,
  end: Justify.FlexEnd,
  between: Justify.SpaceBetween,
} satisfies Record<Value<"justify">, Justify>;

const DIRECTION = {
  row: FlexDirection.Row,
  column: FlexDirection.Column,
} satisfies Record<Value<"direction">, FlexDirection>;

const WRAP = { nowrap: Wrap.NoWrap, wrap: Wrap.Wrap } satisfies Record<Value<"flexWrap">, Wrap>;

/**
 * Calculate layout for a node tree within a container.
 * Frees the yoga nodes afterwards, so nothing leaks between renders.
 *
 * @example
 * ```typescript
 * const node: LayoutNode = {
 *   style: { direction: "row", gap: 10, padding: 20 },
 *   children: [
 *     { style: { width: 100 }, children: [] },
 *     { style: { flex: 1 }, children: [] },
 *     { style: { flex: 2 }, children: [] },
 *   ],
 * };
 * const result = calculateLayout(node, { x: 0, y: 0, width: 800, height: 480 });
 * ```
 */
export function calculateLayout(node: LayoutNode, container: LayoutBox): LayoutResult {
  const yogaRoot = buildYogaTree(node);
  yogaRoot.setWidth(container.width);
  yogaRoot.setHeight(container.height);
  yogaRoot.calculateLayout(container.width, container.height);
  const result = extractResults(yogaRoot, container.x, container.y);
  yogaRoot.freeRecursive();
  return result;
}

/**
 * Build a yoga node tree from our layout node tree.
 */
function buildYogaTree(node: LayoutNode): YogaNode {
  const yogaNode = Yoga.Node.create();
  const { style } = node;

  // Direction
  yogaNode.setFlexDirection(DIRECTION[style.direction ?? "column"]);

  // Alignment
  yogaNode.setAlignItems(ALIGN[style.align ?? "stretch"]);
  yogaNode.setJustifyContent(JUSTIFY[style.justify ?? "start"]);

  // Align self (override parent's alignItems for this node)
  if (style.alignSelf) {
    yogaNode.setAlignSelf(ALIGN_SELF[style.alignSelf]);
  }

  // Flex wrap
  if (style.flexWrap) {
    yogaNode.setFlexWrap(WRAP[style.flexWrap]);
  }

  // Dimensions
  if (style.width !== undefined) {
    yogaNode.setWidth(style.width);
  }
  if (style.height !== undefined) {
    yogaNode.setHeight(style.height);
  }

  // Min/max dimensions
  if (style.minWidth !== undefined) {
    yogaNode.setMinWidth(style.minWidth);
  }
  if (style.maxWidth !== undefined) {
    yogaNode.setMaxWidth(style.maxWidth);
  }
  if (style.minHeight !== undefined) {
    yogaNode.setMinHeight(style.minHeight);
  }
  if (style.maxHeight !== undefined) {
    yogaNode.setMaxHeight(style.maxHeight);
  }

  // Padding
  if (style.padding !== undefined) {
    yogaNode.setPadding(Edge.All, style.padding);
  }

  // Gap
  if (style.gap !== undefined) {
    yogaNode.setGap(Gutter.All, style.gap);
  }

  // Flex grow (support both flex and flexGrow)
  const flexGrow = style.flexGrow ?? style.flex;
  if (flexGrow !== undefined) {
    yogaNode.setFlexGrow(flexGrow);
  }

  // Flex shrink
  if (style.flexShrink !== undefined) {
    yogaNode.setFlexShrink(style.flexShrink);
  }

  // Content width of leaves such as text. A box narrower than the content
  // gets the box width; drawing then shortens the content to fit.
  const { measureWidth } = node;
  if (measureWidth) {
    yogaNode.setMeasureFunc((width, widthMode) => {
      const natural = measureWidth();
      if (widthMode === MeasureMode.Exactly) return { width, height: 0 };
      if (widthMode === MeasureMode.AtMost) return { width: Math.min(natural, width), height: 0 };
      return { width: natural, height: 0 };
    });
  }

  // Recursively add children
  for (let i = 0; i < node.children.length; i++) {
    const childYogaNode = buildYogaTree(node.children[i]);
    yogaNode.insertChild(childYogaNode, i);
  }

  return yogaNode;
}

/**
 * Extract layout results from yoga nodes into our format.
 */
function extractResults(yogaNode: YogaNode, offsetX: number, offsetY: number): LayoutResult {
  const box: LayoutBox = {
    x: offsetX + yogaNode.getComputedLeft(),
    y: offsetY + yogaNode.getComputedTop(),
    width: yogaNode.getComputedWidth(),
    height: yogaNode.getComputedHeight(),
  };

  const children: LayoutResult[] = [];
  for (let i = 0; i < yogaNode.getChildCount(); i++) {
    const childYogaNode = yogaNode.getChild(i);
    children.push(extractResults(childYogaNode, box.x, box.y));
  }

  return { box, children };
}
