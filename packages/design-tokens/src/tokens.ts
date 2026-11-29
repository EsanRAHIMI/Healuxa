/**
 * Healuxa design tokens: the single source for web (CSS variables / Tailwind) and mobile (raw values).
 *
 * Identity: "Skin-Tone Luxury × Intelligent Healthcare × Modern Technology" ("Intelligent Care. Timeless
 * Elegance."). Roughly 70% of what people see is warm skin tone (Cream Ivory, Soft Nude, Radiant Peach);
 * Deep Botanical carries type, icons, navigation and primary actions; Electric Emerald marks AI and
 * interactive moments; Neon Lime is reserved for rare, special high-priority actions.
 *
 * The six brand colours below are official and must never be altered. Everything else is derived from
 * them (tints and blends) or is an independent, restrained status colour. Every foreground/background
 * pair components may use is verified to WCAG 2.2 AA in test/contrast.test.ts.
 *
 * Electric Emerald and Neon Lime fail as text on light backgrounds: use them only as fills carrying
 * Deep Botanical text (`ai`/`onAi`, `special`/`onSpecial`). For emerald-coloured text use `accent`.
 */

/** Official palette. Exact HEX, never altered. `share` is the guide for overall distribution, not per-screen maths. */
export const brand = {
  creamIvory: "#FFF8EF",
  softNude: "#FFD2B5",
  radiantPeach: "#FFB49A",
  deepBotanical: "#061C18",
  electricEmerald: "#00D99A",
  neonLime: "#CDFF38",
} as const;

export const brandShare = {
  creamIvory: 0.4,
  softNude: 0.2,
  radiantPeach: 0.1,
  deepBotanical: 0.23,
  electricEmerald: 0.05,
  neonLime: 0.02,
} as const satisfies Record<keyof typeof brand, number>;

export type ColorScheme = "light" | "dark";

export interface SemanticColors {
  /** Page background (Cream Ivory in light, Deep Botanical in dark). */
  bg: string;
  /** Everyday cards and panels: a light Soft Nude wash. */
  surface: string;
  /** Subtle sections, alternate rows, tracks. */
  surfaceMuted: string;
  /** Raised overlays and fields (menus, dialogs, inputs). */
  surfaceRaised: string;
  /** Warm zone: feature cards, secondary surfaces (Soft Nude). */
  surfaceNude: string;
  /** Highlight zone: beauty sections, spotlight panels (Radiant Peach). */
  surfacePeach: string;
  /** Decorative dividers (not relied on to identify controls). */
  border: string;
  /** Control boundaries (inputs, checkboxes): 3:1 against surfaces. */
  borderStrong: string;
  text: string;
  textMuted: string;
  /** Primary action fill (Deep Botanical in light, Cream Ivory in dark). */
  primary: string;
  primaryHover: string;
  onPrimary: string;
  /** Selected chip, ghost hover, tinted panel. */
  primarySoft: string;
  onPrimarySoft: string;
  /** Secondary action fill (Soft Nude). */
  secondary: string;
  secondaryHover: string;
  onSecondary: string;
  /** AI and interactive actions (Electric Emerald fill, Deep Botanical text). */
  ai: string;
  aiHover: string;
  onAi: string;
  /** Rare special high-priority action (Neon Lime fill, Deep Botanical text). */
  special: string;
  specialHover: string;
  onSpecial: string;
  /** Text-safe emerald for AI labels, active states and small highlights. */
  accent: string;
  accentSoft: string;
  onAccentSoft: string;
  success: string;
  successSoft: string;
  onSuccessSoft: string;
  warning: string;
  warningSoft: string;
  onWarningSoft: string;
  danger: string;
  dangerSoft: string;
  onDangerSoft: string;
  info: string;
  infoSoft: string;
  onInfoSoft: string;
  /** Focus indicator (3:1 against every surface). */
  focus: string;
  /** Soft halo drawn outside the focus outline (Electric Emerald). Decorative, never the only cue. */
  focusHalo: string;
  overlay: string;
  /** Translucent "liquid glass" for sticky chrome; always paired with a backdrop blur. */
  glass: string;
  glassBorder: string;
}

