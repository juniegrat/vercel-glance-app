import { Host } from '@expo/ui';
import {
  Chart,
  GlassEffectContainer,
  HStack,
  Image,
  Spacer,
  Text as SwiftText,
  VStack,
} from '@expo/ui/swift-ui';
import { font, foregroundStyle, glassEffect, padding } from '@expo/ui/swift-ui/modifiers';
import { buildTrend, describeTrend } from '../lib/build-trend';
import { usePalette } from '../lib/theme';
import type { VercelDeployment } from '../lib/vercel-api';

const DAYS = 7;

export interface OverviewHeroProps {
  deployments: VercelDeployment[];
  /** Days left in the billing cycle, when the account exposes one. */
  daysLeft: number | null;
  projectCount: number | null;
}

/**
 * The answer, in native SwiftUI: headline state, then a week of deploy activity
 * as a Swift Charts bar per day, inside a Liquid Glass card.
 *
 * Every number is folded from the deployments request the screen already makes.
 * A chart is not worth a second network call on the screen a push notification
 * opens, and the daily buckets are the cheapest honest signal in the payload:
 * they show whether today is normal without asking the API anything new.
 */
export function OverviewHero({ deployments, daysLeft, projectCount }: OverviewHeroProps) {
  const palette = usePalette();

  const failing = deployments.filter((d) => d.state === 'ERROR');
  const building = deployments.filter((d) => d.state === 'BUILDING' || d.state === 'QUEUED');

  const headline =
    failing.length > 0
      ? `${failing.length} failing`
      : building.length > 0
        ? `${building.length} building`
        : 'All clear';
  const symbol =
    failing.length > 0
      ? 'exclamationmark.triangle.fill'
      : building.length > 0
        ? 'arrow.triangle.2.circlepath'
        : 'checkmark.circle.fill';
  const accent =
    failing.length > 0 ? palette.error : building.length > 0 ? palette.building : palette.ready;

  // Local midnights, walked back a day at a time: subtracting 86.4e6 ms is a
  // day off across a DST boundary, and Paris has two transitions each year.
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const buckets = Array.from({ length: DAYS }, (_, i) => {
    const start = new Date(midnight);
    start.setDate(start.getDate() - (DAYS - 1 - i));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const inDay = deployments.filter(
      (d) => d.createdAt >= start.getTime() && d.createdAt < end.getTime(),
    );
    return {
      label: String(start.getDate()),
      total: inDay.length,
      failed: inDay.some((d) => d.state === 'ERROR'),
    };
  });

  const week = buckets.reduce((sum, b) => sum + b.total, 0);
  const succeeded = deployments.filter((d) => d.state === 'READY').length;
  // Null unless there is enough history AND the change is big enough to mean
  // something — silence is the correct output most of the time.
  const trend = describeTrend(buildTrend(deployments));

  return (
    <Host style={{ height: 250 }} colorScheme={palette.isDark ? 'dark' : 'light'}>
      <GlassEffectContainer spacing={12}>
        <VStack
          alignment="leading"
          spacing={10}
          modifiers={[
            padding({ all: 16 }),
            glassEffect({ glass: { variant: 'regular' }, shape: 'roundedRectangle', cornerRadius: 24 }),
          ]}
        >
          <HStack>
            <VStack alignment="leading" spacing={2}>
              <SwiftText
                modifiers={[font({ textStyle: 'footnote' }), foregroundStyle(palette.inkSecondary)]}
              >
                {[
                  projectCount != null ? `${projectCount} projects` : null,
                  daysLeft != null ? `${daysLeft}d left in cycle` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Vercel'}
              </SwiftText>
              <SwiftText modifiers={[font({ textStyle: 'largeTitle', weight: 'bold' })]}>
                {headline}
              </SwiftText>
            </VStack>
            <Spacer />
            <Image systemName={symbol} size={34} color={accent} />
          </HStack>

          {/* One bar per day. A day that contained a failure is drawn in the
              error colour, so the week reads as a pattern rather than a count —
              "it breaks every afternoon" is visible, and no extra request. */}
          <Chart
            style={{ height: 96 }}
            type="bar"
            animate
            data={buckets.map((b) => ({
              x: b.label,
              y: b.total,
              color: b.failed ? palette.error : palette.accent,
            }))}
            barStyle={{ cornerRadius: 3 }}
          />

          <SwiftText modifiers={[font({ textStyle: 'caption' }), foregroundStyle(palette.inkSecondary)]}>
            {trend ?? `${week} deploys in ${DAYS} days · ${succeeded} ready in the last ${deployments.length}`}
          </SwiftText>
        </VStack>
      </GlassEffectContainer>
    </Host>
  );
}
