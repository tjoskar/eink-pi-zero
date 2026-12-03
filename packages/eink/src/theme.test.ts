import { test, expect } from "vitest";
import { resolveColor, buildFontString } from "./theme.ts";

test("palette names resolve to their gray; anything else passes through", () => {
  expect(resolveColor("darkGray")).toBe("#555555");
  for (const css of ["#FF00FF", "rgb(255,0,0)", "potato", "constructor", "toString"]) {
    expect(resolveColor(css)).toBe(css);
  }
});

test("a font string uses the default font and size unless given", () => {
  expect(buildFontString()).toBe("16px Noto Sans");
  expect(buildFontString(undefined, undefined, "normal")).toBe("normal 16px Noto Sans");
  expect(buildFontString(24, "Roboto", "bold")).toBe("bold 24px Roboto");
});
