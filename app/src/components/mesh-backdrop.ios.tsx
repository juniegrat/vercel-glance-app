import { MeshGradientView } from 'expo-mesh-gradient';
import { StyleSheet, View } from 'react-native';
import { usePalette } from '../lib/theme';

export interface MeshBackdropProps {
  /** Drives the tint: the backdrop carries state peripherally. */
  tone: 'ready' | 'error' | 'building';
  /** How tall the gradient is, in points. Sits behind the hero only. */
  height?: number;
}

/**
 * An iOS 18 mesh gradient behind the top of the Overview screen.
 *
 * This is not decoration for its own sake. Liquid Glass refracts what is behind
 * it, and the SwiftUI hero was sitting on flat `#fafafa` — so the glass had
 * nothing to bend and read as a plain white card. A gradient underneath is what
 * makes the material visible as material.
 *
 * The tint follows state, so peripheral vision gets the answer before the text
 * does: red wash when something is failing, amber while building, calm
 * otherwise. Colour is never the sole carrier — the hero states it in words —
 * and a scrim over the mesh keeps text contrast at the same ratio as a plain
 * background, which is the accessibility floor this project treats as binding.
 */
export function MeshBackdrop({ tone, height = 340 }: MeshBackdropProps) {
  const palette = usePalette();
  const accent = tone === 'error' ? palette.error : tone === 'building' ? palette.building : palette.ready;

  // 3×3 control points: enough for a soft wash, few enough to stay cheap.
  const points = [
    [0, 0], [0.5, 0], [1, 0],
    [0, 0.5], [0.5, 0.5], [1, 0.5],
    [0, 1], [0.5, 1], [1, 1],
  ];
  const colors = [
    accent, palette.accent, accent,
    palette.accent, accent, palette.bg,
    palette.bg, palette.bg, palette.bg,
  ];

  return (
    <View style={[styles.wrap, { height }]} pointerEvents="none">
      <MeshGradientView style={StyleSheet.absoluteFill} columns={3} rows={3} points={points} colors={colors} />
      {/* The scrim is load-bearing, not styling: raw mesh colours are the state
          palette at full saturation, which would put 11px labels well under
          4.5:1. Everything above it composites against a near-solid page. */}
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: palette.bg, opacity: palette.isDark ? 0.86 : 0.9 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0 },
});
