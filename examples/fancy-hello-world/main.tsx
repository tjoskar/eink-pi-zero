/**
 * Fancy Hello World example.
 *
 * A more fancy version of Hello World that renders an image
 * and text on the e-ink display, in the `gray4` render mode: four gray
 * levels, with the image dithered to them as it is drawn.
 */
import { App } from "./app.tsx";
import {
  Canvas,
  render,
  registerFont,
  setTheme,
  EINK_BW_THEME,
  renderToDisplay,
  initHardware,
  fontPath,
} from "@tjoskar/eink";

async function main(): Promise<void> {
  setTheme({
    ...EINK_BW_THEME,
    defaultFont: "Noto Sans",
  });
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");

  console.log("Render Fancy Hello World");
  const canvas = await renderApp();

  console.log("Render to display");
  await using _hardware = await initHardware();
  await renderToDisplay(canvas);
}

async function renderApp(): Promise<Canvas> {
  const canvas = new Canvas(800, 480, { mode: "gray4" });
  const element = <App />;
  await render(element, canvas);
  return canvas;
}

await main();
