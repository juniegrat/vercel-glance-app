import { Stack } from 'expo-router';
import { SettingsButton } from '../../../src/components/settings-button';
import { usePalette } from '../../../src/lib/theme';

/** Same shape as the other tab stacks — see deployments/_layout.tsx. */
export default function HomeStackLayout() {
  const palette = usePalette();
  return (
    <Stack
      screenOptions={{
        headerLargeTitle: true,
        headerLargeTitleShadowVisible: false,
        headerLargeTitleStyle: { color: palette.ink },
        headerStyle: { backgroundColor: palette.bg },
        headerTitleStyle: { color: palette.ink },
        headerTintColor: palette.accent,
        headerShadowVisible: false,
        headerRight: () => <SettingsButton />,
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Overview' }} />
    </Stack>
  );
}
