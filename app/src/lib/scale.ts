import { PixelRatio } from 'react-native';

/**
 * `expo-symbols` never forwards `size` to the native symbol, so a SymbolView is
 * a plain RN layout box with no coupling to the user's reading size. At the
 * accessibility text sizes an 11pt chevron ends up beside 35pt text.
 * Scaling the box manually is the only lever available from JS.
 */
export function scaledGlyph(size: number): number {
  return Math.round(size * PixelRatio.getFontScale());
}

/**
 * Above roughly 1.6x, a single-line row cannot hold a project name plus a
 * target plus a state label — the name is `flex: 1` (flexBasis 0), so it only
 * receives what the intrinsically-sized siblings leave behind, and truncates to
 * a couple of characters. Rows stack vertically past this point instead.
 */
export const AX_STACK_THRESHOLD = 1.6;

export function isAccessibilityTextSize(): boolean {
  return PixelRatio.getFontScale() >= AX_STACK_THRESHOLD;
}
