/**
 * Hello World with button example - Main entry point.
 *
 * Demonstrates:
 * - JSX rendering to e-ink display
 * - Button handling (real GPIO or mock keyboard)
 * - LED control: each press toggles the LED
 */
import { initHardware, IS_MOCK } from "@tjoskar/eink";
import { once } from "node:events";
import { App } from "./app.tsx";

/** GPIO pin for the button */
const BUTTON_PIN = 21;

/** GPIO pin for the LED */
const LED_PIN = 13;

await using hardware = await initHardware({ mode: "mono" });

let buttonPresses = 0;

/**
 * Show the current state. The Framework builds one frame at a time and draws
 * the newest, so a press during a render is drawn right after it, never lost.
 */
function update(): void {
  // Off at start, on after the first press, off after the second, ...
  hardware.setLed(LED_PIN, buttonPresses % 2 === 1);
  void hardware.show(<App buttonPresses={buttonPresses} lastUpdate={new Date()} />);
}

hardware.onButtonPress(BUTTON_PIN, () => {
  buttonPresses++;
  console.log(`Button pressed (total: ${buttonPresses})`);
  update();
});
update();

console.log("Application started");
if (IS_MOCK) console.log("Mock mode: press 'b' for the button; renders go to ./preview.png");

await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);
