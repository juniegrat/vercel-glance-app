import { useEffect } from 'react';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { PressableScale } from '../src/components/pressable-scale';
import { ToastHost } from '../src/components/toast';
import { useCredentials } from '../src/lib/credentials';
import { createFilePersister } from '../src/lib/query-persist';
import { usePalette } from '../src/lib/theme';
import { radius, space, type as typeScale } from '../src/lib/tokens';

/**
 * expo-router picks this up automatically. Without it, a render throw anywhere
 * in the tree drops the user on the raw redbox in dev and a blank screen in
 * production — a single malformed API row took out an entire tab.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const palette = usePalette();
  return (
    <SafeAreaView style={[boundaryStyles.screen, { backgroundColor: palette.bg }]}>
      <View style={boundaryStyles.body}>
        <Text style={[typeScale.emptyTitle, { color: palette.ink }]}>Something broke</Text>
        <Text style={[typeScale.body, boundaryStyles.message, { color: palette.inkSecondary }]}>{error.message}</Text>
        <PressableScale
          style={StyleSheet.flatten([boundaryStyles.button, { backgroundColor: palette.accent }])}
          onPress={() => void retry()}
          accessibilityRole="button"
        >
          <Text style={[typeScale.button, { color: palette.onAccent }]}>Try again</Text>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      // Persisted entries are only restored when the query itself allows a
      // cached value to outlive the session.
      gcTime: 24 * 60 * 60 * 1000,
    },
  },
});

const persister = createFilePersister();

function RootStack() {
  const { isDark } = usePalette();
  const hydrate = useCredentials((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }} />
      {/* Above the navigator, so a result still shows after a push to another
          route — the toast outlives the screen that fired it. */}
      <ToastHost />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      {/* Restores the last known answer before the network replies — the app
          claims a ten-second glance, and a launch spinner spends most of it. */}
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{ persister, maxAge: 24 * 60 * 60 * 1000, buster: 'v1' }}
      >
        <RootStack />
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}

const boundaryStyles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl, gap: space.md },
  message: { textAlign: 'center' },
  button: {
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    minHeight: 44,
    justifyContent: 'center',
  },
});
