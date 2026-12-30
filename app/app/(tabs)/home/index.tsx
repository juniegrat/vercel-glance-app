import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../../src/components/pressable-scale';
import { MeshBackdrop } from '../../../src/components/mesh-backdrop';
import { OverviewHero } from '../../../src/components/overview-hero';
import { SkeletonRows } from '../../../src/components/skeleton-rows';
import { stateColor, StatusDot } from '../../../src/components/status-dot';
import { useCredentials } from '../../../src/lib/credentials';
import { scaledGlyph } from '../../../src/lib/scale';
import { usePalette } from '../../../src/lib/theme';
import { radius, space, type as typeScale } from '../../../src/lib/tokens';
import {
  errorMessage,
  getBillingPeriod,
  listCerts,
  listDeployments,
  listProjects,
  listStores,
  relativeTime,
  type VercelDeployment,
} from '../../../src/lib/vercel-api';

const SCAN_LIMIT = 40;

/**
 * The overview the dashboard opens on, reduced to the one question this app
 * exists to answer: is anything broken or still building, right now, anywhere.
 *
 * Everything here is derived from ONE deployments request. The temptation was a
 * per-project fetch for a richer grid — ~30 requests to render a landing screen
 * that must be readable within a second of a push notification. The account-wide
 * list already carries state, target, project name and commit, so the whole
 * screen is a fold over it.
 *
 * Spend is deliberately NOT fetched here. The charges endpoint is ~22 MB; the
 * cycle header shows only what the cheap `/v2/teams` call already knows, and the
 * money itself lives one tap away in Usage.
 */
