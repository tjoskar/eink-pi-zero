/**
 * The night pause and the nightly Clear. Every Dashboard frame is a 4-gray
 * refresh, which leaves faint ghosting over time; a 1-bit Clear once a day
 * wipes it, before the day's first render.
 */

/**
 * Scheduled renders pause from midnight until this hour, so the day's first
 * scheduled render, and with it the day's Clear, is from here.
 */
export const NIGHT_END_HOUR = 5;

/** Whether `now` is in the night pause (00:00 until `NIGHT_END_HOUR`). */
export function isNight(now: Date): boolean {
  return now.getHours() < NIGHT_END_HOUR;
}

/**
 * Whether the next render should start with a Clear: the first render after
 * start, then the first one each day after the night pause.
 */
export function clearDue(now: Date, lastClear: Date | null): boolean {
  if (!lastClear) return true;
  return !isNight(now) && now.toDateString() !== lastClear.toDateString();
}
