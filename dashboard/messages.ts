/**
 * The Dashboard's MQTT messages: which kind a topic is, read without side
 * effects. `main.tsx` stores each kind and decides whether it renders.
 */
import {
  ENGINE_HEATER_REQUEST_TOPIC,
  ENGINE_HEATER_TOPIC,
  isEndTimeTopic,
  isStatechangeTopic,
} from "./components/devices/devices-data.ts";
import { isReadingTopic } from "./readings.ts";
import { HA_STATUS_TOPIC } from "./offline.ts";

export type Message =
  /** A Reading; the payload is parsed when stored. */
  | { kind: "reading"; topic: string; payload: string }
  /** Home Assistant's birth (`online`) or last will (`offline`). */
  | { kind: "haStatus"; payload: string }
  /** A Device's End time; the payload (ISO-8601 or empty) is parsed when stored. */
  | { kind: "endTime"; topic: string; payload: string }
  /** The engine heater's Confirmed state. */
  | { kind: "engineHeaterConfirmed"; on: boolean }
  /** Any other Device's Confirmed state. */
  | { kind: "confirmed"; topic: string; on: boolean };

/**
 * Read a message (payload already trimmed). Returns null for anything the
 * Dashboard ignores: unknown topics, a Confirmed state that is not on/off,
 * and the Dashboard's own engine heater Requests, which lie under the
 * subscribed `controlpanel/statechange/#` and so come back to it.
 */
export function parseMessage(topic: string, payload: string): Message | null {
  if (isReadingTopic(topic)) return { kind: "reading", topic, payload };
  if (topic === HA_STATUS_TOPIC) return { kind: "haStatus", payload };
  if (isEndTimeTopic(topic)) return { kind: "endTime", topic, payload };
  if (topic === ENGINE_HEATER_REQUEST_TOPIC || !isStatechangeTopic(topic)) return null;

  const value = payload.toLowerCase();
  if (value !== "on" && value !== "off") return null;
  const on = value === "on";
  return topic === ENGINE_HEATER_TOPIC
    ? { kind: "engineHeaterConfirmed", on }
    : { kind: "confirmed", topic, on };
}
