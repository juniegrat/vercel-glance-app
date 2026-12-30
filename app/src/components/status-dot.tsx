import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { usePalette } from '../lib/theme';
import { motion, radius } from '../lib/tokens';
import type { VercelDeployState } from '../lib/vercel-api';
import { useReduceMotion } from './staggered-item';

const STATE_KEY: Record<VercelDeployState, 'ready' | 'error' | 'building' | 'queued' | 'canceled'> = {
  READY: 'ready',
  ERROR: 'error',
  BUILDING: 'building',
  QUEUED: 'queued',
  INITIALIZING: 'queued',
  CANCELED: 'canceled',
  BLOCKED: 'canceled',
  UPLOADING: 'queued',
};

/** Vercel can add states; an unmapped one must stay visible, not render colorless. */
function stateKey(state: VercelDeployState) {
  return STATE_KEY[state] ?? 'queued';
}

/** States where the build is still moving — these are the ones that pulse. */
const IN_FLIGHT: readonly VercelDeployState[] = ['BUILDING', 'QUEUED', 'INITIALIZING', 'UPLOADING'];

interface StatusDotProps {
  state: VercelDeployState;
  size?: number;
}

/**
 * 8px status dot — the app's core glyph. In-flight builds pulse so a live
 * deployment reads as moving rather than stuck; settled states hold steady.
 * Opacity-only (native driver), and reduce-motion holds it at full opacity.
 */
export function StatusDot({ state, size = 8 }: StatusDotProps) {
  const palette = usePalette();
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;
  const live = IN_FLIGHT.includes(state);

  useEffect(() => {
    if (!live || reduceMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: motion.pulseMs, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: motion.pulseMs, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [live, reduceMotion, pulse]);

  return (
    <Animated.View
      style={[
        styles.dot,
        { width: size, height: size, backgroundColor: palette[stateKey(state)], opacity: pulse },
      ]}
    />
  );
}

export function stateColor(state: VercelDeployState, palette: ReturnType<typeof usePalette>): string {
  return palette[stateKey(state)];
}

/** Washed background pair for `stateColor` — used by the group status band. */
export function stateTint(state: VercelDeployState, palette: ReturnType<typeof usePalette>): string {
  return palette[`${stateKey(state)}Tint` as const];
}

const styles = StyleSheet.create({
  dot: { borderRadius: radius.full },
});
