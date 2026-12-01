/**
 * Device column: one icon per Device, black when on and lightGray when off.
 *
 * A running Device with an End time shows it as `HH:MM` under its icon. A
 * Device whose Request got no answer gets a small "no answer" mark next to
 * its icon.
 */
import { Icon, createState } from "@tjoskar/eink";
import {
  type Device,
  type DeviceCell,
  type DeviceItem,
  confirm,
  deviceItems,
  endTimeAppeared,
  shownChanged,
  withEndTime,
} from "./device.ts";

const STATECHANGE_PREFIX = "controlpanel/statechange/";
const END_TIME_PREFIX = "controlpanel/end_time/";

/** Every Device's on/off state, published retained by Home Assistant. */
export const STATECHANGE_TOPICS = `${STATECHANGE_PREFIX}#`;
/**
 * End times, published retained by Home Assistant as an ISO-8601 time;
 * an empty payload clears one when its Device turns off.
 */
export const END_TIME_TOPICS = `${END_TIME_PREFIX}#`;
/** Confirmed state of the engine heater. */
export const ENGINE_HEATER_TOPIC = `${STATECHANGE_PREFIX}engine_heater`;
/** Requests to switch the engine heater on or off. */
export const ENGINE_HEATER_REQUEST_TOPIC = `${STATECHANGE_PREFIX}request/engine_heater`;

/** The Devices in the order they are shown, keyed by their statechange topic. */
const initialDevices = new Map<string, Device>([
  [
    `${STATECHANGE_PREFIX}washing_machine`,
    { label: "Washing Machine", icon: "local_laundry_service", confirmed: false },
  ],
  [`${STATECHANGE_PREFIX}dryer`, { label: "Dryer", icon: "laundry", confirmed: false }],
  [`${STATECHANGE_PREFIX}dishwasher`, { label: "Dishwasher", icon: "flatware", confirmed: false }],
  [`${STATECHANGE_PREFIX}printer`, { label: "3D Printer", icon: "view_in_ar", confirmed: false }],
  [ENGINE_HEATER_TOPIC, { label: "Engine Heater", icon: "directions_car", confirmed: false }],
  [
    `${STATECHANGE_PREFIX}bike_charger`,
    { label: "Bike Charger", icon: "electric_bike", confirmed: false },
  ],
]);

export const devicesState = createState<ReadonlyMap<string, Device>>(initialDevices);

function store(topic: string, device: Device): void {
  devicesState.set(new Map(devicesState.get()).set(topic, device));
}

/** The stored Device for a known statechange topic. */
export function deviceCell(topic: string): DeviceCell {
  if (!devicesState.get().has(topic)) throw new Error(`Unknown Device: ${topic}`);
  return {
    get: () => devicesState.get().get(topic)!,
    set: (device) => store(topic, device),
  };
}

/**
 * Store a Device's Confirmed state. Returns true (render) when what is shown
 * changed. The Dashboard hands the engine heater's Confirmed state to
 * `engine-heater.ts` instead, which applies the same `confirm`.
 */
export function setConfirmedState(topic: string, on: boolean): boolean {
  const device = devicesState.get().get(topic);
  if (!device) return false;
  const next = confirm(device, on);
  store(topic, next);
  if (device.confirmed !== on) console.log(`${device.label}: ${on ? "ON" : "OFF"}`);
  return shownChanged(device, next);
}

/**
 * A topic under `controlpanel/statechange/`. The engine heater's Request
 * topic lies there too, so callers must tell it apart.
 */
export function isStatechangeTopic(topic: string): boolean {
  return topic.startsWith(STATECHANGE_PREFIX);
}

export function isEndTimeTopic(topic: string): boolean {
  return topic.startsWith(END_TIME_PREFIX);
}

/**
 * Store a Device's End time. An empty or unreadable payload clears it.
 *
 * Returns true (render) only when a running Device gets an End time while
 * none is shown, so the time appears even if it arrives after the Device's
 * own render. A changed End time waits for the next render: a finishing
 * estimate may be updated often, and each update must not refresh the panel.
 * So a changed or cleared End time can stay on the panel until the next
 * scheduled render (hourly, none between 00:00 and 05:00).
 *
 * An End time for a Device that is off is kept, since retained messages
 * arrive in any order at connect. If Home Assistant's empty payload is lost
 * and the Dashboard restarts, a stale End time therefore shows at the
 * Device's next run until Home Assistant publishes a new one.
 */
export function setEndTime(topic: string, payload: string): boolean {
  const deviceTopic = STATECHANGE_PREFIX + topic.slice(END_TIME_PREFIX.length);
  const device = devicesState.get().get(deviceTopic);
  if (!device) return false;

  const time = new Date(payload);
  const endTime = payload === "" || Number.isNaN(time.getTime()) ? undefined : time;
  const next = withEndTime(device, endTime);
  store(deviceTopic, next);
  return endTimeAppeared(device, next);
}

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
