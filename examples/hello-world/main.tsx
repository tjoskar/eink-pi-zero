/**
 * Hello World example.
 */
import { initHardware } from "@tjoskar/eink";
import { App } from "./app.tsx";

await using hardware = await initHardware({ mode: "mono" });
await hardware.show(<App />);
