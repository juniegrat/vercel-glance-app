import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SkeletonRows } from '../src/components/skeleton-rows';
import { UsageChart } from '../src/components/usage-chart';
import { useCredentials } from '../src/lib/credentials';
import { usePalette } from '../src/lib/theme';
import { radius, space, type as typeScale } from '../src/lib/tokens';
import {
  currentBillingRange,
  errorMessage,
  getBillingPeriod,
  getUsage,
  inclusiveEnd,
  type VercelUsageLine,
} from '../src/lib/vercel-api';

const STALE_MS = 6 * 60 * 60 * 1000;

function useFormatters(currency: string) {
  return useMemo(
    () => ({
      money: (n: number) =>
        new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency,
          // Sub-cent lines are real (ISR reads bill at $0.01/month); rounding
          // them to $0.00 makes a row look like a bug.
          maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2,
        }).format(n),
      quantity: (n: number) =>
        new Intl.NumberFormat(undefined, {
          maximumFractionDigits: n < 10 ? 2 : 0,
        }).format(n),
    }),
    [currency],
  );
}

function UsageRow({
  line,
  format,
}: {
  line: VercelUsageLine;
  format: ReturnType<typeof useFormatters>;
}) {
  const palette = usePalette();
  const amount = `${format.quantity(line.quantity)}${line.unit ? ` ${line.unit}` : ''}`;
  // Gross, because that is the number the dashboard's Usage panel shows and
  // therefore the one the user can cross-check. The after-credit figure is the
  // headline's business, not the row's.
  const cost = line.effectiveCost;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${line.service}, ${amount}, ${format.money(cost)}`}
    >
      <View style={styles.rowMain}>
        <Text style={[typeScale.body, { color: palette.ink }]} numberOfLines={1}>
          {line.service}
        </Text>
        <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]} numberOfLines={1}>
          {amount}
        </Text>
      </View>
      {/* Tabular figures: a column of costs that jitters is unreadable. */}
      <Text style={[typeScale.metaQuiet, { color: cost > 0 ? palette.ink : palette.inkSecondary }]}>
        {format.money(cost)}
      </Text>
    </View>
  );
}

export default function UsageScreen() {
  const palette = usePalette();
  const { token, teamId } = useCredentials();
  const calendarMonth = useMemo(() => currentBillingRange(), []);

  // Fetch the billing period before querying usage.
  const period = useQuery({
    queryKey: ['billing-period', teamId],
    queryFn: () => getBillingPeriod(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: STALE_MS,
  });
  const range = period.data ?? calendarMonth;
  const rangeReady = !!token && !period.isLoading;

  const usage = useQuery({
    queryKey: ['usage', range.from, range.to, teamId],
    queryFn: () => getUsage(token!, range.from, range.to, teamId ?? undefined),
    enabled: rangeReady,
    staleTime: STALE_MS,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const credit = period.data?.includedCreditUsd;
  const daysLeft = period.data
    ? Math.max(
        0,
        Math.ceil(
          (new Date(period.data.cycleEnd).getTime() - Date.now()) / 86_400_000,
        ),
      )
    : null;

  const format = useFormatters(usage.data?.currency ?? 'USD');
  // Apply credits before showing the amount due.
  const creditUsed =
    credit == null || !usage.data
      ? 0
      : usage.data.billedTotal > 0
        ? credit
        : Math.min(credit, usage.data.effectiveTotal);
  // `range.to` is the exclusive end sent to the API — showing it would claim a
  // day the totals do not include.
  const periodLabel = `${range.from} → ${usage.data?.through ?? inclusiveEnd(range.to)}`;

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={usage.isFetching && !usage.isLoading}
          onRefresh={() => void usage.refetch()}
          tintColor={palette.inkSecondary}
        />
      }
    >
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Usage',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: palette.bg },
          headerTitleStyle: { color: palette.ink },
          headerTintColor: palette.accent,
          headerShadowVisible: false,
        }}
      />

      {usage.isLoading && (
        <>
          <SkeletonRows count={6} />
          {/* Large billing windows can take several seconds to load. */}
          <Text style={[typeScale.meta, styles.hint, { color: palette.inkSecondary }]}>
            Vercel returns billing data unaggregated — a full month can take several seconds.
          </Text>
        </>
      )}

      {usage.error && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.emptyTitle, { color: palette.ink }]}>Couldn’t load usage</Text>
          <Text style={[typeScale.body, { color: palette.inkSecondary }]}>{errorMessage(usage.error)}</Text>
          {/* The underlying reason, verbatim. `errorMessage` deliberately keeps
              status codes out of the UI, but this request is the one that can
              fail for reasons the generic copy can't distinguish — a timed-out
              week, a scope refusal, a dropped connection — and without the raw
              line there is nothing to act on. It carries no credential: the
              token travels in a header, never in the URL echoed back here. */}
          <Text style={[typeScale.mono, { color: palette.inkSecondary }]} selectable>
            {String((usage.error as Error)?.message ?? usage.error).slice(0, 200)}
          </Text>
          <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
            Billing charges are documented for team scope. On a personal account this endpoint may
            refuse. Pull to retry.
          </Text>
        </View>
      )}

      {usage.data && (
        <>
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
            <Text style={[typeScale.section, { color: palette.inkSecondary }]}>
              {period.data ? 'THIS BILLING CYCLE' : 'THIS MONTH'}
            </Text>
            <Text style={[styles.total, { color: palette.ink }]}>
              {format.money(usage.data.effectiveTotal)}
            </Text>
            <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>
              {periodLabel}
              {daysLeft !== null ? ` · ${daysLeft}d left` : ''}
            </Text>

            {/* The one honest allowance in the whole billing surface: included
                credit is a real published number, unlike bandwidth or build
                minutes, which have no quota endpoint at all. */}
            {credit ? (
              <>
                <View style={[styles.creditTrack, { backgroundColor: palette.inset }]}>
                  <View
                    style={[
                      styles.creditFill,
                      {
                        backgroundColor: creditUsed >= credit ? palette.building : palette.ready,
                        width: `${(creditUsed / credit) * 100}%`,
                      },
                    ]}
                  />
                </View>
                <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
                  {`${format.money(creditUsed)} of ${format.money(credit)} included credit used · ${format.money(usage.data.billedTotal)} on-demand`}
                </Text>
              </>
            ) : (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
                {`${format.money(usage.data.billedTotal)} charged after included credit.`}
              </Text>
            )}

            <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
              Amounts are gross usage cost, matching Vercel's Usage panel. Bandwidth, build minutes
              and invocations have no published quota — only the credit above does.
            </Text>
          </View>

          {/* Native SwiftUI: Swift Charts over the same rows the list below
              prints, so the shape of the bill reads before any number does. */}
          <UsageChart
            lines={usage.data.lines}
            totalCost={usage.data.effectiveTotal}
            currency={usage.data.currency}
            from={usage.data.from}
            through={usage.data.through}
          />

          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
            <Text style={[typeScale.section, { color: palette.inkSecondary }]}>BY SERVICE</Text>
            {usage.data.lines.map((line) => (
              <UsageRow key={line.service} line={line} format={format} />
            ))}
            {usage.data.lines.length === 0 && (
              <Text style={[typeScale.body, { color: palette.inkSecondary }]}>
                Nothing consumed in this period yet.
              </Text>
            )}
          </View>

          {usage.data.projects.length > 0 && (
            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
              <Text style={[typeScale.section, { color: palette.inkSecondary }]}>BY PROJECT</Text>
              {/* Only the rows Vercel tags with a project: seat and subscription
                  charges carry no project, so these will not sum to the total. */}
              {usage.data.projects.map((p) => (
                <View
                  key={p.id}
                  style={styles.row}
                  accessible
                  accessibilityLabel={`${p.name}, ${format.money(p.effectiveCost)}`}
                >
                  <View style={styles.rowMain}>
                    <Text style={[typeScale.body, { color: palette.ink }]} numberOfLines={1}>
                      {p.name}
                    </Text>
                  </View>
                  <Text style={[typeScale.metaQuiet, { color: palette.ink }]}>
                    {format.money(p.effectiveCost)}
                  </Text>
                </View>
              ))}
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
                Attributed charges only — subscription and seat costs have no project.
              </Text>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: space.md, gap: space.sm },
  total: { fontSize: 34, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  rowMain: { flex: 1, gap: space.xxs },
  hint: { textAlign: 'center' },
  creditTrack: { height: 6, borderRadius: radius.full, overflow: 'hidden' },
  creditFill: { height: '100%', borderRadius: radius.full },
});
