/**
 * LineChart Component
 *
 * Renders an array of numeric data as a line graph.
 * Designed for e-ink displays with a limited color palette
 * (black, white, light gray, dark gray).
 *
 * @example Basic usage
 * ```tsx
 * <LineChart
 *   data={[10, 25, 18, 42, 35, 28]}
 *   width={400}
 *   height={200}
 * />
 * ```
 *
 * @example With marked point and labels
 * ```tsx
 * <LineChart
 *   data={[10, 25, 18, 42, 35, 28]}
 *   width={400}
 *   height={200}
 *   markedIndex={3}
 *   xLabelCount={3}
 *   yLabelCount={4}
 * />
 * ```
 *
 * @example With custom X labels
 * ```tsx
 * <LineChart
 *   data={prices}
 *   width={400}
 *   height={200}
 *   markedIndex={currentHour}
 *   xLabels={["00:00", "06:00", "12:00", "18:00", "24:00"]}
 *   yLabelCount={5}
 * />
 * ```
 */

import type { SKRSContext2D } from "@napi-rs/canvas";
import type { LayoutBox } from "../layout/types.ts";
import type { JSXElement, LineChartProps } from "../runtime/types.ts";
import { buildFontString, resolveColor } from "../theme.ts";

/**
 * Wraps <linechart>, which takes the same props; the wrapper only requires a
 * width and height.
 */
export function LineChart(props: LineChartProps & { width: number; height: number }): JSXElement {
  return <linechart {...props} />;
}

/**
 * The gaps between count evenly spaced items (points or labels). At least 1,
 * so a single item sits at the start (left or bottom) instead of at NaN.
 */
function gaps(count: number): number {
  return Math.max(count - 1, 1);
}

/**
 * Draw a <linechart> into its layout box. Called by `render()`.
 */
export function drawLineChart(props: LineChartProps, box: LayoutBox, ctx: SKRSContext2D): void {
  const {
    data,
    markedIndex,
    xLabelCount,
    yLabelCount,
    xLabels,
    showAxisLines = true,
    stepLine = false,
  } = props;

  if (!data || data.length === 0) return;

  // Chart dimensions and margins for labels
  const labelFont = buildFontString(12);
  const xCount = xLabels?.length ?? xLabelCount ?? 0;
  const yLabelWidth = yLabelCount ? 40 : 0;
  const xLabelHeight = xCount ? 20 : 0;

  const chartX = box.x + yLabelWidth;
  const chartY = box.y;
  const chartWidth = box.width - yLabelWidth;
  const chartHeight = box.height - xLabelHeight;

  // Calculate data bounds
  const minValue = Math.min(...data);
  const maxValue = Math.max(...data);
  const valueRange = maxValue - minValue || 1; // Avoid division by zero

  // Helper to convert data index to X coordinate
  const indexToX = (index: number): number => {
    return chartX + (index / gaps(data.length)) * chartWidth;
  };

  // Helper to convert value to Y coordinate (inverted, since Y grows downward)
  const valueToY = (value: number): number => {
    return chartY + chartHeight - ((value - minValue) / valueRange) * chartHeight;
  };

  // Draw Y-axis labels, left-aligned in the label column. Each label is
  // centred 4 px below its value, so the top label stays (almost) inside the box.
  if (yLabelCount) {
    ctx.font = labelFont;
    ctx.fillStyle = resolveColor("darkGray");
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (let i = 0; i < yLabelCount; i++) {
      const value = minValue + (valueRange * i) / gaps(yLabelCount);
      const y = valueToY(value);
      const label = Number.isInteger(value) ? String(value) : value.toFixed(1);
      ctx.fillText(label, box.x, y + 4);
    }
  }

  // Draw X-axis labels (xLabels, or the data index), centred under their
  // data point in the label row
  ctx.font = labelFont;
  ctx.fillStyle = resolveColor("darkGray");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < xCount; i++) {
    const dataIndex = Math.floor((i / gaps(xCount)) * (data.length - 1));
    const label = xLabels?.[i] ?? String(dataIndex);
    ctx.fillText(label, indexToX(dataIndex), chartY + chartHeight + xLabelHeight / 2);
  }

  // Draw axis lines
  if (showAxisLines) {
    ctx.strokeStyle = resolveColor("darkGray");
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Y-axis
    ctx.moveTo(chartX, chartY);
    ctx.lineTo(chartX, chartY + chartHeight);
    // X-axis
    ctx.lineTo(chartX + chartWidth, chartY + chartHeight);
    ctx.stroke();
  }

  // Draw the line graph
  ctx.strokeStyle = resolveColor("black");
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(indexToX(0), valueToY(data[0]));
  for (let i = 1; i < data.length; i++) {
    // A step line runs level at the previous value, then jumps to this one
    if (stepLine) ctx.lineTo(indexToX(i), valueToY(data[i - 1]));
    ctx.lineTo(indexToX(i), valueToY(data[i]));
  }
  ctx.stroke();

  // Draw the marked point: a dark gray ring around a white disc with a black dot
  if (markedIndex !== undefined && markedIndex >= 0 && markedIndex < data.length) {
    const x = indexToX(markedIndex);
    const y = valueToY(data[markedIndex]);
    const disc = (radius: number, color: string) => {
      ctx.fillStyle = resolveColor(color);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    disc(8, "darkGray");
    disc(5, "white");
    disc(2, "black");
  }
}
