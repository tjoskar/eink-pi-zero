/**
 * The nightly 1-bit Clear. Every Dashboard frame is a 4-gray refresh, which
 * leaves faint ghosting over time; a 1-bit Clear once a day wipes it.
 */

/** No scheduled renders before this hour, so the day's first one is from here. */
export const CLEAR_FROM_HOUR = 5;

/**
 * Whether the next render should start with a Clear: the first render after
 * start, then the first one each day from `CLEAR_FROM_HOUR`.
 */
export function clearDue(now: Date, lastClear: Date | null): boolean {
  if (!lastClear) return true;
  return now.getHours() >= CLEAR_FROM_HOUR && now.toDateString() !== lastClear.toDateString();
}
