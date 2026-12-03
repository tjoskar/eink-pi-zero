/**
 * The Devices: everything Home Assistant publishes about them, and the engine
 * heater's button. `main.tsx` hands each MQTT message on the Devices' topics
 * to `message()` and each button press to `press()`, and renders when they
 * say what is shown changed; the view (`devices.tsx`) draws `items()`.
 *
 * Home Assistant owns every Device's state. A Confirmed state (`on`/`off`, in
 * any case) arrives retained on `controlpanel/statechange/<device>`, an End
 * time (ISO-8601; empty clears it) on `controlpanel/end_time/<device>`.
 *
 * The engine heater's button publishes a Request that toggles its Confirmed
 * state (none yet counts as off) and starts a Pending: the display and LED
 * show the requested state at once, the LED blinks. A matching Confirmed state
 * within 15 s ends the Pending (LED steady, no extra render); otherwise LED and
 * display revert to the last Confirmed state and a "no answer" mark shows
 * until the next Confirmed state arrives. An Auto-off is simply a Confirmed
 * state `off` that no Request asked for.
 */
import { formatTime } from "../../format.ts";

const STATECHANGE_PREFIX = "controlpanel/statechange/";
const END_TIME_PREFIX = "controlpanel/end_time/";

/**
 * The topics to subscribe to for the Devices: their Confirmed states and End
 * times. The engine heater's Request topic lies under the first, so the
 * Dashboard's own Requests come back to it; no Device has that topic, so
 * `message()` ignores them.
 */
export const DEVICE_TOPICS = [`${STATECHANGE_PREFIX}#`, `${END_TIME_PREFIX}#`];

const ENGINE_HEATER = "engine_heater";
const ENGINE_HEATER_REQUEST_TOPIC = `${STATECHANGE_PREFIX}request/${ENGINE_HEATER}`;

/** How long a Request stays Pending without an answer before it reverts. */
const PENDING_TIMEOUT_MS = 15_000;

/** The Devices in the order they are shown; `name` is the last part of their topics. */
const DEVICES = [
  { name: "washing_machine", label: "Washing Machine", icon: "local_laundry_service" },
  { name: "dryer", label: "Dryer", icon: "laundry" },
  { name: "dishwasher", label: "Dishwasher", icon: "flatware" },
  { name: "printer", label: "3D Printer", icon: "view_in_ar" },
  { name: ENGINE_HEATER, label: "Engine Heater", icon: "directions_car" },
  { name: "bike_charger", label: "Bike Charger", icon: "electric_bike" },
];

/** Each topic a Device listens to, and what arrives on it. */
const ROUTES = new Map<string, { name: string; kind: "confirmed" | "endTime" }>(
  DEVICES.flatMap(({ name }) => [
    [`${STATECHANGE_PREFIX}${name}`, { name, kind: "confirmed" }],
    [`${END_TIME_PREFIX}${name}`, { name, kind: "endTime" }],
  ]),
);

/** LED output: steady on/off, or blinking while a Request is Pending. */
export type LedState = boolean | "blink";

/** One Device as the Device column draws it. */
export interface DeviceItem {
  label: string;
  icon: string;
  /** The requested state while Pending, else the Confirmed state. */
  on: boolean;
  /** A Request got no answer; shown until the next Confirmed state or Request. */
  noAnswer: boolean;
  /** The End time as `HH:MM` local time; only while the Device is shown as on. */
  endTime?: string;
}

interface Device {
  label: string;
  icon: string;
  /** The Confirmed state; off until Home Assistant reports one. */
  confirmed: boolean;
  noAnswer: boolean;
  /** Kept while the Device is off too, since retained messages arrive in any order. */
  endTime?: Date;
}

export type Devices = ReturnType<typeof createDevices>;

