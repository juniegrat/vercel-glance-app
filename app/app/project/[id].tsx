import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '../../src/components/pressable-scale';
import { ProjectIcon } from '../../src/components/project-icon';
import { SkeletonRows } from '../../src/components/skeleton-rows';
import { stateColor, StatusDot } from '../../src/components/status-dot';
import { toast } from '../../src/components/toast';
import { useCredentials } from '../../src/lib/credentials';
import { scaledGlyph } from '../../src/lib/scale';
import { usePalette } from '../../src/lib/theme';
import { radius, space, type as typeScale } from '../../src/lib/tokens';
import {
  errorMessage,
  getProject,
  getProjectTraffic,
  listDeployments,
  listFirewallEvents,
  listProjectDomains,
  listProjectEnv,
  relativeTime,
  projectIconHost,
  type VercelUsage,
} from '../../src/lib/vercel-api';

const RECENT_LIMIT = 10;
const TRAFFIC_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The three targets Vercel scopes a project by. `development` has no
 * deployments at all — it exists so `vercel dev` can pull the right variables —
 * so its tab is about environment variables and nothing else.
 */
const ENV_TABS = [
  { key: 'production', label: 'Production' },
  { key: 'preview', label: 'Preview' },
  { key: 'development', label: 'Development' },
] as const;
type EnvTarget = (typeof ENV_TABS)[number]['key'];

/**
 * Segmented control, hand-rolled: RN's SegmentedControlIOS is gone and the
 * community package would be a dependency for one screen's worth of three
 * buttons in a track.
 */
