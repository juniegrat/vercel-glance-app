import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StyleSheet } from 'react-native';
import { usePalette } from '../lib/theme';
import { space } from '../lib/tokens';
import { PressableScale } from './pressable-scale';

/**
 * Settings is a root-level route, not a tab. Without this button it is only
 * reachable from the pre-auth redirect, which strands anyone already signed in.
 * Shared because each tab now owns its own stack and therefore its own header.
 */
export function SettingsButton() {
  const palette = usePalette();
  const router = useRouter();
  return (
    <PressableScale
      style={styles.button}
      onPress={() => router.push('/settings')}
      accessibilityRole="button"
      accessibilityLabel="Settings"
      hitSlop={space.sm}
    >
      <SymbolView name="gearshape" tintColor={palette.inkSecondary} size={20} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  /*
   * The glyph is 20pt, so the frame carries the target to the 44pt HIG minimum.
   *
   * No negative marginRight. It used to pull the button toward the screen edge,
   * which was right when the button drew nothing of its own — but the native
   * header now renders its own circular chip around this view, and shifting the
   * view inside that chip left the gear 4pt right of the circle's centre
   * (measured: chip centre 1091.5px, glyph centre 1104px at 3x). The header
   * owns the edge inset; this view only has to be square and centred.
   */
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
