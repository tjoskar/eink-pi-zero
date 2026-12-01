import { test, expect } from "vitest";
import { jsx, Fragment } from "./jsx-runtime.ts";

test("the JSX transform makes plain elements, with children only where given", () => {
  const el = (
    <view padding={5}>
      <text color="black" />
      {"b"}
    </view>
  );
  expect(el).toEqual({
    type: "view",
    props: { padding: 5, children: [{ type: "text", props: { color: "black" } }, "b"] },
  });
});

test("jsx with null props gives empty props", () => {
  expect(jsx("text", null)).toEqual({ type: "text", props: {} });
});

test("Fragment is an element of type fragment holding the children", () => {
  expect(Fragment({ children: ["a", "b"] })).toEqual({
    type: "fragment",
    props: { children: ["a", "b"] },
  });
});