function EnvSwitch({ value, onChange }: { value: EnvTarget; onChange: (v: EnvTarget) => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.switchTrack, { backgroundColor: palette.inset, borderColor: palette.rule }]}>
      {ENV_TABS.map((tab) => {
        const active = tab.key === value;
        return (
          <PressableScale
            key={tab.key}
            style={StyleSheet.flatten([
              styles.switchTab,
              active && { backgroundColor: palette.surface, borderColor: palette.rule },
            ])}
            onPress={() => {
              if (active) return;
              void Haptics.selectionAsync();
              onChange(tab.key);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${tab.label} environment`}
          >
            <Text
              style={[typeScale.label, { color: active ? palette.ink : palette.inkSecondary }]}
              numberOfLines={1}
            >
              {tab.label.toUpperCase()}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/**
 * The project page the dashboard has and the app didn't: what production is
 * serving right now, which domains point at it, and the last few deployments.
 *
 * Tapping a project used to jump straight to its newest deployment, which is
 * frequently a preview — so the one screen you reached from a project told you
 * nothing about production.
 */
export default function ProjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const palette = usePalette();
  const router = useRouter();
  const { token, teamId } = useCredentials();

  const project = useQuery({
    queryKey: ['project', id, teamId],
    queryFn: () => getProject(token!, id!, teamId ?? undefined),
    enabled: !!token && !!id,
  });

  const domains = useQuery({
    queryKey: ['project-domains', id, teamId],
    queryFn: () => listProjectDomains(token!, id!, teamId ?? undefined),
    enabled: !!token && !!id,
  });

  const recent = useQuery({
    queryKey: ['project-deployments', id, teamId],
    queryFn: () => listDeployments(token!, { projectId: id!, limit: RECENT_LIMIT }, teamId ?? undefined),
    enabled: !!token && !!id,
  });

  const p = project.data;

  /*
   * Web Analytics, last 7 days. Gated on `webAnalytics.enabledAt` rather than
   * on `webAnalytics` itself: every project carries the object, only an enabled
   * one carries the timestamp, and querying the rest just earns a 400. The
   * request is skipped rather than made-and-swallowed so a project list of ~30
   * does not fire ~30 doomed requests.
   *
   * The window is anchored once per mount — a `Date.now()` inside the query key
   * changes on every render and refetches forever.
   */
  const trafficWindow = useMemo(() => {
    const until = Date.now();
    return { since: until - TRAFFIC_WINDOW_MS, until };
  }, []);
  const analyticsOn = !!p?.webAnalytics?.enabledAt;
  const traffic = useQuery({
    queryKey: ['project-traffic', id, teamId],
    queryFn: () =>
      getProjectTraffic(token!, p!.id, trafficWindow.since, trafficWindow.until, teamId ?? undefined),
    enabled: !!token && analyticsOn,
    staleTime: 5 * 60 * 1000,
  });
  /*
   * Which environment the screen is describing. Production is the default
   * because it is the question the screen was built to answer; the switch is
   * for the other two, which the dashboard buries behind a filter.
   */
  const [env, setEnv] = useState<EnvTarget>('production');
  const prod = p?.targets?.production ?? null;
  const deployments = recent.data?.deployments ?? [];
  /*
   * There is no `targets.preview` — a preview is just the newest deployment
   * that isn't production, taken from the same list the RECENT card renders.
   * No extra request; a preview-less project simply shows the empty case.
   */
  const shown =
    env === 'production' ? prod : env === 'preview' ? (deployments.find((d) => d.target !== 'production') ?? null) : null;
  const shownRecent =
    env === 'development'
      ? []
      : deployments.filter((d) => (env === 'production' ? d.target === 'production' : d.target !== 'production'));
  /* Identity stays pinned to production even while previewing a preview. */
  const iconHost = p ? projectIconHost(p) : null;
  /*
   * https://vercel.com/{team}/{project}/{shortId} → strip the deployment id.
   * Sourced from the v7 list: it is the only response that carries
   * `inspectorUrl` (the project endpoint's embedded deployments do not), and
   * therefore the only place the API exposes the dashboard's team slug.
   */
  const inspector = recent.data?.deployments.find((dep) => dep.inspectorUrl)?.inspectorUrl ?? null;
  const projectUrl = inspector ? inspector.split('/').slice(0, -1).join('/') : null;

  /*
   * Per-project spend, read from whatever the Usage screen already fetched —
   * never fetched here. One charges request is ~22 MB; paying that to decorate
   * a project page would be absurd, and firing it once per project worse. If
   * the user has not opened Usage this session, this section simply is absent.
   */
  const queryClient = useQueryClient();
  const cachedUsage = queryClient
    .getQueriesData<VercelUsage>({ queryKey: ['usage'] })
    .map(([, data]) => data)
    .find((d): d is VercelUsage => !!d);
  const projectSpend = cachedUsage?.projects.find((entry) => entry.id === p?.id);

  /*
   * Firewall activity, last 7 days. Project-scoped by the API — there is no
   * account-wide variant — and an empty `actions` array is the healthy case,
   * so this renders nothing at all unless something was actually blocked.
   */
  const firewall = useQuery({
    queryKey: ['firewall', id, teamId],
    queryFn: () =>
      listFirewallEvents(token!, p!.id, trafficWindow.since, trafficWindow.until, teamId ?? undefined),
    enabled: !!token && !!p?.id,
    staleTime: 5 * 60 * 1000,
  });

  /*
   * Environment variables — names, targets and type only. The decrypted value
   * lives behind a separate per-variable endpoint that this app never calls:
   * on a phone the useful question is "is STRIPE_KEY set on production", not
   * what it says, and a secret on screen is a secret in a screenshot.
   */
  const envVars = useQuery({
    queryKey: ['project-env', id, teamId],
    queryFn: () => listProjectEnv(token!, id!, teamId ?? undefined),
    enabled: !!token && !!id,
    staleTime: 5 * 60 * 1000,
  });
  /* A variable with no `target` at all applies everywhere, so it stays. */
  const scopedEnvVars = (envVars.data?.envs ?? []).filter(
    (v) => !v.target?.length || v.target.includes(env),
  );

  const openExternal = (url: string) => {
    void Linking.openURL(url).catch(() => toast(`Couldn’t open ${url}`, 'error'));
  };

  const openDeployment = (uid: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/deployment/${uid}`);
  };

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.content}
    >
      <Stack.Screen
        options={{
          headerShown: true,
          title: p?.name ?? 'Project',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: palette.bg },
          headerTitleStyle: { color: palette.ink },
          headerTintColor: palette.accent,
          headerShadowVisible: false,
        }}
      />

      {project.isLoading && <SkeletonRows count={1} />}
      {project.error && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.emptyTitle, { color: palette.ink }]}>Couldn’t load project</Text>
          <Text style={[typeScale.body, { color: palette.inkSecondary }]}>{errorMessage(project.error)}</Text>
        </View>
      )}

      {/* Production first and by default, and labelled — the whole point of the
          screen is that "latest" and "live" are different deployments. The
          switch then re-points every card below at the chosen environment. */}
      {p && <EnvSwitch value={env} onChange={setEnv} />}

      {p && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <View style={styles.metaRow}>
            <ProjectIcon name={p.name} host={iconHost} size={22} />
            <Text style={[typeScale.section, { color: palette.inkSecondary }]}>{env.toUpperCase()}</Text>
          </View>
          {shown ? (
            <>
              <View style={styles.metaRow}>
                <StatusDot state={shown.state} size={10} />
                <Text style={[typeScale.label, { color: stateColor(shown.state, palette) }]}>{shown.state}</Text>
                <View style={styles.metaSpacer} />
                <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
                  {relativeTime(shown.createdAt)}
                </Text>
              </View>
              <Text style={[typeScale.url, { color: palette.ink }]} numberOfLines={2}>
                {shown.aliasFinal ?? shown.url}
              </Text>
              {shown.meta?.githubCommitMessage && (
                <Text
                  style={[typeScale.body, styles.commit, { color: palette.ink, borderLeftColor: palette.rule }]}
                  numberOfLines={2}
                >
                  {shown.meta.githubCommitMessage.split('\n')[0]}
                </Text>
              )}
              <PressableScale
                style={StyleSheet.flatten([styles.button, styles.buttonBlock, { backgroundColor: palette.accent }])}
                onPress={() => openExternal(`https://${shown.aliasFinal ?? shown.url}`)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${env} site`}
                accessibilityHint="Opens in browser"
              >
                <Text style={[typeScale.button, { color: palette.onAccent }]}>Open site</Text>
              </PressableScale>
              <PressableScale
                style={StyleSheet.flatten([
                  styles.button,
                  styles.buttonBlock,
                  styles.buttonGhost,
                  { borderColor: palette.rule },
                ])}
                onPress={() => openDeployment(shown.uid)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${env} deployment details`}
              >
                <Text style={[typeScale.button, { color: palette.ink }]}>Deployment details</Text>
              </PressableScale>
            </>
          ) : (
            <Text style={[typeScale.body, { color: palette.inkSecondary }]}>
              {env === 'development'
                ? 'Development runs on your machine. Only its environment variables live on Vercel.'
                : env === 'preview'
                  ? `No preview deployment in the last ${RECENT_LIMIT}.`
                  : p.hasDeployments
                    ? 'Nothing promoted to production yet.'
                    : 'No deployments yet.'}
            </Text>
          )}
        </View>
      )}

      {/* Build config, matching the deployment screen's environment line. A
          paused project keeps listing normally, so say so loudly. */}
      {p && (
        <View style={styles.metaRow}>
          {[
            p.framework ?? 'other',
            p.nodeVersion ? `node ${p.nodeVersion}` : null,
            p.serverlessFunctionRegion,
            p.link?.repo ? `${p.link.org ?? p.link.owner ?? ''}/${p.link.repo}` : null,
            p.paused ? 'PAUSED' : null,
          ]
            .filter(Boolean)
            .map((bit, i) => (
              <Text
                key={i}
                style={[typeScale.monoMeta, { color: bit === 'PAUSED' ? palette.error : palette.inkSecondary }]}
                numberOfLines={1}
              >
                {i > 0 ? '· ' : ''}
                {bit}
              </Text>
            ))}
        </View>
      )}

      {/* Domains, with the DNS record inline when one is unverified — that is
          the failure this screen exists to catch. */}
      {domains.data && domains.data.length > 0 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>DOMAINS</Text>
          {domains.data.map((dom) => (
            <View key={dom.name} style={styles.domainBlock}>
              <PressableScale
                style={styles.domainRow}
                onPress={() => openExternal(`https://${dom.name}`)}
                accessibilityRole="link"
                accessibilityLabel={`${dom.name}, ${dom.verified ? 'verified' : 'pending verification'}`}
                accessibilityHint="Opens in browser"
              >
                <Text style={[typeScale.monoMeta, styles.domainName, { color: palette.ink }]} numberOfLines={1}>
                  {dom.name}
                </Text>
                {!dom.verified && (
                  <Text style={[typeScale.label, { color: palette.building }]}>PENDING</Text>
                )}
                {dom.gitBranch && (
                  <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>{dom.gitBranch}</Text>
                )}
                <SymbolView name="arrow.up.right" tintColor={palette.inkSecondary} size={scaledGlyph(12)} />
              </PressableScale>
              {!dom.verified &&
                dom.verification?.map((v) => (
                  <Text
                    key={`${v.type}-${v.value}`}
                    style={[typeScale.mono, { color: palette.inkSecondary }]}
                    // Selectable: the point of showing a DNS record is copying it.
                    selectable
                  >
                    {v.type} {v.domain} {v.value}
                  </Text>
                ))}
            </View>
          ))}
        </View>
      )}

      {/* Traffic, only for projects that actually have Web Analytics on. A card
          reading "0 visitors" for a project that never enabled analytics is a
          lie, so the absent case renders nothing at all. */}
      {/* Traffic, spend and firewall are all production-domain facts, so they
          leave the screen rather than lie when another environment is selected. */}
      {env === 'production' && analyticsOn && traffic.data && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>TRAFFIC · 7 DAYS</Text>
          <View style={styles.metaRow}>
            <Text style={[styles.stat, { color: palette.ink }]}>
              {traffic.data.visitors.toLocaleString()}
            </Text>
            <Text style={[typeScale.body, { color: palette.inkSecondary }]}>visitors</Text>
            <View style={styles.metaSpacer} />
            <Text style={[styles.stat, { color: palette.ink }]}>
              {traffic.data.pageviews.toLocaleString()}
            </Text>
            <Text style={[typeScale.body, { color: palette.inkSecondary }]}>views</Text>
          </View>
        </View>
      )}

      {env === 'production' && projectSpend && cachedUsage && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>SPEND THIS PERIOD</Text>
          <View style={styles.metaRow}>
            <Text style={[styles.stat, { color: palette.ink }]}>
              {new Intl.NumberFormat(undefined, {
                style: 'currency',
                currency: cachedUsage.currency,
              }).format(projectSpend.effectiveCost)}
            </Text>
            <View style={styles.metaSpacer} />
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
              {`of ${new Intl.NumberFormat(undefined, { style: 'currency', currency: cachedUsage.currency }).format(cachedUsage.effectiveTotal)} · ${cachedUsage.from} → ${cachedUsage.through}`}
            </Text>
          </View>
        </View>
      )}

      {env === 'production' && firewall.data && firewall.data.length > 0 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>FIREWALL · 7 DAYS</Text>
          {firewall.data.slice(0, 8).map((event, i) => (
            <View key={`${event.ruleId ?? 'rule'}-${i}`} style={styles.metaRow}>
              <Text style={[typeScale.label, { color: palette.error }]}>
                {(event.action ?? 'blocked').toUpperCase()}
              </Text>
              <Text
                style={[typeScale.monoMeta, styles.domainName, { color: palette.ink }]}
                numberOfLines={1}
              >
                {event.ruleName ?? event.ruleId ?? event.host ?? '—'}
              </Text>
              {typeof event.count === 'number' && (
                <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
                  {event.count.toLocaleString()}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {envVars.data && envVars.data.envs.length > 0 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>
            {`ENVIRONMENT · ${scopedEnvVars.length}`}
          </Text>
          {scopedEnvVars.length === 0 && (
            <Text style={[typeScale.body, { color: palette.inkSecondary }]}>
              {`No variables scoped to ${env}.`}
            </Text>
          )}
          {scopedEnvVars.slice(0, 8).map((v) => (
            <View
              key={v.id}
              style={styles.metaRow}
              accessible
              accessibilityLabel={`${v.key}, ${(v.target ?? []).join(', ') || 'all environments'}, ${v.type ?? 'plain'}`}
            >
              <Text
                style={[typeScale.monoMeta, styles.domainName, { color: palette.ink }]}
                numberOfLines={1}
              >
                {v.key}
              </Text>
              {/* `sensitive` cannot be read back even in the dashboard, which is
                  a stronger guarantee than `encrypted` and worth distinguishing. */}
              {v.type === 'sensitive' && (
                <Text style={[typeScale.label, { color: palette.building }]}>SENSITIVE</Text>
              )}
              <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]} numberOfLines={1}>
                {(v.target ?? []).map((t) => t.slice(0, 4)).join('/')}
              </Text>
            </View>
          ))}
          {scopedEnvVars.length > 8 && (
            <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
              {`+${scopedEnvVars.length - 8} more · values are never fetched`}
            </Text>
          )}
        </View>
      )}

      {/* Recent deployments for this project only — the deployments tab is
          account-wide and needs filtering by hand to answer the same question. */}
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
        <Text style={[typeScale.section, { color: palette.inkSecondary }]}>RECENT</Text>
        {recent.isLoading && <SkeletonRows count={3} />}
        {recent.error && (
          <Text style={[typeScale.meta, { color: palette.error }]}>{errorMessage(recent.error)}</Text>
        )}
        {shownRecent.map((dep) => (
          <PressableScale
            key={dep.uid}
            style={styles.recentRow}
            onPress={() => openDeployment(dep.uid)}
            accessibilityRole="button"
            accessibilityLabel={`${dep.target === 'production' ? 'Production' : 'Preview'} deployment, ${dep.state.toLowerCase()}, ${relativeTime(dep.createdAt)}`}
            accessibilityHint="Opens deployment details"
          >
            <StatusDot state={dep.state} size={6} />
            <Text style={[typeScale.label, { color: stateColor(dep.state, palette) }]}>{dep.state}</Text>
            <Text
              style={[
                typeScale.monoMeta,
                styles.recentTarget,
                { color: dep.target === 'production' ? palette.ink : palette.inkSecondary },
              ]}
              numberOfLines={1}
            >
              {dep.meta?.githubCommitRef ?? (dep.target === 'production' ? 'production' : 'preview')}
            </Text>
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
              {relativeTime(dep.createdAt)}
            </Text>
            <SymbolView name="chevron.right" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
          </PressableScale>
        ))}
        {recent.data && shownRecent.length === 0 && (
          <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
            {env === 'development' ? 'Development deployments don’t exist.' : `No ${env} deployments yet.`}
          </Text>
        )}
      </View>

      {/* Project-level dashboards. Traffic above comes from the Web Analytics
          query API; the rest of these panels (per-route Observability metrics,
          the firewall view, env-var editing) have no public read endpoint, so
          they link out rather than being faked. The base path is derived from a
          deployment's inspectorUrl — it is the only place the API hands back
          the team slug. */}
      {projectUrl && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>MORE ON VERCEL</Text>
          {[
            { label: 'Logs', path: '/logs' },
            { label: 'Observability', path: '/observability' },
            { label: 'Analytics', path: '/analytics' },
            { label: 'Environment variables', path: '/settings/environment-variables' },
            { label: 'Project settings', path: '/settings' },
          ].map((l) => (
            <PressableScale
              key={l.label}
              style={styles.domainRow}
              onPress={() => openExternal(`${projectUrl}${l.path}`)}
              accessibilityRole="link"
              accessibilityLabel={l.label}
              accessibilityHint="Opens in browser"
            >
              <Text style={[typeScale.body, styles.domainName, { color: palette.ink }]}>{l.label}</Text>
              <SymbolView name="arrow.up.right" tintColor={palette.inkSecondary} size={scaledGlyph(12)} />
            </PressableScale>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: space.md, gap: space.sm },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  switchTrack: { flexDirection: 'row', borderRadius: radius.lg, borderWidth: 1, padding: space.xxs, gap: space.xxs },
  // 44pt tall: the switch is the one control that re-points the whole screen.
  switchTab: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  metaSpacer: { flex: 1 },
  commit: { borderLeftWidth: 2, paddingLeft: space.smPlus },
  button: {
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonBlock: { alignSelf: 'stretch' },
  buttonGhost: { backgroundColor: 'transparent', borderWidth: 1 },
  domainBlock: { gap: space.xs },
  domainRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 },
  domainName: { flex: 1 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: space.smPlus, minHeight: 44 },
  recentTarget: { flex: 1 },
  // Tabular figures: the two counts sit in one row and must not shift width
  // relative to each other when the numbers change on refetch.
  stat: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
});
