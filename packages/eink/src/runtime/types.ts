/**
 * JSX Runtime Types
 *
 * Defines the element types and props for the JSX framework.
 * These types are used by both the JSX factory and the render function.
 */

import type { LayoutStyle } from "../layout/types.ts";
import type { Color } from "../theme.ts";

/** Primitive types that can appear as children */
export type JSXChild = JSXElement | string | number | null | undefined;

/** Children can be a single child or an array */
export type JSXChildren = JSXChild | JSXChildren[];

/** A JSX element with type, props, and resolved children */
export interface JSXElement {
  type: string | ComponentFunction;
  props: ElementProps;
}

/**
 * A function component. It may return `null` (sync or async) to render
 * nothing: it then leaves no layout node, exactly like a `null` child.
 * Return `null`, not an empty `<view />` or fragment: those are layout nodes
 * and still take a `gap` in their parent.
 */
export type ComponentFunction = (
  props: Record<string, unknown>,
) => JSXElement | null | Promise<JSXElement | null>;

/** Base props shared by all elements */
export interface BaseProps extends LayoutStyle {
  /** Child elements */
  children?: JSXChildren;

  /** Background color */
  background?: Color;
}

/** Props for <view> elements */
export interface ViewProps extends BaseProps {
  // View uses all base props
}

/** Props for <text> elements */
export interface TextProps extends BaseProps {
  /**
   * Font size in pixels.
   * Uses theme's defaultFontSize if not specified.
   * @example size={24}
   */
  size?: number;

  /**
   * Font family name.
   * Uses theme's defaultFont if not specified.
   * @example font="Roboto"
   */
  font?: string;

  /**
   * Font weight.
   * @example weight="bold"
   */
  weight?: "normal" | "bold";

  /**
   * Text color.
   * Uses theme colors for type safety, but also accepts any CSS color string.
   * @example color="black" or color="#FF0000"
   */
  color?: Color;

  /**
   * Horizontal text alignment within the element's box.
   * Only has effect when the element has a known width (explicit or stretched).
   * @example textAlign="center"
   */
  textAlign?: "left" | "center" | "right";
}

/** Props for <image> elements */
export interface ImageProps extends BaseProps {
  /** Path to the image file */
  src: string;
}

/** Props for <linechart> elements, and for the `LineChart` component */
export interface LineChartProps extends BaseProps {
  /** Array of numeric data values to plot */
  data: number[];

  /**
   * Index of the data point to highlight.
   * Renders as a larger, more visible marker.
   */
  markedIndex?: number;

  /**
   * Number of labels to show on the X axis.
   * Labels are evenly distributed across the data range.
   */
  xLabelCount?: number;

  /**
   * Number of labels to show on the Y axis.
   * Labels show values from min to max of the data.
   */
  yLabelCount?: number;

  /**
   * Custom labels for the X axis.
   * When provided, overrides xLabelCount.
   * Labels are evenly distributed across the chart width.
   */
  xLabels?: string[];

  /** Show axis lines (default: true). Labels are still shown when false. */
  showAxisLines?: boolean;

  /** Use step interpolation — flat lines with 90° jumps between points */
  stepLine?: boolean;
}

/** Union of all element props */
export type ElementProps = ViewProps | TextProps | ImageProps | LineChartProps;

/**
 * The JSX namespace for TypeScript. It is exported from the jsx-runtime
 * module, where the automatic JSX transform (`jsxImportSource`) looks it up.
 *
 * This tells TypeScript:
 * - What elements are valid (<view>, <text>, <image>)
 * - What props each element accepts
 * - That JSX expressions return JSXElement
 */
export namespace JSX {
  // The type of a JSX expression
  export type Element = JSXElement;

  // What may be used as a tag: intrinsic names and (possibly async) components
  // oxlint-disable-next-line typescript/no-explicit-any -- each component has its own props
  export type ElementType =
    | keyof IntrinsicElements
    | ((props: any) => JSXElement | null | Promise<JSXElement | null>);

  // Props for intrinsic elements (lowercase tags)
  export interface IntrinsicElements {
    /**
     * Container element for layout.
     *
     * @example
     * ```tsx
     * <view direction="row" gap={10} padding={20}>
     *   <text>Left</text>
     *   <text>Right</text>
     * </view>
     * ```
     */
    view: ViewProps;

    /**
     * Text element for rendering strings.
     *
     * @example
     * ```tsx
     * // Simple text with default font
     * <text size={24} color="black">Hello World</text>
     *
     * // Bold text
     * <text size={32} weight="bold">Title</text>
     *
     * // Custom font family
     * <text size={16} font="Roboto" color="darkGray">Subtitle</text>
     * ```
     */
    text: TextProps;

    /**
     * Image element for rendering images from files.
     *
     * @example
     * ```tsx
     * <image src="./logo.png" width={100} height={50} />
     * ```
     */
    image: ImageProps;

    /**
     * Line chart element for rendering data as a line graph.
     *
     * @example
     * ```tsx
     * <linechart
     *   data={[10, 25, 18, 42, 35]}
     *   width={400}
     *   height={200}
     *   markedIndex={3}
     *   xLabelCount={3}
     *   yLabelCount={4}
     * />
     * ```
     */
    linechart: LineChartProps;
  }
}
