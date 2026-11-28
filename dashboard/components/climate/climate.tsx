/**
 * Climate block: four rooms in a 2×2 grid, each with its name, temperature
 * and humidity.
 */
import { getRoomClimates, type RoomClimate } from "./climate-data.ts";

/** Half the centre column (436 px) less the gap, so both columns line up. */
const ROOM_WIDTH = 210;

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
        <text size={14} color="black">
          {room.humidity}
        </text>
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
