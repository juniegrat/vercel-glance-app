import { Button, FieldGroup, Host, ListItem, Picker, Text as UIText, TextInput, useNativeState } from '@expo/ui';
import { foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { toast } from '../src/components/toast';
import { useCredentials } from '../src/lib/credentials';
import { usePalette } from '../src/lib/theme';
import { space } from '../src/lib/tokens';
import {
  ALERT_EVENTS,
  createWebhook,
  errorMessage,
  listTeams,
  listWebhooks,
  validateToken,
} from '../src/lib/vercel-api';
import { syncWidgetSnapshots } from '../src/lib/widget-sync';

/**
 * Settings renders through `@expo/ui`, so this is a real SwiftUI `Form` on iOS
 * (Jetpack Compose on Android), not a hand-rolled stack of RN inputs. A short,
 * static, form-shaped screen is exactly where the native layer wins and where
 * hand-rolled RN looks least native.
 *
 * The deployments list deliberately does NOT use `@expo/ui`'s `List`: each
 * `ListItem` is a JSX node processed on the JS thread, so it would trade
 * FlatList's virtualization for a slowdown that grows with the page size.
 */
export default function SettingsScreen() {
  const palette = usePalette();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { token, teamId, save, clear } = useCredentials();

  // Held natively, so typing does not re-render React on every keystroke.
  const tokenInput = useNativeState('');
  // The authoritative copy of what the user typed. `ObservableState.value` only
  // round-trips to JS when react-native-worklets is installed, which it is not
  // here — reading it back returned a stale empty string and every paste was
  // rejected as an invalid token. onChangeText carries the real value, so keep
  // it in a ref and read that.
  const typedToken = useRef('');

  // A pasted team_… string was the only way to scope requests before. The API
  // lists the teams a token can see, so the user picks instead of transcribing.
  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: () => listTeams(token!),
    enabled: !!token,
  });

  /*
   * Whether any webhook is configured at all. The app cannot otherwise tell
   * that its own push half is dead: with no webhook, the Worker is never
   * called, no notification ever arrives, and everything looks fine from
   * inside the app.
   */
  const webhooks = useQuery({
    queryKey: ['webhooks', teamId],
    queryFn: () => listWebhooks(token!, teamId ?? undefined),
    enabled: !!token,
    staleTime: 10 * 60 * 1000,
  });

  // Mirrors only "is the field empty", to drive the button's disabled state.
  // Without worklets installed the native value is not observable from React,
  // so this flips at most twice per editing session rather than per keystroke.
  const [hasToken, setHasToken] = useState(false);
  const [busy, setBusy] = useState(false);
  // Held natively for the same reason as the token field.
  const workerUrlInput = useNativeState('');
  const typedWorkerUrl = useRef('');
  const [creatingHook, setCreatingHook] = useState(false);
  const isFirstConnect = !token;

  const handleSave = async () => {
    const t = typedToken.current.trim();
    if (!t) return;
    setBusy(true);
    try {
      const { username } = await validateToken(t);
      await save(t, teamId);
      // Same key collision as sign-out: without this the old account's list
      // is served from cache under an unchanged query key.
      queryClient.clear();
      tokenInput.value = '';
      typedToken.current = '';
      setHasToken(false);
      // index.tsx evaluates its redirect only on mount, so a first-time connect
      // would otherwise strand the user on this screen.
      if (isFirstConnect) {
        router.replace('/(tabs)/home');
      } else {
        toast(`Connected as @${username}`);
      }
    } catch (e) {
      toast(`Token invalid — ${errorMessage(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  /*
   * Creates the webhook that makes push alerts work. Confirmed first: this
   * writes to the user's Vercel account, and an account-wide webhook is not
   * something to create because a screen was tapped in passing.
   *
   * The response carries the signing secret exactly once. It is shown in an
   * alert and deliberately never stored — it belongs in the Worker's
   * environment, and this app has no business holding a credential for a
   * service it does not run.
   */
  const handleCreateWebhook = () => {
    const url = typedWorkerUrl.current.trim();
    if (!token || !url) return;
    if (!/^https:\/\//.test(url)) {
      toast('Needs an https URL — Vercel only delivers webhooks over https.', 'error');
      return;
    }
    Alert.alert(
      'Create webhook?',
      `Vercel will POST ${ALERT_EVENTS.length} event types to ${url}. This changes your Vercel account settings.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Create',
          onPress: () => {
            setCreatingHook(true);
            void createWebhook(token, url, teamId ?? undefined)
              .then((hook) => {
                void webhooks.refetch();
                Alert.alert(
                  'Webhook created',
                  `Put this in your Worker as VERCEL_WEBHOOK_SECRET — it is shown once and cannot be retrieved again:\n\n${hook.secret}`,
                );
              })
              .catch((e) => toast(`Couldn’t create webhook — ${errorMessage(e)}`, 'error'))
              .finally(() => setCreatingHook(false));
          },
        },
      ],
    );
  };

  // Redeploy (reversible) confirms; wiping the Keychain (not reversible) must too.
  const handleSignOut = () => {
    Alert.alert('Sign out', 'This removes the saved token from this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await clear();
            // Order is load-bearing, and more so than it used to be. Keychain
            // first: the widget extension now fetches on its own timeline, so
            // wiping the snapshot before revoking the token leaves a window in
            // which a refresh re-populates the cache using the credential the
            // user just revoked.
            //
            // Clearing the Keychain alone is also not enough: the App Group blob
            // keeps feeding the home-screen widget the previous account's
            // project names, commits and URLs indefinitely, and TanStack still
            // holds the warm list under the same query key.
            //
            // saveSnapshots() calls reloadAllTimelines() natively, so the widget
            // re-renders into its signed-out state as the third step.
            await syncWidgetSnapshots([]);
            queryClient.clear();
            // `router.replace('/settings')` replaced this screen with itself, so
            // Back still returned to the signed-in tab group. index.tsx is the
            // only auth gate and evaluates its redirect on mount, so the stack
            // has to be torn down for it to run again.
            router.dismissAll();
            router.replace('/');
          })();
        },
      },
    ]);
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Settings',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: palette.bg },
          headerTitleStyle: { color: palette.ink },
          headerTintColor: palette.accent,
          headerShadowVisible: false,
        }}
      />
      <Host style={styles.host} colorScheme={palette.isDark ? 'dark' : 'light'}>
        <FieldGroup>
          <FieldGroup.Section title="Connection">
            <UIText textStyle={{ color: token ? palette.ready : palette.queued }}>
              {token ? 'Token saved in Keychain' : 'Not connected'}
            </UIText>
          </FieldGroup.Section>

          <FieldGroup.Section title="Credentials">
            <TextInput
              value={tokenInput}
              onChangeText={(v) => {
                typedToken.current = v;
                setHasToken(v.trim().length > 0);
              }}
              placeholder="Vercel access token"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <Button
              variant="filled"
              disabled={busy || !hasToken}
              onPress={() => void handleSave()}
              label={busy ? 'Validating…' : token ? 'Replace token' : 'Connect'}
            />
            {!token && (
              <FieldGroup.SectionFooter>
                <UIText textStyle={{ color: palette.inkSecondary, fontSize: 13 }}>
                  Create a token at vercel.com under Account Settings, then Tokens.
                </UIText>
              </FieldGroup.SectionFooter>
            )}
          </FieldGroup.Section>

          {token && (
            <FieldGroup.Section title="Scope">
              <Picker
                selectedValue={teamId ?? ''}
                onValueChange={(v) => {
                  const next = typeof v === 'string' && v.length > 0 ? v : null;
                  if (next === (teamId ?? null)) return;
                  void (async () => {
                    await save(token, next);
                    // Every query key is scoped by teamId, so stale entries for
                    // the previous scope would otherwise be served from cache.
                    queryClient.clear();
                  })();
                }}
              >
                <Picker.Item label="Personal account" value="" />
                {(teams.data ?? []).map((t) => (
                  <Picker.Item key={t.id} label={t.name || t.slug} value={t.id} />
                ))}
              </Picker>
              {teams.error && (
                <UIText textStyle={{ color: palette.inkSecondary, fontSize: 13 }}>
                  Couldn’t load teams. Personal account is still available.
                </UIText>
              )}
            </FieldGroup.Section>
          )}

          {token && webhooks.data?.length === 0 && (
            <FieldGroup.Section title="Push alerts">
              <UIText textStyle={{ color: palette.building, fontSize: 13 }}>
                No webhook exists, so no deploy alert can ever arrive.
              </UIText>
              <TextInput
                value={workerUrlInput}
                onChangeText={(v) => {
                  typedWorkerUrl.current = v;
                }}
                placeholder="https://alerts.example.org/webhook"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Button
                variant="filled"
                disabled={creatingHook}
                label={creatingHook ? 'Creating…' : 'Create webhook'}
                onPress={handleCreateWebhook}
              />
            </FieldGroup.Section>
          )}

          {/* Account-wide screens, deliberately not tabs: the tab bar answers
              "is anything broken", and a spend figure competing with it there
              would spend emphasis on the wrong question.

              `ListItem`, not `Button`: it is the Form's row primitive and takes
              the tap across the whole row rectangle, where a text `Button` only
              takes it on the glyphs. */}
          {token && (
            <FieldGroup.Section title="Account">
              <ListItem onPress={() => router.push('/usage')}>
                <UIText textStyle={{ color: palette.accent }}>Usage &amp; spend</UIText>
              </ListItem>
              <ListItem onPress={() => router.push('/activity')}>
                <UIText textStyle={{ color: palette.accent }}>Activity</UIText>
              </ListItem>
            </FieldGroup.Section>
          )}

          {token && (
            <FieldGroup.Section>
              {/* `label` + `foregroundStyle` rather than a coloured child: the
                  children form renders the same and keeps its tap target to the
                  glyphs alone, which is a 40pt-wide hit area on a Form row. */}
              <Button
                label="Sign out"
                variant="text"
                modifiers={[foregroundStyle(palette.error)]}
                onPress={handleSignOut}
              />
            </FieldGroup.Section>
          )}

          <FieldGroup.Section>
            <FieldGroup.SectionFooter>
              <UIText textStyle={{ color: palette.inkSecondary, fontSize: 13 }}>
                Vercel has no read-only tokens: this token can also change your projects. It is
                stored only in this device’s Keychain and never sent anywhere but vercel.com. Set an
                expiry when you create it.
              </UIText>
              <UIText
                textStyle={{
                  color: webhooks.data?.length ? palette.ready : palette.building,
                  fontSize: 13,
                }}
              >
                {webhooks.data === undefined
                  ? 'Deploy alerts: point a Vercel webhook at the worker in this repo. See README.'
                  : webhooks.data.length === 0
                    ? 'Deploy alerts are NOT configured — no webhook exists on this account, so no push can arrive. Add one in Vercel → Settings → Webhooks pointing at your worker.'
                    : `Deploy alerts: ${webhooks.data.length} webhook${webhooks.data.length > 1 ? 's' : ''} configured, ${webhooks.data.reduce((n, w) => n + w.events.length, 0)} events subscribed.`}
              </UIText>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </FieldGroup>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  host: { flex: 1, paddingTop: space.sm },
});
