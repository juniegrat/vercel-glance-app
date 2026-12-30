import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { CheckRuns } from '../../src/components/check-runs';
import { useBuildActivity } from '../../src/lib/build-activity';
import { PressableScale } from '../../src/components/pressable-scale';
import { SkeletonRows } from '../../src/components/skeleton-rows';
import { stateColor, StatusDot } from '../../src/components/status-dot';
import { toast } from '../../src/components/toast';
import { useCredentials } from '../../src/lib/credentials';
import { scaledGlyph } from '../../src/lib/scale';
import { usePalette } from '../../src/lib/theme';
import { radius, space, type as typeScale } from '../../src/lib/tokens';
import {
  cancelDeployment,
  deleteDeployment,
  deploymentPhases,
  errorMessage,
  getDeployment,
  getDeploymentEvents,
  getRuntimeLogs,
  listCheckRuns,
  promoteDeployment,
  redeploy,
  relativeTime,
  rollbackDeployment,
  streamDeploymentEvents,
  type VercelLogEvent,
} from '../../src/lib/vercel-api';

const MAX_LIVE_LINES = 500;
const MAX_SHARE_LINES = 500;

/** 3_400 → "3s"; 336_500 → "5m 37s". */
const formatDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
const IN_FLIGHT = ['BUILDING', 'QUEUED', 'INITIALIZING'];

type LogTab = 'build' | 'runtime';

