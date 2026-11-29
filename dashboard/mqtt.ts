import mqtt from "mqtt";
import { config } from "./config.ts";

/** Debounce delay in ms to batch rapid MQTT messages before rendering */
const RENDER_DEBOUNCE_MS = 3000;

/**
 * Liveness of the Dashboard, retained: `online` on connect, `offline` on a
 * clean shutdown or, via the last will, when the connection is lost. Home
 * Assistant notifies when it has been `offline` for more than 10 minutes.
 */
const STATUS_TOPIC = "controlpanel/status";

/**
 * How long after the subscribe is acknowledged the retained messages are
 * given to arrive. The broker sends them right after the SUBACK, so on a LAN
 * this is generous.
 */
const RETAINED_SETTLE_MS = 500;

function createDebouncedUpdater(onUpdate: () => void): {
  schedule: () => void;
  [Symbol.dispose]: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    schedule() {
      timer?.[Symbol.dispose]();
      timer = setTimeout(() => {
        timer = null;
        onUpdate();
      }, RENDER_DEBOUNCE_MS);
    },
    [Symbol.dispose]() {
      timer?.[Symbol.dispose]();
      timer = null;
    },
  };
}

export function connectMqtt(opts: {
  /** Topics (or wildcards) to subscribe to. */
  topics: string[];
  /** Handle a message (payload trimmed); return true if it should trigger a render. */
  onMessage: (topic: string, payload: string) => boolean;
  onUpdate: () => void;
  /** The broker connection was made (true) or lost (false); false first, before connecting. */
  onConnectionChange: (connected: boolean) => void;
}): {
  publish: (topic: string, payload: string) => void;
  /**
   * Resolves once the first subscribe is acknowledged and the retained
   * messages have had a moment to arrive. Never rejects; never resolves if
   * the broker cannot be reached, so callers bound the wait themselves.
   */
  ready: Promise<void>;
} & AsyncDisposable {
  const url = `mqtt://${config.mqttHost}:${config.mqttPort}`;
  console.log(`Connecting to MQTT broker at ${url}...`);

  const debouncer = createDebouncedUpdater(opts.onUpdate);
  const { promise: ready, resolve: resolveReady } = Promise.withResolvers<void>();
  opts.onConnectionChange(false);

  const client = mqtt.connect(url, {
    username: config.mqttUsername,
    password: config.mqttPassword,
    // Drop publishes made while offline instead of sending them on reconnect:
    // a late engine heater Request would switch it long after the Dashboard
    // showed "no answer".
    queueQoSZero: false,
    will: { topic: STATUS_TOPIC, payload: Buffer.from("offline"), qos: 1, retain: true },
  });

  client.on("connect", () => {
    opts.onConnectionChange(true);
    console.log(`Connected to MQTT broker. Subscribing to ${opts.topics.join(", ")}`);
    // Runs on every (re)connect and on a failed subscribe too; only the first
    // call resolves `ready`, later ones are no-ops.
    client.subscribe(opts.topics, () => setTimeout(resolveReady, RETAINED_SETTLE_MS));
    client.publish(STATUS_TOPIC, "online", { qos: 1, retain: true });
  });

  client.on("message", (topic: string, payload: Buffer) => {
    if (opts.onMessage(topic, payload.toString().trim())) {
      debouncer.schedule();
    }
  });

  client.on("error", (err) => {
    console.error("MQTT error", err);
  });

  // Every lost connection and every failed reconnect attempt ends in `close`.
  client.on("close", () => {
    opts.onConnectionChange(false);
  });

  client.on("offline", () => {
    console.log("MQTT client offline");
  });

  client.on("reconnect", () => {
    console.log("MQTT reconnecting...");
  });

  return {
    ready,
    publish(topic: string, payload: string) {
      client.publish(topic, payload);
    },
    async [Symbol.asyncDispose]() {
      debouncer[Symbol.dispose]();
      console.log("Disconnecting MQTT...");
      // A clean disconnect does not fire the last will, so say it ourselves.
      // QoS 0: written before the DISCONNECT, and `endAsync` never waits for
      // an acknowledgement that a dropped connection would never deliver.
      if (client.connected) client.publish(STATUS_TOPIC, "offline", { qos: 0, retain: true });
      await client.endAsync();
    },
  };
}
