import type { Canvas } from "./canvas/napi-canvas.ts";
import type { LayoutNode, LayoutResult, LayoutBox } from "./layout/types.ts";
import { getLayoutEngine } from "./layout/mod.ts";
import type {
  ElementProps,
  JSXElement,
  JSXChildren,
  LineChartProps,
  TextProps,
} from "./runtime/types.ts";
import { resolveColor, buildFontString, getDefaultFont, getDefaultFontSize } from "./theme.ts";
import { measureTextWidth, fitText } from "./canvas/measure-text.ts";

/**
 * An element with every function component called: only intrinsic elements
 * (and fragments) remain, and `children` holds the resolved child elements.
 * Strings and numbers stay in `props.children`, where <text> reads them.
 */
interface ResolvedElement {
  type: string;
  props: ElementProps;
  children: ResolvedElement[];
}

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
  return {
    type: resolved.type as string,
    props: resolved.props,
    children: children.filter((child): child is ResolvedElement => child !== null),
  };
}

/** The element children, without null/undefined, strings and numbers. */
function childElements(children: JSXChildren | undefined): JSXElement[] {
  if (children == null) return [];
  const arr = Array.isArray(children) ? children : [children];
  return (arr as unknown[])
    .flat(Infinity)
    .filter((child): child is JSXElement => child != null && typeof child === "object");
}

/**
 * Extract text content from children.
 *
 * For <text> elements, we need to get the string content from children.
 * This handles strings, numbers, and nested text.
 */
function getTextContent(children: JSXChildren | undefined): string {
  if (children == null) return "";

  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);

  if (Array.isArray(children)) {
    return (children as unknown[])
      .flat(Infinity)
      .map((child) => {
        if (child == null) return "";
        if (typeof child === "string") return child;
        if (typeof child === "number") return String(child);
        return "";
      })
      .join("");
  }

  return "";
}

/**
 * The font, family and content of a <text>, with the theme's defaults filled
 * in. Layout and drawing both use it, so a text is measured with the same
 * font it is drawn with.
 */
function textStyle(props: TextProps) {
  const size = props.size ?? getDefaultFontSize();
  return {
    size,
    font: buildFontString(size, props.font, props.weight),
    family: props.font ?? getDefaultFont(),
    text: getTextContent(props.children),
  };
}

/**
 * Convert a JSX element tree to a layout node tree.
 *
 * Layout nodes only contain the style information needed for layout calculation.
 * Element-specific props (like font, color, src) are not included.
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
    style: {
      width: props.width,
      height,
      minWidth: props.minWidth,
      maxWidth: props.maxWidth,
      minHeight: props.minHeight,
      maxHeight: props.maxHeight,
      padding: props.padding,
      gap: props.gap,
      flex: props.flex,
      flexGrow: props.flexGrow,
      flexShrink: props.flexShrink,
      flexWrap: props.flexWrap,
      direction: props.direction,
      align: props.align,
      alignSelf: props.alignSelf,
      justify: props.justify,
    },
    children: childNodes,
  };
}

/**
 * Draw a line chart to the canvas.
 *
 * @param props - LineChart props
 * @param box - The bounding box for the chart
 * @param canvas - The canvas to draw to
 */
