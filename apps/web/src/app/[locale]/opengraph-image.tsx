import { brand } from "@healuxa/design-tokens";
import { ImageResponse } from "next/og";

import { MARK } from "@/components/site/BrandMark";

/**
 * Default share image (og:image, and X falls back to it) for every public page. Latin text only: the
 * bundled OG font has no Arabic script, and the brand name is the same in every locale.
 */
export const alt = "Healuxa";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 96,
          background: brand.deepBotanical,
          color: brand.creamIvory,
        }}
      >
        <svg width="120" height="120" viewBox={MARK.viewBox}>
          <path fill={brand.softNude} d={MARK.cross} />
          <circle cx={MARK.ring.cx} cy={MARK.ring.cy} r={MARK.ring.r} fill="none" stroke={brand.creamIvory} strokeWidth={MARK.ring.strokeWidth} />
        </svg>
        <div style={{ marginTop: 48, fontSize: 104, letterSpacing: -2 }}>Healuxa</div>
        <div style={{ marginTop: 16, fontSize: 40, color: brand.softNude }}>Intelligent Care. Timeless Elegance.</div>
      </div>
    ),
    size,
  );
}
