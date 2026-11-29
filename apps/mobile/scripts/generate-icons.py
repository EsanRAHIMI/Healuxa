#!/usr/bin/env python3
"""Generates the app icon, Android adaptive icon and splash mark with the stdlib only.

The mark is the existing Healuxa mark used on web (apps/web/src/components/site/BrandMark.tsx and
apps/web/public/icon.svg): a ring over a soft cross, on the same 24-unit grid. Only its colours follow
the official palette (packages/design-tokens `brand`): Cream Ivory ring and Soft Nude cross on a Deep
Botanical tile. Edges are anti-aliased analytically from signed distances.

Run: python3 apps/mobile/scripts/generate-icons.py
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / "assets"

# Official palette (keep in sync with packages/design-tokens/src/tokens.ts `brand`).
DEEP_BOTANICAL = (0x06, 0x1C, 0x18)
CREAM_IVORY = (0xFF, 0xF8, 0xEF)
SOFT_NUDE = (0xFF, 0xD2, 0xB5)

# Mark geometry on a 24-unit grid (same as the web SVG).
RING_R, RING_W = 4.25, 1.75
CROSS_HALF_LEN, CROSS_HALF_W = 9.5, 1.0
CROSS_ALPHA = 1.0


def png(path: Path, size: int, pixel) -> None:
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            rows.extend(pixel(x + 0.5, y + 0.5))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b""))


def cover(distance_px: float) -> float:
    """Coverage of a pixel whose centre is `distance_px` outside (positive) or inside (negative) a shape."""
    return max(0.0, min(1.0, 0.5 - distance_px))


def capsule(px: float, py: float, half_len: float, half_w: float) -> float:
    """Signed distance to a horizontal capsule centred at the origin."""
    qx = max(abs(px) - (half_len - half_w), 0.0)
    return math.hypot(qx, py) - half_w


def blend(dst, src, a):
    return tuple(d + (s - d) * a for d, s in zip(dst, src))


def renderer(size: int, mark_scale: float, tile: bool, corner: float = 0.0):
    """`mark_scale`: share of the canvas the 24-unit mark occupies. `tile`: paint the Deep Botanical background."""
    unit = size * mark_scale / 24.0  # pixels per mark unit
    centre = size / 2.0

    def pixel(x: float, y: float):
        mx, my = (x - centre) / unit, (y - centre) / unit  # mark units, origin at the ring centre
        rgb, alpha = DEEP_BOTANICAL, 1.0 if tile else 0.0
        if tile and corner:
            # Rounded tile (corner radius as a share of the size), anti-aliased.
            r = corner * size
            qx, qy = abs(x - centre) - (centre - r), abs(y - centre) - (centre - r)
            alpha = cover(math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r)
        cross = min(capsule(mx, my, CROSS_HALF_LEN, CROSS_HALF_W), capsule(my, mx, CROSS_HALF_LEN, CROSS_HALF_W))
        ring = abs(math.hypot(mx, my) - RING_R) - RING_W / 2
        for dist, colour, opacity in ((cross, SOFT_NUDE, CROSS_ALPHA), (ring, CREAM_IVORY, 1.0)):
            a = cover(dist * unit) * opacity
            if a <= 0:
                continue
            if tile and alpha >= 1.0:
                rgb = blend(rgb, colour, a)
            else:
                out = a + alpha * (1 - a)
                rgb = blend(rgb, colour, a / out) if out else rgb
                alpha = out
        return (*(round(c) for c in rgb), round(alpha * 255))

    return pixel


def main() -> None:
    ASSETS.mkdir(exist_ok=True)
    # iOS/Android app icon: full-bleed Deep Botanical tile (the OS applies its own mask).
    png(ASSETS / "icon.png", 1024, renderer(1024, 0.62, tile=True))
    # Android adaptive foreground (transparent); background colour is set in app.config.ts.
    png(ASSETS / "adaptive-icon.png", 1024, renderer(1024, 0.42, tile=False))
    # Splash: the tile lockup, readable on both the Cream Ivory and Deep Botanical splash backgrounds.
    png(ASSETS / "splash-icon.png", 512, renderer(512, 0.62, tile=True, corner=0.24))
    print("assets written to", ASSETS)


if __name__ == "__main__":
    main()