function drawLineChart(props: LineChartProps, box: LayoutBox, canvas: Canvas): void {
  const {
    data,
    markedIndex,
    xLabelCount,
    yLabelCount,
    xLabels,
    showAxisLines = true,
    stepLine = false,
  } = props;

  if (!data || data.length === 0) return;

  // Chart dimensions and margins for labels
  const labelFont = buildFontString(12);
  const yLabelWidth = yLabelCount ? 40 : 0;
  const xLabelHeight = xLabelCount || xLabels ? 20 : 0;

  const chartX = box.x + yLabelWidth;
  const chartY = box.y;
  const chartWidth = box.width - yLabelWidth;
  const chartHeight = box.height - xLabelHeight;

  // Calculate data bounds
  const minValue = Math.min(...data);
  const maxValue = Math.max(...data);
  const valueRange = maxValue - minValue || 1; // Avoid division by zero

  // Helper to convert data index to X coordinate
  const indexToX = (index: number): number => {
    return chartX + (index / (data.length - 1)) * chartWidth;
  };

  // Helper to convert value to Y coordinate (inverted, since Y grows downward)
  const valueToY = (value: number): number => {
    return chartY + chartHeight - ((value - minValue) / valueRange) * chartHeight;
  };

  // Draw Y-axis labels, left-aligned in the label column. Each label is
  // centred 4 px below its value, so the top label stays (almost) inside the box.
  if (yLabelCount && yLabelCount > 0) {
    canvas.setFont(labelFont);
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.setTextAlign("left");
    canvas.setTextBaseline("middle");

    for (let i = 0; i < yLabelCount; i++) {
      const value = minValue + (valueRange * i) / (yLabelCount - 1);
      const y = valueToY(value);
      const label = Number.isInteger(value) ? String(value) : value.toFixed(1);
      canvas.fillText(label, box.x, y + 4);
    }
  }

  // Draw X-axis labels, centred under their data point in the label row
  if (xLabels || xLabelCount) {
    canvas.setFont(labelFont);
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.setTextAlign("center");
    canvas.setTextBaseline("middle");

    const labelsToShow = xLabels || [];
    const count = xLabels ? xLabels.length : xLabelCount!;

    for (let i = 0; i < count; i++) {
      // Calculate which data index this label corresponds to
      const dataIndex = Math.floor((i / (count - 1)) * (data.length - 1));

      const x = indexToX(dataIndex);
      const label = xLabels ? labelsToShow[i] : String(dataIndex);

      canvas.fillText(label, x, chartY + chartHeight + xLabelHeight / 2);
    }
  }

  // Draw axis lines
  if (showAxisLines) {
    canvas.setStrokeColor(resolveColor("darkGray"));
    canvas.setLineWidth(1);
    canvas.beginPath();
    // Y-axis
    canvas.moveTo(chartX, chartY);
    canvas.lineTo(chartX, chartY + chartHeight);
    // X-axis
    canvas.lineTo(chartX + chartWidth, chartY + chartHeight);
    canvas.stroke();
  }

  // Draw the line graph
  canvas.setStrokeColor(resolveColor("black"));
  canvas.setLineWidth(2);
  canvas.beginPath();
  canvas.moveTo(indexToX(0), valueToY(data[0]));

  if (stepLine) {
    for (let i = 1; i < data.length; i++) {
      // Horizontal line at previous value to current x
      canvas.lineTo(indexToX(i), valueToY(data[i - 1]));
      // Vertical jump to new value
      canvas.lineTo(indexToX(i), valueToY(data[i]));
    }
  } else {
    for (let i = 1; i < data.length; i++) {
      canvas.lineTo(indexToX(i), valueToY(data[i]));
    }
  }
  canvas.stroke();

  // Draw marked point (larger, filled circle)
  if (markedIndex !== undefined && markedIndex >= 0 && markedIndex < data.length) {
    const x = indexToX(markedIndex);
    const y = valueToY(data[markedIndex]);

    // Outer circle (dark gray ring)
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.beginPath();
    canvas.arc(x, y, 8, 0, Math.PI * 2);
    canvas.fill();

    // Inner circle (white)
    canvas.setFillColor(resolveColor("white"));
    canvas.beginPath();
    canvas.arc(x, y, 5, 0, Math.PI * 2);
    canvas.fill();

    // Center dot (black)
    canvas.setFillColor(resolveColor("black"));
    canvas.beginPath();
    canvas.arc(x, y, 2, 0, Math.PI * 2);
    canvas.fill();
  }
}

/**
 * Draw an element and its children to the canvas.
 *
 * @param element - The resolved JSX element to draw
 * @param layout - The computed layout for this element
 * @param canvas - The canvas to draw to
 */