export const colors: Record<ColorScheme, SemanticColors> = {
  light: {
    bg: brand.creamIvory,
    surface: "#FFEFE1",
    surfaceMuted: "#FFE7D5",
    surfaceRaised: "#FFFCF8",
    surfaceNude: brand.softNude,
    surfacePeach: brand.radiantPeach,
    border: "#E6CDBA",
    borderStrong: "#5B6660",
    text: brand.deepBotanical,
    textMuted: "#46534C",
    primary: brand.deepBotanical,
    primaryHover: "#1F322E",
    onPrimary: brand.creamIvory,
    primarySoft: brand.softNude,
    onPrimarySoft: brand.deepBotanical,
    secondary: brand.softNude,
    secondaryHover: brand.radiantPeach,
    onSecondary: brand.deepBotanical,
    ai: brand.electricEmerald,
    aiHover: "#01C68D",
    onAi: brand.deepBotanical,
    special: brand.neonLime,
    specialHover: "#BDED35",
    onSpecial: brand.deepBotanical,
    accent: "#005C44",
    accentSoft: "#D6F3E1",
    onAccentSoft: "#004A37",
    success: "#286238",
    successSoft: "#E5F1E2",
    onSuccessSoft: "#1F4F2C",
    warning: "#7A4A00",
    warningSoft: "#FCEBCB",
    onWarningSoft: "#633C00",
    danger: "#9A2A22",
    dangerSoft: "#FCE3DC",
    onDangerSoft: "#7E2019",
    info: "#1D4A42",
    infoSoft: "#E6EFEA",
    onInfoSoft: "#163A34",
    focus: brand.deepBotanical,
    focusHalo: "rgba(0, 217, 154, 0.5)",
    overlay: "rgba(6, 28, 24, 0.5)",
    glass: "rgba(255, 248, 239, 0.78)",
    glassBorder: "rgba(6, 28, 24, 0.08)",
  },
  dark: {
    bg: brand.deepBotanical,
    surface: "#112622",
    surfaceMuted: "#192D28",
    surfaceRaised: "#213430",
    surfaceNude: "#26342C",
    surfacePeach: "#383A32",
    border: "#30413D",
    borderStrong: "#767F79",
    text: brand.creamIvory,
    textMuted: "#FFDFC9",
    primary: brand.creamIvory,
    primaryHover: "#FFFCF8",
    onPrimary: brand.deepBotanical,
    primarySoft: "#333D34",
    onPrimarySoft: brand.creamIvory,
    secondary: brand.softNude,
    secondaryHover: brand.radiantPeach,
    onSecondary: brand.deepBotanical,
    ai: brand.electricEmerald,
    aiHover: "#2EDFA9",
    onAi: brand.deepBotanical,
    special: brand.neonLime,
    specialHover: "#BDED35",
    onSpecial: brand.deepBotanical,
    accent: brand.electricEmerald,
    accentSoft: "#05382C",
    onAccentSoft: "#9BF2D2",
    success: "#7FD59A",
    successSoft: "#18382C",
    onSuccessSoft: "#B5EAC4",
    warning: "#F2BD62",
    warningSoft: "#293423",
    onWarningSoft: "#F8D79E",
    danger: "#FF9C8F",
    dangerSoft: "#2B2F2A",
    onDangerSoft: "#FFC7BF",
    info: "#9FD3C4",
    infoSoft: "#1D3732",
    onInfoSoft: "#C9EAE0",
    focus: brand.electricEmerald,
    focusHalo: "rgba(0, 217, 154, 0.35)",
    overlay: "rgba(0, 0, 0, 0.6)",
    glass: "rgba(6, 28, 24, 0.78)",
    glassBorder: "rgba(255, 248, 239, 0.08)",
  },
};

/**
 * Natural skin-tone gradients. Only Cream Ivory, Soft Nude and Radiant Peach (and their translucent
 * forms) may appear here: greens never become gradient washes. Dark mode uses low-alpha warmth over
 * Deep Botanical.
 */
