/**
 * The Device model: a Device's Confirmed state, its Pending Request and its
 * End time in one value, changed only by the pure functions below. Each
 * returns a new Device; the caller stores it and decides whether to render.
 */

export interface Device {
  label: string;
  icon: string;
  /** The Confirmed state; off until Home Assistant reports one. */
  confirmed: boolean;
  /** The requested state while a Request is Pending. */
  pending?: boolean;
  /** A Request got no answer; shown until the next Confirmed state. */
  noAnswer?: boolean;
  /** When the running Device is expected to finish; shown only while on. */
  endTime?: Date;
}

/** One stored Device, read and replaced. */
export interface DeviceCell {
  get(): Device;
  set(device: Device): void;
}

/** What the display shows: the requested state while Pending, else the Confirmed state. */
export const shownOn = (device: Device): boolean => device.pending ?? device.confirmed;

/** The End time shows only while the Device is shown as on (see `deviceItems`). */
const showsEndTime = (device: Device): boolean => shownOn(device) && device.endTime !== undefined;

/**
 * A Confirmed state arrived. It clears the no-answer mark and ends a Pending
 * it answers; one that does not answer the Request (say a redelivered retained
 * state) leaves the Pending running. A Device that turns off has finished, so
 * its End time goes, so it does not show at its next run even if Home
 * Assistant's empty End time is lost.
 */
export function confirm(device: Device, on: boolean): Device {
  return {
    ...device,
    confirmed: on,
    pending: device.pending === on ? undefined : device.pending,
    noAnswer: false,
    endTime: on ? device.endTime : undefined,
  };
}

/** A Request was sent: show the requested state until it is answered. */
export function request(device: Device, on: boolean): Device {
  return { ...device, pending: on, noAnswer: false };
}

/** The Request got no answer: back to the Confirmed state, with the no-answer mark. */
export function revert(device: Device): Device {
  return { ...device, pending: undefined, noAnswer: true };
}

/** Store an End time; undefined clears it. Kept while the Device is off too. */
export function withEndTime(device: Device, endTime: Date | undefined): Device {
  return { ...device, endTime };
}

/**
 * Whether a change of state or Request must be rendered: the shown state or
 * the no-answer mark changed.
 */
export function shownChanged(before: Device, after: Device): boolean {
  return shownOn(before) !== shownOn(after) || Boolean(before.noAnswer) !== Boolean(after.noAnswer);
}

/**
 * Whether a new End time must be rendered: only when one appears where none
 * was shown. A changed or cleared End time waits for the next render, since a
 * finishing estimate may be updated often. Like the view, this goes by the
 * shown state: an End time under an icon shown as off would not show.
 */
export function endTimeAppeared(before: Device, after: Device): boolean {
  return !showsEndTime(before) && showsEndTime(after);
}

/** One Device as the Device column draws it. */
export interface DeviceItem {
  label: string;
  icon: string;
  on: boolean;
  noAnswer: boolean;
  /** The End time as `HH:MM` local time, when it shows. */
  endTime?: string;
}

const formatTime = (d: Date) =>
  d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });

/** The Device column's content, in order. */
export function deviceItems(devices: Iterable<Device>): DeviceItem[] {
  return Array.from(devices, (device) => ({
    label: device.label,
    icon: device.icon,
    on: shownOn(device),
    noAnswer: Boolean(device.noAnswer),
    endTime: shownOn(device) && device.endTime ? formatTime(device.endTime) : undefined,
  }));
}
