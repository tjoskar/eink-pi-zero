/**
 * Hello World example.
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
  // Configure theme with custom default font
  setTheme({
    ...EINK_BW_THEME,
    defaultFont: "Noto Sans",
  });

  // Register fonts before rendering - required for Pi Zero which has no system fonts
  registerFont(fontPath("noto-sans-regular.ttf"), "Noto Sans");

  console.log("Render Hello World");
  const canvas = await renderApp();

  console.log("Render to display");
  await using _hardware = await initHardware();
  await renderToDisplay(canvas);
}

async function renderApp(): Promise<Canvas> {
  const canvas = new Canvas(800, 480, { mode: "mono" });
  const element = <App />;
  await render(element, canvas);
  return canvas;
}

await main();
