import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useCredentials } from '../src/lib/credentials';
import { usePalette } from '../src/lib/theme';

export default function Index() {
  const { token, hydrated } = useCredentials();
  const palette = usePalette();

  if (!hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.bg, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }
  return <Redirect href={token ? '/(tabs)/home' : '/settings'} />;
}
