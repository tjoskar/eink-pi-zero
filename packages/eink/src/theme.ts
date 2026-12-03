/**
 * Theme System
 *
 * The default font, font size and named colors that elements use.
 *
 * @example Basic usage
 * ```typescript
 * import { setTheme, EINK_BW_THEME } from "@tjoskar/eink";
 *
 * // The four gray levels (the default)
 * setTheme(EINK_BW_THEME);
 *
 * // Or a custom theme
 * setTheme({ ...EINK_BW_THEME, defaultFont: "Roboto", defaultFontSize: 14 });
 * ```
 */

/**
 * Standard e-ink black & white colors.
 * 4 grayscale levels: black (0), darkGray (85), lightGray (170), white (255)
 */
export type EinkBWColor = "black" | "darkGray" | "lightGray" | "white";

/**
 * Color type that can be either a palette color or a custom hex value.
 * Use palette colors for best e-ink compatibility.
 */
export type Color = EinkBWColor | (string & {});

/**
 * Theme configuration for the JSX framework.
 */
export interface Theme<TColor extends string = EinkBWColor> {
  /** Default font family used when no font is specified */
  defaultFont: string;

  /** Default font size in pixels */
  defaultFontSize: number;

  /** Available colors and their hex values */
  colors: Record<TColor, string>;
}

/**
 * Pre-configured theme for black & white e-ink displays.
 * Supports 4 grayscale levels commonly available on e-ink screens.
 */
export const EINK_BW_THEME: Theme = {
  defaultFont: "Noto Sans",
  defaultFontSize: 16,
  colors: {
    black: "#000000", // 0
    darkGray: "#555555", // 85
    lightGray: "#AAAAAA", // 170
    white: "#FFFFFF", // 255
  },
};

let currentTheme: Theme<string> = EINK_BW_THEME;

/**
 * Set the active theme.
 *
 * @param theme - The theme configuration to use
 *
 * @example
 * ```typescript
 * setTheme({
 *   defaultFont: "Roboto",
 *   defaultFontSize: 14,
 *   colors: {
 *     black: "#000000",
 *     white: "#FFFFFF",
 *   },
 * });
 * ```
 */
export function setTheme<TColor extends string>(theme: Theme<TColor>): void {
  currentTheme = theme;
}

/**
 * Get the current theme.
 */
export function getTheme(): Theme<string> {
  return currentTheme;
}

/**
 * Get the default font family.
 */
export function getDefaultFont(): string {
  return currentTheme.defaultFont;
}

/**
 * Get the default font size.
 */
export function getDefaultFontSize(): number {
  return currentTheme.defaultFontSize;
}

/**
 * Resolve a color name to its hex value.
 * If the color is already a hex value, returns it as-is.
 *
 * @param color - Color name or hex value
 * @returns The hex color value
 */
export function resolveColor(color: string): string {
  // A color name of the theme (own keys only: not "constructor", "toString")
  if (Object.hasOwn(currentTheme.colors, color)) {
    return currentTheme.colors[color];
  }
  // Otherwise return as-is (assume it's a valid CSS color)
  return color;
}

/**
 * Build a CSS font string from size and optional font family.
 *
 * @param size - Font size in pixels
 * @param font - Optional font family (defaults to theme's defaultFont)
 * @param weight - Optional font weight ("bold", "normal", etc.)
 * @returns CSS font string like "bold 24px Noto Sans"
 */
export function buildFontString(size?: number, font?: string, weight?: "normal" | "bold"): string {
  const fontSize = size ?? currentTheme.defaultFontSize;
  const fontFamily = font ?? currentTheme.defaultFont;
  const fontWeight = weight ? `${weight} ` : "";

  return `${fontWeight}${fontSize}px ${fontFamily}`;
}
