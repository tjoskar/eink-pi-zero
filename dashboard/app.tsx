/**
 * Home Dashboard — Root App component.
 *
 * Composes all sections into a 3-column layout for the 800x480 e-ink display:
 *   Left   — device status icons (narrow column)
 *   Center — weather (current + forecast), any Weather warning, and the climate block
 *   Right  — electricity (price chart + consumption), garbage, last-update
 *
 * Each section fetches its own data (async components run in parallel);
 * the climate block reads Readings received over MQTT, the Device column the
 * Devices it is given.
 */

import { DeviceColumn } from "./components/devices/devices.tsx";
import type { Devices } from "./components/devices/devices-data.ts";
import { WeatherSection } from "./components/weather/weather.tsx";
import { WeatherWarningSection } from "./components/weather-warning/weather-warning.tsx";
import { ElectricitySection } from "./components/electricity/electricity.tsx";
import { ClimateSection } from "./components/climate/climate.tsx";
import { GarbageSection } from "./components/garbage/garbage.tsx";
import { LastUpdate } from "./components/last-update.tsx";

export function App({ devices }: { devices: Devices }) {
  return (
    <view width={800} height={480} padding={16} direction="row" background="white">
      {/* Left column — device status icons */}
      <view width={72} direction="column">
        <DeviceColumn devices={devices} />
      </view>

      {/* Center column — weather, any Weather warning, climate */}
      <view flex={1} direction="column" gap={28}>
        <view direction="column" gap={12}>
          <WeatherSection />
          <WeatherWarningSection />
        </view>
        <ClimateSection />
      </view>

      {/* Right column — electricity, garbage, last-update */}
      <view width={260} direction="column" gap={12}>
        <ElectricitySection />
        <GarbageSection />
        <view flex={1} />
        <LastUpdate />
      </view>
    </view>
  );
}
