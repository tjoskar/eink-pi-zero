/**
 * Climate block: four rooms in a 2×2 grid, each with its name, temperature
 * and humidity.
 */
import { getRoomClimates, type RoomClimate } from "./climate-data.ts";

/** Half the centre column (436 px) less the gap, so both columns line up. */
const ROOM_WIDTH = 210;

/**
 * Text is drawn centred in a box 1.2 × its size high, so bottom-aligned
 * texts of different sizes do not share a baseline: the 14 px humidity
 * would sit 4 px below the 26 px temperature. Lift it by that much.
 */
const HUMIDITY_BASELINE_LIFT = 4;

function Room({ room }: { room: RoomClimate }) {
  return (
    <view width={ROOM_WIDTH} direction="column" gap={0}>
      <text size={14} color="darkGray">
        {room.name}
      </text>
      <view direction="row" gap={10} align="end">
        <text size={26} color="black">
          {room.temperature}
        </text>
        <view direction="column">
          <text size={14} color="black">
            {room.humidity}
          </text>
          <view height={HUMIDITY_BASELINE_LIFT} />
        </view>
      </view>
    </view>
  );
}

export function ClimateSection() {
  const rooms = getRoomClimates();
  return (
    <view direction="column" gap={10}>
      {[rooms.slice(0, 2), rooms.slice(2, 4)].map((row) => (
        <view direction="row" gap={16}>
          {row.map((room) => (
            <Room room={room} />
          ))}
        </view>
      ))}
    </view>
  );
}
