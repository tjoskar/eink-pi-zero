/**
 * The panel, buttons and LEDs: what an app calls. On a Pi it drives the
 * hardware directly (`driver/`); in mock mode (MOCK=1) a render writes
 * preview.png and the 'b' key presses every button.
 *
 * A frame goes through two stages, each one at a time: it is built (the JSX
 * rendered to a panel-sized canvas), then drawn. The frame handed to the draw
 * stage last is always the newest one asked for, and the draw stage draws
 * only the latest frame waiting for it. Every draw is a full refresh that
 * ends with the panel in deep sleep and its power off, and a refresh guard
 * keeps a buggy app from wearing out the panel (see `RefreshLimits`).
 */
import { clock } from "./clock.ts";
import { IS_MOCK } from "./env.ts";
import { Canvas, type RenderMode } from "./canvas/napi-canvas.ts";
import { render } from "./render.ts";
import type { JSXElement } from "./runtime/types.ts";
import { HEIGHT, WIDTH } from "./driver/epd.ts";
import { createMockPanel } from "./driver/mock-panel.ts";
import type { Frame, Panel } from "./driver/panel.ts";

/** Button press callback type */
export type ButtonCallback = () => void;

/**
 * How often the panel may refresh. A render that comes too soon waits; if
 * several wait, only the latest frame is drawn (a waiting Clear is kept and
 * drawn first). Reaching `perHour` means the app is stuck in a render loop:
 * the process logs an error, cleans up and exits with
 * `REFRESH_LOOP_EXIT_CODE`, which the systemd unit does not restart.
 */
export interface RefreshLimits {
  /** From the end of one render to the start of the next (ms). */
  minGapMs: number;
  perMinute: number;
  perHour: number;
}

export const DEFAULT_REFRESH_LIMITS: RefreshLimits = { minGapMs: 2000, perMinute: 3, perHour: 20 };

/** Exit code after a render loop (EX_TEMPFAIL). The unit sets RestartPreventExitStatus=75. */
export const REFRESH_LOOP_EXIT_CODE = 75;

/**
 * After a signal and the cleanup, how long the process may take to end by
 * itself (the app closing its connections once `stopped` resolves) before
 * the signal is raised again.
 */
export const STOP_GRACE_MS = 5_000;

export interface HardwareOptions {
  /**
   * Required: how the app's frames reach the panel, `mono` or `gray4` (see
   * `RenderMode`). Every frame from `show()` is built in this mode.
   */
  mode: RenderMode;
  /** Override some of `DEFAULT_REFRESH_LIMITS`. */
  refreshLimits?: Partial<RefreshLimits>;
}

/**
 * The panel, buttons and LEDs, from `initHardware()`. Use with `await using`.
 * Its functions can be passed on as callbacks (`clear: hardware.clear`).
 * Write your own object of this type to test app code without hardware.
 *
 * The Framework logs every frame that fails to build or draw. The promises
 * `show()`, `render()` and `clear()` return reject too, for an app that wants
 * to act on it, but an app may ignore them.
 */
export interface Hardware extends AsyncDisposable {
  /**
   * Show a frame: build it (render the element to an 800x480 canvas in the
   * render mode from `initHardware()`), then draw it on the panel. Call it
   * whenever what the app shows changed. Builds run one at a time, so the
   * frame drawn last is always from the last call: a `show()` during a build
   * replaces any frame still waiting to be built and is built once that build
   * ends. A build never waits for the draw.
   *
   * Resolves once this frame, or a newer one that replaced it, has been
   * drawn. Rejects if its build or draw fails.
   *
   * ```tsx
   * hardware.show(<App presses={presses} />);
   * ```
   */
  show: (frame: JSXElement) => Promise<void>;
  /**
   * Draw a canvas you built yourself (`new Canvas(800, 480, { mode })` and
   * `render()`, or `canvas.ctx`), in the canvas's own render mode. What the
   * canvas shows now is drawn, even if it changes while it waits. It takes its
   * turn after a `show()` still being built. Resolves like `show()`.
   */
  render: (canvas: Canvas) => Promise<void>;
  /**
   * Clear the panel: a white mono full refresh (normal init), logged as
   * `(clear)`. Counts as a render for the refresh guard. A Clear that has to
   * wait is never replaced by a frame: it is drawn first, then the latest
   * frame, so a Clear asked for before a `show()` is drawn before its frame.
   */
  clear: () => Promise<void>;
  /** Set the LED on `pin`: on, off, or blink until the next call. */
  setLed: (pin: number, state: boolean | "blink") => void;
  /** Call `callback` on every press of the button on `pin` (to ground; pull-up and debounce built in). */
  onButtonPress: (pin: number, callback: ButtonCallback) => void;
  /** Same as disposing: waits for a running render's deep sleep, then releases everything. */
  cleanup: () => Promise<void>;
  /**
   * Resolves when the app should stop: on SIGINT, SIGTERM or SIGHUP, or once
   * `cleanup()` is called. A long-running app awaits it, then closes what it
   * opened. On a signal the Framework cleans up by itself, then gives the
   * process `STOP_GRACE_MS` to end; if something still keeps it alive, the
   * signal is raised again, so the process always ends.
   *
   * ```tsx
   * await using hardware = await initHardware({ mode: "mono" });
   * hardware.show(<App />);
   * await hardware.stopped;
   * ```
   */
  stopped: Promise<void>;
}

