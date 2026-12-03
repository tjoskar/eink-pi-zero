/**
 * The panel in mock mode (MOCK=1), for development without a Pi: a render
 * writes preview.png, the 'b' key presses every button, and an LED change is
 * logged. Puts stdin in raw mode for the 'b' key, so Ctrl+C is handled here.
 */
import { writeFile } from "node:fs/promises";
import { PNG } from "pngjs";
import { quantizeGray4 } from "../gray4.ts";
import type { PanelApi } from "../hardware.ts";

/** A gray4 frame as the panel shows it: every pixel at its nearest level. */
function asPanelShows(png: Uint8Array): Uint8Array {
  const image = PNG.sync.read(Buffer.from(png));
  quantizeGray4(image.data);
  return PNG.sync.write(image);
}

export function createMockPanel(): PanelApi {
  const buttons: (() => void)[] = [];
  const onKey = (key: string) => {
    // Ctrl+C: restore the terminal and emit SIGINT locally, so the normal
    // signal handling runs full cleanup (process.emit, not process.kill(0),
    // so a parent like tsx --watch is not signalled before cleanup is done).
    if (key === "\u0003") {
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.emit("SIGINT");
      return;
    }
    if (key.toLowerCase() === "b") {
      console.log("[hardware] Mock button pressed (keyboard 'b')");
      for (const press of buttons) press();
    }
  };
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", onKey);
  process.stdin.resume();
  console.log("[hardware] Mock mode - press 'b' to simulate a button press");

  return {
    async render(frame) {
      const mode = frame.init === "gray4" ? "gray4" : "mono";
      await writeFile("preview.png", mode === "gray4" ? asPanelShows(frame.png) : frame.png);
      console.log(`[hardware] Mock render (${mode}): preview.png`);
    },
    setLed(pin, state) {
      console.log(
        `[hardware] Mock LED pin ${pin}: ${state === "blink" ? "BLINK" : state ? "ON" : "OFF"}`,
      );
    },
    watchButton(_pin, onPress) {
      buttons.push(onPress);
    },
    release() {
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdin.off("data", onKey);
      process.stdin.pause();
    },
  };
}
