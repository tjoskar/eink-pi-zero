/**
 * Engine heater — button Requests against Home Assistant's Confirmed state.
 *
 * Home Assistant owns the heater state. A press publishes a Request that
 * toggles the Confirmed state (none yet counts as off) and starts a Pending:
 * the display and LED show the requested state at once, the LED blinks.
 * A matching Confirmed state within 15 s ends the Pending (LED steady, no
 * extra render); otherwise LED and display revert to the last Confirmed state
 * and a "no answer" mark shows until the next Confirmed state arrives.
 */

import { type DeviceCell, confirm, request, revert, shownChanged } from "./device.ts";

/** LED output: steady on/off, or blinking while a Request is Pending. */
export type LedState = boolean | "blink";

const PENDING_TIMEOUT_MS = 15_000;

/**
 * The heater's policy: the Pending timeout, the LED and publishing the
 * Request. Its Confirmed state and Pending live in the Device model
 * (`device.ts`), read and stored through `device`.
 */
export function createEngineHeater(deps: {
  /** Publish a Request (`on`/`off`) to Home Assistant. */
  publish: (payload: "on" | "off") => void;
  setLed: (state: LedState) => void;
  /** The stored engine heater Device. */
  device: DeviceCell;
  /** Re-render the display now. */
  render: () => void;
}) {
  const { device } = deps;
  // Unknown until the first command, so that one is always sent.
  let led: LedState | null = null;
  let disposed = false;
  // Runs while a Request is Pending.
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;

  function setLed(state: LedState) {
    if (state === led) return;
    led = state;
    deps.setLed(state);
  }

  function noAnswer() {
    pendingTimer = undefined;
    device.set(revert(device.get()));
    setLed(device.get().confirmed);
    deps.render();
  }

  return {
    /** Button press. Ignored while a Request is Pending, or after disposing. */
    press() {
      if (pendingTimer || disposed) return;
      const requested = !device.get().confirmed;
      deps.publish(requested ? "on" : "off");
      setLed("blink");
      device.set(request(device.get(), requested));
      pendingTimer = setTimeout(noAnswer, PENDING_TIMEOUT_MS);
      deps.render();
    },

    /**
     * A Confirmed state arrived. Returns true if the display must be
     * re-rendered; the caller schedules that render.
     */
    confirmed(on: boolean): boolean {
      const before = device.get();
      const after = confirm(before, on);
      device.set(after);
      // Still Pending: not an answer to our Request (e.g. a redelivered retained state).
      if (after.pending !== undefined) return false;
      clearTimeout(pendingTimer);
      pendingTimer = undefined;
      setLed(on);
      return shownChanged(before, after);
    },

    [Symbol.dispose]() {
      disposed = true;
      clearTimeout(pendingTimer);
      pendingTimer = undefined;
    },
  };
}