/** What `HardwareController` needs from a panel: the real `Panel` or the mock one. */
export type PanelApi = Pick<Panel, "render" | "setLed" | "watchButton" | "release">;

/**
 * A built frame: a canvas's pixels (RGBA, ~1.5 MB) as they were when it was
 * handed over. At most three are held: the one drawing, the one waiting to
 * be drawn and a `render()` canvas waiting behind a build.
 */
type Built = { kind: "canvas"; rgba: Uint8ClampedArray; mode: RenderMode };

/** What the draw stage draws: a built frame or a Clear. */
type Request = Built | { kind: "clear" };

/** How often to use normal init instead of fast, counted in renders. */
const NORMAL_INIT_INTERVAL = 6;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

interface Waiter {
  resolve(): void;
  reject(err: unknown): void;
}

/** A request not drawn yet, and everyone waiting for it. */
interface Pending {
  request: Request;
  waiters: Waiter[];
}

/** A frame not built yet (or built already, by the app), and everyone waiting for it. */
interface Unbuilt {
  frame: JSXElement | Built;
  waiters: Waiter[];
}

class HardwareController {
  readonly #panel: PanelApi;
  readonly #mode: RenderMode;
  readonly #limits: RefreshLimits;
  readonly #stopping = new AbortController();
  #stopped: Promise<void> | null = null;
  /** `Hardware.stopped`: resolves on a signal or when cleanup starts. */
  readonly stopAsked = Promise.withResolvers<void>();

  /** The next frame to build: the latest one asked for during a build. */
  #unbuilt: Unbuilt | null = null;
  /** True while the build loop runs; cleared synchronously when it ends. */
  #isBuilding = false;

  /** Not drawn yet, in order: at most one Clear, then at most one canvas (the latest). */
  #queue: Pending[] = [];
  /** True while the draw loop runs; cleared synchronously when it ends. */
  #isDrawing = false;
  #drawing: Promise<void> = Promise.resolve();
  #renderCount = 0;
  #renderStarts: number[] = [];
  #lastRenderEnd = -Infinity;

  readonly #buttonCallbacks = new Map<number, ButtonCallback[]>();
  readonly #signalHandlers = new Map<NodeJS.Signals, () => void>();
  readonly #onExit = () => this.#panel.release();

  constructor(panel: PanelApi, mode: RenderMode, limits: RefreshLimits) {
    this.#panel = panel;
    this.#mode = mode;
    this.#limits = limits;
    // Last resort on any exit (also an uncaught error): drop power, no deep sleep.
    process.on("exit", this.#onExit);
    for (const signal of SIGNALS) {
      const handler = () => {
        console.log(`[hardware] ${signal}: stopping`);
        void this.stop().then(() => {
          // Our handler is gone, so raised again the signal ends the process.
          // Unref'd: a process that ends by itself in time ends at once.
          setTimeout(() => process.kill(process.pid, signal), STOP_GRACE_MS).unref();
        });
      };
      this.#signalHandlers.set(signal, handler);
      process.on(signal, handler);
    }
  }

  /** Build `frame` (unless it is built already), then draw it. */
  show(frame: JSXElement | Built): Promise<void> {
    if (this.#stopping.signal.aborted) {
      return Promise.reject(new Error("[hardware] already cleaned up"));
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      if (this.#unbuilt) {
        this.#unbuilt.frame = frame;
        this.#unbuilt.waiters.push(waiter);
      } else {
        this.#unbuilt = { frame, waiters: [waiter] };
      }
      if (!this.#isBuilding) void this.#buildLoop();
    });
  }

  /**
   * The one place frames are built and handed to the draw stage, one at a
   * time and in the order they were asked for, so the frame handed over last
   * is always the newest (two overlapping builds could finish out of order).
   * A build never waits for the draw: a frame built while the panel draws
   * replaces any frame still waiting to be drawn. A frame built already (a
   * canvas from `render()`) is handed over without waiting for anything when
   * no build runs.
   */
  async #buildLoop(): Promise<void> {
    this.#isBuilding = true;
    try {
      while (this.#unbuilt) {
        const { frame, waiters } = this.#unbuilt;
        this.#unbuilt = null;
        let built: Built;
        try {
          built = "rgba" in frame ? frame : await this.#build(frame);
        } catch (err) {
          console.error("[hardware] Failed to build the frame:", err);
          for (const w of waiters) w.reject(err);
          continue;
        }
        this.request(built).then(
          () => waiters.forEach((w) => w.resolve()),
          (err: unknown) => waiters.forEach((w) => w.reject(err)),
        );
      }
    } finally {
      // In the same tick as the loop's last check, like #drawLoop.
      this.#isBuilding = false;
    }
  }

