import type { Canvas } from "./canvas/napi-canvas.ts";
import {
  calculateLayout,
  type LayoutBox,
  type LayoutNode,
  type LayoutResult,
} from "./layout/mod.ts";
import type {
  ImageProps,
  JSXElement,
  JSXChildren,
  LineChartProps,
  TextProps,
  ViewProps,
} from "./runtime/types.ts";
import { resolveColor, buildFontString, DEFAULT_FONT, DEFAULT_FONT_SIZE } from "./theme.ts";
import { measureTextWidth, fitText } from "./canvas/measure-text.ts";
import { drawLineChart } from "./components/line-chart.tsx";
import { registerBuiltInFont } from "./canvas/register-font.ts";

/**
 * An element with every function component called: only intrinsic elements
 * remain, and `children` holds the resolved child elements.
 * Strings and numbers stay in `props.children`, where <text> reads them.
 */
type ResolvedElement = (
  | { type: "view"; props: ViewProps }
  | { type: "text"; props: TextProps }
  | { type: "image"; props: ImageProps }
  | { type: "linechart"; props: LineChartProps }
) & { children: ResolvedElement[] };

/**
 * Call function components until an intrinsic element remains, or `null`
 * when a component renders nothing.
 */
async function resolveComponent(element: JSXElement): Promise<JSXElement | null> {
  let current: JSXElement | null = element;
  while (current !== null && typeof current.type === "function") {
    current = await current.type(current.props as Record<string, unknown>);
  }
  return current;
}

/**
 * Resolve an element and its children once, before layout and drawing, so
 * both see the same tree and each component is called once per render.
 * A component that returns `null` is dropped, exactly like a `null` child.
 */
async function resolveTree(element: JSXElement): Promise<ResolvedElement | null> {
  const resolved = await resolveComponent(element);
  if (resolved === null) return null;

  const children = await Promise.all(childElements(resolved.props.children).map(resolveTree));
  // The props were type-checked against JSX.IntrinsicElements for this type.
  return {
    type: resolved.type,
    props: resolved.props,
    children: children.filter((child): child is ResolvedElement => child !== null),
  } as ResolvedElement;
}

/** The children of an element, nested arrays flattened. */
function flatChildren(children: JSXChildren | undefined): unknown[] {
  return ([children] as unknown[]).flat(Infinity);
}

/** The element children, without null/undefined, strings and numbers. */
function childElements(children: JSXChildren | undefined): JSXElement[] {
  return flatChildren(children).filter(
    (child): child is JSXElement => child != null && typeof child === "object",
  );
}

/** The strings and numbers among a <text>'s children, joined. */
function getTextContent(children: JSXChildren | undefined): string {
  return flatChildren(children)
    .filter((child) => typeof child === "string" || typeof child === "number")
    .join("");
}

/**
 * The font, family and content of a <text>, with the defaults filled in.
 * Layout and drawing both use it, so a text is measured with the same font
 * it is drawn with.
 */
function textStyle(props: TextProps) {
  const size = props.size ?? DEFAULT_FONT_SIZE;
  return {
    size,
    font: buildFontString(size, props.font, props.weight),
    family: props.font ?? DEFAULT_FONT,
    text: getTextContent(props.children),
  };
}

/**
 * Convert a JSX element tree to a layout node tree.
 *
 * A node's style is the element's props: they extend LayoutStyle, and layout
 * ignores the rest (font, color, src).
 *
 * For text elements, height is automatically calculated from font size if not specified.
 */
function buildLayoutTree(element: ResolvedElement): LayoutNode {
  const { type, props } = element;
  const childNodes = element.children.map(buildLayoutTree);

  let height = props.height;
  let measureWidth: (() => number) | undefined;
  if (type === "text") {
    const { size, font, family, text } = textStyle(props);
    // Without an explicit height, a text is one line tall (about 1.2× the font size)
    height ??= Math.ceil(size * 1.2);
    // Without an explicit width, a text is as wide as its content. Rounded up
    // so Yoga's pixel rounding never makes the box narrower than the text.
    if (props.width === undefined && childNodes.length === 0) {
      measureWidth = () => Math.ceil(measureTextWidth(text, font, family));
    }
  }

  return {
    measureWidth,
    style: { ...props, height },
    children: childNodes,
  };
}

