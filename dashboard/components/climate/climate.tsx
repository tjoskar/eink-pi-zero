/**
 * Climate block: four rooms in a 2×2 grid, each with its name and its
 * temperature and humidity on one line: `21,4° / 38 %`.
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
      <text size={26} color="black">
        {`${room.temperature} / ${room.humidity}`}
      </text>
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
