/**
 * The Render scheduler: when the Dashboard shows a new frame. The first frame
 * waits for the broker's retained messages; MQTT changes are debounced, the
 * engine heater's are not; the day's first frame starts with a Clear; the
 * hourly refresh pauses at night. Building and drawing the frame, one build at
 * a time with the newest frame last, is the Framework's `hardware.show()`. It
 * takes the show and the Clear as functions, so it knows nothing about the
 * Framework's hardware and tests run it on fakes.
 */

/** How long MQTT changes are batched before they render. */
const DEBOUNCE_MS = 3_000;

/** Periodic refresh interval for weather/electricity data (1 hour). */
const REFRESH_INTERVAL_MS = 3_600_000;

/**
 * The longest the first render waits for the broker and its retained
 * messages, so an unreachable broker never holds up the first frame for long.
 */
const STARTUP_MQTT_WAIT_MS = 5_000;

/**
 * The hourly refresh pauses from midnight until this hour, so the day's first
 * scheduled render, and with it the day's Clear, is from here.
 */
const NIGHT_END_HOUR = 5;

/**
 * What changed: `MQTT` (a Confirmed state or an End time) renders after the
 * debounce; `engine heater` (a Request's Pending or its revert) renders at
 * once, so the press shows without delay.
 */
export type RenderReason = "MQTT" | "engine heater";

export function createRenderScheduler(deps: {
  /**
   * Build a frame from the current state and draw it; resolves once drawn,
   * rejects if it fails (the Framework has logged it).
   */
  show: () => Promise<void>;
  /** Start a Clear; the panel draws it before any frame shown after it. */
  clear: () => Promise<void>;
}) {
  // Until `start`, changes only update state, never render: the retained
  // Confirmed states and End times arrive at connect and belong in the first
  // frame, not in a second one right after it.
  let started = false;
  let lastClear: Date | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;

  /**
   * Start the Clear if it is due. The panel draws a waiting Clear before any
   * frame, so the frame need not wait for it. Marked done before it runs, so
   * a failing panel gets at most one try a day, and the frame after it is
   * drawn either way. The Framework logs a failed Clear.
   */
  function clearIfDue(now = new Date()): void {
    if (!clearDue(now, lastClear)) return;
    lastClear = now;
    deps.clear().catch(() => {});
  }

  function render(reason: string): void {
    console.log(`Render requested: ${reason}`);
    clearIfDue();
    // The Framework logs a frame that fails to build or draw.
    deps.show().catch(() => {});
  }

  function stop(): void {
    started = false;
    clearTimeout(debounceTimer);
    clearInterval(refreshTimer);
  }

  return {
    /**
     * Render the first frame once `ready` resolves (the broker's retained
     * messages are in) or after 5 s, then render on changes and every hour.
     * Resolves once the first render has started.
     */
    async start(ready: Promise<void>): Promise<void> {
      let waitTimer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = await Promise.race([
        ready.then(() => false),
        new Promise<boolean>(
          (resolve) => (waitTimer = setTimeout(resolve, STARTUP_MQTT_WAIT_MS, true)),
        ),
      ]);
      clearTimeout(waitTimer);
      if (timedOut) console.log("MQTT not ready — rendering without retained state");

      started = true;
      render("start");
      refreshTimer = setInterval(() => {
        if (isNight(new Date())) {
          console.log(`Skipping refresh — night (until ${NIGHT_END_HOUR}:00)`);
          return;
        }
        render("hourly refresh");
      }, REFRESH_INTERVAL_MS);
    },

    /** Something shown changed. Ignored before `start` and after `stop`. */
    want(reason: RenderReason): void {
      if (!started) return;
      if (reason === "engine heater") return render(reason);
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => render(reason), DEBOUNCE_MS);
    },

    /**
     * Render a single frame without `start` (`RENDER_ONCE`): the Clear, then
     * the frame, resolved once drawn. Unlike scheduled renders, a frame that
     * fails to build or draw rejects, so the process can exit with an error.
     */
    async once(): Promise<void> {
      clearIfDue();
      await deps.show();
    },

    /** No more renders are started; a frame being built is still drawn. */
    stop,
    [Symbol.dispose]: stop,
  };
}

/** Whether `now` is in the night pause (00:00 until `NIGHT_END_HOUR`). */
function isNight(now: Date): boolean {
  return now.getHours() < NIGHT_END_HOUR;
}

/**
 * Whether the next render should start with a Clear: the first render after
 * start, then the first one each day after the night pause. Every frame is a
 * 4-gray refresh, which leaves faint ghosting over time; the Clear wipes it.
 */
function clearDue(now: Date, lastClear: Date | null): boolean {
  if (!lastClear) return true;
  return !isNight(now) && now.toDateString() !== lastClear.toDateString();
}