function Attention({ deployments }: { deployments: VercelDeployment[] }) {
  const palette = usePalette();
  const router = useRouter();

  const failing = deployments.filter((d) => d.state === 'ERROR');
  const building = deployments.filter((d) => d.state === 'BUILDING' || d.state === 'QUEUED');
  const needsAttention = [...failing, ...building];

  const open = (uid: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/deployment/${uid}`);
  };

  // Nothing to act on: the hero above already says "All clear" in the headline,
  // and printing it twice spends the screen's emphasis on the calm case. (On a
  // platform without the SwiftUI hero this leaves the state to the tab bar
  // alone — acceptable while iOS is the only supported platform.)
  if (needsAttention.length === 0) return null;

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
      <Text style={[typeScale.section, { color: palette.inkSecondary }]}>
        {failing.length > 0 ? 'NEEDS ATTENTION' : 'IN FLIGHT'}
      </Text>
      {needsAttention.slice(0, 6).map((d) => (
        <PressableScale
          key={d.uid}
          style={styles.row}
          onPress={() => open(d.uid)}
          accessibilityRole="button"
          accessibilityLabel={`${d.name}, ${d.state.toLowerCase()}, ${d.target === 'production' ? 'production' : 'preview'}, ${relativeTime(d.createdAt)}`}
          accessibilityHint="Opens deployment details"
        >
          <StatusDot state={d.state} size={8} />
          <Text style={[typeScale.title, styles.rowName, { color: palette.ink }]} numberOfLines={1}>
            {d.name}
          </Text>
          <Text style={[typeScale.label, { color: stateColor(d.state, palette) }]}>{d.state}</Text>
          <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
            {relativeTime(d.createdAt)}
          </Text>
          <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
        </PressableScale>
      ))}
    </View>
  );
}

export default function HomeScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { token, teamId } = useCredentials();

  const deployments = useQuery({
    queryKey: ['home-deployments', teamId],
    queryFn: () => listDeployments(token!, { limit: SCAN_LIMIT }, teamId ?? undefined),
    enabled: !!token,
    // In-flight builds change state on their own; this screen is the one a push
    // notification lands on, so it must not show a stale BUILDING for minutes.
    refetchInterval: 30_000,
  });

  const projects = useQuery({
    queryKey: ['projects', teamId],
    queryFn: () => listProjects(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: 5 * 60 * 1000,
  });

  const period = useQuery({
    queryKey: ['billing-period', teamId],
    queryFn: () => getBillingPeriod(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: 6 * 60 * 60 * 1000,
  });

  /*
   * Account inventory. Both are small, cached hard, and only ever add rows to
   * the card below — nothing here blocks the answer at the top of the screen.
   * Certificates are the one with teeth: a cert that fails to renew takes the
   * site down at expiry, and the soonest expiry is the only date worth a row.
   */
  const certs = useQuery({
    queryKey: ['certs', teamId],
    queryFn: () => listCerts(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: 6 * 60 * 60 * 1000,
  });
  const stores = useQuery({
    queryKey: ['stores', teamId],
    queryFn: () => listStores(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const rows = deployments.data?.deployments ?? [];
  const production = rows.filter((d) => d.target === 'production');
  const daysLeft = period.data
    ? Math.max(0, Math.ceil((new Date(period.data.cycleEnd).getTime() - Date.now()) / 86_400_000))
    : null;

  const productionRows = dedupeByProject(production).slice(0, 8);
  // Soonest expiry only: listCerts sorts by it, and four rows of dates nobody
  // acts on would bury the one that matters.
  const nextCert = certs.data?.[0] ?? null;
  const certDaysLeft = nextCert?.expiresAt
    ? Math.max(0, Math.ceil((nextCert.expiresAt - Date.now()) / 86_400_000))
    : null;

  /*
   * The list is wrapped in a flex View and carries no `style` of its own, which
   * is what the other two tabs do. A `style={{flex:1}}` directly on the list
   * left the large title unrendered — the header reserved its space and drew
   * nothing in it.
   */
  const tone: 'ready' | 'error' | 'building' =
    rows.some((d) => d.state === 'ERROR')
      ? 'error'
      : rows.some((d) => d.state === 'BUILDING' || d.state === 'QUEUED')
        ? 'building'
        : 'ready';

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
    {/* Behind the list, so the glass hero has something to refract and the
        state is readable peripherally before any text is. */}
    {deployments.data && <MeshBackdrop tone={tone} />}
    <FlatList
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      data={productionRows}
      keyExtractor={(d) => d.uid}
      refreshControl={
        <RefreshControl
          refreshing={deployments.isRefetching}
          onRefresh={() => void deployments.refetch()}
          tintColor={palette.inkSecondary}
        />
      }
      ListHeaderComponent={
        <View style={styles.stack}>
          {deployments.isLoading && <SkeletonRows count={4} />}

          {deployments.error && (
            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
              <Text style={[typeScale.emptyTitle, { color: palette.ink }]}>Couldn’t reach Vercel</Text>
              <Text style={[typeScale.body, { color: palette.inkSecondary }]}>
                {errorMessage(deployments.error)}
              </Text>
            </View>
          )}

          {/* The answer first, in native SwiftUI: headline state and a week of
              activity. The rows below stay plain React Native — they are the
              tappable part, and a SwiftUI list here would cost the FlatList
              virtualization the deployments tab already avoids losing. */}
          {deployments.data && (
            <OverviewHero
              deployments={rows}
              daysLeft={daysLeft}
              projectCount={projects.data?.length ?? null}
            />
          )}

          {deployments.data && <Attention deployments={rows} />}

          {/* Production, per project, most recent first — "what is live" rather
              than "what happened", which the deployments tab already answers. */}
          {productionRows.length > 0 && (
            <Text style={[typeScale.section, styles.sectionLabel, { color: palette.inkSecondary }]}>
              PRODUCTION
            </Text>
          )}
        </View>
      }
      renderItem={({ item, index }) => (
        <PressableScale
          style={StyleSheet.flatten([
            styles.productionRow,
            {
              backgroundColor: palette.surface,
              borderColor: palette.rule,
              borderTopWidth: index === 0 ? 1 : 0,
              borderTopLeftRadius: index === 0 ? radius.xl : 0,
              borderTopRightRadius: index === 0 ? radius.xl : 0,
              borderBottomLeftRadius: index === productionRows.length - 1 ? radius.xl : 0,
              borderBottomRightRadius: index === productionRows.length - 1 ? radius.xl : 0,
            },
          ])}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push(`/deployment/${item.uid}`);
          }}
          accessibilityRole="button"
          accessibilityLabel={`${item.name} production, ${item.state.toLowerCase()}, ${relativeTime(item.createdAt)}`}
          accessibilityHint="Opens deployment details"
        >
          <StatusDot state={item.state} size={6} />
          <Text style={[typeScale.body, styles.rowName, { color: palette.ink }]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
            {relativeTime(item.createdAt)}
          </Text>
          <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
        </PressableScale>
      )}
      ListFooterComponent={
        <View style={styles.stack}>
          {/* Cycle and inventory: two numbers from calls the app already makes, and
          a way into the screen that costs 22 MB rather than fetching it here. */}
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
        <Text style={[typeScale.section, { color: palette.inkSecondary }]}>ACCOUNT</Text>
        <View style={styles.row}>
          <Text style={[typeScale.body, styles.rowName, { color: palette.ink }]}>Projects</Text>
          <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
            {projects.data ? String(projects.data.length) : '—'}
          </Text>
        </View>
        {stores.data && stores.data.length > 0 && (
          <View style={styles.row}>
            <Text style={[typeScale.body, styles.rowName, { color: palette.ink }]}>Stores</Text>
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
              {String(stores.data.length)}
            </Text>
          </View>
        )}
        {nextCert && (
          <View style={styles.row}>
            <Text style={[typeScale.body, styles.rowName, { color: palette.ink }]} numberOfLines={1}>
              {`Cert · ${nextCert.cns[0] ?? ''}`}
            </Text>
            {/* Amber inside a month: renewal is automatic, but a failed renewal
                is only actionable while there is still time to notice it. */}
            <Text
              style={[
                typeScale.metaQuiet,
                { color: certDaysLeft !== null && certDaysLeft < 30 ? palette.building : palette.inkSecondary },
              ]}
            >
              {certDaysLeft !== null ? `${certDaysLeft}d` : '—'}
            </Text>
          </View>
        )}
        {period.data && (
          <View style={styles.row}>
            <Text style={[typeScale.body, styles.rowName, { color: palette.ink }]}>
              {`Billing cycle · ${period.data.plan ?? ''}`.trim()}
            </Text>
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
              {daysLeft !== null ? `${daysLeft}d left` : period.data.cycleEnd}
            </Text>
          </View>
        )}
        <PressableScale
          style={styles.row}
          onPress={() => router.push('/usage')}
          accessibilityRole="button"
          accessibilityLabel="Open usage and spend"
        >
          <Text style={[typeScale.body, styles.rowName, { color: palette.accent }]}>Usage & spend</Text>
          <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
            </PressableScale>
          </View>
        </View>
      }
    />
    </View>
  );
}

/**
 * One row per project. The account-wide list is chronological, so a project
 * that deployed to production five times today would otherwise fill the card
 * and push every other project off it.
 */
function dedupeByProject(deployments: VercelDeployment[]): VercelDeployment[] {
  const seen = new Set<string>();
  return deployments.filter((d) => {
    if (seen.has(d.name)) return false;
    seen.add(d.name);
    return true;
  });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: space.md, gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.smPlus, minHeight: 44 },
  rowName: { flex: 1 },
  /** Cards inside a list header/footer keep their own vertical rhythm. */
  stack: { gap: space.md },
  sectionLabel: { paddingHorizontal: space.xs, paddingTop: space.sm },
  /*
   * Rows are list items, not children of a card, so each paints its own
   * surface and only the first and last round their corners — otherwise the
   * production list reads as eight separate cards.
   */
  productionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.smPlus,
    minHeight: 44,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
  },
});