/** Draw a <text> in its box, shortened with "…" if the box is too narrow. */
function drawText(props: TextProps, box: LayoutBox, ctx: Canvas["ctx"]): void {
  const style = textStyle(props);
  const padding = props.padding ?? 0;
  const text = fitText(style.text, box.width - 2 * padding, style.font, style.family);
  // Vertically centred in the box, horizontally by textAlign
  const align = props.textAlign ?? "left";
  const textX = {
    left: box.x + padding,
    center: box.x + box.width / 2,
    right: box.x + box.width - padding,
  }[align];
  ctx.font = style.font;
  ctx.fillStyle = resolveColor(props.color ?? "black");
  ctx.textBaseline = "middle";
  ctx.textAlign = align;
  ctx.fillText(text, textX, box.y + box.height / 2);
}

/** Draw an element and its children to the canvas, in its layout box. */
async function drawElement(
  element: ResolvedElement,
  layout: LayoutResult,
  canvas: Canvas,
): Promise<void> {
  const { box } = layout;
  const { ctx } = canvas;
  // Each element sets the font, colors and text alignment it needs; restoring
  // afterwards keeps them from leaking into the elements drawn after it.
  ctx.save();
  try {
    if (element.props.background) {
      ctx.fillStyle = resolveColor(element.props.background);
      ctx.fillRect(box.x, box.y, box.width, box.height);
    }

    switch (element.type) {
      case "view":
        // layout.children has one entry per child
        for (let i = 0; i < element.children.length; i++) {
          await drawElement(element.children[i], layout.children[i], canvas);
        }
        break;

      case "text":
        drawText(element.props, box, ctx);
        break;

      case "image":
        // Through the Canvas, which dithers images on a gray4 canvas
        if (element.props.src) {
          await canvas.drawImage(element.props.src, box.x, box.y, box.width, box.height);
        }
        break;

      case "linechart":
        drawLineChart(element.props, box, ctx);
        break;
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Render a JSX element tree to a canvas.
 * Designed for low-resource environments like Raspberry Pi Zero.
 *
 * This is the main entry point for rendering. It:
 * 1. Resolves all component functions
 * 2. Calculates layout for all elements
 * 3. Draws elements to the canvas
 *
 * The function is async because image loading may be asynchronous. Text
 * without `font` is drawn in Noto Sans, which registers itself on the first
 * render.
 *
 * @param root - The root JSX element to render
 * @param canvas - The canvas to render to
 * @throws If the root resolves to `null`: an empty canvas would reach the
 *   panel as a blank frame, so `render()` refuses instead, naming the component.
 *
 * @example
 * ```typescript
 * import { render, Canvas } from "@tjoskar/eink";
 *
 * function App() {
 *   return (
 *     <view direction="row" gap={20} padding={20}>
 *       <view flex={1} background="lightGray">
 *         <text size={24}>Left Panel</text>
 *       </view>
 *       <view flex={2}>
 *         <text size={32} weight="bold">Main Content</text>
 *       </view>
 *     </view>
 *   );
 * }
 *
 * const canvas = new Canvas(800, 480, { mode: "mono" });
 * await render(<App />, canvas);
 *
 * // Save to file or send to display
 * fs.writeFileSync("output.png", canvas.toPng());
 * ```
 */
export async function render(root: JSXElement, canvas: Canvas): Promise<void> {
  registerBuiltInFont(DEFAULT_FONT);

  // Phase 1: Resolve components
  const resolved = await resolveTree(root);
  if (resolved === null) {
    const name = typeof root.type === "function" ? root.type.name || "anonymous" : root.type;
    throw new Error(`render(): the root component <${name}> returned null; nothing to render`);
  }

  // Phase 2: Build layout tree and calculate positions
  const layoutTree = buildLayoutTree(resolved);
  const container: LayoutBox = {
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height,
  };
  const layout = calculateLayout(layoutTree, container);

  // Phase 3: Draw to canvas
  await drawElement(resolved, layout, canvas);
}
