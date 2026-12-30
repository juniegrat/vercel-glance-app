import { Host } from '@expo/ui';
import {
  Chart,
  Gauge,
  GlassEffectContainer,
  HStack,
  Spacer,
  Text as SwiftText,
  VStack,
} from '@expo/ui/swift-ui';
import { cornerRadius, font, foregroundStyle, frame, glassEffect, padding } from '@expo/ui/swift-ui/modifiers';
import { usePalette } from '../lib/theme';
import type { VercelUsageLine } from '../lib/vercel-api';

const TOP_N = 6;

export interface UsageChartProps {
  lines: VercelUsageLine[];
  totalCost: number;
  currency: string;
  /** First day covered. */
  from: string;
  /** Last day covered, inclusive — not the API's exclusive `to`. */
  through: string;
}

/**
 * Real SwiftUI, rendered from React: Swift Charts for the cost breakdown and a
 * SwiftUI `Gauge` for how far into the billing period the spend happened,
 * inside a Liquid Glass container.
 *
 * Two deliberate honesty constraints carry over from the screen that hosts it:
 *
 * - The gauge measures **elapsed time**, not quota. Vercel exposes no plan
 *   limit anywhere, so a gauge of "usage against allowance" would be invented.
 *   Days into the month is a real ratio and is what makes the total legible:
 *   $175 on day 3 and $175 on day 31 are different situations.
 * - The projection is linear and labelled as a projection. It is spend-to-date
 *   scaled to the full period, not a Vercel-provided forecast.
 */
export function UsageChart({ lines, totalCost, currency, from, through }: UsageChartProps) {
  const palette = usePalette();

  const top = lines.filter((l) => l.effectiveCost > 0).slice(0, TOP_N);
  if (top.length === 0) return null;

  // Two decimals always: the same total is printed to the cent by the list
  // below, and "120 US$" next to "$120.45" reads as two different numbers.
  const money = (n: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);

  // Parsed as local calendar dates: `new Date('2026-07-01')` is UTC midnight,
  // which is the previous day in any negative-offset zone.
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const start = day(from);
  const end = day(through);
  const daysInPeriod = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  // Inclusive: a range of 07-01→07-01 is one day elapsed, not zero, or the
  // projection divides by zero on the first of the month.
  const elapsed = Math.min(
    daysInPeriod,
    Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1),
  );
  const projected = (totalCost / elapsed) * daysInPeriod;

  return (
    <Host style={{ height: 300 }} colorScheme={palette.isDark ? 'dark' : 'light'}>
      <GlassEffectContainer spacing={12}>
        <VStack
          spacing={12}
          // Without this the whole card centres: a SwiftUI VStack defaults to
          // centre alignment, and the inner stack only aligns its own children.
          alignment="leading"
          modifiers={[
            padding({ all: 16 }),
            // The shape belongs to the glass, not to a separate cornerRadius:
            // `glassEffect()` defaults to a capsule, which on a tall card
            // renders as an ellipse with the content spilling out of it.
            glassEffect({ glass: { variant: 'regular' }, shape: 'roundedRectangle', cornerRadius: 20 }),
          ]}
        >
          <VStack alignment="leading" spacing={2}>
            {/* `textStyle` rather than a fixed `size`, so every label here
                scales with Dynamic Type like the rest of the app. */}
            <SwiftText
              modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(palette.inkSecondary)]}
            >
              {`Spend · day ${elapsed} of ${daysInPeriod}`}
            </SwiftText>
            <SwiftText modifiers={[font({ textStyle: 'largeTitle', weight: 'bold' })]}>
              {money(totalCost)}
            </SwiftText>
          </VStack>

          {/* Elapsed time, not quota — see the note above. Full width, because
              a 64pt SwiftUI Gauge renders as a stubby pill: the default style
              is linear, and there is no gaugeStyle modifier to make it a dial. */}
          <Gauge
            value={elapsed}
            min={0}
            max={daysInPeriod}
            minimumValueLabel={
              <SwiftText modifiers={[font({ textStyle: 'caption2' })]}>{from.slice(8)}</SwiftText>
            }
            maximumValueLabel={
              <SwiftText modifiers={[font({ textStyle: 'caption2' })]}>{String(daysInPeriod)}</SwiftText>
            }
            modifiers={[foregroundStyle(palette.accent)]}
          />

          <Chart
            style={{ height: 150 }}
            type="bar"
            animate
            showGrid
            data={top.map((l) => ({
              // Swift Charts renders the x label verbatim; full service names
              // ("Image Optimization Transformation") collapse the plot area.
              x: shortLabel(l.service),
              y: Number(l.effectiveCost.toFixed(2)),
              color: palette.accent,
            }))}
            barStyle={{ cornerRadius: 4 }}
          />

          <SwiftText modifiers={[font({ textStyle: 'caption' }), foregroundStyle(palette.inkSecondary)]}>
            {`Trending to ${money(projected)} by month end · linear projection, not a Vercel forecast`}
          </SwiftText>
        </VStack>
      </GlassEffectContainer>
    </Host>
  );
}

/**
 * Vercel's service names are sentences ("Global Config Reads (formerly known as
 * Edge Config Reads)"). Axis labels get the distinguishing head of the name.
 */
function shortLabel(service: string): string {
  const cleaned = service.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const words = cleaned.split(' ');
  return words.length <= 2 ? cleaned : `${words[0]} ${words[1]}`;
}
