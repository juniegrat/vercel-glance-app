import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../../src/components/pressable-scale';
import { SkeletonRows } from '../../../src/components/skeleton-rows';
import { StaggeredItem } from '../../../src/components/staggered-item';
import { stateColor, StatusDot, stateTint } from '../../../src/components/status-dot';
import { useCredentials } from '../../../src/lib/credentials';
import { groupByCommit, type DeploymentSection } from '../../../src/lib/group-deployments';
import { isAccessibilityTextSize, scaledGlyph } from '../../../src/lib/scale';
import { usePalette } from '../../../src/lib/theme';
import { radius, space, type as typeScale } from '../../../src/lib/tokens';
import { errorMessage, listDeployments, type VercelDeployment } from '../../../src/lib/vercel-api';
import { syncWidgetSnapshots } from '../../../src/lib/widget-sync';

const FILTERS = [
  { key: 'all', label: 'All', opts: {} },
  { key: 'production', label: 'Production', opts: { target: 'production' as const } },
  { key: 'errors', label: 'Failed', opts: { state: 'ERROR' } },
] as const;

type FilterKey = (typeof FILTERS)[number]['key'];

/**
 * v7 filters server-side, so this narrows the request rather than hiding rows
 * the client already paid to fetch.
 */
function FilterBar({ value, onChange }: { value: FilterKey; onChange: (k: FilterKey) => void }) {
  const palette = usePalette();
  return (
    <View style={styles.filterBar}>
      {FILTERS.map((f) => {
        const active = f.key === value;
        return (
          <PressableScale
            key={f.key}
            style={StyleSheet.flatten([
              styles.filterChip,
              { borderColor: active ? palette.accent : palette.rule },
              active && { backgroundColor: palette.surface },
            ])}
            onPress={() => onChange(f.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Show ${f.label.toLowerCase()} deployments`}
          >
            <Text style={[typeScale.label, { color: active ? palette.accent : palette.inkSecondary }]}>
              {f.label.toUpperCase()}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

function DeploymentRow({
  deployment,
  showState,
  last,
}: {
  deployment: VercelDeployment;
  /** Only when the group is mixed — otherwise the band already said it. */
  showState: boolean;
  last: boolean;
}) {
  const palette = usePalette();
  const router = useRouter();
  // `flex: 1` on the name means flexBasis 0, so it only gets what the
  // intrinsically-sized siblings leave over. At AX sizes that is a couple of
  // characters. Stacking is the fix; shrinking the siblings is not.
  const stacked = isAccessibilityTextSize();

  const open = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/deployment/${deployment.uid}`);
  };

  return (
    <PressableScale
      style={StyleSheet.flatten([
        styles.row,
        stacked && styles.rowStacked,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.rule },
      ])}
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${deployment.name}, ${deployment.target === 'production' ? 'production' : 'preview'}, ${deployment.state.toLowerCase()}`}
      accessibilityHint="Opens deployment details"
    >
      <Text style={[typeScale.title, styles.rowName, { color: palette.ink }]} numberOfLines={1}>
        {deployment.name}
      </Text>
      {showState && (
        <>
          <StatusDot state={deployment.state} size={6} />
          <Text style={[typeScale.label, { color: stateColor(deployment.state, palette) }]}>{deployment.state}</Text>
        </>
      )}
      {/* Target in mono: it's an environment identifier, not prose. */}
      <Text
        style={[
          typeScale.monoMeta,
          { color: deployment.target === 'production' ? palette.ink : palette.inkSecondary },
        ]}
      >
        {deployment.target === 'production' ? 'production' : 'preview'}
      </Text>
      {/* Rows navigate. Without a disclosure glyph nothing on screen says so. */}
      <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
    </PressableScale>
  );
}

/**
 * One card per push. The card is the grouping — commit and shared state sit in
 * a tinted band at the top, the projects it deployed to sit underneath. State
 * reads as a colour field before a single word is parsed, which is the whole
 * job of a glance app.
 */
function CommitCard({ section, index }: { section: DeploymentSection; index: number }) {
  const palette = usePalette();
  const uniform = section.uniformState;

  return (
    <StaggeredItem index={index}>
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
        <View
          style={[
            styles.band,
            { backgroundColor: uniform ? stateTint(uniform, palette) : palette.inset, borderBottomColor: palette.rule },
          ]}
        >
          <View style={styles.bandTop}>
            {uniform ? (
              <>
                <StatusDot state={uniform} />
                <Text style={[typeScale.label, { color: stateColor(uniform, palette) }]}>
                  {section.data.length > 1 ? `${section.data.length} ${uniform}` : uniform}
                </Text>
              </>
            ) : (
              <Text style={[typeScale.label, { color: palette.inkSecondary }]}>
                {section.data.length} DEPLOYMENTS
              </Text>
            )}
            <View style={styles.bandSpacer} />
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>{section.when}</Text>
          </View>
          <Text style={[typeScale.commit, { color: palette.ink }]} numberOfLines={2}>
            {section.title}
          </Text>
          {section.branch && (
            <View style={styles.branchRow}>
              <SymbolView name="arrow.triangle.branch" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
              <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>{section.branch}</Text>
            </View>
          )}
        </View>
        {section.data.map((d, i) => (
          <DeploymentRow
            key={d.uid}
            deployment={d}
            showState={!uniform}
            last={i === section.data.length - 1}
          />
        ))}
      </View>
    </StaggeredItem>
  );
}

export default function DeploymentsScreen() {
  const palette = usePalette();
  const { token, teamId } = useCredentials();

  // Infinite, not a fixed page. The old call hard-capped at 20 deployments with
  // no way to reach anything older; v7 returns a cursor in `pagination.next`.
  const [filter, setFilter] = useState<FilterKey>('all');
  const filterOpts = FILTERS.find((f) => f.key === filter)!.opts;

  const query = useInfiniteQuery({
    queryKey: ['deployments', teamId, filter],
    queryFn: ({ pageParam }) =>
      listDeployments(token!, { ...filterOpts, until: pageParam }, teamId ?? undefined),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !!token,
    refetchInterval: 30_000,
  });

  const deployments = useMemo(
    () => query.data?.pages.flatMap((p) => p.deployments) ?? [],
    [query.data],
  );
  const sections = useMemo(() => groupByCommit(deployments), [deployments]);

  useEffect(() => {
    if (deployments.length) void syncWidgetSnapshots(deployments);
  }, [deployments]);

  // No SafeAreaView here: inside a bottom-tab screen the tab bar already
  // consumes insets.bottom, so edges={['bottom']} added a second ~34pt band of
  // dead space on every Face ID iPhone.
  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <FlatList
        data={sections}
        keyExtractor={(s) => s.key}
        // Lets the native stack collapse the large title on scroll.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        ListHeaderComponent={<FilterBar value={filter} onChange={setFilter} />}
        renderItem={({ item, index }) => <CommitCard section={item} index={index} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={palette.accent} />
        }
        ListEmptyComponent={
          query.isLoading ? (
            <SkeletonRows />
          ) : (
            // H31/H32: an empty or failed view still needs a way forward. The
            // error branch offers the recovery action the message describes;
            // the empty branch explains what belongs here.
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                {query.error ? 'Couldn’t reach Vercel' : 'No deployments yet'}
              </Text>
              <Text style={[styles.emptyBody, { color: palette.inkSecondary }]}>
                {query.error ? errorMessage(query.error) : 'Push a commit and it’ll show up here.'}
              </Text>
              {query.error && (
                <PressableScale
                  style={StyleSheet.flatten([styles.retry, { backgroundColor: palette.accent }])}
                  onPress={() => void query.refetch()}
                  accessibilityRole="button"
                  accessibilityLabel="Try again"
                >
                  <Text style={[typeScale.button, { color: palette.onAccent }]}>Try again</Text>
                </PressableScale>
              )}
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { padding: space.md, gap: space.md, paddingBottom: space.xl },
  filterBar: { flexDirection: 'row', gap: space.sm },
  filterChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: space.md,
    minHeight: 32,
    justifyContent: 'center',
  },
  card: { borderRadius: radius.xl, borderWidth: 1, overflow: 'hidden' },
  band: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.md, gap: space.xs, borderBottomWidth: 1 },
  bandTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  bandSpacer: { flex: 1 },
  branchRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.xxs },
  // minHeight, not height: RN Text scales with the user's reading size, so a
  // fixed row clips the project name at large Dynamic Type settings. Keeps the
  // 44pt floor while letting the row grow.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 44,
    gap: space.smPlus,
  },
  rowName: { flex: 1 },
  // At AX text sizes the row becomes a left-aligned column.
  rowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  emptyWrap: { alignItems: 'center', marginTop: space['4xl'], paddingHorizontal: space.xl, gap: space.sm },
  retry: { marginTop: space.sm, borderRadius: radius.md, paddingHorizontal: space.xl, paddingVertical: space.md, minHeight: 44, justifyContent: 'center' },
  emptyTitle: typeScale.emptyTitle,
  emptyBody: { ...typeScale.body, textAlign: 'center' as const },
});
