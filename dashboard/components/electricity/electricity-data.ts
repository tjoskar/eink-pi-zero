import { cachedJson } from "../../cached-json.ts";
import { config } from "../../config.ts";

const TIBBER_API_URL = "https://api.tibber.com/v1-beta/gql";
const MAX_AGE = 86400; // 24 hours (seconds)
/** Tibber usually publishes tomorrow's prices between 13:00 and 15:00. */
const TOMORROW_PUBLISHED_HOUR = 13;
/** While waiting for tomorrow's prices, ask Tibber at most this often. */
const WAITING_TTL = 300; // 5 minutes (seconds)

const TIBBER_QUERY = `{
  viewer {
    homes {
      currentSubscription {
        priceInfo {
          today {
            total
            startsAt
            level
          }
          tomorrow {
            total
            startsAt
            level
          }
        }
      }
      consumption(resolution: DAILY, last: 7) {
        nodes {
          cost
          consumption
        }
      }
    }
  }
}`;

const LEVEL_LABEL_SV: Record<string, string> = {
  NORMAL: "Normalt",
  CHEAP: "Billigt",
  VERY_CHEAP: "Mycket billigt",
  EXPENSIVE: "Dyrt",
  VERY_EXPENSIVE: "Mycket dyrt",
};

export interface ElectricityData {
  prices: number[];
  highlightIndex: number;
  levelLabel: string;
  /** Öre/kWh for the current hour, or null when no price covers now. */
  currentPrice: number | null;
  consumption: number[];
  consumptionCosts: number[];
}

interface PriceEntry {
  total: number;
  startsAt: string;
  level: string;
}

interface ConsumptionNode {
  cost: number | null;
  consumption: number | null;
}

interface TibberResponse {
  data: {
    viewer: {
      homes: Array<{
        currentSubscription: {
          priceInfo: {
            today: Array<PriceEntry | null>;
            tomorrow: Array<PriceEntry | null>;
          };
        };
        consumption: {
          nodes: Array<ConsumptionNode | null>;
        };
      }>;
    };
  };
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * Whether cached prices can be shown without asking Tibber. Stale when they
 * are not today's (after midnight, yesterday's "today" is useless), and in
 * the afternoon until tomorrow's prices are in, re-checked every 5 minutes.
 * `timestamp` is when they were cached, in seconds.
 */
export function isPriceCacheFresh(
  { timestamp, data }: { timestamp: number; data: TibberResponse },
  now: Date,
): boolean {
  const age = now.getTime() / 1000 - timestamp;
  if (age > MAX_AGE) return false;

  const priceInfo = data.data?.viewer?.homes?.[0]?.currentSubscription?.priceInfo;
  const firstToday = priceInfo?.today?.[0];
  if (!firstToday || !sameDay(new Date(firstToday.startsAt), now)) return false;

  const waitingForTomorrow =
    !priceInfo?.tomorrow?.length && now.getHours() >= TOMORROW_PUBLISHED_HOUR;
  return waitingForTomorrow ? age < WAITING_TTL : true;
}

/**
 * On errors Tibber's GraphQL API answers HTTP 200 with `{ errors, data: null }`;
 * that must neither be shown nor replace a good cache.
 */
function isTibberResponse(data: unknown): data is TibberResponse {
  return Array.isArray((data as TibberResponse | null)?.data?.viewer?.homes);
}

export function processResponse(data: TibberResponse, now = Date.now()): ElectricityData | null {
  const [home] = data.data.viewer.homes;
  if (!home) return null;

  const priceInfo = home.currentSubscription?.priceInfo;
  // GraphQL lists may hold null entries; skip them rather than fail the section.
  const combined = [...(priceInfo?.today ?? []), ...(priceInfo?.tomorrow ?? [])].filter(
    (e) => e !== null,
  );
  // Öre/kWh, truncated to an integer.
  const prices = combined.map((e) => Math.trunc(e.total * 100));

  // The entry now falls in: from its start to the next one's, the last one an hour.
  const starts = combined.map((e) => new Date(e.startsAt).getTime());
  const highlightIndex = starts.findIndex(
    (start, i) => start <= now && now < (starts[i + 1] ?? start + 3600_000),
  );
  const current = combined[highlightIndex];

  // Only days with both values, so each cost label stays under its bar.
  const days = (home.consumption?.nodes ?? []).filter(
    (n): n is { cost: number; consumption: number } => n?.consumption != null && n.cost != null,
  );

  return {
    prices,
    highlightIndex,
    levelLabel: current ? (LEVEL_LABEL_SV[current.level] ?? current.level) : "",
    currentPrice: current ? prices[highlightIndex] : null,
    consumption: days.map((n) => n.consumption),
    consumptionCosts: days.map((n) => n.cost),
  };
}

export async function getElectricityData(): Promise<ElectricityData | null> {
  if (!config.tibberToken) {
    console.error("TIBBER_TOKEN not set");
    return null;
  }

  const response = await cachedJson({
    cache: {
      file: "electricity_cache.json",
      label: "Electricity",
      isFresh: (entry) => isPriceCacheFresh(entry, new Date()),
    },
    label: "Tibber",
    url: TIBBER_API_URL,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.tibberToken}`,
      },
      body: JSON.stringify({ query: TIBBER_QUERY }),
    },
    isValid: isTibberResponse,
  });
  return response ? processResponse(response) : null;
}
