import { expect, test } from "vitest";
import { getGarbageData } from "./garbage-data.ts";

test("week 26: Tunna 2 (Tue) then Trädgårdsavfall (Fri)", () => {
  const now = new Date(2026, 5, 22); // Mon June 22
  const result = getGarbageData(now);

  expect(result.events).toHaveLength(2);
  expect(result.events[0]).toEqual({
    dateStr: "23/06",
    daysUntil: "i morgon",
    label: "Tunna 2",
  });
  expect(result.events[1]).toEqual({
    dateStr: "26/06",
    daysUntil: "om 4 dagar",
    label: "Trädgårdsavfall",
  });
});

test("week 27 is empty — next events are week 28", () => {
  const now = new Date(2026, 5, 29); // Mon June 29 (week 27)
  const result = getGarbageData(now);

  expect(result.events[0]).toMatchObject({ dateStr: "06/07", label: "Tunna 1" });
  expect(result.events[1]).toMatchObject({ dateStr: "07/07", label: "Tunna 2" });
});

test("week 28: after Tunna 1 (Mon) and Tunna 2 (Tue), Trädgårdsavfall (Fri)", () => {
  // Week 27 above shows Mon and Tue; from Tuesday the Friday comes next.
  const tuesday = getGarbageData(new Date(2026, 6, 7)); // Tue July 7
  expect(tuesday.events[0]).toMatchObject({ dateStr: "07/07", label: "Tunna 2" });
  expect(tuesday.events[1]).toMatchObject({ dateStr: "10/07", label: "Trädgårdsavfall" });
});

test("Tunna 1 repeats every 4 weeks: after July 6, the next is August 3", () => {
  const result = getGarbageData(new Date(2026, 6, 31)); // Fri July 31
  expect(result.events[0]).toEqual({
    dateStr: "03/08",
    daysUntil: "om 3 dagar",
    label: "Tunna 1",
  });
});

test("reminder when collection is today", () => {
  const now = new Date(2026, 5, 23); // Tue June 23 — Tunna 2 day
  const result = getGarbageData(now);

  expect(result.events[0].daysUntil).toBe("i dag");
  expect(result.reminder).toBe("Dags att ställa ut tunna 2!");
});

test("reminder when collection is tomorrow", () => {
  const now = new Date(2026, 6, 5); // Sun July 5 — day before Tunna 1
  const result = getGarbageData(now);

  expect(result.events[0].daysUntil).toBe("i morgon");
  expect(result.reminder).toBe("Dags att ställa ut tunna 1!");
});

test("reminder for garden waste", () => {
  const now = new Date(2026, 5, 25); // Thu June 25 — day before Trädgårdsavfall
  const result = getGarbageData(now);

  expect(result.events[0].label).toBe("Trädgårdsavfall");
  expect(result.reminder).toBe("Dags att ställa ut trädgårdsavfallet!");
});

test("no reminder when the next collection is 2 days away", () => {
  const result = getGarbageData(new Date(2026, 5, 21)); // Sun June 21, Tunna 2 on Tue
  expect(result.events[0]).toMatchObject({ label: "Tunna 2", daysUntil: "i övermorgon" });
  expect(result.reminder).toBeNull();
});

test("empty collections list returns no events and no reminder", () => {
  const now = new Date(2026, 5, 22);
  const result = getGarbageData(now, []);

  expect(result.events).toHaveLength(0);
  expect(result.reminder).toBeNull();
});
