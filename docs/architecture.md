# E-Ink Pi Zero - Architecture & Design Decisions

> This document summarizes the design decisions made during development.
> It's intended for future AI agents and developers working on this project.

## Project Overview

This project renders a JSX-based UI to a **Waveshare 7.5" V2 e-ink display** (800x480 pixels) connected to a **Raspberry Pi Zero 2 W** running **64-bit Raspberry Pi OS**. Everything runs in Node; the Pi needs no Python.

### Key Technologies

| Component | Technology                                    | Reason                                       |
| --------- | --------------------------------------------- | -------------------------------------------- |
| UI Logic  | TypeScript + JSX                              | Type safety, declarative UI                  |
| Layout    | Yoga                                          | Flexbox, as in React Native                  |
| Canvas    | @napi-rs/canvas                               | Prebuilt binaries, no native compilation     |
| Hardware  | GPIO v2 and spidev ioctls through Koffi (FFI) | One Node process owns the panel, LED, button |
| Events    | MQTT (in the apps, not the Framework)         | External integration                         |
| Bundler   | esbuild (apps), tsgo (the Framework)          | Fast, simple, ESM output                     |

---

## Hardware access from Node

`packages/eink/src/driver/` talks to the kernel's character devices directly:

| File          | What it does                                                                     |
| ------------- | -------------------------------------------------------------------------------- |
| `syscalls.ts` | The only file that knows about FFI (Koffi): `ioctl`, `fcntl`, native memory      |
| `abi.ts`      | Kernel ABI constants for `<linux/gpio.h>` and `<linux/spi/spidev.h>`             |
| `gpio.ts`     | GPIO v2 chardev (`/dev/gpiochip0`): request lines, set/get, edge events          |
| `spi.ts`      | `/dev/spidev0.0`: mode 0, 8 bits, 4 MHz, transfers of at most 4096 bytes         |
| `epd.ts`      | The Waveshare 7.5" V2 command sequences (init, fast, 4-gray, clear, sleep)       |
| `panel.ts`    | Panel, LEDs and buttons together; `release()` turns everything off synchronously |
| `image.ts`    | RGBA pixels to the bytes the panel takes (1-bit or two 4-gray planes)            |

`hardware.ts` (above the driver) gives the app a handle from `initHardware({ mode })`, the one way to show a frame, clear, set an LED or watch a button; only one handle per process, since the GPIO lines can only be held once. It decides _when_ to build and draw: builds run one at a time (so the frame handed over last is the newest), draws never overlap, a refresh guard limits how often the panel refreshes, and cleanup (deep sleep, then power off) runs on SIGINT, SIGTERM and SIGHUP, after which `hardware.stopped` has resolved and the process gets 5 s to end before the signal is raised again; on exit the power is dropped without deep sleep. Every draw is a full refresh that ends with the panel in deep sleep and its power off.

`epd.ts` sends the same command/data sequences as Waveshare's Python driver (`epd7in5_v2.py`). Tests compare every sequence with recordings of that driver (`src/driver/__golden__/`) against a fake kernel (`syscalls.fake.ts`), so the driver is tested without a Pi.

The Pi user must be in the `gpio` and `spi` groups, and SPI must be enabled (`raspi-config nonint do_spi 0`). The full setup, with Node 26 and the reboot, is in `dashboard/README.md` (Pi setup).

---

## How we got here

