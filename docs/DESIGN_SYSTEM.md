# Healuxa design system

**Direction:** Skin-Tone Luxury × Intelligent Healthcare × Modern Technology.
**Brand line:** "Intelligent Care. Timeless Elegance."

The look is warm, natural, calm and premium. It should not read as a template, a hospital site or a generic booking app. Every platform reads from one source, `packages/design-tokens/src/tokens.ts`:

- Web uses the generated CSS variables and the Tailwind v4 theme.
- Mobile imports the raw values. Never copy hex codes into an app; a test enforces this.

## Official palette (exact, never altered)

| Colour | HEX | Share | Role |
|---|---|---|---|
| Cream Ivory | `#FFF8EF` | 40% | Page background, white space |
| Soft Nude | `#FFD2B5` | 20% | Cards, secondary surfaces, warm zones, secondary buttons |
| Radiant Peach | `#FFB49A` | 10% | Highlight surfaces, beauty sections, skin-tone gradients |
| Deep Botanical | `#061C18` | 23% | Logo, type, icons, navigation, primary buttons, dark scheme base |
| Electric Emerald | `#00D99A` | 5% | AI and interactive actions, active states, focus halo |
| Neon Lime | `#CDFF38` | 2% | Rare, special, high-priority actions only |

The shares guide the overall identity; they are not per-screen arithmetic. About 70% of what people see should read as warm skin tone. The bright greens must never dominate.

## Rules

- **Emerald and lime are fills, never text on light backgrounds** (they fail WCAG AA). Always put Deep Botanical text on them. For emerald-coloured text use the `accent` token (`#005C44` light, `#00D99A` dark).
- **Do not place large emerald and lime buttons side by side.** The landing page uses lime once, in the closing call to action.
- **Gradients** use only Ivory, Nude and Peach (`--hx-gradient-skin`, `-glow`, `-aura`). Greens never become washes.
- **Status colours** are independent and restrained:

  | Status | Light | Dark |
  |---|---|---|
  | success | `#286238` | `#7FD59A` |
  | warning | `#7A4A00` | `#F2BD62` |
  | danger | `#9A2A22` | `#FF9C8F` |
  | info | `#1D4A42` | `#9FD3C4` |

  Each has a soft background and an on-soft text colour.
- **Dark scheme** is built on Deep Botanical. Primary actions invert to Cream Ivory with Deep Botanical text.
- **Liquid glass** (`.hx-glass`: translucent fill plus backdrop blur) is used only on sticky chrome and small overlays. It falls back to an opaque surface when blur is unsupported or `prefers-reduced-transparency` is set.
- **Motion** is calm and eased. The landing hero has a single entrance. Every duration collapses to 0 under `prefers-reduced-motion`.

## Buttons (`apps/web/src/components/ui/primitives.tsx`, `apps/mobile/src/ui/primitives.tsx`)

| Variant | Fill / label | Use |
|---|---|---|
| `primary` | Deep Botanical / Cream Ivory | The main action of a view (one per view) |
| `secondary` | Soft Nude / Deep Botanical | Supporting actions |
| `ai` | Electric Emerald / Deep Botanical | AI and interactive actions (assistant) |
| `special` | Neon Lime / Deep Botanical | Rare high-priority moments |
| `tertiary` | Deep Botanical outline | Low-emphasis alternatives |
| `ghost` | Text only | Inline and toolbar actions |
| `danger` | Outlined danger | Destructive actions |

## Tokens

- **Colour:** `colors.light` / `colors.dark` semantic keys (`bg`, `surface`, `surfaceNude`, `surfacePeach`, `primary`, `secondary`, `ai`, `special`, `accent`, status colours, `focus`, `focusHalo`, `glass`).
- **Typography:**
  - Display: Bodoni Moda (optical sizes).
  - Text and UI: Instrument Sans.
  - Arabic: IBM Plex Sans Arabic. Persian: Vazirmatn.
  - Arabic script is never letter-spaced and gets taller leading.
  - Mobile titles use Didot (iOS) or the platform serif (Android).
- **Spacing:** 4 px grid.
- **Radius:** `sm` 8, `md` 12, `lg` 18, `xl` 28, `2xl` 40, `full`. Controls are softly rounded, cards are generous, and buttons and chips are pills.
- **Elevation:** warm, botanical-tinted shadows plus an emerald `glow` for AI hover.
- **Component tokens:** `components.button | card | input | nav | state`. They are emitted as `--hx-<component>-<variant>-<part>` and re-declared on `.hx-scope`, so a region that re-maps the semantic colours (for example `.hx-botanical`) gets matching components.

## Verification

`npm test -w @healuxa/design-tokens` checks that:

- every allowed foreground/background pair (`src/pairs.ts`) and every component token pair meets WCAG 2.2 AA in both schemes;
- the official palette is unchanged;
- emerald and lime never appear as text;
- gradients contain only skin tones;
- `apps/web/src`, `apps/mobile/src` and `apps/mobile/app` contain no hard-coded hex colours;
- `apps/mobile/app.config.ts` uses only official palette colours.

After editing tokens, run `npm run build -w @healuxa/design-tokens`. CI checks that `css/` is current.

## Logo

The mark (a ring over a soft cross) is unchanged; only its colours follow the palette.

- **Sources:**
  - Web: `apps/web/src/components/site/BrandMark.tsx`
  - Favicon: `apps/web/public/icon.svg`
  - App icon, adaptive icon and splash: `apps/mobile/scripts/generate-icons.py`, run with `python3 apps/mobile/scripts/generate-icons.py`
- **Status:** final brand artwork is pending owner approval. Any redesign of the mark needs that approval.