export default function DeploymentDetailScreen() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const palette = usePalette();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { token, teamId } = useCredentials();
  const [liveLines, setLiveLines] = useState<VercelLogEvent[]>([]);
  /** Which mutating action is in flight, so only that button shows progress. */
  const [busy, setBusy] = useState<null | 'redeploy' | 'cancel' | 'promote' | 'rollback' | 'delete'>(
    null,
  );
  const [logTab, setLogTab] = useState<LogTab>('build');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [logQuery, setLogQuery] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  const detail = useQuery({
    queryKey: ['deployment', uid],
    queryFn: () => getDeployment(token!, uid!, teamId ?? undefined),
    enabled: !!token && !!uid,
    refetchInterval: (q) => (IN_FLIGHT.includes(q.state.data?.state ?? '') ? 5_000 : false),
  });

  const d = detail.data;
  const isLive = !!d && IN_FLIGHT.includes(d.state);

  /*
   * Live Activity for this build. Tied to the same poll that drives the screen,
   * so the banner and the screen can never disagree; starts when a build is in
   * flight and ends with the real outcome the moment it settles.
   */
  useBuildActivity(d, true);

  // Static logs for finished deployments
  const logs = useQuery({
    queryKey: ['deployment-logs', uid],
    queryFn: () => getDeploymentEvents(token!, uid!, teamId ?? undefined),
    enabled: !!token && !!uid && !!d && !isLive && logTab === 'build',
  });

  const checks = useQuery({
    queryKey: ['deployment-checks', uid],
    queryFn: () => listCheckRuns(token!, uid!, teamId ?? undefined),
    // Deliberately NOT gated on d.checksState: verified against the real API,
    // a deployment can have check runs while the v13 object omits checksState
    // entirely, so gating on it hides checks that exist. The endpoint is cheap
    // (500/min) and CheckRuns renders nothing when the list is empty.
    enabled: !!token && !!uid && !!d,
  });

  const runtime = useQuery({
    queryKey: ['runtime-logs', uid],
    queryFn: () => getRuntimeLogs(token!, d!.projectId!, uid!, teamId ?? undefined),
    enabled: !!token && !!uid && !!d?.projectId && logTab === 'runtime',
  });

  // Live NDJSON stream while building
  useEffect(() => {
    if (!token || !uid || !isLive) return;
    setLiveLines([]);
    const stream = streamDeploymentEvents(
      token,
      uid,
      teamId ?? undefined,
      (e) => setLiveLines((prev) => (prev.length >= MAX_LIVE_LINES ? prev : [...prev, e])),
      () => {
        /* stream errors are non-fatal — poller still refreshes state */
      },
    );
    return () => stream.cancel();
  }, [token, uid, teamId, isLive]);

  useEffect(() => {
    if (!isLive || liveLines.length === 0) return;
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [liveLines.length, isLive]);

  const color = d ? stateColor(d.state, palette) : palette.inkSecondary;
  const duration = d?.ready && d.buildingAt ? Math.round((d.ready - d.buildingAt) / 1000) : null;

  /**
   * Open in the user's real browser, not an in-app web view.
   *
   * `WebBrowser.openBrowserAsync` presents SFSafariViewController, whose cookie
   * jar is separate from the browser the user actually signed in with — so a
   * Vercel inspector link opened that way lands on a login wall, and a
   * password-protected preview deployment does too. `Linking.openURL` hands the
   * URL to whatever they set as default (Safari, Chrome, …) with their session
   * intact. The cost is an app switch rather than a modal; for links that need
   * to be authenticated, that is the right trade.
   */
  const openExternal = (url: string) => {
    void Linking.openURL(url).catch(() => toast(`Couldn’t open ${url}`, 'error'));
  };

  /** Every mutating action shares this: haptics, error surfacing, refresh. */
  const runAction = (
    kind: NonNullable<typeof busy>,
    fn: () => Promise<unknown>,
    onDone?: () => void,
  ) => {
    void (async () => {
      setBusy(kind);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      try {
        await fn();
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await queryClient.invalidateQueries({ queryKey: ['deployments'] });
        await detail.refetch();
        onDone?.();
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast(`Action failed — ${errorMessage(e)}`, 'error');
      } finally {
        setBusy(null);
      }
    })();
  };

  const confirm = (title: string, message: string, action: string, run: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: action, style: 'destructive', onPress: run },
    ]);

  const handleRedeploy = () => {
    if (!token || !d) return;
    confirm('Redeploy', `Trigger a new deployment of ${d.name}?`, 'Redeploy', () =>
      runAction('redeploy', async () => {
        const next = await redeploy(token, d.uid, teamId ?? undefined);
        router.replace(`/deployment/${next.uid}`);
      }),
    );
  };

  const handleCancel = () => {
    if (!token || !d) return;
    confirm(
      'Cancel build',
      'This stops the build immediately and cannot be undone.',
      'Cancel build',
      () => runAction('cancel', () => cancelDeployment(token, d.uid, teamId ?? undefined)),
    );
  };

  const handlePromote = () => {
    if (!token || !d?.projectId) return;
    confirm(
      'Promote to production',
      'This deployment is already built, so production switches to it immediately. No rebuild runs.',
      'Promote',
      () => runAction('promote', () => promoteDeployment(token, d.projectId!, d.uid, teamId ?? undefined)),
    );
  };

  const handleRollback = () => {
    if (!token || !d?.projectId) return;
    // Vercel disables auto-assignment of production domains on rollback. Saying
    // so here is the difference between a recoverable action and a trap.
    confirm(
      'Roll back to this deployment',
      'Production switches to this deployment immediately. Vercel also turns off automatic assignment of production domains until you promote a deployment again.',
      'Roll back',
      () => runAction('rollback', () => rollbackDeployment(token, d.projectId!, d.uid, teamId ?? undefined)),
    );
  };

  const handleDelete = () => {
    if (!token || !d) return;
    confirm(
      'Delete deployment',
      d.target === 'production'
        ? 'This permanently deletes the deployment and its logs. It is currently serving production — the domain falls back to whatever deployment is next in line.'
        : 'This permanently deletes the deployment, its logs and its URLs.',
      'Delete',
      () =>
        runAction('delete', () => deleteDeployment(token, d.uid, teamId ?? undefined), () =>
          router.back(),
        ),
    );
  };

  /*
   * Dashboard deep links. `inspectorUrl` is
   * https://vercel.com/{team}/{project}/{shortId} — the deployment sub-tabs hang
   * off it, and the project-level dashboards off its parent path. Cheaper and
   * more honest than half-reimplementing metric dashboards behind APIs that
   * aren't public.
   */
  const projectUrl = d?.inspectorUrl?.split('/').slice(0, -1).join('/') ?? null;
  const dashboardLinks: { label: string; url: string }[] = d?.inspectorUrl
    ? [
        { label: 'Full logs', url: `${d.inspectorUrl}/logs` },
        { label: 'Source', url: `${d.inspectorUrl}/source` },
        ...(projectUrl
          ? [
              { label: 'Observability', url: `${projectUrl}/observability` },
              { label: 'Speed Insights', url: `${projectUrl}/speed-insights` },
              { label: 'Firewall', url: `${projectUrl}/firewall` },
            ]
          : []),
      ]
    : [];

  const canCancel = isLive;
  const canPromote = d?.state === 'READY' && d.readySubstate === 'STAGED' && !!d.projectId;
  const canRollback =
    d?.state === 'READY' && d.target === 'production' && d.readySubstate !== 'PROMOTED' && !!d.projectId;

  /*
   * `level` and `type` are independent axes: a failing build line arrives as
   * type 'stdout' with level 'error', while plain stderr carries no level at
   * all. Treat both as errors, and count on the unfiltered list so the badges
   * don't change when the filter is on.
   */
  const isErrorLine = (e: VercelLogEvent) =>
    e.level === 'error' || (e.type === 'stderr' && e.level !== 'warning');
  const allBuildLines = (isLive ? liveLines : (logs.data ?? [])).filter((e) => e.text);
  const errorCount = allBuildLines.filter(isErrorLine).length;
  const warnCount = allBuildLines.filter((e) => e.level === 'warning').length;
  const phases = d ? deploymentPhases(d) : [];
  /* Same function can appear once per output entry — count distinct names. */
  const functionCount = new Set(
    (d?.lambdas ?? []).flatMap((l) => (l.output ?? []).map((o) => o.functionName)).filter(Boolean),
  ).size;

  const needle = logQuery.trim().toLowerCase();
  const buildLines = allBuildLines.filter(
    (e) =>
      (!errorsOnly || isErrorLine(e)) &&
      (!needle || e.text!.toLowerCase().includes(needle)),
  );

  /*
   * Share, not clipboard: the share sheet gives Copy for free plus every other
   * destination (Messages, Notes, a bug tracker), with no extra dependency.
   * Tail-capped — a full build log is megabytes and the sheet chokes on it.
   */
  const shareLogs = () => {
    const text = allBuildLines
      .slice(-MAX_SHARE_LINES)
      .map((e) => e.text)
      .join('\n');
    if (!text) return;
    void Share.share({ message: text, title: `${d?.name ?? 'deployment'} build log` });
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.screen, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.content}
    >
      <Stack.Screen
        options={{
          headerShown: true,
          title: d?.name ?? 'Deployment',
          // Without this the back button inherits the parent route name and
          // renders the literal group segment "(tabs)".
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: palette.bg },
          headerTitleStyle: { color: palette.ink },
          headerTintColor: palette.accent,
          headerShadowVisible: false,
        }}
      />
      {detail.isLoading && <SkeletonRows count={1} />}
      {detail.error && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.emptyTitle, { color: palette.ink }]}>Couldn’t load deployment</Text>
          <Text style={[typeScale.body, { color: palette.inkSecondary }]}>{errorMessage(detail.error)}</Text>
        </View>
      )}
      {d && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <View style={styles.stateRow}>
            <StatusDot state={d.state} size={10} />
            <Text style={[typeScale.label, { color }]}>{d.state}</Text>
            {/* READY alone doesn't say whether production traffic is on it. */}
            {d.readySubstate && d.readySubstate !== 'PROMOTED' && (
              <Text style={[typeScale.label, { color: palette.inkSecondary }]}>· {d.readySubstate}</Text>
            )}
            {duration !== null && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}> · {duration}s build</Text>
            )}
            {d.isInConcurrentBuildsQueue && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}> · queued</Text>
            )}
          </View>
          {/* The URL is a machine string you'd paste into a shell — set it in
              mono so it reads as an address, not a headline. */}
          <Text style={[typeScale.url, { color: palette.ink }]} numberOfLines={2}>
            {d.aliasFinal ?? d.url}
          </Text>
          <View style={styles.metaRow}>
            <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>{d.target ?? 'preview'}</Text>
            {d.meta?.githubCommitRef && (
              <>
                <Text style={[typeScale.metaQuiet, { color: palette.rule }]}>·</Text>
                <SymbolView name="arrow.triangle.branch" tintColor={palette.inkSecondary} size={scaledGlyph(11)} />
                <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>{d.meta.githubCommitRef}</Text>
              </>
            )}
            <View style={styles.metaSpacer} />
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>{relativeTime(d.createdAt)}</Text>
          </View>
          {d.meta?.githubCommitMessage && (
            <Text
              style={[typeScale.body, styles.commit, { color: palette.ink, borderLeftColor: palette.rule }]}
              numberOfLines={3}
            >
              {d.meta.githubCommitMessage.split('\n')[0]}
            </Text>
          )}
          {d.creator?.username && (
            <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
              Deployed by {d.creator.username}
              {d.source ? ` · ${d.source}` : ''}
            </Text>
          )}

          {/*
            Ranked by weight, not size: opening the site is what you came for,
            state-changing actions sit in the middle, and the inspector is a
            footnote. Cancel/promote/rollback only appear when the deployment's
            state actually admits them.
          */}
          <View style={styles.buttons}>
            <PressableScale
              style={StyleSheet.flatten([styles.button, styles.buttonBlock, { backgroundColor: palette.accent }])}
              onPress={() => openExternal(`https://${d.aliasFinal ?? d.url}`)}
              accessibilityRole="button"
              accessibilityLabel="Open deployed site"
              accessibilityHint="Opens in browser"
            >
              <Text style={[typeScale.button, { color: palette.onAccent }]}>Open site</Text>
            </PressableScale>

            {(canCancel || canPromote || canRollback) && (
              <View style={styles.buttonRow}>
                {canCancel && (
                  <PressableScale
                    style={StyleSheet.flatten([
                      styles.button,
                      styles.buttonGhost,
                      styles.buttonFlex,
                      { borderColor: palette.error, opacity: busy ? 0.5 : 1 },
                    ])}
                    disabled={!!busy}
                    onPress={handleCancel}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel build"
                  >
                    <Text style={[typeScale.button, { color: palette.error }]}>
                      {busy === 'cancel' ? 'Canceling…' : 'Cancel build'}
                    </Text>
                  </PressableScale>
                )}
                {canPromote && (
                  <PressableScale
                    style={StyleSheet.flatten([
                      styles.button,
                      styles.buttonGhost,
                      styles.buttonFlex,
                      { borderColor: palette.accent, opacity: busy ? 0.5 : 1 },
                    ])}
                    disabled={!!busy}
                    onPress={handlePromote}
                    accessibilityRole="button"
                    accessibilityLabel="Promote to production"
                  >
                    <Text style={[typeScale.button, { color: palette.accent }]}>
                      {busy === 'promote' ? 'Promoting…' : 'Promote'}
                    </Text>
                  </PressableScale>
                )}
                {canRollback && (
                  <PressableScale
                    style={StyleSheet.flatten([
                      styles.button,
                      styles.buttonGhost,
                      styles.buttonFlex,
                      { borderColor: palette.error, opacity: busy ? 0.5 : 1 },
                    ])}
                    disabled={!!busy}
                    onPress={handleRollback}
                    accessibilityRole="button"
                    accessibilityLabel="Roll back to this deployment"
                  >
                    <Text style={[typeScale.button, { color: palette.error }]}>
                      {busy === 'rollback' ? 'Rolling back…' : 'Roll back'}
                    </Text>
                  </PressableScale>
                )}
              </View>
            )}

            <View style={styles.buttonRow}>
              <PressableScale
                style={StyleSheet.flatten([
                  styles.button,
                  styles.buttonGhost,
                  styles.buttonFlex,
                  { borderColor: palette.rule, opacity: busy ? 0.5 : 1 },
                ])}
                disabled={!!busy}
                onPress={handleRedeploy}
                accessibilityRole="button"
                accessibilityLabel="Redeploy"
              >
                <Text style={[typeScale.button, { color: palette.ink }]}>
                  {busy === 'redeploy' ? 'Deploying…' : 'Redeploy'}
                </Text>
              </PressableScale>
              {d.inspectorUrl && (
                // Auto-width, not flex — a borderless tertiary action stretched
                // to half the row reads as a misaligned button rather than a link.
                <PressableScale
                  style={StyleSheet.flatten([styles.button])}
                  onPress={() => openExternal(d.inspectorUrl!)}
                  accessibilityRole="button"
                  accessibilityLabel="Open Vercel inspector"
                  accessibilityHint="Opens in browser"
                >
                  <Text style={[typeScale.button, { color: palette.inkSecondary }]}>Inspector</Text>
                </PressableScale>
              )}
            </View>
          </View>
        </View>
      )}

      {/* Failure reason without opening the logs. errorStep names the phase,
          and an OOM is a one-glance answer that the log tail buries. */}
      {d?.errorCode && (
        <View style={[styles.card, styles.errorCard, { backgroundColor: palette.errorTint, borderColor: palette.error }]}>
          <Text style={[typeScale.label, { color: palette.error }]}>
            {d.oomReport ? 'OUT OF MEMORY' : 'BUILD FAILED'}
          </Text>
          <Text style={[typeScale.body, { color: palette.ink }]}>{d.errorMessage ?? d.errorCode}</Text>
          {d.errorStep && (
            <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>step: {d.errorStep}</Text>
          )}
        </View>
      )}

      {/* READY but the alias never got assigned — the deployment looks fine and
          the domain is still pointing somewhere else. */}
      {d?.aliasError && (
        <View style={[styles.card, styles.errorCard, { backgroundColor: palette.errorTint, borderColor: palette.error }]}>
          <Text style={[typeScale.label, { color: palette.error }]}>DOMAIN NOT ASSIGNED</Text>
          <Text style={[typeScale.body, { color: palette.ink }]}>{d.aliasError.message}</Text>
        </View>
      )}

      {/* Every domain this deployment answers on. The header shows one URL; the
          dashboard's Domains panel is where you find out that a custom domain
          is (or isn't) among them. Only worth a card when there's more than the
          one already displayed above. */}
      {(d?.alias?.length ?? 0) > 1 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>DOMAINS</Text>
          {d!.alias!.map((a) => (
            <PressableScale
              key={a}
              style={styles.domainRow}
              onPress={() => openExternal(`https://${a}`)}
              accessibilityRole="link"
              accessibilityLabel={a}
              accessibilityHint="Opens in browser"
            >
              <Text style={[typeScale.monoMeta, { color: palette.ink, flex: 1 }]} numberOfLines={1}>
                {a}
              </Text>
              <SymbolView name="arrow.up.right" tintColor={palette.inkSecondary} size={scaledGlyph(12)} />
            </PressableScale>
          ))}
        </View>
      )}

      {/* Where the time went. Each phase is a span between two timestamps on the
          deployment itself, so it costs no extra request. */}
      {d && phases.length > 0 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>TIMELINE</Text>
          {phases.map((p) => (
            <View key={p.label} style={styles.metaRow}>
              <Text style={[typeScale.body, { color: palette.ink }]}>{p.label}</Text>
              <View style={styles.metaSpacer} />
              <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>
                {formatDuration(p.ms)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Build environment — the answer to "why did this build differently?"
          when the same commit succeeded yesterday. Functions are a count, not a
          list: the API only exposes opaque team-scoped hashes, never routes. */}
      {d && (d.projectSettings?.framework || d.nodeVersion || d.regions?.length) && (
        <View style={styles.metaRow}>
          {[
            d.projectSettings?.framework,
            d.nodeVersion ? `node ${d.nodeVersion}` : null,
            d.regions?.length ? d.regions.join(', ') : null,
            functionCount ? `${functionCount} function${functionCount > 1 ? 's' : ''}` : null,
            d.crons?.length ? `${d.crons.length} cron${d.crons.length > 1 ? 's' : ''}` : null,
          ]
            .filter(Boolean)
            .map((bit, i) => (
              <Text key={i} style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>
                {i > 0 ? '· ' : ''}
                {bit}
              </Text>
            ))}
        </View>
      )}

      {checks.data && <CheckRuns runs={checks.data} />}

      <View style={styles.logsHeader}>
        <PressableScale
          style={StyleSheet.flatten([styles.tab, logTab === 'build' && { backgroundColor: palette.inset }])}
          onPress={() => setLogTab('build')}
          accessibilityRole="button"
          accessibilityState={{ selected: logTab === 'build' }}
        >
          <Text style={[typeScale.section, { color: logTab === 'build' ? palette.ink : palette.inkSecondary }]}>
            BUILD{isLive ? ' · LIVE' : ''}
          </Text>
        </PressableScale>
        <PressableScale
          style={StyleSheet.flatten([styles.tab, logTab === 'runtime' && { backgroundColor: palette.inset }])}
          onPress={() => setLogTab('runtime')}
          accessibilityRole="button"
          accessibilityState={{ selected: logTab === 'runtime' }}
        >
          <Text style={[typeScale.section, { color: logTab === 'runtime' ? palette.ink : palette.inkSecondary }]}>
            RUNTIME
          </Text>
        </PressableScale>

        {/* Counts sit in the tab row, not above the log box, so the severity of
            a build is legible before you read a single line — the same job the
            dashboard's ⊗/⚠ badges do. Tapping the error count filters. */}
        <View style={styles.metaSpacer} />
        {logTab === 'build' && (errorCount > 0 || warnCount > 0) && (
          <>
            {errorCount > 0 && (
              <PressableScale
                style={StyleSheet.flatten([
                  styles.tab,
                  errorsOnly && { backgroundColor: palette.errorTint },
                ])}
                onPress={() => setErrorsOnly((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={`${errorCount} error lines`}
                accessibilityHint={errorsOnly ? 'Shows all lines' : 'Shows error lines only'}
                accessibilityState={{ selected: errorsOnly }}
              >
                <Text style={[typeScale.monoMeta, { color: palette.error }]}>⊗ {errorCount}</Text>
              </PressableScale>
            )}
            {warnCount > 0 && (
              <Text style={[typeScale.monoMeta, { color: palette.building }]}>⚠ {warnCount}</Text>
            )}
          </>
        )}
        {logTab === 'build' && allBuildLines.length > 0 && (
          <PressableScale
            style={StyleSheet.flatten([styles.tab])}
            onPress={shareLogs}
            accessibilityRole="button"
            accessibilityLabel="Share build log"
          >
            <SymbolView
              name="square.and.arrow.up"
              tintColor={palette.inkSecondary}
              size={scaledGlyph(15)}
            />
          </PressableScale>
        )}
      </View>

      {/* Search is client-side over lines already fetched — the events endpoint
          has no query parameter, and the whole log is in memory anyway. Only
          offered once there is something to search. */}
      {logTab === 'build' && allBuildLines.length > 0 && (
        <View style={[styles.search, { backgroundColor: palette.inset, borderColor: palette.rule }]}>
          <SymbolView name="magnifyingglass" tintColor={palette.inkSecondary} size={scaledGlyph(13)} />
          <TextInput
            value={logQuery}
            onChangeText={setLogQuery}
            placeholder="Filter log"
            placeholderTextColor={palette.inkSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            style={[typeScale.mono, styles.searchInput, { color: palette.ink }]}
            accessibilityLabel="Filter build log"
          />
          {needle.length > 0 && (
            <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]}>
              {buildLines.length}
            </Text>
          )}
        </View>
      )}

      {/*
        Logs render inline in the page scroller rather than in their own nested
        ScrollView. Two vertical scrollers inside each other is an unresolved
        gesture conflict on iOS — `nestedScrollEnabled` is Android-only — so the
        inner box was effectively unscrollable on the platform it shipped to.
      */}
      <View style={[styles.logs, { backgroundColor: palette.inset, borderColor: palette.rule }]}>
        {logTab === 'build' ? (
          <>
            {!isLive && logs.isLoading && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>Loading logs…</Text>
            )}
            {!isLive && logs.error && (
              <Text style={[typeScale.meta, { color: palette.error }]}>{errorMessage(logs.error)}</Text>
            )}
            {buildLines.map((e, i) => (
              <Text
                key={i}
                style={[
                  typeScale.mono,
                  {
                    color:
                      e.level === 'error'
                        ? palette.error
                        : e.type === 'stderr' || e.level === 'warning'
                          ? palette.building
                          : palette.inkSecondary,
                  },
                ]}
              >
                {e.text}
              </Text>
            ))}
            {isLive && buildLines.length === 0 && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>Waiting for build output…</Text>
            )}
            {!isLive && logs.data && buildLines.length === 0 && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
                {allBuildLines.length === 0
                  ? 'No log events.'
                  : needle
                    ? `No lines matching “${logQuery.trim()}”.`
                    : 'No error lines.'}
              </Text>
            )}
          </>
        ) : (
          <>
            {runtime.isLoading && (
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>Loading runtime logs…</Text>
            )}
            {runtime.error && (
              <Text style={[typeScale.meta, { color: palette.error }]}>{errorMessage(runtime.error)}</Text>
            )}
            {runtime.data?.map((l) => (
              <Text
                key={l.rowId}
                style={[
                  typeScale.mono,
                  { color: l.level === 'error' ? palette.error : palette.inkSecondary },
                ]}
              >
                {l.requestPath ? `${l.responseStatusCode ?? ''} ${l.requestPath} ` : ''}
                {l.message}
              </Text>
            ))}
            {runtime.data?.length === 0 && (
              // Retention is 1h on Hobby, so "empty" is usually age, not absence.
              <Text style={[typeScale.meta, { color: palette.inkSecondary }]}>
                No runtime logs in the retention window.
              </Text>
            )}
          </>
        )}
      </View>

      {/* The surfaces worth linking rather than rebuilding: full log history,
          the output file tree, and the metric dashboards whose APIs aren't
          public. One tap each, in the browser the user is already signed into. */}
      {dashboardLinks.length > 0 && (
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
          <Text style={[typeScale.section, { color: palette.inkSecondary }]}>MORE ON VERCEL</Text>
          {dashboardLinks.map((l) => (
            <PressableScale
              key={l.label}
              style={styles.domainRow}
              onPress={() => openExternal(l.url)}
              accessibilityRole="link"
              accessibilityLabel={l.label}
              accessibilityHint="Opens in browser"
            >
              <Text style={[typeScale.body, { color: palette.ink, flex: 1 }]}>{l.label}</Text>
              <SymbolView name="arrow.up.right" tintColor={palette.inkSecondary} size={scaledGlyph(12)} />
            </PressableScale>
          ))}
        </View>
      )}

      {/* Destructive, and last on the page for that reason. */}
      {d && (
        <PressableScale
          style={StyleSheet.flatten([styles.button, { opacity: busy ? 0.5 : 1 }])}
          disabled={!!busy}
          onPress={handleDelete}
          accessibilityRole="button"
          accessibilityLabel="Delete deployment"
        >
          <Text style={[typeScale.button, { color: palette.error }]}>
            {busy === 'delete' ? 'Deleting…' : 'Delete deployment'}
          </Text>
        </PressableScale>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.md },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: space.md, gap: space.sm },
  errorCard: { gap: space.xs },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  metaSpacer: { flex: 1 },
  commit: { borderLeftWidth: 2, paddingLeft: space.smPlus, marginTop: space.xs },
  buttons: { gap: space.sm, marginTop: space.md },
  button: {
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonBlock: { alignSelf: 'stretch' },
  buttonRow: { flexDirection: 'row', gap: space.sm },
  buttonFlex: { flex: 1 },
  buttonGhost: { backgroundColor: 'transparent', borderWidth: 1 },
  logsHeader: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.sm },
  domainRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.md,
  },
  searchInput: { flex: 1, minHeight: 44 },
  tab: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, minHeight: 44, justifyContent: 'center' },
  // minHeight stops the panel collapsing to a thin bar with acres of dead space
  // below it when a finished build reports no events.
  logs: { borderRadius: radius.md, borderWidth: 1, padding: space.md, minHeight: 140 },
});
