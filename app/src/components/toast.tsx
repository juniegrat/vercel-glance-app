import { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { usePalette } from '../lib/theme';
import { motion, radius, space, type as typeScale } from '../lib/tokens';
import { useReduceMotion } from './staggered-item';

/**
 * Non-blocking status line, for the outcomes that used to be `Alert.alert`.
 *
 * A modal alert is the right tool for a question ("Redeploy?") and the wrong
 * one for an answer ("Redeploy queued") — it stops the app to say something the
 * user already expected, and needs a tap to get out of the way. Anything that
 * only reports what happened comes through here instead; confirmations and the
 * one-shot webhook secret stay on `Alert`, because those must be read.
 *
 * ponytail: one toast at a time, newest wins. A queue only matters if two
 * results can land within three seconds, and every caller here is a tap.
 */
export type ToastTone = 'ok' | 'error';

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

const useToastStore = create<{ current: Toast | null }>(() => ({ current: null }));

let nextId = 0;

/**
 * Callable from anywhere, React or not — the store lives outside the tree, so
 * a catch block in a query callback can reach it without a hook or a context.
 */
export function toast(message: string, tone: ToastTone = 'ok') {
  useToastStore.setState({ current: { id: (nextId += 1), message, tone } });
  // VoiceOver does not read a view that simply appears. iOS has no
  // accessibilityLiveRegion (Android only), so announce it explicitly or the
  // toast is silent for exactly the users who cannot see it.
  AccessibilityInfo.announceForAccessibility(message);
}

/** A failure carries detail worth reading; a success is one word. */
const VISIBLE_MS: Record<ToastTone, number> = { ok: 3000, error: 5000 };

/** Mount once, next to the navigator. Renders nothing until something fires. */
export function ToastHost() {
  const current = useToastStore((s) => s.current);
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const progress = useRef(new Animated.Value(0)).current;

  const id = current?.id;
  const tone = current?.tone ?? 'ok';

  useEffect(() => {
    if (id == null) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: reduceMotion ? 150 : motion.standardMs,
      easing: Easing.bezier(...motion.easeOut),
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(() => hide(progress, id), VISIBLE_MS[tone]);
    return () => clearTimeout(timer);
  }, [id, tone, progress, reduceMotion]);

  return (
    // box-none: the strip covers the screen so the toast can sit over any
    // route, but only the toast itself may take a touch.
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {current ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.slot,
            { top: insets.top + space.sm },
            {
              opacity: progress,
              transform: reduceMotion
                ? undefined
                : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }],
            },
          ]}
        >
          <Pressable
            onPress={() => hide(progress, current.id)}
            accessibilityRole="button"
            accessibilityLabel={`${current.message}. Dismiss.`}
            style={[styles.toast, { backgroundColor: palette.surface, borderColor: palette.rule }]}
          >
            <View
              style={[
                styles.dot,
                { backgroundColor: current.tone === 'error' ? palette.error : palette.ready },
              ]}
            />
            <Text style={[typeScale.body, styles.message, { color: palette.ink }]} numberOfLines={3}>
              {current.message}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

/**
 * Fade out, then clear — but only if this is still the toast on screen. A
 * newer message that arrived mid-exit must not be wiped by the old one's timer.
 */
function hide(progress: Animated.Value, id: number) {
  Animated.timing(progress, {
    toValue: 0,
    duration: motion.fastMs,
    easing: Easing.bezier(...motion.easeOut),
    useNativeDriver: true,
  }).start(() => {
    useToastStore.setState((s) => (s.current?.id === id ? { current: null } : s));
  });
}

const styles = StyleSheet.create({
  slot: { position: 'absolute', left: space.md, right: space.md },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.smPlus,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 6, height: 6, borderRadius: radius.full },
  message: { flex: 1 },
});
