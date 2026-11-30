/**
 * Mobile theme. Every value comes from `@healuxa/design-tokens` (the single source shared with web):
 * no colour is defined here. Light is Cream Ivory with Soft Nude surfaces; dark is built on Deep
 * Botanical. Pairs used by the primitives are verified to WCAG AA in the token package tests.
 */
import { colors, nativeElevation, native, typography, type SemanticColors } from '@healuxa/design-tokens';
import { I18nManager, Platform, useColorScheme } from 'react-native';

export interface Theme {
  dark: boolean;
  color: {
    background: string;
    surface: string;
    surfaceAlt: string;
    surfaceRaised: string;
    /** Warm feature zone (Soft Nude). */
    nude: string;
    /** Highlight zone (Radiant Peach). */
    peach: string;
    border: string;
    borderStrong: string;
    text: string;
    textMuted: string;
    /** Primary action colour (Deep Botanical in light, Cream Ivory in dark); also links and selection. */
    accent: string;
    onAccent: string;
    /** Secondary action fill (Soft Nude) and its label. */
    secondary: string;
    onSecondary: string;
    /** AI / interactive fill (Electric Emerald) and its label. Never use `ai` as text on light. */
    ai: string;
    onAi: string;
    /** Rare special action fill (Neon Lime) and its label. */
    special: string;
    onSpecial: string;
    /** Text-safe emerald for AI labels and active states. */
    aiText: string;
    aiSoft: string;
    success: string;
    successSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
    focus: string;
  };
  space: (n: number) => number;
  radius: { sm: number; md: number; lg: number; xl: number; pill: number };
  font: { display: number; title: number; heading: number; body: number; small: number; caption: number };
  /** Display face for titles: Didot on iOS, the platform serif on Android; system face for Arabic script. */
  displayFamily: string | undefined;
  shadow: typeof nativeElevation;
}

function palette(c: SemanticColors): Theme['color'] {
  return {
    background: c.bg,
    surface: c.surface,
    surfaceAlt: c.surfaceMuted,
    surfaceRaised: c.surfaceRaised,
    nude: c.surfaceNude,
    peach: c.surfacePeach,
    border: c.border,
    borderStrong: c.borderStrong,
    text: c.text,
    textMuted: c.textMuted,
    accent: c.primary,
    onAccent: c.onPrimary,
    secondary: c.secondary,
    onSecondary: c.onSecondary,
    ai: c.ai,
    onAi: c.onAi,
    special: c.special,
    onSpecial: c.onSpecial,
    aiText: c.accent,
    aiSoft: c.accentSoft,
    success: c.success,
    successSoft: c.successSoft,
    warning: c.warning,
    warningSoft: c.warningSoft,
    danger: c.danger,
    dangerSoft: c.dangerSoft,
    focus: c.focus,
  };
}

const base = {
  space: native.space,
  radius: native.radius,
  font: { ...typography.native },
  displayFamily: I18nManager.isRTL ? undefined : Platform.select({ ios: 'Didot', android: 'serif', default: undefined }),
  shadow: nativeElevation,
};

export const lightTheme: Theme = { ...base, dark: false, color: palette(colors.light) };
export const darkTheme: Theme = { ...base, dark: true, color: palette(colors.dark) };

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? darkTheme : lightTheme;
}
