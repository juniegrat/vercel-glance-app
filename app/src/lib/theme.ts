import { useColorScheme } from 'react-native';
import { darkPalette, lightPalette, type Palette } from './tokens';

export function usePalette(): Palette & { isDark: boolean } {
  const scheme = useColorScheme();
  return { ...(scheme === 'dark' ? darkPalette : lightPalette), isDark: scheme === 'dark' };
}

export { type Palette };
