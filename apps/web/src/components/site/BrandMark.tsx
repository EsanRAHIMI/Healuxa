/**
 * The Healuxa mark: a ring over a soft cross. Geometry is unchanged from the original mark; only its
 * colours follow the official palette. Keep in sync with public/icon.svg and
 * apps/mobile/scripts/generate-icons.py (same 24-unit geometry).
 */
export const MARK = {
  viewBox: "0 0 24 24",
  cross: "M12 2.5c.6 0 1 .4 1 1v7.5h7.5c.6 0 1 .4 1 1s-.4 1-1 1H13v7.5c0 .6-.4 1-1 1s-1-.4-1-1V13H3.5c-.6 0-1-.4-1-1s.4-1 1-1H11V3.5c0-.6.4-1 1-1Z",
  ring: { cx: 12, cy: 12, r: 4.25, strokeWidth: 1.75 },
} as const;

/** Inline mark. `ink` follows currentColor (cross at 25%); `tile` is the app-icon lockup on Deep Botanical. */
export function BrandMark({ className, variant = "ink" }: { className?: string; variant?: "ink" | "tile" }) {
  if (variant === "tile") {
    return (
      <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="var(--hx-brand-deep-botanical)" />
        <g transform="translate(4 4)">
          <path fill="var(--hx-brand-soft-nude)" d={MARK.cross} />
          <circle {...MARK.ring} fill="none" stroke="var(--hx-brand-cream-ivory)" />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox={MARK.viewBox} className={className} aria-hidden="true">
      <path fill="currentColor" d={MARK.cross} opacity=".25" />
      <circle cx={MARK.ring.cx} cy={MARK.ring.cy} r={MARK.ring.r} fill="none" stroke="currentColor" strokeWidth={MARK.ring.strokeWidth} />
    </svg>
  );
}
