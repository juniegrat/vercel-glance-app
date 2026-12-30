/**
 * vercel-glance design tokens — locked system.
 * Every color/spacing/radius/duration in the app references these by name.
 * Genre: modern-minimal (dev tool). Dark-first, light mirror.
 * Hallmark · component-scope: app design system · theme: custom-dark-devtool
 */

import type { TextStyle } from 'react-native';

export interface Palette {
  /** app background — deepest layer */
  bg: string;
  /** card surface — one step up */
  surface: string;
  /** inset surface (logs, code) — half-step down from surface */
  inset: string;
  /** skeleton placeholder bars — slightly off surface */
  skeleton: string;
  /** primary text */
  ink: string;
  /** secondary/meta text */
  inkSecondary: string;
  /** hairline borders — always 1px, never shadows for structure */
  rule: string;
  /** interactive accent (links, active tab, primary button) */
  accent: string;
  /** text on accent-filled buttons */
  onAccent: string;
  /** deploy states */
  ready: string;
  error: string;
  building: string;
  queued: string;
  canceled: string;
  /**
   * Low-alpha wash of each state, for the status band on a group card. Text
   * colour alone gives a 11px sliver of signal; a tinted field lets the state
   * register before you read a word. Flattened (not rgba) so it composites
   * predictably over `surface` without stacking translucency.
   */
  readyTint: string;
  errorTint: string;
  buildingTint: string;
  queuedTint: string;
  canceledTint: string;
  /** focus ring */
  focus: string;
}

/**
 * Dark-first, matching the Geist ramp Vercel ships — true black page, near-black
 * card, hairline #2e2e2e rules. Every state colour is measured against BOTH
 * `surface` and `bg` at 4.5:1; the light `canceled` grey in particular can only
 * go to #737373 before it fails, so don't lighten it to "look quieter".
 */
export const darkPalette: Palette = {
  bg: '#000000',
  surface: '#0a0a0a',
  inset: '#161616',
  skeleton: '#1f1f1f',
  ink: '#ededed',
  inkSecondary: '#a1a1a1',
  rule: '#2e2e2e',
  accent: '#52a8ff',
  onAccent: '#000000',
  // State colors carry 11px/700 label text — WCAG AA (4.5:1) against `surface`
  // AND `bg`, whichever is worse. Verified, do not "brighten" without re-checking.
  ready: '#45d483',
  error: '#ff6166',
  building: '#f1a10a',
  queued: '#a1a1a1',
  canceled: '#8f8f8f',
  readyTint: '#0c1f14',
  errorTint: '#24100f',
  buildingTint: '#231a06',
  queuedTint: '#161616',
  canceledTint: '#141414',
  focus: '#52a8ff',
};

export const lightPalette: Palette = {
  bg: '#fafafa',
  surface: '#ffffff',
  inset: '#f2f2f2',
  skeleton: '#ebebeb',
  ink: '#000000',
  inkSecondary: '#666666',
  rule: '#eaeaea',
  accent: '#0068d6',
  onAccent: '#ffffff',
  // Light mirror. These are the 700 steps, not the 500/600 steps — the darker
  // ramp is what clears 4.5:1 on white. Same rule as dark: re-measure on change.
  ready: '#0d7f3f',
  error: '#c9252d',
  building: '#a35200',
  queued: '#666666',
  canceled: '#737373',
  readyTint: '#e9f6ee',
  errorTint: '#fdeced',
  buildingTint: '#fcf1e4',
  queuedTint: '#f2f2f2',
  canceledTint: '#f5f5f5',
  focus: '#0068d6',
};

/** 4pt spacing scale — semantic names only */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  smPlus: 10,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
  '4xl': 64,
} as const;

/** Geist geometry is tighter than iOS default — 6/8/12, not 8/12/16. */
export const radius = {
  sm: 4,
  md: 6,
  lg: 8,
  xl: 12,
  full: 9999,
} as const;

/** emil-design-eng: UI stays under 300ms; ease-out for entering, never ease-in */
export const motion = {
  pressMs: 120,
  fastMs: 160,
  standardMs: 220,
  /** stagger gap between list rows entering (30–80ms per spec) */
  staggerMs: 50,
  /** max rows that get the entrance stagger (below-fold rows skip it) */
  staggerMaxItems: 10,
  /** skeleton shimmer half-period — ambient/decorative, exempt from <300ms UI rule */
  shimmerMs: 600,
  /** status-dot pulse half-period for in-flight builds — ambient, same exemption */
  pulseMs: 700,
  /** cubic-bezier(0.23, 1, 0.32, 1) — strong ease-out */
  easeOut: [0.23, 1, 0.32, 1] as const,
} as const;

/**
 * Hierarchy comes from weight + size + tracking as a set, not size alone
 * (Apple, *The Details of UI Typography*). Tracking is size-specific: negative
 * as type grows, near-zero at body, positive on small uppercase labels.
 */
export const type = {
  /** row title — the thing the eye should land on first */
  title: { fontSize: 16, fontWeight: '600' as const, letterSpacing: -0.3 },
  /** small state label — uppercase, tracked open for legibility at 11px */
  label: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.8 },
  /** meta line */
  meta: { fontSize: 12, fontWeight: '400' as const },
  /**
   * Tertiary meta — timestamps, counts. Must recede, never compete.
   * Tabular figures (H12): these re-render on a 30s poll, and proportional
   * digits make the column twitch horizontally on every tick.
   */
  metaQuiet: {
    fontSize: 11,
    fontWeight: '400' as const,
    letterSpacing: 0,
    // Cast needed: the outer `as const` would otherwise make this readonly,
    // and RN's TextStyle wants a mutable FontVariant[].
    fontVariant: ['tabular-nums'] as TextStyle['fontVariant'],
  },
  /** section header — commit line heading a run of deployments */
  section: { fontSize: 13, fontWeight: '700' as const, letterSpacing: 0.4 },
  /** commit message heading a group — reads as prose, not as a label */
  commit: { fontSize: 14, fontWeight: '600' as const, letterSpacing: -0.2, lineHeight: 19 },
  /** build logs */
  mono: { fontFamily: 'Menlo', fontSize: 10, lineHeight: 14 },
  /**
   * Machine strings — branch names, deployment URLs, targets. Vercel sets these
   * in Geist Mono; the point is that anything you could copy-paste into a shell
   * looks different from prose. Menlo is the closest system face.
   */
  monoMeta: { fontFamily: 'Menlo', fontSize: 11, letterSpacing: -0.2 },
  /** deployment URL on detail screen — an address, so mono */
  url: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 19, letterSpacing: -0.3 },
  /** large sans display, kept for non-machine headings */
  display: { fontSize: 17, fontWeight: '600' as const, letterSpacing: -0.2 },
  /** body copy (empty states, hints, commits) */
  body: { fontSize: 13, fontWeight: '400' as const, lineHeight: 19 },
  /** primary button text */
  button: { fontSize: 14, fontWeight: '700' as const },
  /** empty-state heading */
  emptyTitle: { fontSize: 16, fontWeight: '600' as const },
} as const;

/** press feedback: subtle scale, instant — every Pressable in the app uses this */
export const PRESS_SCALE = 0.97;