export function createDevices(deps: {
  /** Publish a Request (`on`/`off`) to Home Assistant. */
  publish: (topic: string, payload: "on" | "off") => void;
  /** Set the engine heater's LED. */
  setLed: (state: LedState) => void;
  /** Render now: a Request's Pending or its revert is shown without delay. */
  render: () => void;
}) {
  const devices = new Map<string, Device>(
    DEVICES.map(({ name, label, icon }) => [
      name,
      { label, icon, confirmed: false, noAnswer: false },
    ]),
  );
  /** The engine heater's Request while it is Pending: the requested state and its revert. */
  let pending: { on: boolean; timer: ReturnType<typeof setTimeout> } | undefined;
  // Unknown until the first command, so that one is always sent.
  let led: LedState | null = null;
  let disposed = false;

  const get = (name: string): Device => devices.get(name)!;
  const update = (name: string, change: Partial<Device>): void => {
    devices.set(name, { ...get(name), ...change });
  };

  function item(name: string): DeviceItem {
    const device = get(name);
    const on = name === ENGINE_HEATER && pending ? pending.on : device.confirmed;
    return {
      label: device.label,
      icon: device.icon,
      on,
      noAnswer: device.noAnswer,
      endTime: on && device.endTime ? formatTime(device.endTime) : undefined,
    };
  }

  function setLed(state: LedState): void {
    if (state === led) return;
    led = state;
    deps.setLed(state);
  }

  /**
   * A Confirmed state arrived. It clears the no-answer mark and ends a Pending
   * it answers; one that does not answer the Request (say a redelivered
   * retained state) leaves the Pending running. A Device that turns off has
   * finished, so its End time goes, so it does not show at its next run even
   * if Home Assistant's empty End time is lost. Renders when the shown state
   * or the no-answer mark changed.
   */
  function confirmed(name: string, payload: string): boolean {
    const value = payload.toLowerCase();
    if (value !== "on" && value !== "off") return false;
    const on = value === "on";

    const device = get(name);
    const before = item(name);
    if (device.confirmed !== on) console.log(`${device.label}: ${on ? "ON" : "OFF"}`);
    update(name, { confirmed: on, noAnswer: false, endTime: on ? device.endTime : undefined });
    if (name === ENGINE_HEATER) {
      if (pending?.on === on) {
        clearTimeout(pending.timer);
        pending = undefined;
      }
      if (!pending) setLed(on);
    }
    const after = item(name);
    return before.on !== after.on || before.noAnswer !== after.noAnswer;
  }

  /**
   * An End time arrived; an empty or unreadable one clears it.
   *
   * Renders only when an End time appears where none was shown (the Device
   * is shown as on), so the time appears even if it arrives after the
   * Device's own render. A changed End time waits for the next render: a
   * finishing estimate may be updated often, and each update must not
   * refresh the panel. So a changed or cleared End time can stay on the panel
   * until the next scheduled render (hourly, none between 00:00 and 05:00).
   *
   * An End time for a Device that is off is kept. If Home Assistant's empty
   * payload is lost and the Dashboard restarts, a stale End time therefore
   * shows at the Device's next run until Home Assistant publishes a new one.
   */
  function endTime(name: string, payload: string): boolean {
    const time = new Date(payload);
    const before = item(name);
    update(name, { endTime: Number.isNaN(time.getTime()) ? undefined : time });
    return before.endTime === undefined && item(name).endTime !== undefined;
  }

  /** The Request got no answer: back to the Confirmed state, with the no-answer mark. */
  function revert(): void {
    pending = undefined;
    update(ENGINE_HEATER, { noAnswer: true });
    setLed(get(ENGINE_HEATER).confirmed);
    deps.render();
  }

  return {
    /**
     * Store an MQTT message (payload trimmed). Returns true if what is shown
     * changed; the caller schedules that render. Topics that are not a
     * Device's, payloads that are not a state, and messages after disposing
     * are ignored.
     */
    message(topic: string, payload: string): boolean {
      const route = ROUTES.get(topic);
      if (!route || disposed) return false;
      return route.kind === "confirmed"
        ? confirmed(route.name, payload)
        : endTime(route.name, payload);
    },

    /**
     * The engine heater's button: publish a Request, show it at once and
     * render. Ignored while a Request is Pending, or after disposing.
     */
    press(): void {
      if (pending || disposed) return;
      const on = !get(ENGINE_HEATER).confirmed;
      console.log(`Button: Engine Heater Request → ${on ? "ON" : "OFF"}`);
      deps.publish(ENGINE_HEATER_REQUEST_TOPIC, on ? "on" : "off");
      setLed("blink");
      update(ENGINE_HEATER, { noAnswer: false });
      pending = { on, timer: setTimeout(revert, PENDING_TIMEOUT_MS) };
      deps.render();
    },

    /** The Device column's content, in order. */
    items(): DeviceItem[] {
      return DEVICES.map(({ name }) => item(name));
    },

    [Symbol.dispose](): void {
      disposed = true;
      clearTimeout(pending?.timer);
    },
  };
}
