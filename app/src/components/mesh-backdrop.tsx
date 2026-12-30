import type { MeshBackdropProps } from './mesh-backdrop.ios';

/**
 * Non-iOS fallback. `MeshGradient` is an iOS 18 SwiftUI primitive with no
 * cross-platform equivalent, and the screen reads correctly on a plain
 * background — the gradient exists to give the glass hero something to refract.
 */
export function MeshBackdrop(_props: MeshBackdropProps) {
  return null;
}
