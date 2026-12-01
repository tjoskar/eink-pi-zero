/** A time as `HH:MM` (24-hour, zero-padded) in the Pi's time zone. */
export const formatTime = (d: Date): string =>
  d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });
