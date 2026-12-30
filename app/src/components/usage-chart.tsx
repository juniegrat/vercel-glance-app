import type { UsageChartProps } from './usage-chart.ios';

/**
 * Non-iOS fallback. The real implementation is SwiftUI (Swift Charts + a
 * Liquid Glass container) and cannot render anywhere else; the Usage screen's
 * own per-service rows carry the same numbers, so nothing is lost by drawing
 * nothing here. Android is out of scope for this app.
 */
export function UsageChart(_props: UsageChartProps) {
  return null;
}