  /** A panel-sized canvas in the app's render mode, with `element` rendered on it. */
  async #build(element: JSXElement): Promise<Built> {
    const canvas = new Canvas(WIDTH, HEIGHT, { mode: this.#mode });
    await render(element, canvas);
    return snapshot(canvas);
  }

  /** Hand a built frame or a Clear to the draw stage. */
  request(request: Request): Promise<void> {
    if (this.#stopping.signal.aborted) {
      return Promise.reject(new Error("[hardware] already cleaned up"));
    }
    return new Promise((resolve, reject) => {
      this.#enqueue(request, { resolve, reject });
      if (!this.#isDrawing) this.#drawing = this.#drawLoop();
    });
  }

  /**
   * A canvas replaces the waiting canvas, and its waiters wait for the new one.
   * A Clear is never replaced: it waits ahead of any canvas.
   */
  #enqueue(request: Request, waiter: Waiter): void {
    const same = this.#queue.find((p) => p.request.kind === request.kind);
    if (same) {
      same.request = request;
      same.waiters.push(waiter);
    } else if (request.kind === "clear") {
      this.#queue.unshift({ request, waiters: [waiter] });
    } else {
      this.#queue.push({ request, waiters: [waiter] });
    }
  }

  /** The one place renders start, so they never overlap. */
  async #drawLoop(): Promise<void> {
    this.#isDrawing = true;
    try {
      const { signal } = this.#stopping;
      while (this.#queue.length > 0 && !signal.aborted) {
        const wait = this.#msUntilAllowed();
        if (wait === "loop") return this.#stopRenderLoop();
        if (wait > 0) {
          await clock.sleep(wait, signal);
          continue; // a newer canvas or a Clear may have arrived meanwhile
        }

        const { request, waiters } = this.#queue.shift()!;
        const { frame, label } = this.#frame(request);
        this.#renderStarts.push(clock.now());
        try {
          await this.#panel.render(frame, signal);
          console.log(`[hardware] Render #${this.#renderCount} complete (${label})`);
          this.#renderCount++;
          for (const w of waiters) w.resolve();
        } catch (err) {
          if (!signal.aborted) {
            console.error(`[hardware] Render #${this.#renderCount} failed (${label}):`, err);
          }
          for (const w of waiters) w.reject(err);
        } finally {
          this.#lastRenderEnd = clock.now();
        }
      }
    } finally {
      // In the same tick as the loop's last check for a pending request (not
      // after an await), so a request right after always starts a new loop.
      this.#isDrawing = false;
    }
  }

  /**
   * The one place the init is chosen. A Clear is a white normal refresh. A
   * gray4 canvas is always a 4-gray refresh. For a mono canvas the first
   * render clears first, then 5 fast and 1 normal.
   */
  #frame(request: Request): { frame: Frame; label: string } {
    if (request.kind === "clear") {
      const white = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
      return { frame: { rgba: white, init: "normal" }, label: "clear" };
    }
    const { rgba, mode } = request;
    if (mode === "gray4") return { frame: { rgba, init: "gray4" }, label: "gray4" };

