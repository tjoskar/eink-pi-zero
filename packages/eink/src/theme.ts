/** The font and size of a `<text>` that sets no `font` or `size`. */
export const DEFAULT_FONT = "Noto Sans";
export const DEFAULT_FONT_SIZE = 16;

/** The four gray levels of the panel: 0, 85, 170 and 255. */
const PALETTE = {
  black: "#000000",
  darkGray: "#555555",
  lightGray: "#AAAAAA",
  white: "#FFFFFF",
};

export type EinkBWColor = keyof typeof PALETTE;

/** A palette name or any CSS color. Use palette names for best e-ink results. */
export type Color = EinkBWColor | (string & {});

/** A palette name's hex value; anything else (a CSS color) as it is. */
export function resolveColor(color: string): string {
  // Own keys only: "constructor" or "toString" are not palette names
  return Object.hasOwn(PALETTE, color) ? PALETTE[color as EinkBWColor] : color;
}

/** A CSS font string such as "bold 24px Noto Sans", with the defaults filled in. */
export function buildFontString(size?: number, font?: string, weight?: "normal" | "bold"): string {
  return `${weight ? `${weight} ` : ""}${size ?? DEFAULT_FONT_SIZE}px ${font ?? DEFAULT_FONT}`;
}
