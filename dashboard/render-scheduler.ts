/**
 * The Render scheduler: when the Dashboard builds a frame and hands it to the
 * panel. The first frame waits for the broker's retained messages; MQTT
 * changes are debounced, the engine heater's are not; builds never overlap;
 * the day's first frame starts with a Clear; the hourly refresh pauses at
 * night. It takes the build, the draw and the Clear as functions, so it knows
 * nothing about the Framework's hardware and tests run it on fakes.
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

export function createRenderScheduler<Frame>(deps: {
  /** Build a frame from the current state (fetches data, may take a while). */
  build: () => Promise<Frame>;
  /** Hand a frame to the panel; resolves once drawn. */
  show: (frame: Frame) => Promise<void>;
  /** Start a Clear; the panel draws it before any frame handed over after it. */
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
   * frame, so the build need not wait for it. Marked done before it runs, so
   * a failing panel gets at most one try a day, and the frame after it is
   * drawn either way.
   */
  function clearIfDue(now = new Date()): void {
    if (!clearDue(now, lastClear)) return;
    lastClear = now;
    deps.clear().then(
      () => console.log("Panel cleared (mono)"),
      (error) => console.error("Clear failed", error instanceof Error ? error : undefined),
    );
  }

  /** Hand a frame over; resolves once drawn. Never rejects. */
  function showFrame(frame: Frame): Promise<void> {
    return deps.show(frame).then(
      () => console.log("Display updated"),
      (error) => console.error("Failed to draw frame", error instanceof Error ? error : undefined),
    );
  }

  /**
   * Builds run one at a time; a render wanted during a build builds once more
   * after it. The Framework already draws only the latest frame handed to it,
   * but two overlapping builds could finish out of order: a frame built from
   * older state would be handed over last and replace the newer one (say the
   * Pending after a button press). One build at a time, the frame handed over
   * last is always the newest. A build does not wait for the draw, so a render
   * wanted during a draw builds at once and its frame replaces any frame still
   * waiting.
   */
  const renderLatest = coalesce(async () => {
    try {
      clearIfDue();
      void showFrame(await deps.build());
    } catch (error) {
      console.error("Failed to build frame", error instanceof Error ? error : undefined);
    }
  });

  function render(reason: string): void {
    console.log(`Render requested: ${reason}`);
    renderLatest();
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
     * the frame, resolved once drawn. Unlike scheduled renders, a failing
     * build rejects, so the process can exit with an error.
     */
    async once(): Promise<void> {
      clearIfDue();
      await showFrame(await deps.build());
    },

    /** No more renders are started; a build in progress still hands its frame over. */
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

/**
 * Returns a function that runs `task` now or, if a run is in progress, once
 * more after it ends: any number of calls during a run coalesce into one
 * rerun, so runs never overlap and the last one starts after the last call.
 * `task` must handle its own errors; it must not reject.
 */
function coalesce(task: () => Promise<void>): () => void {
  let running = false;
  let again = false;

  async function run(): Promise<void> {
    running = true;
    try {
      do {
        again = false;
        await task();
      } while (again);
    } finally {
      running = false;
    }
  }

  return () => {
    if (running) again = true;
    else void run();
  };
}
