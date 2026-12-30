import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { usePalette } from '../lib/theme';
import { motion, radius, space } from '../lib/tokens';
import { useReduceMotion } from './staggered-item';

/**
 * Skeleton shimmer for loading states. Rows mirror the real DeploymentRow
 * layout exactly (padding-only, no fixed height) so content swap doesn't jump.
 * With reduce-motion, bars hold at a static 70% opacity instead of pulsing.
 */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  const palette = usePalette();
  const pulse = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.7);
      return;
    }
    // Floor at 0.6, not 0.45: real rows enter from opacity 0, so a deep trough
    // here makes the swap read as two separate fades instead of one handoff.
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.6, duration: motion.shimmerMs, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: motion.shimmerMs, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  // H29: shape-matching placeholder. Mirrors CommitCard exactly — bordered card,
  // tinted band with two header lines, then N 44pt rows — so swapping skeleton
  // for content shifts nothing.
  return (
    <Animated.View
      style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule, opacity: pulse }]}
    >
      <View style={[styles.band, { backgroundColor: palette.inset, borderBottomColor: palette.rule }]}>
        <View style={[styles.line, styles.lineThin, { backgroundColor: palette.skeleton, width: '30%' }]} />
        <View style={[styles.line, { backgroundColor: palette.skeleton, width: '85%' }]} />
        <View style={[styles.line, styles.lineThin, { backgroundColor: palette.skeleton, width: '20%' }]} />
      </View>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={[
            styles.row,
            i < count - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.rule },
          ]}
        >
          <View style={[styles.line, { backgroundColor: palette.skeleton, width: `${52 - (i % 3) * 9}%` }]} />
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1, overflow: 'hidden' },
  band: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.md, gap: space.sm, borderBottomWidth: 1 },
  row: { justifyContent: 'center', paddingHorizontal: space.md, height: 44 },
  line: { height: 11, borderRadius: radius.sm },
  lineThin: { height: 8 },
});
