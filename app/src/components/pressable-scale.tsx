import { useRef } from 'react';
import { Animated, Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { motion, PRESS_SCALE } from '../lib/tokens';

interface PressableScaleProps extends PressableProps {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Every tappable surface in the app. Instant scale(0.97) feedback on press-in,
 * springy release. Transform-only, ease-out, 120ms — emil-design-eng button spec.
 * In-flight animations are cancelled before retargeting; touch-cancel restores scale.
 * Disabled buttons get no press feedback at all.
 */
export function PressableScale({ style, children, disabled, ...props }: PressableScaleProps) {
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = (value: number, duration: number) => {
    scale.stopAnimation();
    Animated.timing(scale, {
      toValue: value,
      duration,
      easing: (t: number) => 1 - Math.pow(1 - t, 3), // ease-out cubic
      useNativeDriver: true,
    }).start();
  };

  // Caller props spread FIRST, then the scale handlers compose over them — so a
  // caller passing onPressIn adds behaviour instead of silently deleting the
  // press feedback. Same reason onTouchCancel is disabled-gated: a disabled
  // button that never scaled down must not animate back up.
  return (
    <Pressable
      {...props}
      disabled={disabled}
      onPressIn={
        disabled
          ? undefined
          : (e) => {
              animateTo(PRESS_SCALE, motion.pressMs);
              props.onPressIn?.(e);
            }
      }
      onPressOut={
        disabled
          ? undefined
          : (e) => {
              animateTo(1, motion.fastMs);
              props.onPressOut?.(e);
            }
      }
      onTouchCancel={
        disabled
          ? undefined
          : (e) => {
              animateTo(1, motion.fastMs);
              props.onTouchCancel?.(e);
            }
      }
    >
      <Animated.View style={[style ? StyleSheet.flatten(style) : undefined, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}
