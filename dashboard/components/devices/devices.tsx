/**
 * Device column: one icon per Device, black when on and lightGray when off.
 *
 * A running Device with an End time shows it as `HH:MM` under its icon. A
 * Device whose Request got no answer gets a small "no answer" mark next to
 * its icon.
 */
import { Icon } from "@tjoskar/eink";
import { type DeviceItem, deviceItems } from "./device.ts";
import { devicesState } from "./devices-data.ts";

export function DeviceColumn() {
  return (
    <view direction="column" gap={8}>
      {deviceItems(devicesState.get().values()).map((item) => (
        <DeviceView item={item} />
      ))}
    </view>
  );
}

function DeviceView({ item }: { item: DeviceItem }) {
  const icon = <DeviceIcon item={item} />;
  if (!item.endTime) return icon;
  return (
    <view direction="column" gap={2}>
      {icon}
      <text size={14} color="black">
        {item.endTime}
      </text>
    </view>
  );
}

function DeviceIcon({ item }: { item: DeviceItem }) {
  const icon = <Icon name={item.icon} size={36} color={item.on ? "black" : "lightGray"} />;
  if (!item.noAnswer) return icon;
  return (
    <view direction="row" gap={4} align="center">
      {icon}
      <Icon name="sync_problem" size={20} color="black" />
    </view>
  );
}
