/**
 * The panel in mock mode (MOCK=1), for development without a Pi: a render
 * writes preview.png, the 'b' key presses every button, and an LED change is
 * logged. Puts stdin in raw mode for the 'b' key, so Ctrl+C is handled here.
 * The only place a frame is encoded to PNG.
 */
import { createCanvas, ImageData } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";
import { quantizeGray4 } from "../gray4.ts";
import type { PanelApi } from "../hardware.ts";
import { HEIGHT, WIDTH } from "./epd.ts";
import type { Frame } from "./panel.ts";

/**
 * The frame as preview.png: a mono frame as drawn, a gray4 frame as the
 * panel shows it (every pixel at its nearest level). The frame is not changed.
 */
function preview(frame: Frame): Buffer {
  const { rgba } = frame;
  let pixels: Uint8ClampedArray;
  if (frame.init === "gray4") {
    pixels = new Uint8ClampedArray(rgba); // a copy
    quantizeGray4(pixels);
  } else {
    pixels = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length);
  }
  const canvas = createCanvas(WIDTH, HEIGHT);
  canvas.getContext("2d").putImageData(new ImageData(pixels, WIDTH, HEIGHT), 0, 0);
  return canvas.toBuffer("image/png");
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
      await writeFile("preview.png", preview(frame));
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
