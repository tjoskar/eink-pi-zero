/**
 * Weather warning: SMHI's highest current or upcoming warning for the house,
 * shown between the Forecast and the climate block.
 *
 * Like a Reading, it never triggers a render; it shows at the next scheduled one.
 */
import { Icon } from "@tjoskar/eink";
import { getWeatherWarning, type WeatherWarning as Warning } from "./warnings.ts";

/** The centre column (436 px) less the icon and gap; longer text ends in "…". */
const TEXT_WIDTH = 390;

/**
 * The warning row, 12 px below the Forecast. Without a warning (or when the
 * lookup fails) an empty view takes no space, so the layout is unchanged.
 */
export async function WeatherWarningSection() {
  const warning = await getWeatherWarning().catch((err: unknown) => {
    console.error("Weather warning failed:", err);
    return null;
  });
  if (!warning) return <view />;

  return (
    <view direction="column" gap={0}>
      <view height={12} />
      <WeatherWarning warning={warning} />
    </view>
  );
}

function WeatherWarning({ warning }: { warning: Warning }) {
  const heading = [warning.level, warning.when, warning.more > 0 ? `+${warning.more}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <view direction="row" gap={10} align="center">
      <Icon name="warning" size={36} color="black" />
      <view direction="column" gap={0}>
        <text width={TEXT_WIDTH} size={14} weight="bold" color="black">
          {heading}
        </text>
        <text width={TEXT_WIDTH} size={20} color="black">
          {warning.description}
        </text>
      </view>
    </view>
  );
}
