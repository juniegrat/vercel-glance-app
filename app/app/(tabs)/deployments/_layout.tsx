import { Stack } from 'expo-router';
import { SettingsButton } from '../../../src/components/settings-button';
import { usePalette } from '../../../src/lib/theme';

/**
 * Each tab owns a navigation stack — the standard iOS shape (one
 * UINavigationController per UITabBarController tab). This is what makes
 * `headerLargeTitle` available: it is a native-stack option, and bottom-tabs
 * draws its own header, so a tab-level header can never render a large title.
 */
export default function DeploymentsStackLayout() {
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
      <Stack.Screen name="index" options={{ title: 'Deployments' }} />
    </Stack>
  );
}
