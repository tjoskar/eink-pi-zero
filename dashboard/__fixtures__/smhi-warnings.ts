/**
 * SMHI Weather warnings for tests.
 *
 * `smhi-warnings.json` is a real response (2026-11-28), trimmed to a few
 * areas: water shortage in Södermanland (`MESSAGE`), a gale in Ålands hav
 * and Norra Östersjön, and a low sea level in Öresund. None of them covers
 * the test house in Stockholm. Each polygon is cut down to a handful of its
 * vertices, still with the house outside.
 */
import realResponse from "./smhi-warnings.json" with { type: "json" };

/** Loose enough that a test can swap an area's geometry or drop its end. */
export interface MockWarning {
  event: { code: string };
  warningAreas: Array<Record<string, unknown> & { area: { geometry: unknown } }>;
}

export const MOCK_SMHI_WARNINGS: MockWarning[] = realResponse;

/** A small square around the test house (59.3293, 18.0686), as GeoJSON [lon, lat]. */
const AROUND_THE_HOUSE = {
  type: "Polygon",
  coordinates: [
    [
      [17.9, 59.2],
      [18.2, 59.2],
      [18.2, 59.4],
      [17.9, 59.4],
      [17.9, 59.2],
    ],
  ],
};

export interface OverTheHouse {
  level: "YELLOW" | "ORANGE" | "RED" | "MESSAGE";
  start: Date;
  end?: Date;
  description?: string;
}

/**
 * The real response plus warnings over the test house: the real gale warning
 * moved onto land, with the given level and times. Each argument is one
 * warning; an array is one warning with several (nested) areas.
 */
export function warningsOverTheHouse(
  ...warnings: Array<OverTheHouse | OverTheHouse[]>
): MockWarning[] {
  const gale = realResponse.find((w) => w.event.code === "WIND_SEA")!;
  const template = gale.warningAreas[0];
  const area = ({ level, start, end, description }: OverTheHouse) => ({
    ...template,
    approximateStart: start.toISOString(),
    approximateEnd: end?.toISOString(),
    warningLevel: { ...template.warningLevel, code: level },
    eventDescription: {
      ...template.eventDescription,
      sv: description ?? template.eventDescription.sv,
    },
    area: { ...template.area, geometry: structuredClone(AROUND_THE_HOUSE) },
  });
  return [
    ...structuredClone(realResponse),
    ...warnings.map((w) => ({ ...gale, warningAreas: [w].flat().map(area) })),
  ];
}
