/**
 * True if running in mock mode (MOCK=1): `initHardware()` then uses a mock
 * panel that writes preview.png instead of driving the hardware.
 */
export const IS_MOCK = process.env.MOCK === "1";
