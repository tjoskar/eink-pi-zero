/**
 * Hello World with button example - Main entry point.
 *
 * Demonstrates:
 * - JSX rendering to e-ink display
 * - Button handling (real GPIO or mock keyboard)
 * - LED control: each press toggles the LED
 */
import { renderApp } from "./app.tsx";
import { initHardware, registerFont, fontPath, IS_MOCK, type Hardware } from "@tjoskar/eink";
import { once } from "node:events";

/** GPIO pin for the button */
const BUTTON_PIN = 21;

/** GPIO pin for the LED */
const LED_PIN = 13;

// Application state
let buttonPresses = 0;

/**
 * Update the LED and the display with current state. A press during a render
 * is not lost: the Framework draws the latest canvas once the panel is free.
 */
async function updateDisplay(hardware: Hardware): Promise<void> {
  try {
    // Off at start, on after the first press, off after the second, ...
    hardware.setLed(LED_PIN, buttonPresses % 2 === 1);

    const canvas = await renderApp({
      buttonPresses,
      lastUpdate: new Date(),
    });
    await hardware.render(canvas);
    console.log("Display updated successfully");
  } catch (error) {
    console.error("Failed to update display", error);
  }
}

/**
 * Handle button press.
 */
function handleButtonPress(hardware: Hardware): void {
  buttonPresses++;
  console.log(`Button pressed (total: ${buttonPresses})`);

  // Update display immediately
  void updateDisplay(hardware);
}

/**
 * Main entry point.
 */
async function main(): Promise<void> {
  // Register fonts before rendering - required for Pi Zero which has no system fonts
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");

  // Take the panel, button and LED
  await using hardware = await initHardware();

  // Set up button handler
  hardware.onButtonPress(BUTTON_PIN, () => handleButtonPress(hardware));

  // Initial display update
  await updateDisplay(hardware);

  console.log("Application started");

  if (IS_MOCK) console.log("Mock mode: press 'b' for the button; renders go to ./preview.png");

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")]);
}

await main();