export const gradients: Record<ColorScheme, { skin: string; glow: string; aura: string }> = {
  light: {
    /** Section wash: ivory → nude → peach, kept soft. */
    skin: `linear-gradient(160deg, ${brand.creamIvory} 0%, ${brand.softNude} 62%, ${brand.radiantPeach} 100%)`,
    /** Edge glow for hero backgrounds. */
    glow: `radial-gradient(120% 80% at 85% 0%, rgba(255, 180, 154, 0.55) 0%, rgba(255, 210, 181, 0.35) 40%, rgba(255, 248, 239, 0) 75%)`,
    /** The brand "aura" disc behind the mark and hero headline. */
    aura: `radial-gradient(circle at 35% 30%, ${brand.creamIvory} 0%, ${brand.softNude} 45%, ${brand.radiantPeach} 100%)`,
  },
  dark: {
    skin: `linear-gradient(160deg, rgba(255, 248, 239, 0.04) 0%, rgba(255, 210, 181, 0.08) 62%, rgba(255, 180, 154, 0.14) 100%)`,
    glow: `radial-gradient(120% 80% at 85% 0%, rgba(255, 180, 154, 0.18) 0%, rgba(255, 210, 181, 0.08) 40%, rgba(255, 248, 239, 0) 75%)`,
    aura: `radial-gradient(circle at 35% 30%, rgba(255, 248, 239, 0.22) 0%, rgba(255, 210, 181, 0.16) 45%, rgba(255, 180, 154, 0.1) 100%)`,
  },
};

/**
 * Typography. Families are CSS custom properties so each platform binds its own font loading
 * (next/font on web, expo-font on mobile). Display: Bodoni Moda (optical sizes, high contrast, fashion
 * and beauty heritage). Text and UI: Instrument Sans (precise, technological). Arabic and Persian get
 * dedicated families with taller line-height; never letter-space Arabic script.
 */
