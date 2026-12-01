/**
 * MQTT Device Status — App component.
 *
 * Renders a vertical column of device icons. Each icon is black when
 * the device is on and lightGray when off.
 */

import { Icon, Canvas, render } from "@tjoskar/eink";

export interface DeviceState {
  label: string;
  icon: string;
  on: boolean;
}

function DeviceIcon({ device }: { device: DeviceState }) {
  return <Icon name={device.icon} size={36} color={device.on ? "black" : "lightGray"} />;
}

function App({ devices }: { devices: DeviceState[] }) {
  return (
    <view width={800} height={480} padding={16} direction="column" gap={8} background="white">
      {devices.map((device) => (
        <DeviceIcon device={device} />
      ))}
    </view>
  );
}

/**
 * Render the device status display to a canvas.
 */
export async function renderApp(devices: DeviceState[]): Promise<Canvas> {
  const canvas = new Canvas(800, 480, { mode: "mono" });
  await render(<App devices={devices} />, canvas);
  return canvas;
}
