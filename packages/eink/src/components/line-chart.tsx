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

import type { Canvas } from "../canvas/napi-canvas.ts";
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
 * Draw a <linechart> into its layout box. Called by `render()`.
 */
export function drawLineChart(props: LineChartProps, box: LayoutBox, canvas: Canvas): void {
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
  const yLabelWidth = yLabelCount ? 40 : 0;
  const xLabelHeight = xLabelCount || xLabels ? 20 : 0;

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
    return chartX + (index / (data.length - 1)) * chartWidth;
  };

  // Helper to convert value to Y coordinate (inverted, since Y grows downward)
  const valueToY = (value: number): number => {
    return chartY + chartHeight - ((value - minValue) / valueRange) * chartHeight;
  };

  // Draw Y-axis labels, left-aligned in the label column. Each label is
  // centred 4 px below its value, so the top label stays (almost) inside the box.
  if (yLabelCount && yLabelCount > 0) {
    canvas.setFont(labelFont);
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.setTextAlign("left");
    canvas.setTextBaseline("middle");

    for (let i = 0; i < yLabelCount; i++) {
      const value = minValue + (valueRange * i) / (yLabelCount - 1);
      const y = valueToY(value);
      const label = Number.isInteger(value) ? String(value) : value.toFixed(1);
      canvas.fillText(label, box.x, y + 4);
    }
  }

  // Draw X-axis labels, centred under their data point in the label row
  if (xLabels || xLabelCount) {
    canvas.setFont(labelFont);
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.setTextAlign("center");
    canvas.setTextBaseline("middle");

    const labelsToShow = xLabels || [];
    const count = xLabels ? xLabels.length : xLabelCount!;

    for (let i = 0; i < count; i++) {
      // Calculate which data index this label corresponds to
      const dataIndex = Math.floor((i / (count - 1)) * (data.length - 1));

      const x = indexToX(dataIndex);
      const label = xLabels ? labelsToShow[i] : String(dataIndex);

      canvas.fillText(label, x, chartY + chartHeight + xLabelHeight / 2);
    }
  }

  // Draw axis lines
  if (showAxisLines) {
    canvas.setStrokeColor(resolveColor("darkGray"));
    canvas.setLineWidth(1);
    canvas.beginPath();
    // Y-axis
    canvas.moveTo(chartX, chartY);
    canvas.lineTo(chartX, chartY + chartHeight);
    // X-axis
    canvas.lineTo(chartX + chartWidth, chartY + chartHeight);
    canvas.stroke();
  }

  // Draw the line graph
  canvas.setStrokeColor(resolveColor("black"));
  canvas.setLineWidth(2);
  canvas.beginPath();
  canvas.moveTo(indexToX(0), valueToY(data[0]));

  if (stepLine) {
    for (let i = 1; i < data.length; i++) {
      // Horizontal line at previous value to current x
      canvas.lineTo(indexToX(i), valueToY(data[i - 1]));
      // Vertical jump to new value
      canvas.lineTo(indexToX(i), valueToY(data[i]));
    }
  } else {
    for (let i = 1; i < data.length; i++) {
      canvas.lineTo(indexToX(i), valueToY(data[i]));
    }
  }
  canvas.stroke();

  // Draw marked point (larger, filled circle)
  if (markedIndex !== undefined && markedIndex >= 0 && markedIndex < data.length) {
    const x = indexToX(markedIndex);
    const y = valueToY(data[markedIndex]);

    // Outer circle (dark gray ring)
    canvas.setFillColor(resolveColor("darkGray"));
    canvas.beginPath();
    canvas.arc(x, y, 8, 0, Math.PI * 2);
    canvas.fill();

    // Inner circle (white)
    canvas.setFillColor(resolveColor("white"));
    canvas.beginPath();
    canvas.arc(x, y, 5, 0, Math.PI * 2);
    canvas.fill();

    // Center dot (black)
    canvas.setFillColor(resolveColor("black"));
    canvas.beginPath();
    canvas.arc(x, y, 2, 0, Math.PI * 2);
    canvas.fill();
  }
}