    const init = this.#renderCount % NORMAL_INIT_INTERVAL === 0 ? "normal" : "fast";
    const clearFirst = this.#renderCount === 0;
    return { frame: { rgba, init, clearFirst }, label: clearFirst ? `clear + ${init}` : init };
  }

  #msUntilAllowed(): number | "loop" {
    const now = clock.now();
    this.#renderStarts = this.#renderStarts.filter((t) => t > now - HOUR_MS);
    const { minGapMs, perMinute, perHour } = this.#limits;
    if (this.#renderStarts.length >= perHour) return "loop";
    let at = this.#lastRenderEnd + minGapMs;
    const lastMinute = this.#renderStarts.filter((t) => t > now - MINUTE_MS);
    if (lastMinute.length >= perMinute) {
      at = Math.max(at, lastMinute[lastMinute.length - perMinute] + MINUTE_MS);
    }
    return Math.max(0, at - now);
  }

  #stopRenderLoop(): void {
    const { perHour } = this.#limits;
    console.error(
      `[hardware] ${perHour} renders within an hour: the app looks stuck in a render loop. ` +
        `Exiting with code ${REFRESH_LOOP_EXIT_CODE}; restart it by hand once fixed.`,
    );
    // Not awaited: stop() waits for this draw loop to finish.
    void this.stop().finally(() => process.exit(REFRESH_LOOP_EXIT_CODE));
  }

  setLed(pin: number, state: boolean | "blink"): void {
    this.#panel.setLed(pin, state);
  }

  onButtonPress(pin: number, callback: ButtonCallback): void {
    const callbacks = this.#buttonCallbacks.get(pin);
    if (callbacks) {
      callbacks.push(callback);
      return;
    }
    this.#panel.watchButton(pin, () => {
      console.log(`[hardware] Button event on pin ${pin}`);
      for (const cb of this.#buttonCallbacks.get(pin) ?? []) {
        try {
          cb();
        } catch (err) {
          console.error("[hardware] Button callback error:", err);
        }
      }
    });
    // Only once watching works, so a failed subscription can be retried.
    this.#buttonCallbacks.set(pin, [callback]);
    console.log(`[hardware] Subscribed to button on pin ${pin}`);
  }

  /**
   * Stop rendering and release everything. A running render finishes its
   * current step, then its own deep sleep, before anything is released.
   */
  stop(): Promise<void> {
    this.#stopped ??= (async () => {
      console.log("[hardware] Cleaning up...");
      this.stopAsked.resolve();
      this.#stopping.abort(new Error("[hardware] render stopped: cleaning up"));
      const notDrawn = [
        ...(this.#unbuilt?.waiters ?? []),
        ...this.#queue.flatMap((p) => p.waiters),
      ];
      this.#unbuilt = null;
      this.#queue = [];
      for (const w of notDrawn)
        w.reject(new Error("[hardware] cleaned up before the frame was drawn"));
      await this.#drawing;
      this.#panel.release();
      process.off("exit", this.#onExit);
      for (const [signal, handler] of this.#signalHandlers) process.off(signal, handler);
      if (active === this) active = null;
    })();
    return this.#stopped;
  }
}

/** The one controller of this process: the GPIO lines can only be held once. */
let active: HardwareController | null = null;

/**
 * Take the panel, buttons and LEDs. Fails if another process holds the GPIO
 * lines, or if this process already has them (until `cleanup()`). Cleans up
 * on SIGINT, SIGTERM and SIGHUP by itself (see `Hardware.stopped`).
 *
 * ```tsx
 * await using hardware = await initHardware({ mode: "mono" });
 * await hardware.show(<App />);
 * ```
 */
export async function initHardware(options: HardwareOptions): Promise<Hardware> {
  if (active) throw new Error("[hardware] initHardware() was already called");
  const mode = options?.mode;
  if (mode !== "mono" && mode !== "gray4") {
    throw new Error(`[hardware] mode must be "mono" or "gray4", got ${mode}`);
  }
  const limits = { ...DEFAULT_REFRESH_LIMITS, ...options.refreshLimits };
  let panel: PanelApi;
  if (IS_MOCK) {
    panel = createMockPanel();
  } else {
    // Imported lazily, so mock mode never loads the FFI bridge.
    const { Panel } = await import("./driver/panel.ts");
    panel = new Panel();
  }
  const hw = new HardwareController(panel, mode, limits);
  active = hw;
  console.log(`[hardware] Ready (${mode})`);
  return {
    show: (frame) => mayBeIgnored(hw.show(frame)),
    render: (canvas) => {
      // Before the refresh guard, so a bad frame never waits or counts as a render.
      if (canvas.width !== WIDTH || canvas.height !== HEIGHT) {
        const error = new Error(
          `[hardware] the canvas is ${canvas.width}x${canvas.height}, the panel is ${WIDTH}x${HEIGHT}`,
        );
        console.error(error.message);
        return mayBeIgnored(Promise.reject(error));
      }
      // Captured as the canvas is at the call.
      return mayBeIgnored(hw.show(snapshot(canvas)));
    },
    clear: () => mayBeIgnored(hw.request({ kind: "clear" })),
    setLed: (pin, state) => hw.setLed(pin, state),
    onButtonPress: (pin, callback) => hw.onButtonPress(pin, callback),
    cleanup: () => hw.stop(),
    stopped: hw.stopAsked.promise,
    [Symbol.asyncDispose]: () => hw.stop(),
  };
}

/**
 * A built frame from `canvas`: a copy of its pixels as they are now, so it
 * can be drawn later while the canvas changes. No PNG: the driver takes RGBA.
 */
function snapshot(canvas: Canvas): Built {
  return { kind: "canvas", rgba: canvas.getImageData().data, mode: canvas.mode };
}

/**
 * `promise`, marked as handled: the Framework has logged its failure already,
 * so an app that ignores it gets no unhandled rejection. Awaiting it still
 * throws.
 */
function mayBeIgnored(promise: Promise<void>): Promise<void> {
  promise.catch(() => {});
  return promise;
}
