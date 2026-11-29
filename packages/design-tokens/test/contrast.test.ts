import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import {
  baseSurfaces,
  brand,
  buildTailwindThemeCss,
  buildTokensCss,
  colorVariableNames,
  colors,
  components,
  contrastPairs,
  contrastRatio,
  fillOnlyOnLight,
  gradients,
  tailwindPreset,
  warmSurfaces,
} from "../src/index.ts";

describe("contrastRatio", () => {
  it("matches WCAG reference values", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBe(1);
  });
});

describe("official palette", () => {
  it("keeps the six brand colours exact", () => {
    expect(brand).toEqual({
      creamIvory: "#FFF8EF",
      softNude: "#FFD2B5",
      radiantPeach: "#FFB49A",
      deepBotanical: "#061C18",
      electricEmerald: "#00D99A",
      neonLime: "#CDFF38",
    });
  });

  it("maps the brand roles onto the light scheme", () => {
    const c = colors.light;
    expect(c.bg).toBe(brand.creamIvory);
    expect(c.surfaceNude).toBe(brand.softNude);
    expect(c.surfacePeach).toBe(brand.radiantPeach);
    expect(c.text).toBe(brand.deepBotanical);
    // Buttons: primary botanical/ivory, secondary nude/botanical, AI emerald/botanical, special lime/botanical.
    expect([c.primary, c.onPrimary]).toEqual([brand.deepBotanical, brand.creamIvory]);
    expect([c.secondary, c.onSecondary]).toEqual([brand.softNude, brand.deepBotanical]);
    expect([c.ai, c.onAi]).toEqual([brand.electricEmerald, brand.deepBotanical]);
    expect([c.special, c.onSpecial]).toEqual([brand.neonLime, brand.deepBotanical]);
  });

  it("builds the dark scheme on Deep Botanical", () => {
    expect(colors.dark.bg).toBe(brand.deepBotanical);
    expect(colors.dark.text).toBe(brand.creamIvory);
  });

  it("never uses Electric Emerald or Neon Lime as text on light surfaces", () => {
    for (const fg of fillOnlyOnLight) {
      expect(contrastPairs.some((p) => p.fg === fg)).toBe(false);
      // And the reason: they genuinely fail AA as text on the light page.
      if (colors.light[fg].startsWith("#")) expect(contrastRatio(colors.light[fg], colors.light.bg)).toBeLessThan(4.5);
    }
  });

  it("keeps gradients to skin tones only (greens never become washes)", () => {
    const greens = [brand.deepBotanical, brand.electricEmerald, brand.neonLime, "0, 217, 154", "205, 255, 56", "6, 28, 24"];
    for (const scheme of ["light", "dark"] as const) {
      for (const g of Object.values(gradients[scheme])) for (const green of greens) expect(g).not.toContain(green);
    }
  });
});

describe.each(["light", "dark"] as const)("%s scheme meets WCAG 2.2 AA", (scheme) => {
  const palette = colors[scheme];
  it.each(contrastPairs.map((p) => [`${p.fg} on ${p.bg} (${p.usage})`, p] as const))("%s", (_label, pair) => {
    const ratio = contrastRatio(palette[pair.fg], palette[pair.bg]);
    expect(ratio, `${scheme}: ${pair.fg} ${palette[pair.fg]} on ${pair.bg} ${palette[pair.bg]} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(pair.min);
  });

  it("covers every surface with text, muted text and focus", () => {
    for (const bg of [...baseSurfaces, ...warmSurfaces]) {
      for (const fg of ["text", "textMuted", "focus"] as const) expect(contrastPairs.some((p) => p.fg === fg && p.bg === bg), `${fg} on ${bg}`).toBe(true);
    }
  });

  it("every component token pair is AA (or 3:1 for borders)", () => {
    for (const variants of Object.values(components)) {
      for (const parts of Object.values(variants)) {
        if (typeof parts === "number" || !("fg" in parts) || !("bg" in parts)) continue;
        const { fg: fgKey, bg: bgKey } = parts as { fg: keyof typeof palette; bg: keyof typeof palette };
        const fg = palette[fgKey];
        const bg = palette[bgKey];
        if (!fg.startsWith("#") || !bg.startsWith("#")) continue; // translucent chrome is checked via its backdrop
        expect(contrastRatio(fg, bg), `${fgKey} on ${bgKey}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("generated CSS", () => {
  it("defines every colour for both schemes", () => {
    const css = buildTokensCss();
    for (const name of colorVariableNames) {
      expect(css.split(`${name}:`).length - 1, name).toBe(3); // light, [data-theme=dark], prefers-color-scheme
    }
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("--hx-button-ai-bg: var(--hx-color-ai);");
    expect(css).toContain("--hx-brand-deep-botanical: #061C18;");
  });

  it("is committed and up to date", () => {
    const dir = join(import.meta.dirname, "..", "css");
    expect(readFileSync(join(dir, "tokens.css"), "utf8")).toBe(buildTokensCss());
    expect(readFileSync(join(dir, "theme.css"), "utf8")).toBe(buildTailwindThemeCss());
  });

  it("restricts the Tailwind palette to semantic and brand tokens", () => {
    const theme = buildTailwindThemeCss();
    expect(theme).toContain("--color-*: initial;");
    expect(theme).toContain("--color-text-muted: var(--hx-color-text-muted);");
    expect(tailwindPreset.theme.colors.primary).toBe("var(--hx-color-primary)");
  });
});

describe("single source of truth", () => {
  const repo = join(import.meta.dirname, "..", "..", "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (name === "node_modules" || name.startsWith(".") || name === "__tests__") return [];
      return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
    });

  it("apps do not hard-code colours: they read @healuxa/design-tokens", () => {
    const offenders: string[] = [];
    for (const root of ["apps/web/src", "apps/mobile/src", "apps/mobile/app"]) {
      let files: string[] = [];
      try {
        files = walk(join(repo, root));
      } catch {
        continue;
      }
      for (const f of files) {
        const src = readFileSync(f, "utf8");
        if (/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-zA-Z-])/.test(src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "").replace(/href=["'`][^"'`]*["'`]/g, "")))
          offenders.push(relative(repo, f));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("native build config only uses official palette colours", () => {
    const config = readFileSync(join(repo, "apps/mobile/app.config.ts"), "utf8");
    const used = [...config.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase());
    expect(used.length).toBeGreaterThan(0);
    for (const hex of used) expect(Object.values(brand) as string[]).toContain(hex);
  });
});
