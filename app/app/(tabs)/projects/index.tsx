import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../../src/components/pressable-scale';
import { ProjectIcon } from '../../../src/components/project-icon';
import { SkeletonRows } from '../../../src/components/skeleton-rows';
import { StaggeredItem } from '../../../src/components/staggered-item';
import { stateColor, StatusDot } from '../../../src/components/status-dot';
import { useCredentials } from '../../../src/lib/credentials';
import { scaledGlyph } from '../../../src/lib/scale';
import { usePalette } from '../../../src/lib/theme';
import { radius, space, type as typeScale } from '../../../src/lib/tokens';
import {
  errorMessage,
  listProjects,
  projectIconHost,
  relativeTime,
  type VercelProject,
} from '../../../src/lib/vercel-api';

function ProjectRow({ project, index }: { project: VercelProject; index: number }) {
  const palette = usePalette();
  const router = useRouter();
  /*
   * Production, falling back to the newest deployment. `latestDeployments[0]`
   * is frequently a preview, so showing it as *the* project state answered a
   * different question than the one the row appears to answer.
   */
  const shown = project.targets?.production ?? project.latestDeployments?.[0];
  const isProd = !!project.targets?.production;

  const rowStyle = StyleSheet.flatten([styles.row, { backgroundColor: palette.surface, borderColor: palette.rule }]);

  // A project with no deployment still has a project page worth opening; only
  // one that has never deployed at all is inert.
  const open = project.hasDeployments !== false || shown
    ? () => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push(`/project/${project.id}`);
      }
    : undefined;

  const body = (
    <>
      {shown ? <StatusDot state={shown.state} /> : <View style={styles.noDot} />}
      {/* The site's own icon — the fastest way to find a known project in a
          list of thirty near-identical rows. */}
      <ProjectIcon name={project.name} host={projectIconHost(project)} />
      <Text style={[typeScale.title, styles.rowName, { color: palette.ink }]} numberOfLines={1}>
        {project.name}
      </Text>
      {/* WCAG 1.4.1 / design.md: colour is never the sole carrier of state.
          The dot alone encoded it here, while every sibling surface pairs
          dot + word. */}
      {shown && (
        <Text style={[typeScale.label, { color: stateColor(shown.state, palette) }]}>{shown.state}</Text>
      )}
      <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]} numberOfLines={1}>
        {isProd ? 'production' : (project.framework ?? 'other')}
      </Text>
      <Text style={[typeScale.metaQuiet, styles.rowTime, { color: palette.inkSecondary }]} numberOfLines={1}>
        {shown ? relativeTime(shown.createdAt) : '—'}
      </Text>
      {open && <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />}
    </>
  );

  return (
    <StaggeredItem index={index}>
      {open ? (
        <PressableScale
          style={rowStyle}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={
            shown
              ? `${project.name}, ${isProd ? 'production' : 'latest deployment'} ${shown.state.toLowerCase()}`
              : project.name
          }
          accessibilityHint="Opens project"
        >
          {body}
        </PressableScale>
      ) : (
        <View
          style={[rowStyle, styles.rowInert]}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${project.name}, no deployments`}
        >
          {body}
        </View>
      )}
    </StaggeredItem>
  );
}

export default function ProjectsScreen() {
  const palette = usePalette();
  const { token, teamId } = useCredentials();

  const query = useQuery({
    queryKey: ['projects', teamId],
    queryFn: () => listProjects(token!, teamId ?? undefined),
    enabled: !!token,
  });

  // No SafeAreaView here: inside a bottom-tab screen the tab bar already
  // consumes insets.bottom, so edges={['bottom']} added a second ~34pt band of
  // dead space on every Face ID iPhone.
  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <FlatList
        data={query.data ?? []}
        keyExtractor={(p) => p.id}
        // Lets the native stack collapse the large title on scroll.
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        // Single card around the whole inventory — matches the carded language
        // of the deployments list without implying groups that don't exist here.
        ListHeaderComponent={
          query.data?.length ? <View style={[styles.cardTop, { borderColor: palette.rule, backgroundColor: palette.surface }]} /> : null
        }
        ListFooterComponent={
          query.data?.length ? <View style={[styles.cardBottom, { borderColor: palette.rule, backgroundColor: palette.surface }]} /> : null
        }
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={palette.accent} />
        }
        renderItem={({ item, index }) => <ProjectRow project={item} index={index} />}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: palette.rule }]} />}
        ListEmptyComponent={
          query.isLoading ? (
            <SkeletonRows />
          ) : (
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                {query.error ? 'Couldn’t reach Vercel' : 'No projects'}
              </Text>
              <Text style={[styles.emptyBody, { color: palette.inkSecondary }]}>
                {query.error ? errorMessage(query.error) : 'Projects on this account will appear here.'}
              </Text>
              {/* Same recovery affordance as the deployments list — an error
                  state that only describes the problem is a dead end. */}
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
  list: { padding: space.md },
  // Rounded caps that close the card around the flat rows between them.
  cardTop: { height: space.sm, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderWidth: 1, borderBottomWidth: 0 },
  cardBottom: { height: space.sm, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl, borderWidth: 1, borderTopWidth: 0 },
  rowTime: { minWidth: 52, textAlign: 'right' },
  // Same one-line rhythm as the deployments list: hairline-separated rows rather
  // than a card each. Card chrome (fill + border + radius) on a tinted page was
  // three separations doing one job, at half the density.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 44,
    gap: space.smPlus,
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  // Inert rows read as reference material, not as a broken button.
  rowInert: { opacity: 0.55 },
  noDot: { width: 8 },
  rowName: { flex: 1 },
  // Indented past dot + icon so the rule starts where the project name does.
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.lg + 8 + space.md + 20 + space.smPlus },
  emptyWrap: { alignItems: 'center', marginTop: space['4xl'], paddingHorizontal: space.xl, gap: space.sm },
  retry: { marginTop: space.sm, borderRadius: radius.md, paddingHorizontal: space.xl, paddingVertical: space.md, minHeight: 44, justifyContent: 'center' },
  emptyTitle: typeScale.emptyTitle,
  emptyBody: { ...typeScale.body, textAlign: 'center' as const },
});
