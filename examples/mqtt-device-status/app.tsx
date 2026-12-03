/**
 * MQTT Device Status — App component.
 *
 * Renders a vertical column of device icons. Each icon is black when
 * the device is on and lightGray when off.
 */

import { Icon } from "@tjoskar/eink";

export interface DeviceState {
  label: string;
  icon: string;
  on: boolean;
}

function DeviceIcon({ device }: { device: DeviceState }) {
  return <Icon name={device.icon} size={36} color={device.on ? "black" : "lightGray"} />;
}

export function App({ devices }: { devices: DeviceState[] }) {
  return (
    <view width={800} height={480} padding={16} direction="column" gap={8} background="white">
      {devices.map((device) => (
        <DeviceIcon device={device} />
      ))}
    </view>
  );
}
