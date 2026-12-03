import { expect, test } from "vitest";
import { coalesce } from "./coalesce.ts";

/** A task whose runs end when the test says so. */
function controlledTask() {
  const runs: (() => void)[] = [];
  const task = () => new Promise<void>((resolve) => runs.push(resolve));
  return { task, runs, endRun: (i: number) => runs[i]() };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a call while idle runs at once", () => {
  const { task, runs } = controlledTask();
  coalesce(task)();
  expect(runs).toHaveLength(1);
});

test("calls during a run coalesce into one rerun after it", async () => {
  const { task, runs, endRun } = controlledTask();
  const request = coalesce(task);
  request();
  request();
  request();
  expect(runs).toHaveLength(1); // never overlapping

  endRun(0);
  await tick();
  expect(runs).toHaveLength(2);

  endRun(1);
  await tick();
  expect(runs).toHaveLength(2); // nothing asked for during the rerun
});

test("after a run ends, the next call runs at once", async () => {
  const { task, runs, endRun } = controlledTask();
  const request = coalesce(task);
  request();
  endRun(0);
  await tick();
  request();
  expect(runs).toHaveLength(2);
});
