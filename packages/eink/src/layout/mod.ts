/**
 * Flexbox layout powered by yoga-layout: direction, flex grow/shrink, wrap,
 * gap, padding, min/max dimensions, align and justify.
 *
 * @example
 * ```typescript
 * import { calculateLayout } from "./mod.ts";
 *
 * const result = calculateLayout(node, { x: 0, y: 0, width: 800, height: 480 });
 * ```
 */

export type { LayoutNode, LayoutBox, LayoutResult, LayoutStyle } from "./types.ts";
export { LAYOUT_KEYS } from "./types.ts";
export { calculateLayout } from "./yoga-engine.ts";
