# Changelog

All notable changes to `@tjoskar/eink` are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- A frame reaches the panel faster: the Framework hands the driver the canvas's pixels (RGBA) instead of encoding them to PNG and decoding them again in JavaScript. Only mock mode encodes a PNG, for `preview.png`. A frame waiting to be drawn now takes about 1.5 MB of memory instead of the size of its PNG. `pngjs` is no longer a dependency.

## [2.0.0] - 2026-12-03

### Added

- `Canvas.ctx`: the standard Canvas 2D context, for drawing directly on a canvas. On a `gray4` canvas, draw images with `Canvas.drawImage()`, which dithers them; `ctx.drawImage()` does not.
- `hardware.show(<App />)`: build a frame (render the element to an 800x480 canvas in the app's render mode) and draw it. Builds run one at a time, so the frame drawn last is always from the last `show()`, even when an older build (say one that fetches) is slower: a `show()` during a build replaces any frame still waiting to be built and is built once that build ends. A build never waits for the draw. Apps no longer create a canvas or avoid overlapping builds themselves.
- `hardware.stopped`: resolves on SIGINT, SIGTERM or SIGHUP (or once `cleanup()` is called), so a long-running app ends with `await hardware.stopped;` instead of racing `once(process, …)` for each signal.
- The Framework logs every frame that fails to build or draw. The promises from `show()`, `render()` and `clear()` still reject, but an app may ignore them without an unhandled rejection.
- The fonts that ship with the Framework register themselves: Noto Sans (the default font) before the first `render()`, Material Icons the first time an `<Icon>` is used. Apps and snapshot tests no longer need `registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans")` or `registerIconFont()`; a font the app registers under either family is kept.
- `setCacheStore()` and `memoryCacheStore()`: tests can keep every `createCache()` cache in memory, like `setRequest()` does for requests, instead of writing to `.cache/`. `setCacheStore()` returns a function that puts the previous store back.

### Fixed

- `<text>` without `size` is now one line tall at the default font size (16 × 1.2, rounded up), like a `<text>` with `size`. Before, it got height 0, so the next element in a column was drawn on top of it.
- Drawing state (font, colors, line width, text alignment and baseline) no longer leaks from one element to the next. Before, a `<linechart>`'s axis labels sat higher when no `<text>` had been drawn before it, since `<text>` left the text baseline at `middle`. The labels are now always drawn as they were after a `<text>`, and x-axis labels are centred under their data point (they were offset 10 px to the left).
- A `clearDisplay()` that had to wait for the refresh guard is no longer dropped when `renderToDisplay()` is called before it is drawn. Before, the newer frame replaced it and the Clear's promise resolved although the panel was never cleared. Now the Clear is drawn first, then the latest frame, and each promise resolves once its own refresh is done.
- A panel stuck BUSY no longer doubles the time cleanup takes. After the 30 s BUSY timeout the panel's power is cut at once, without the deep-sleep commands (the panel could not acknowledge them). Before, deep sleep waited for BUSY another 30 s, so a render or a stop could take over a minute.
- A `color` or `background` is only looked up among the palette's own color names. Before, a name on `Object.prototype` such as `"constructor"` resolved to a function instead of being passed on as a CSS color.
- `createCache().read()` returns cached `0`, `""` and `false`. Before, it treated them as missing and returned `null`.
- `fetchJson()` with both `timeout` and `signal` aborts on whichever comes first. Before, the timeout replaced the caller's signal, which then had no effect.
- A `<linechart>` with one data point, `yLabelCount={1}` or one x label draws the point or label at the start (left, or bottom for a y label). Before, it divided by zero and drew nothing. With `xLabels={[]}` the chart uses its full height instead of keeping an empty 20 px label row.

### Changed

- `Canvas.drawImage()` reads the file on every call. Before, each canvas kept the images it had loaded, so drawing a file again on the same canvas showed it as it was the first time.
- `Fragment` (`<>…</>`) returns a plain `<view>` element. It was its own `"fragment"` element, which was laid out and drawn exactly like a view without a background.
- An element type that is not `view`, `text`, `image` or `linechart` (only possible without type checking) is drawn as its background only. Before, `render()` logged a warning and drew its children too.
- **Breaking:** the panel, LEDs and buttons are reached through the handle `initHardware()` returns, typed `Hardware`: `render(canvas)`, `clear()`, `setLed(pin, state)`, `onButtonPress(pin, callback)`, `cleanup()` and async dispose. The free functions `renderToDisplay()`, `clearDisplay()`, `setLed()` and `onButtonPress()` are gone, and the `HardwareHandle` type is now `Hardware`. `setLed()` and `onButtonPress()` are synchronous: they return nothing and throw instead of rejecting (e.g. for a panel pin). Its functions can be passed on as callbacks. Migrate with `await using hardware = await initHardware();`, then `await hardware.render(canvas)` for `await renderToDisplay(canvas)`, `hardware.clear()` for `clearDisplay()`, and drop the `await` (or `.catch`) on `setLed()` and `onButtonPress()`. To test app code without hardware, pass it an object of type `Hardware`.
- **Breaking:** `initHardware()` needs the app's render mode: `initHardware({ mode: "mono" })` or `{ mode: "gray4" }`. `show()` builds every frame in it. Migrate `new Canvas(800, 480, { mode })` + `await render(<App />, canvas)` + `await hardware.render(canvas)` to `initHardware({ mode })` and `await hardware.show(<App />)`; move data fetching into an async component, so it runs as the frame is built.
- **Breaking:** after a signal, the Framework no longer checks whether the app listens for it. It cleans up, then gives the process `STOP_GRACE_MS` (5 s) to end by itself and raises the signal again if it has not. Before, an app with its own listener for the signal was never signalled again, and one without was signalled again right after the cleanup. Migrate `await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM"), once(process, "SIGHUP")])` to `await hardware.stopped`, and close what keeps the process alive (connections, timers) within 5 s after it.
- `hardware.render(canvas)` still draws a canvas you built yourself, in the canvas's own render mode, but takes its turn after a `show()` still being built, so it never overtakes an older frame.

### Removed

- **Breaking:** `createState()`: it held a value behind `get()`/`set()` and nothing more (no change notification). Use a plain variable in your module, with your own functions to change it.
- **Breaking:** `Canvas.fillText()`, `setFont()`, `setFillColor()`, `fillRect()`, `strokeRect()`, `beginPath()`, `moveTo()`, `lineTo()`, `stroke()`, `setTextBaseline()`, `setTextAlign()`, `fill()`, `setStrokeColor()`, `setLineWidth()` and `arc()`: use the same call or property on `Canvas.ctx`, e.g. `canvas.ctx.font = …` for `canvas.setFont(…)`.
- **Breaking:** `Canvas.create()`: use `new Canvas()` with the same arguments.
- **Breaking:** `Canvas.clear()`: a new canvas is already white; create one per frame.
- **Breaking:** the `flexGrow` prop: use `flex`, which sets the same value.
- **Breaking:** `getCachePath()`: use `createCache()`, which also handles reading, writing and freshness.
- **Breaking:** `renderToDisplay()`'s options and the `RenderOptions` type. For `clear: true`, call `clearDisplay()` before `renderToDisplay()`. For `fast`, nothing: a `mono` canvas always follows the cycle (the first render clears first, then 5 fast and 1 normal).
- **Breaking:** `render()` no longer takes a promise of an element: `await` it first, or pass the component as JSX (`<App />`), which may be async.
- **Breaking:** `setTheme()`, `EINK_BW_THEME` and the theme: text without `font` or `size` is always Noto Sans at 16px, and the color names are always the four grays (`black`, `darkGray`, `lightGray`, `white`). Set `font`, `size` or a CSS color on the element instead.

## [1.0.0] - 2026-12-01

First published release. The entries below are changes since the code the PDF book used (tag `book-v2`), for readers coming from there.

### Added

- `<text>` without an explicit `width` is now as wide as its text (measured with the same font as it is drawn), so several texts in a row lay out side by side instead of collapsing to 0 px. An explicit `width` still wins. Single line only; height is unchanged.
- Text wider than its box is shortened with a trailing `…` instead of drawing outside the box. Its box only gets narrower than the text with an explicit `width`/`maxWidth`, by stretching, or with `flexShrink` (which defaults to 0), so long texts in a too-narrow row still overflow.
- A warning is logged once per font family that is used but not registered.
- Render modes: `mono` (1-bit, as before) or `gray4` (four gray levels, always a full refresh). A `gray4` canvas dithers each image (Floyd–Steinberg) to the four levels as it is drawn; everything else goes to its nearest level when sent to the panel. In mock mode, `preview.png` of a `gray4` canvas shows every pixel at its nearest level, as the panel does.
- A refresh guard: at least 2 s from the end of one render to the start of the next, at most 3 renders a minute and 20 an hour. A render that comes too soon waits, and only the latest waiting frame is drawn. Reaching the hourly limit is treated as a render loop: the process cleans up and exits with `REFRESH_LOOP_EXIT_CODE` (75). The limits can be changed with `initHardware({ refreshLimits })`.
- Icon names `sunny`, `weather_snowy`, `laundry`, `flatware`, `print`, `view_in_ar`, `directions_car` and `cloud_off`.
- A component may return `null` (sync or async) to render nothing. It leaves no layout node: no size and no `gap` in its parent, exactly like a `null` child. A root passed to `render()` that resolves to `null` is an error naming the component, since a blank canvas would reach the panel as an empty frame.
- `clearDisplay()`: a white mono full refresh, logged as `Render #n complete (clear)` so a Clear is easy to spot in the journal.
- `dist/cleanup.js [led-pin...]`, for a systemd unit's `ExecStopPost=`: drives the panel's power, RST, DC and the given LEDs low after a crash or SIGKILL.

### Changed

- **Breaking:** a canvas needs a render mode, with no default: `Canvas.create(800, 480, { mode: "mono" })` (or `new Canvas(...)` with the same arguments). Width and height are required too.
- **Breaking:** `renderToDisplay()` takes the canvas instead of a PNG and renders it in the canvas's mode: `await renderToDisplay(canvas)`. It draws the canvas as it was when called. `fast` and `clear` only apply to a `mono` canvas.
- Each component is called once per `render()`; before, it was called once for the layout and again for drawing.
- **Breaking:** the panel, button and LED are driven from Node (GPIO and SPI ioctls through Koffi) instead of a Python daemon. The Pi no longer needs `python3-pil`, `python3-spidev` or `python3-gpiozero`; the user must be in the `gpio` and `spi` groups.
- **Breaking:** the handle from `initHardware()` is async: use `await using`, and `cleanup()` returns a promise. It waits for a running render to finish its current step and put the panel into deep sleep.
- `initHardware()` fails with "GPIO lines busy: another app owns the panel" if another process holds the panel's lines, and cleans up on SIGINT, SIGTERM and SIGHUP by itself.
- LED and button pins can be any GPIO except the panel's and SPI's.
- Images must be 800x480; the Python daemon also rotated 480x800 images.
- The package no longer contains `python/` (the daemon and Waveshare's Python driver).

### Fixed

- **Breaking (visual):** 12 icon names drew another glyph than their name: `thermostat`, `wb_iridescent`, `air`, `umbrella`, `thunderstorm`, `severe_cold`, `blur_on`, `wind_power`, `light`, `local_laundry_service`, `dry_cleaning` and `local_fire_department`. They now draw their own glyph; to keep the old look, use the name of the glyph it drew (e.g. `severe_cold` drew `weather_snowy`, `wind_power` drew `air`, `wb_iridescent` drew `sunny`, `local_fire_department` drew `directions_car`). A test checks every name against the font.

[Unreleased]: https://github.com/tjoskar/eink-pi-zero/compare/eink-v2.0.0...HEAD
[2.0.0]: https://github.com/tjoskar/eink-pi-zero/compare/eink-v1.0.0...eink-v2.0.0
[1.0.0]: https://github.com/tjoskar/eink-pi-zero/releases/tag/eink-v1.0.0
