import type { SemanticColors } from "./tokens.ts";

export interface ContrastPair {
  fg: keyof SemanticColors;
  bg: keyof SemanticColors;
  /** 4.5 for body text (SC 1.4.3), 3 for UI component boundaries / focus indicators (SC 1.4.11). */
  min: 4.5 | 3;
  usage: string;
}

type Key = keyof SemanticColors;
const text = (fg: Key, bgs: readonly Key[], usage: string): ContrastPair[] => bgs.map((bg) => ({ fg, bg, min: 4.5, usage }));
const ui = (fg: Key, bgs: readonly Key[], usage: string): ContrastPair[] => bgs.map((bg) => ({ fg, bg, min: 3, usage }));

/** Neutral surfaces any text or status colour may sit on. */
export const baseSurfaces = ["bg", "surface", "surfaceMuted", "surfaceRaised"] as const satisfies readonly Key[];
/** Warm brand zones: body text, muted text and primary-coloured text only. */
export const warmSurfaces = ["surfaceNude", "surfacePeach"] as const satisfies readonly Key[];

/** Every foreground/background combination components are allowed to use. Verified by test. */
export const contrastPairs: ContrastPair[] = [
  ...text("text", [...baseSurfaces, ...warmSurfaces], "body text"),
  ...text("textMuted", [...baseSurfaces, ...warmSurfaces], "secondary text"),
  ...text("primary", [...baseSurfaces, ...warmSurfaces], "links, tertiary buttons"),
  ...text("accent", [...baseSurfaces, "surfaceNude"], "AI labels, active text"),
  ...text("success", [...baseSurfaces, "surfaceNude"], "success text"),
  ...text("warning", baseSurfaces, "warning text"),
  ...text("danger", [...baseSurfaces, "surfaceNude"], "error text"),
  ...text("info", baseSurfaces, "info text"),
  ...ui("borderStrong", [...baseSurfaces, "surfaceNude"], "input borders"),
  ...ui("focus", [...baseSurfaces, ...warmSurfaces], "focus ring"),
  ...ui("primary", [...baseSurfaces, ...warmSurfaces], "tertiary outline, active indicator"),
  // Buttons
  { fg: "onPrimary", bg: "primary", min: 4.5, usage: "primary button label" },
  { fg: "onPrimary", bg: "primaryHover", min: 4.5, usage: "primary button hover label" },
  { fg: "onSecondary", bg: "secondary", min: 4.5, usage: "secondary button label" },
  { fg: "onSecondary", bg: "secondaryHover", min: 4.5, usage: "secondary button hover label" },
  { fg: "onAi", bg: "ai", min: 4.5, usage: "AI button label" },
  { fg: "onAi", bg: "aiHover", min: 4.5, usage: "AI button hover label" },
  { fg: "onSpecial", bg: "special", min: 4.5, usage: "special button label" },
  { fg: "onSpecial", bg: "specialHover", min: 4.5, usage: "special button hover label" },
  { fg: "danger", bg: "dangerSoft", min: 4.5, usage: "danger button hover label" },
  { fg: "text", bg: "primarySoft", min: 4.5, usage: "ghost button hover label" },
  // Soft tones
  { fg: "onPrimarySoft", bg: "primarySoft", min: 4.5, usage: "selected chip / badge" },
  { fg: "onAccentSoft", bg: "accentSoft", min: 4.5, usage: "AI / active badge" },
  { fg: "onSuccessSoft", bg: "successSoft", min: 4.5, usage: "success alert" },
  { fg: "onWarningSoft", bg: "warningSoft", min: 4.5, usage: "warning alert" },
  { fg: "onDangerSoft", bg: "dangerSoft", min: 4.5, usage: "error alert" },
  { fg: "onInfoSoft", bg: "infoSoft", min: 4.5, usage: "info alert" },
  { fg: "text", bg: "accentSoft", min: 4.5, usage: "body text in AI panels" },
];

/** Colours that must never be used as text on a light background (they are fills only). */
export const fillOnlyOnLight: Key[] = ["ai", "aiHover", "special", "specialHover", "focusHalo"];