1. **Pure Python with Pillow** (Waveshare's examples): drove the display, but no type safety, no component model and no way to test visual output.
2. **Node with `onoff`**: uses the deprecated sysfs interface (`/sys/class/gpio`), which does not exist on modern 64-bit Pi OS.
3. **Node with `gpioset`/`gpioget`** (libgpiod v2 CLI): `gpioset` holds a line until its process exits, so toggling DC between command and data meant starting and killing processes, with unreliable timing.
4. **Hybrid**: TypeScript rendered a PNG and sent it to a long-running Python daemon (gpiozero + spidev) over stdin. This worked for a long time, but every Pi needed Python packages from apt, and the panel was driven by two processes.
5. **Node via ioctl** (now): the same chardevs gpiozero uses, called from Node through Koffi. One process, no Python. The original Python app is on the `v1-python` branch; the hybrid daemon and the script that recorded the golden files are in git history (e.g. commit `76c6315`).

---

## File Structure

```
eink-pi-zero/
├── packages/eink/              # The Framework, @tjoskar/eink
│   ├── src/mod.ts              # Public API — re-exports everything
│   ├── src/driver/             # GPIO and SPI from Node (see above)
│   ├── fonts/                  # Font files (Noto Sans, Material Icons, etc.)
│   └── dist/                   # Built output (tsgo: JS + .d.ts)
├── examples/<name>/            # One package per Example
├── dashboard/                  # The Dashboard; dist/ is its esbuild bundle
├── scripts/                    # pi-deploy.sh, pack-eink.sh
├── test/                       # Snapshot test helpers
└── pnpm-workspace.yaml
```

---

## GPIO Configuration

### Button and LED (set by each app, e.g. `dashboard/main.tsx`)

| Function | GPIO Pin | Notes                                                |
| -------- | -------- | ---------------------------------------------------- |
| Button   | 21       | To ground, internal pull-up; falling edge, debounced |
| LED      | 13       | Active high; can blink                               |

An app may use any GPIO 0–27 except the panel's and SPI's (`assertAppPin` in `epd.ts`).

### E-Ink Display (fixed in `packages/eink/src/driver/epd.ts`)

| Function | GPIO Pin             |
| -------- | -------------------- |
| RST      | 17                   |
| DC       | 25                   |
| BUSY     | 24                   |
| PWR      | 18                   |
| CS       | 8 (SPI0 CE0, kernel) |

---

## Mock Mode

For development on macOS (or any non-Pi system):

```bash
pnpm --filter hello-world dev  # Automatically sets MOCK=1
```

In mock mode:

- A render writes `preview.png` instead of driving the panel (the only place a frame is encoded to PNG)
- Press `'b'` to simulate a button press
- No GPIO/SPI calls are made

---

## Rendering Flow

1. **TypeScript** describes the UI with JSX and hands it to **`hardware.show(<App />)`** (on the handle from `initHardware({ mode })`)
2. **The build stage** in `hardware.ts` builds one frame at a time: a new 800x480 canvas in the app's render mode, then `render(element, canvas)`. A `show()` during a build replaces any frame still waiting to be built and is built after it, so the frame handed to the draw stage last is always the newest. Building never waits for the draw. (`hardware.render(canvas)`, for a canvas the app built itself, takes the same turn without the build.) Noto Sans registers itself before the first `render()`, Material Icons at the first `<Icon>`
3. **`render()`** resolves the components (async ones may fetch), lets the **layout engine** (Yoga) compute flexbox positions and draws the elements with **Canvas** (@napi-rs/canvas), in `mono` or `gray4` render mode
4. **The draw stage** copies the built canvas's pixels (RGBA, `getImageData()`) right away, then waits for the refresh guard; only the latest frame waiting is drawn. A frame that fails to build or draw is logged, and its `show()` rejects
5. **`hardware.ts`** picks the init, in one place: `gray4` is always a 4-gray init; for `mono` the first render clears with a normal init, then fast with a normal init every 6th render. A `hardware.clear()` is a white mono refresh with a normal init; one that waits is drawn before the latest frame, never replaced by it
6. **`panel.ts`** converts the RGBA pixels to panel bytes (`image.ts`) before waking the panel, then runs the init, the optional Clear and the refresh, and stops between those steps once cleanup has started
7. **`epd.ts`** powers the panel on, runs that init, sends the frame over SPI, waits for BUSY and puts the panel into deep sleep with its power off
