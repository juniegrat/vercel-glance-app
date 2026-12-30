import type { VercelDeployment } from './vercel-api';

export interface BuildTrend {
  /** Median build duration in ms over the recent window. */
  recentMs: number;
  /** Median over the window before it, for comparison. */
  priorMs: number;
  /** Positive means slower than before. */
  changeRatio: number;
  recentCount: number;
  priorCount: number;
}

/**
 * Median rather than mean: build times are a long-tailed distribution — one
 * cold cache or one queued-behind-others build doubles a mean and invents a
 * regression that is not there.
 */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Compare how long builds took recently against the window before, using the
 * deployments the app has already fetched — no extra request.
 *
 * Only successful builds count. A failed build's duration measures how fast it
 * failed, which is noise here: a project whose builds start erroring in 20s
 * would otherwise report a spectacular speed improvement.
 *
 * Returns null when either window is too thin to say anything. The threshold is
 * deliberately conservative: this is a claim about a trend, and three builds is
 * not a trend.
 */
export function buildTrend(
  deployments: VercelDeployment[],
  { minPerWindow = 4, windowSize = 10 }: { minPerWindow?: number; windowSize?: number } = {},
): BuildTrend | null {
  const durations = deployments
    .filter((d) => d.state === 'READY' && d.buildingAt && d.ready && d.ready > d.buildingAt)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((d) => d.ready! - d.buildingAt!);

  const recent = durations.slice(0, windowSize);
  const prior = durations.slice(windowSize, windowSize * 2);
  if (recent.length < minPerWindow || prior.length < minPerWindow) return null;

  const recentMs = median(recent);
  const priorMs = median(prior);
  if (priorMs === 0) return null;

  return {
    recentMs,
    priorMs,
    changeRatio: (recentMs - priorMs) / priorMs,
    recentCount: recent.length,
    priorCount: prior.length,
  };
}

/** Human summary, or null when the change is too small to be worth saying. */
export function describeTrend(trend: BuildTrend | null, minChange = 0.25): string | null {
  if (!trend || Math.abs(trend.changeRatio) < minChange) return null;
  const pct = Math.round(Math.abs(trend.changeRatio) * 100);
  const secs = (ms: number) => (ms >= 60_000 ? `${Math.round(ms / 6_000) / 10}m` : `${Math.round(ms / 1000)}s`);
  return trend.changeRatio > 0
    ? `Builds ${pct}% slower lately — ${secs(trend.recentMs)} vs ${secs(trend.priorMs)}`
    : `Builds ${pct}% faster lately — ${secs(trend.recentMs)} vs ${secs(trend.priorMs)}`;
}
