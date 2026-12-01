import { test, expect, afterEach } from "vitest";
import { resolveColor, buildFontString, setTheme, EINK_BW_THEME } from "./theme.ts";

afterEach(() => setTheme(EINK_BW_THEME));

test("theme color names resolve to the active theme's values; anything else passes through", () => {
  expect(resolveColor("darkGray")).toBe("#555555");
  setTheme({ ...EINK_BW_THEME, colors: { ...EINK_BW_THEME.colors, red: "#FF0000" } });
  expect(resolveColor("red")).toBe("#FF0000");

  for (const css of ["#FF00FF", "rgb(255,0,0)", "potato", "constructor", "toString"]) {
    expect(resolveColor(css)).toBe(css);
  }
});

test("a font string uses the theme's default font and size unless given", () => {
  expect(buildFontString()).toBe("16px Noto Sans");
  expect(buildFontString(24, "Roboto", "bold")).toBe("bold 24px Roboto");

  setTheme({ defaultFont: "Roboto", defaultFontSize: 14, colors: { black: "#000" } });
  expect(buildFontString()).toBe("14px Roboto");
  expect(buildFontString(undefined, undefined, "normal")).toBe("normal 14px Roboto");
});
