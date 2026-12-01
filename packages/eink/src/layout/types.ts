/**
 * A positioned box with x, y coordinates and dimensions.
 * All values are in pixels.
 */
export interface LayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Style properties that affect layout calculation.
 *
 * These properties are inspired by CSS Flexbox and powered by yoga-layout.
 * Supports the most common flexbox properties needed for e-ink dashboards.
 */
export interface LayoutStyle {
  /** Fixed width in pixels. If not set, width is calculated automatically. */
  width?: number;

  /** Fixed height in pixels. If not set, height is calculated automatically. */
  height?: number;

  /** Minimum width in pixels. */
  minWidth?: number;

  /** Maximum width in pixels. */
  maxWidth?: number;

  /** Minimum height in pixels. */
  minHeight?: number;

  /** Maximum height in pixels. */
  maxHeight?: number;

  /** Padding on all sides in pixels. Applied inside the element's box. */
  padding?: number;

  /** Gap between children in pixels. Similar to CSS gap property. */
  gap?: number;

  /**
   * Flex grow factor. Elements with flexGrow will share remaining space proportionally.
   * @example Two children with flexGrow={1} each get 50% of remaining space
   * @example Child with flexGrow={2} gets twice as much space as child with flexGrow={1}
   */
  flex?: number;

  /**
   * Flex grow factor. Alias for flex.
   */
  flexGrow?: number;

  /**
   * Flex shrink factor. Determines how much an element shrinks relative to others
   * when there isn't enough space.
   * @default 1
   */
  flexShrink?: number;

  /**
   * Whether children should wrap to new lines when they overflow.
   * - "nowrap": All children on one line (default)
   * - "wrap": Wrap to new lines
   * @default "nowrap"
   */
  flexWrap?: "nowrap" | "wrap";

  /**
   * Direction of child layout.
   * - "row": Children are laid out horizontally (left to right)
   * - "column": Children are laid out vertically (top to bottom)
   * @default "column"
   */
  direction?: "row" | "column";

  /**
   * Alignment of children on the cross axis.
   * For direction="row", this is vertical alignment.
   * For direction="column", this is horizontal alignment.
   * - "start": Align to start (top or left)
   * - "center": Center children
   * - "end": Align to end (bottom or right)
   * - "stretch": Stretch to fill (default)
   * @default "stretch"
   */
  align?: "start" | "center" | "end" | "stretch";

  /**
   * Override the parent's align for this specific child.
   * Same values as align, plus "auto" to use the parent's value.
   * @default "auto"
   */
  alignSelf?: "auto" | "start" | "center" | "end" | "stretch";

  /**
   * Distribution of children on the main axis.
   * For direction="row", this is horizontal distribution.
   * For direction="column", this is vertical distribution.
   * - "start": Pack children at the start
   * - "center": Center children
   * - "end": Pack children at the end
   * - "between": Distribute with space between (first and last touch edges)
   * @default "start"
   */
  justify?: "start" | "center" | "end" | "between";
}

/** Every key of `LayoutStyle`; the props an element passes on to layout. */
export const LAYOUT_KEYS = Object.keys({
  width: true,
  height: true,
  minWidth: true,
  maxWidth: true,
  minHeight: true,
  maxHeight: true,
  padding: true,
  gap: true,
  flex: true,
  flexGrow: true,
  flexShrink: true,
  flexWrap: true,
  direction: true,
  align: true,
  alignSelf: true,
  justify: true,
} satisfies Record<keyof LayoutStyle, true>) as (keyof LayoutStyle)[];

/**
 * A node in the layout tree.
 * Contains style information and child nodes.
 */
export interface LayoutNode {
  style: LayoutStyle;
  children: LayoutNode[];
  /**
   * Natural content width of a leaf (e.g. text), used when `style.width` is
   * not set. The node's height still comes from `style`.
   */
  measureWidth?: () => number;
}

/**
 * Result of layout calculation.
 * Contains the computed box and results for all children.
 */
export interface LayoutResult {
  box: LayoutBox;
  children: LayoutResult[];
}
