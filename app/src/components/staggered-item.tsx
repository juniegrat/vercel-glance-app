import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { motion } from '../lib/tokens';

/**
 * RN equivalent of prefers-reduced-motion. `null` means "not resolved yet" —
 * isReduceMotionEnabled() is async and settles after first paint, so anything
 * that fires once on mount must wait for a real answer rather than reading the
 * optimistic `false`. Callers that only need a boolean can coerce with `=== true`.
 */
export function useReduceMotionState(): boolean | null {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setReduce(v);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

export function useReduceMotion(): boolean {
  return useReduceMotionState() === true;
}

interface StaggeredItemProps {
  index: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * List rows enter ONCE with a 50ms cascade — fade + 8px rise, ease-out, 220ms.
 * Fires on mount only (never re-flashes on refetch). With reduce-motion on,
 * the rise is dropped and only a quick fade remains (emil: keep opacity, drop movement).
 */
export function StaggeredItem({ index, children, style }: StaggeredItemProps) {
  const progress = useRef(new Animated.Value(0)).current;
  const didAnimate = useRef(false);
  const reduceMotionState = useReduceMotionState();
  const reduceMotion = reduceMotionState === true;

  useEffect(() => {
    // Wait for the real reduce-motion answer before latching, or the one-shot
    // guard burns on the optimistic `false` and the a11y branch never runs.
    if (reduceMotionState === null || didAnimate.current) return;
    didAnimate.current = true;
    Animated.timing(progress, {
      toValue: 1,
      duration: reduceMotion ? 150 : motion.standardMs,
      delay: reduceMotion ? 0 : Math.min(index, motion.staggerMaxItems) * motion.staggerMs,
      easing: Easing.bezier(...motion.easeOut),
      useNativeDriver: true,
    }).start();
  }, [index, progress, reduceMotion, reduceMotionState]);

  return (
    <Animated.View
      style={[
        style ? StyleSheet.flatten(style) : undefined,
        {
          opacity: progress,
          transform: reduceMotion
            ? undefined
            : [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [8, 0],
                  }),
                },
              ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
