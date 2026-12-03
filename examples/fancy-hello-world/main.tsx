/**
 * Fancy Hello World example.
 *
 * A more fancy version of Hello World that renders an image
 * and text on the e-ink display, in the `gray4` render mode: four gray
 * levels, with the image dithered to them as it is drawn.
 */
import { initHardware } from "@tjoskar/eink";
import { App } from "./app.tsx";

await using hardware = await initHardware({ mode: "gray4" });
await hardware.show(<App />);
