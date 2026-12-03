/**
 * Font Registration
 *
 * The default font (Noto Sans) and the icon font (Material Icons) register
 * themselves: Noto Sans before the first `render()`, Material Icons the first
 * time an `<Icon>` is used. Register any other font before rendering with it.
 *
 * @example Registering multiple weights
 * ```typescript
 * registerFont("./fonts/roboto-regular.ttf", "Roboto");
 * registerFont("./fonts/roboto-bold.ttf", "Roboto-Bold");
 *
 * // Use in JSX:
 * // <text size={24} font="Roboto">Regular text</text>
 * // <text size={24} font="Roboto-Bold">Bold text</text>
 * ```
 */

import { GlobalFonts } from "@napi-rs/canvas";
import * as path from "node:path";
import * as fs from "node:fs";
import { FONT_DIR } from "../assets/paths.ts";
import { DEFAULT_FONT } from "../theme.ts";

/** Name of the icon font family */
export const ICON_FONT_FAMILY = "Material Icons";

/** Default path to the Material Icons font that ships with the Framework */
const DEFAULT_ICON_FONT_PATH = fontPath("material-icons.woff");

/** The fonts that ship with the Framework and register themselves on first use. */
const BUILT_IN_FONTS = new Map([
  [DEFAULT_FONT, fontPath("noto-sans-regular.ttf")],
  [ICON_FONT_FAMILY, DEFAULT_ICON_FONT_PATH],
]);

/** Every family registered with `registerFont()`, by the app or by the Framework. */
const registered = new Set<string>();

/**
 * Path to a font that ships with the Framework (see fonts/readme.md).
 *
 * @example
 * ```typescript
 * registerFont(fontPath("titan-one-regular.ttf"), "Titan One");
 * ```
 */
export function fontPath(file: string): string {
  return path.join(FONT_DIR, file);
}

/**
 * Register a font file for use with canvas.
 *
 * The font file must be a TrueType (.ttf), OpenType (.otf) font or a WOFF/WOFF2 font.
 *
 * @param file - Path to the font file
 * @param family - Font family name to use in CSS font strings
 *
 * @throws Error if the font file does not exist
 *
 * @example
 * ```typescript
 * // Register a regular font
 * registerFont("./fonts/my-font.ttf", "My Font");
 *
 * // For bold, use a different family name
 * registerFont("./fonts/my-font-bold.ttf", "My Font Bold");
 * ```
 */
export function registerFont(file: string, family: string): void {
  const resolvedPath = path.resolve(file);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Font file not found: ${resolvedPath}`);
  }

  GlobalFonts.registerFromPath(resolvedPath, family);
  registered.add(family);

  console.log(`[Fonts] Registered "${family}" from ${resolvedPath}`);
}

/**
 * Register an icon font as "Material Icons", the family the Icon component
 * draws with. Not needed for the Material Icons font that ships with the
 * Framework: it registers itself the first time an `<Icon>` is used.
 *
 * @param file - Optional custom path to the icon font file.
 *                   Defaults to the Material Icons font that ships with the Framework
 *
 * @throws Error if the font file does not exist
 *
 * @example
 * ```typescript
 * registerIconFont("./custom/path/icons.woff");
 *
 * // Then use in JSX:
 * // <Icon name="home" size={32} color="black" />
 * ```
 */
export function registerIconFont(file = DEFAULT_ICON_FONT_PATH): void {
  registerFont(file, ICON_FONT_FAMILY);
}

/**
 * Register a font that ships with the Framework (Noto Sans or Material
 * Icons) the first time it is needed, unless a font of that family was
 * registered already. Lazily, so tests and mock mode get it too.
 */
export function registerBuiltInFont(family: string): void {
  const file = BUILT_IN_FONTS.get(family);
  if (file && !registered.has(family)) registerFont(file, family);
}
