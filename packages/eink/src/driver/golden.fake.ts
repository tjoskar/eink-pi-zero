/**
 * The golden files (`__golden__/`) and the fake kernel's log in their format:
 * what the panel saw, one line per command, GPIO change, BUSY read or pause,
 * with bulk data as its length and a hash. Test-only, like the fake kernel.
 *
 * The golden files were recorded from Waveshare's Python driver by
 * python/record_golden.py, removed after the Node driver trial (it is in git
 * history, e.g. on commit 76c6315).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Op } from "./syscalls.fake.ts";

const RST = 17;
const PWR = 18;
const BUSY = 24;

/** The recorded sequence `name` (e.g. "mono-fast"). */
export const golden = (name: string): string =>
  readFileSync(new URL(`__golden__/${name}.txt`, import.meta.url), "utf8");

const hex = (b: number) => b.toString(16).padStart(2, "0");

/** `ops` in the golden files' format. */
export function panelView(ops: Op[]): string {
  const lines: string[] = [];
  let data: number[] | null = null; // consecutive data bytes, merged
  let delay = 0; // consecutive time without ops, merged
  let last = ops[0]?.t ?? 0;
  const flushData = () => {
    if (!data) return;
    const hash = createHash("sha256").update(Uint8Array.from(data)).digest("hex").slice(0, 16);
    lines.push(
      data.length <= 16 ? `data ${data.map(hex).join(" ")}` : `data[${data.length}] ${hash}`,
    );
    data = null;
  };
  const flushDelay = () => {
    if (delay) lines.push(`delay ${delay}`);
    delay = 0;
  };
  const push = (line: string) => {
    flushData();
    flushDelay();
    lines.push(line);
  };
  for (const op of ops) {
    if (op.t > last) {
      flushData();
      delay += op.t - last;
      last = op.t;
    }
    if (op.op === "set" && (op.line === RST || op.line === PWR)) {
      push(`gpio ${op.line === RST ? "RST" : "PWR"} ${op.value}`);
    } else if (op.op === "spi-open") push("spi open");
    else if (op.op === "spi-close") push("spi close");
    else if (op.op === "get" && op.line === BUSY) push("read BUSY");
    else if (op.op === "spi" && op.dc === 0) {
      for (const b of op.bytes) push(`cmd ${hex(b)}`);
    } else if (op.op === "spi") {
      flushDelay();
      data ??= [];
      data.push(...op.bytes);
    }
  }
  flushData();
  flushDelay();
  return lines.join("\n") + "\n";
}
