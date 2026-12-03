import { test, expect } from "vitest";
import { createState } from "./state.ts";

test("createState holds its initial value until set", () => {
  const state = createState({ count: 0 });
  expect(state.get()).toEqual({ count: 0 });
  state.set({ count: 5 });
  expect(state.get()).toEqual({ count: 5 });
});
