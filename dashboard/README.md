# Home Dashboard

The author's own home display: weather, device status and household readings on a Waveshare 7.5" V2 panel driven by a Raspberry Pi Zero 2 W. It is a real consumer of the Framework, not teaching material; build your own rather than copying it as-is.

## Code layout

Each section of the screen is `components/<section>/`: `<section>.tsx` is its view and the only file with JSX, and `<section>-data.ts` gets its data (from an API, Readings or the clock) and turns it into what the view shows. Other modules there are helpers named after what they hold (`smhi.ts`, `solar.ts`); a section with nothing but a view is a single `components/<section>.tsx`. The Devices are one module, `components/devices/devices-data.ts`: `main.tsx` hands it every MQTT message on the Devices' topics and every press of the engine heater's button, and it owns the rest (which Device a topic is, Confirmed states, the Pending with its revert and the LED, Auto-off and End times) and says when what is shown changed; `App` gets it as a prop. Readings and the Offline mark, state fed by MQTT that the sections read (`readings.ts`, `offline.ts`), and shared helpers (`format.ts`, `cached-json.ts`) sit at the root next to `main.tsx`, which routes each MQTT message to the Readings, the Offline mark or the Devices by topic. When the panel redraws is decided in one place, the Render scheduler (`render-scheduler.ts`); `main.tsx` only wires it to the Framework, MQTT (`mqtt.ts`, transport only) and the button.

## Settings

Settings are environment variables, listed in `.env.example`: `pnpm dev` and `pnpm render-once` read the repo's `.env` (shared with the examples), and `pnpm pi:deploy` copies `dashboard/.env.pi` to the Pi as `.env`. The Dashboard exits at start with a list of the required ones that are missing.

## Rendering

Every frame is a 4-gray full refresh (`gray4` render mode), about 4 s, also the Pending render after a button press. Before the first render after start, and the first render each day from 05:00, the panel gets a Clear (a white mono full refresh) to wipe the ghosting 4-gray refreshes leave. At start the Dashboard connects to the broker before the first render and waits for its retained messages (at most 5 s), so with the broker up a start gives exactly the Clear and one frame; messages received before the first render never trigger another. Retained messages that arrive after the wait (broker slow or down) trigger a render as usual. Scheduled renders pause 00:00–05:00. `RENDER_ONCE=1` never connects to the broker and costs two refreshes: the Clear and the frame.

## Data sources

- Forecast: [SMHI open data](https://www.smhi.se/data/oppna-data), point forecast snow1g v1, CC BY 4.0. No API key.
- Weather warnings: [SMHI open data](https://www.smhi.se/data/oppna-data), impact-based warnings (`ibww` v1), CC BY 4.0. No API key. Shows the highest yellow, orange or red warning whose area covers `WEATHER_LAT`/`WEATHER_LON`, current or starting within 24 h, plus `+N` for the rest; `MESSAGE` (e.g. water shortage) never shows. It appears and clears at the next scheduled render.
- UV index: [Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). No API key for non-commercial use.
- Day boundaries ("rest of today", the five days) and sun times use the Pi's time zone, which must be Europe/Stockholm (the Raspberry Pi OS setting).
- Current outdoor temperature: the `controlpanel/reading/outdoor_temperature` Reading from Home Assistant, a plain number; SMHI's temperature until it arrives.
- Room climate: the Readings `controlpanel/reading/<room>_temperature` (one decimal) and `<room>_humidity` (integer), shown as `21,4° / 38 %` for `living_room`, `laundry_room`, `attic` and `food_cellar`. A Reading not received yet shows `–`.
- Offline mark: the footer shows `Offline` when the broker has been unreachable for more than 5 minutes, or when Home Assistant publishes `offline` on `homeassistant/status` (its default last will). It appears and clears at the next scheduled render.

## Wiring

All pins are BCM GPIO numbers, with the physical header pin in brackets. Verified on the hardware.

| Part                   | GPIO   | Physical pin                                                                 | Notes                                                                                                                        |
| ---------------------- | ------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Engine-heater button   | GPIO21 | 40 (GND on 39)                                                               | Active low, internal pull-up, 50 ms debounce                                                                                 |
| Engine-heater LED      | GPIO13 | 33 (GND on 34)                                                               |                                                                                                                              |
| Second button (unused) | GPIO20 | 38 (GND shared with the engine-heater button, pin 39; not visually verified) | Active low, internal pull-up, needs 50 ms debounce (bounces heavily without it). Wired and working, but no code reads it yet |

The e-paper HAT uses physical pins 1, 6, 11, 12, 18, 19, 22, 23 and 24 (3V3, GND, RST GPIO17, PWR GPIO18, BUSY GPIO24, MOSI, DC GPIO25, SCLK, CS).

## Pi setup

Once per Pi (64-bit Raspberry Pi OS), before the first `pnpm pi:deploy dashboard <user@host>`:

```bash
# Node 26 from NodeSource
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo bash -
sudo apt install -y nodejs

# SPI for the panel
sudo raspi-config nonint do_spi 0

# Access to the GPIO and SPI devices (gpiod is only for debugging: gpioinfo)
sudo apt install -y gpiod
sudo usermod -aG gpio,spi "$USER"

# Start the user unit at boot without a login
sudo loginctl enable-linger "$USER"

# For SPI and the new groups
sudo reboot
```

Settings go in `dashboard/.env.pi` on your computer (see Settings). Logs: `journalctl --user-unit eink-dashboard -f`.
