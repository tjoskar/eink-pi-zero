# E-Ink Dashboard Framework

A TSX framework for rendering e-ink dashboards on Raspberry Pi Zero 2 W.

Build declarative UI components with JSX, get type safety and snapshot testing, and render them to a Waveshare 7.5" e-ink display. No headless browser needed, rendering takes milliseconds.

<img src="eink-dashboard.jpg" alt="E-ink dashboard in an IKEA frame showing weather, electricity prices, weekly menu, and device status" width="600" />

## Hardware Guide

Want to build your own? My guide [How to build an E-Ink Dashboard](https://tjoskar.dev/posts/2025-11-02-eink-pi/) walks you through everything, from the hardware and wiring to deploying your own app. If the guide or code is useful to you, feel free to send a small donation my way, thanks: https://buymeacoffee.com/tjoskar

## Quick Start

```bash
mise install   # Node and pnpm, versions from mise.toml
pnpm install

# Copy environment config
cp .env.example .env

# Run hello-world in mock mode
pnpm --filter hello-world dev
```

This renders `preview.png` in `examples/hello-world/`. Open it to see the output.

## Repository layout

```
packages/eink/      the Framework, @tjoskar/eink (with its fonts/)
examples/<name>/    one package per Example
dashboard/          my own Dashboard
```

Examples and the Dashboard depend on `"@tjoskar/eink": "workspace:*"` and import only its public API, never each other.

## Examples

The repo includes several examples to get you started:

- `examples/hello-world/` — Minimal example, renders text to the display
- `examples/fancy-hello-world/` — A more fancy hello world with an image, in the 4-gray render mode
- `examples/hello-world-with-button/` — Adds a physical button interaction
- `examples/fetch-example-openweather/` — Fetches weather data and renders it
- `examples/mqtt-device-status/` — Listens for MQTT events and updates the display
- `dashboard/` — A complete personal dashboard with weather, electricity prices, indoor climate, garbage collection, and device status. See it as a reference for how to build a complete app, but you'll want to create your own to match your setup.

## Hello World

```tsx
export function App() {
  return (
    <view width={800} height={480} padding={40} direction="column" gap={20} background="white">
      <view direction="column" gap={8}>
        <text size={48} weight="bold">
          Hello World!
        </text>
      </view>
    </view>
  );
}
```

## Creating Your Own App

`@tjoskar/eink` is not on npm yet. Until it is, clone the repo and copy an Example folder, e.g. `examples/hello-world/` to `examples/my-app/`, and rename it in its `package.json`. JSX works through the automatic runtime; the repo's `tsconfig.json` sets

```json
"jsx": "react-jsx",
"jsxImportSource": "@tjoskar/eink"
```

```tsx
// examples/my-app/main.tsx
import { initHardware } from "@tjoskar/eink";

function App() {
  return (
    <view width={800} height={480} padding={40} background="white">
      <text size={48} weight="bold">
        Hello from e-ink!
      </text>
    </view>
  );
}

await using hardware = await initHardware({ mode: "mono" });
await hardware.show(<App />);
```

`initHardware()` takes the panel; `mode` is the render mode, `mono` (black and white) or `gray4` (four grays, newer panels only). `hardware.show()` renders the element to an 800x480 canvas and draws it. Call it again whenever what the app shows changes: the Framework builds one frame at a time and always draws the newest. A long-running app (one with a button or MQTT, see the Examples) ends with `await hardware.stopped;`, which resolves on Ctrl+C or when systemd stops it; the panel is put to sleep by itself.

To render without the panel (a snapshot test, a PNG), use the lower-level `render(element, canvas)` on a `new Canvas(800, 480, { mode })`; `hardware.render(canvas)` draws such a canvas.

Text is drawn in Noto Sans at 16px unless it sets `font` or `size`; set them on each `<text>` that needs another. Noto Sans and the icon font register themselves; register any other font with `registerFont(file, family)` before rendering with it.

Run it:

```bash
pnpm install
pnpm --filter my-app dev
```

## Deploy to Raspberry Pi

Apps are built on your computer; the Pi only needs Node.

```bash
pnpm pi:deploy dashboard pi@raspberrypi.local
```

This builds the app, packs it with its production dependencies for linux/arm64 and rsyncs it to `~/eink/<app>/` on the Pi. An app with a systemd user unit (`<app>/eink-<app>.service`) is installed and restarted; for the others the script prints the start command. Settings go in a gitignored `<app>/.env.pi`, copied to the Pi as `.env` (see the app's `.env.example`).

One-time Pi setup is in [dashboard/README.md](dashboard/README.md#pi-setup).

## Prerequisites

- **Node.js** >= 26
- **pnpm**
- **Raspberry Pi Zero 2 W** with 64-bit Raspberry Pi OS
- **Waveshare 7.5" V2 e-ink display** (800x480), or another Waveshare display with minor adjustments

For local development, you only need Node.js and pnpm. [mise](https://mise.jdx.dev) installs the versions pinned in `mise.toml`.

## Why TSX?

I started this project in Python (the original code is on the `v1-python` branch). Python works well for this kind of project, but I found the imperative drawing style hard to maintain:

```python
draw.text((100, 100), "Hello World", font=font, fill=0)
```

With TSX, components are declarative and composable. You don't think about absolute coordinates, you get full type safety, and you can write snapshot tests to catch visual regressions.

The tradeoff used to be hardware access: Python has better GPIO and SPI libraries on the Pi, so for a while a small Python daemon drove the panel, button and LED. Now Node talks to the kernel's GPIO and SPI devices directly (ioctl calls through [Koffi](https://koffi.dev)), so the Pi only needs Node.

## Releasing `@tjoskar/eink`

Versions are set by hand and published from a tag:

1. On `main`, add the release to `packages/eink/CHANGELOG.md` and run `pnpm -C packages/eink version <x.y.z> --no-git-tag-version`.
2. Commit, then tag and push: `git tag eink-v<x.y.z> && git push origin main eink-v<x.y.z>`.

3. Approve the staged version with 2FA: `npm stage list @tjoskar/eink`, then `npm stage approve <stage-id>` (or approve it on npmjs.com).

The [release workflow](.github/workflows/release.yml) runs CI, checks that the tag matches the version, packs the package, checks the tarball and stages it on npm with provenance (trusted publishing, no token). The trusted publisher may only stage, so nothing reaches npm until a maintainer approves it. Versions below `1.0.0` run the whole workflow with `npm stage publish --dry-run`. To check the tarball locally: `scripts/pack-eink.sh eink-v<x.y.z>`.

## License

MIT

The Dashboard's weather comes from [SMHI open data](https://www.smhi.se/data/oppna-data) (CC BY 4.0) and its UV index from [Open-Meteo.com](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
