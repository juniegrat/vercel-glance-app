import { Stack } from 'expo-router';
import { SettingsButton } from '../../../src/components/settings-button';
import { usePalette } from '../../../src/lib/theme';

/** See deployments/_layout.tsx — one stack per tab, so large titles work. */
export default function ProjectsStackLayout() {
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
      <Stack.Screen name="index" options={{ title: 'Projects' }} />
    </Stack>
  );
}