async function drawElement(
  element: ResolvedElement,
  layout: LayoutResult,
  canvas: Canvas,
): Promise<void> {
  // Each element sets the font, colors and text alignment it needs; restoring
  // afterwards keeps them from leaking into the elements drawn after it.
  canvas.save();
  try {
    await drawElementContent(element, layout, canvas);
  } finally {
    canvas.restore();
  }
}

async function drawElementContent(
  element: ResolvedElement,
  layout: LayoutResult,
  canvas: Canvas,
): Promise<void> {
  const { type, props } = element;
  const { box } = layout;

  // Handle fragment - just draw children
  if (type === "fragment") {
    await drawChildren(element, layout, canvas);
    return;
  }

  // Draw background (applies to all elements)
  if (props.background) {
    canvas.setFillColor(resolveColor(props.background));
    canvas.fillRect(box.x, box.y, box.width, box.height);
  }

  // Draw element-specific content
  switch (type) {
    case "view": {
      // View is just a container - draw children
      await drawChildren(element, layout, canvas);
      break;
    }

    case "text": {
      // Set text styles using theme
      const textProps = props as TextProps;
      const style = textStyle(textProps);
      canvas.setFont(style.font);
      canvas.setFillColor(resolveColor(textProps.color ?? "black"));

      // Get text content, shortened with "…" if the box is too narrow
      const padding = props.padding ?? 0;
      const text = fitText(style.text, box.width - 2 * padding, style.font, style.family);

      // Vertically center text within its box
      canvas.setTextBaseline("middle");

      // Horizontal alignment
      const align = textProps.textAlign ?? "left";
      canvas.setTextAlign(align);
      let textX: number;
      if (align === "center") {
        textX = box.x + box.width / 2;
      } else if (align === "right") {
        textX = box.x + box.width - padding;
      } else {
        textX = box.x + padding;
      }
      canvas.fillText(text, textX, box.y + box.height / 2);
      break;
    }

    case "image": {
      const imageProps = props as { src?: string };
      if (imageProps.src) {
        await canvas.drawImage(imageProps.src, box.x, box.y, box.width, box.height);
      }
      break;
    }

    case "linechart": {
      drawLineChart(props as LineChartProps, box, canvas);
      break;
    }

    default: {
      // Unknown element type - try to render children anyway
      console.warn(`[Render] Unknown element type: ${type}`);
      await drawChildren(element, layout, canvas);
    }
  }
}

/** Draw an element's children; layout.children has one entry per child. */
async function drawChildren(
  element: ResolvedElement,
  layout: LayoutResult,
  canvas: Canvas,
): Promise<void> {
  for (let i = 0; i < element.children.length; i++) {
    await drawElement(element.children[i], layout.children[i], canvas);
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
 * The function is async because image loading may be asynchronous.
 *
 * @param element - The root JSX element to render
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
 *         <text font="24px sans-serif">Left Panel</text>
 *       </view>
 *       <view flex={2}>
 *         <text font="32px sans-serif">Main Content</text>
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
export async function render(
  element: JSXElement | Promise<JSXElement>,
  canvas: Canvas,
): Promise<void> {
  // Phase 1: Resolve components
  const root = await element;
  const resolved = await resolveTree(root);
  if (resolved === null) {
    const name = typeof root.type === "function" ? root.type.name || "anonymous" : root.type;
    throw new Error(`render(): the root component <${name}> returned null; nothing to render`);
  }

  // Phase 2: Build layout tree and calculate positions
  const layoutTree = buildLayoutTree(resolved);
  const engine = getLayoutEngine();
  const container: LayoutBox = {
    x: 0,
    y: 0,
    width: canvas.width,
    height: canvas.height,
  };
  const layout = engine.calculate(layoutTree, container);

  // Phase 3: Draw to canvas
  await drawElement(resolved, layout, canvas);
}