export const typography = {
  family: {
    sans: "var(--hx-font-sans), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    serif: "var(--hx-font-serif), 'Didot', 'Bodoni 72', ui-serif, Georgia, serif",
    arabic: "var(--hx-font-arabic), 'Geeza Pro', 'Noto Sans Arabic', Tahoma, sans-serif",
    persian: "var(--hx-font-persian), 'Noto Sans Arabic', Tahoma, sans-serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
  /** [font-size rem, line-height]: a 1.2 (minor third) scale, opening to 1.25 for display sizes. */
  scale: {
    xs: ["0.75rem", "1.125rem"],
    sm: ["0.875rem", "1.375rem"],
    base: ["1rem", "1.625rem"],
    lg: ["1.125rem", "1.75rem"],
    xl: ["1.25rem", "1.875rem"],
    "2xl": ["1.5rem", "2rem"],
    "3xl": ["1.875rem", "2.375rem"],
    "4xl": ["2.25rem", "2.625rem"],
    "5xl": ["3rem", "3.25rem"],
    "6xl": ["3.75rem", "3.875rem"],
    "7xl": ["4.75rem", "4.75rem"],
  },
  weight: { regular: 400, medium: 500, semibold: 600 },
  tracking: { display: "-0.025em", tight: "-0.015em", normal: "0", wide: "0.04em" },
  /** Extra leading for Arabic-script locales. */
  arabicLineHeightMultiplier: 1.15,
  /** Point sizes for native platforms (React Native uses unitless dp). */
  native: { display: 34, title: 28, heading: 20, body: 16, small: 14, caption: 12 },
} as const;

/** 4 px base grid (rem values assume a 16 px root). */
export const spacing = {
  "0": "0",
  px: "1px",
  "0.5": "0.125rem",
  "1": "0.25rem",
  "1.5": "0.375rem",
  "2": "0.5rem",
  "3": "0.75rem",
  "4": "1rem",
  "5": "1.25rem",
  "6": "1.5rem",
  "8": "2rem",
  "10": "2.5rem",
  "12": "3rem",
  "16": "4rem",
  "20": "5rem",
  "24": "6rem",
  "32": "8rem",
} as const;

/**
 * Radii follow hierarchy: controls are softly rounded, cards are generous, feature surfaces are
 * pebble-like, and pills are reserved for chips and the primary call to action.
 */
export const radii = {
  none: "0",
  sm: "0.5rem",
  md: "0.75rem",
  lg: "1.125rem",
  xl: "1.75rem",
  "2xl": "2.5rem",
  full: "9999px",
} as const;

/** Raw numeric values for native platforms (dp). */
export const native = {
  space: (n: number): number => n * 4,
  radius: { sm: 8, md: 12, lg: 18, xl: 28, pill: 999 },
} as const;

/** Elevation tinted with Deep Botanical so shadows stay warm and soft on skin-tone surfaces. */
export const elevation = {
  light: {
    none: "none",
    sm: "0 1px 2px rgba(6, 28, 24, 0.06)",
    md: "0 2px 6px rgba(6, 28, 24, 0.05), 0 8px 24px -8px rgba(120, 60, 30, 0.14)",
    lg: "0 4px 12px rgba(6, 28, 24, 0.06), 0 24px 48px -16px rgba(120, 60, 30, 0.22)",
    glow: "0 0 0 1px rgba(0, 217, 154, 0.35), 0 8px 28px -6px rgba(0, 217, 154, 0.45)",
  },
  dark: {
    none: "none",
    sm: "0 1px 2px rgba(0, 0, 0, 0.4)",
    md: "0 2px 10px rgba(0, 0, 0, 0.45)",
    lg: "0 18px 40px rgba(0, 0, 0, 0.55)",
    glow: "0 0 0 1px rgba(0, 217, 154, 0.45), 0 8px 28px -6px rgba(0, 217, 154, 0.35)",
  },
} as const;

/** Native shadow equivalents (iOS shadow* props + Android elevation). */
export const nativeElevation = {
  sm: { shadowColor: brand.deepBotanical, shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  md: { shadowColor: "#783C1E", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  lg: { shadowColor: "#783C1E", shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 6 },
} as const;

/** Calm motion: short, eased, never bouncy. */
export const motion = {
  duration: { instant: "0ms", fast: "140ms", base: "220ms", slow: "360ms", calm: "640ms" },
  easing: {
    standard: "cubic-bezier(0.2, 0, 0, 1)",
    enter: "cubic-bezier(0, 0, 0, 1)",
    exit: "cubic-bezier(0.3, 0, 1, 1)",
    silk: "cubic-bezier(0.22, 1, 0.36, 1)",
  },
  /** Under prefers-reduced-motion (or the OS reduce-motion setting on mobile) every duration collapses to `instant`. */
  reducedMotion: "instant",
} as const;

/** Glass surfaces: blur radius for translucent chrome. Disable blur where it costs frames (low-end Android). */
export const glass = { blur: "18px", saturate: "140%" } as const;

export const breakpoints = { sm: "40rem", md: "48rem", lg: "64rem", xl: "80rem" } as const;

/** Minimum interactive target (WCAG 2.2 SC 2.5.8 asks 24 px; we use 44 px for touch comfort). */
export const touchTarget = { min: "2.75rem" } as const;

type ColorKey = keyof SemanticColors;

/**
 * Component tokens: each part references a semantic colour key, so platforms resolve them per scheme.
 * Web emits them as `--hx-<component>-<variant>-<part>` CSS variables; mobile reads them directly.
 */
export const components = {
  button: {
    primary: { bg: "primary", bgHover: "primaryHover", fg: "onPrimary" },
    secondary: { bg: "secondary", bgHover: "secondaryHover", fg: "onSecondary" },
    ai: { bg: "ai", bgHover: "aiHover", fg: "onAi" },
    special: { bg: "special", bgHover: "specialHover", fg: "onSpecial" },
    tertiary: { bg: "bg", bgHover: "primarySoft", fg: "text", border: "primary" },
    ghost: { bg: "bg", bgHover: "primarySoft", fg: "text" },
    danger: { bg: "surfaceRaised", bgHover: "dangerSoft", fg: "danger", border: "danger" },
  },
  card: {
    default: { bg: "surface", fg: "text", border: "border" },
    nude: { bg: "surfaceNude", fg: "text", border: "surfaceNude" },
    peach: { bg: "surfacePeach", fg: "text", border: "surfacePeach" },
    raised: { bg: "surfaceRaised", fg: "text", border: "border" },
  },
  input: {
    default: { bg: "surfaceRaised", fg: "text", border: "borderStrong", placeholder: "textMuted" },
    invalid: { bg: "surfaceRaised", fg: "text", border: "danger", placeholder: "textMuted" },
  },
  nav: {
    bar: { bg: "glass", fg: "textMuted", border: "glassBorder" },
    active: { bg: "primary", fg: "onPrimary", indicator: "ai" },
  },
  state: {
    selected: { bg: "primarySoft", fg: "onPrimarySoft" },
    active: { bg: "accentSoft", fg: "onAccentSoft" },
    focus: { outline: "focus", halo: "focusHalo" },
    disabledOpacity: 0.5,
  },
} as const satisfies Record<string, Record<string, Record<string, ColorKey> | number>>;

export const tokens = {
  brand,
  colors,
  gradients,
  typography,
  spacing,
  radii,
  elevation,
  motion,
  glass,
  breakpoints,
  touchTarget,
  components,
} as const;
export type Tokens = typeof tokens;
