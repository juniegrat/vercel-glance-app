import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { WidgetSync } from '../../modules/widget-sync';
import { create } from 'zustand';

const TOKEN_KEY = 'vercel_token';
const TEAM_KEY = 'vercel_team_id';

/**
 * Credentials live in a Keychain access group the widget extension can read, so
 * the widget refreshes itself instead of mirroring the app's last foreground
 * fetch. `accessGroup` is resolved natively from `$(AppIdentifierPrefix)` — see
 * KeychainGroup in modules/widget-sync — rather than hardcoded, because the
 * team prefix changes with the signing team.
 *
 * `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, deliberately, on two independent axes:
 *
 *  - THIS_DEVICE_ONLY keeps the token out of backups, so it cannot be restored
 *    onto another device. Free; the previous default did not do this.
 *  - WHEN_UNLOCKED rather than AFTER_FIRST_UNLOCK means a locked device yields
 *    no token at all, even to code running on it. The cost is real: widget
 *    refreshes scheduled while the phone is locked cannot read the token and
 *    fall through to the cached-and-stale path. That is the accepted trade.
 *    Do NOT relax this constant to make the widget fresher.
 *
 * `requireAuthentication` must stay false. An extension cannot present a
 * biometric prompt, so enabling it would break every background refresh with no
 * visible error.
 */
const KEYCHAIN: SecureStore.SecureStoreOptions =
  Platform.OS === 'ios'
    ? {
        accessGroup: WidgetSync?.accessGroup ?? undefined,
        keychainService: 'vercelglance',
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        requireAuthentication: false,
      }
    : {};

/**
 * Items written before the widget could read them sit in the app's default
 * access group under SecureStore's default service. Move them once.
 *
 * Write-then-delete, never the reverse: a failure between the two steps must
 * lose nothing. Only ever runs with the app in the foreground, so the device is
 * unlocked and a null read genuinely means absent rather than unreadable.
 */
async function readWithMigration(key: string): Promise<string | null> {
  const current = await SecureStore.getItemAsync(key, KEYCHAIN);
  if (current !== null) return current;

  const legacy = await SecureStore.getItemAsync(key);
  if (legacy === null) return null;

  await SecureStore.setItemAsync(key, legacy, KEYCHAIN);
  await SecureStore.deleteItemAsync(key);
  return legacy;
}

/**
 * Sign-out must not leave a credential orphaned in the pre-migration location:
 * invisible to the app, still a live token to anything that can read it.
 */
async function deleteEverywhere(key: string): Promise<void> {
  await SecureStore.deleteItemAsync(key, KEYCHAIN);
  await SecureStore.deleteItemAsync(key);
}

interface CredentialsState {
  token: string | null;
  teamId: string | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  save: (token: string, teamId: string | null) => Promise<void>;
  clear: () => Promise<void>;
}

export const useCredentials = create<CredentialsState>((set) => ({
  token: null,
  teamId: null,
  hydrated: false,
  hydrate: async () => {
    const [token, teamId] = await Promise.all([
      readWithMigration(TOKEN_KEY),
      readWithMigration(TEAM_KEY),
    ]);
    set({ token, teamId, hydrated: true });
  },
  save: async (token, teamId) => {
    await SecureStore.setItemAsync(TOKEN_KEY, token, KEYCHAIN);
    if (teamId) {
      await SecureStore.setItemAsync(TEAM_KEY, teamId, KEYCHAIN);
    } else {
      await deleteEverywhere(TEAM_KEY);
    }
    set({ token, teamId });
  },
  clear: async () => {
    await deleteEverywhere(TOKEN_KEY);
    await deleteEverywhere(TEAM_KEY);
    set({ token: null, teamId: null });
  },
}));
