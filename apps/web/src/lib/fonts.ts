import { Bodoni_Moda, IBM_Plex_Sans_Arabic, Instrument_Sans, Vazirmatn } from "next/font/google";

import type { Locale } from "@healuxa/i18n";

// Self-hosted at build time by next/font (no runtime request to Google, CSP font-src 'self').
// Display: Bodoni Moda (optical sizes keep hairlines legible at heading sizes). Text/UI: Instrument Sans.
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--hx-font-sans", display: "swap" });
const serif = Bodoni_Moda({ subsets: ["latin"], variable: "--hx-font-serif", display: "swap", axes: ["opsz"] });
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], variable: "--hx-font-sans", display: "swap", weight: ["400", "500", "600"], preload: false });
const persian = Vazirmatn({ subsets: ["arabic"], variable: "--hx-font-sans", display: "swap", preload: false });

export function fontClasses(locale: Locale): string {
  if (locale === "ar") return arabic.variable;
  if (locale === "fa") return persian.variable;
  return `${sans.variable} ${serif.variable}`;
}
