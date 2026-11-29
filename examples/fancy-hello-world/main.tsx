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

setTheme({
  ...EINK_BW_THEME,
  defaultFont: "Noto Sans",
});

registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");

async function main(): Promise<void> {
  console.log("Render Fancy Hello World");
  const canvas = await renderApp();

  console.log("Render to display");
  await using _hardware = await initHardware();
  await renderToDisplay(canvas);
}

export async function renderApp(): Promise<Canvas> {
  const canvas = Canvas.create(800, 480, { mode: "gray4" });
  const element = <App />;
  await render(element, canvas);
  return canvas;
}

await main();
