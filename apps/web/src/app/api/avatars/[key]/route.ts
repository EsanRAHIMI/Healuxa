import { env } from "@/lib/env";

/**
 * Profile photos, served from this site so the page's CSP (img-src 'self') covers them. The key is
 * random and changes on every upload, so the image is cached for a year.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[0-9a-f]{32}$/.test(key)) return new Response("Not found", { status: 404 });
  try {
    const upstream = await fetch(`${env.identityApiUrl}/people/avatars/${key}`, { next: { revalidate: 31536000 } });
    const type = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return new Response("Not found", { status: 404 });
    return new Response(upstream.body, {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return new Response("Unavailable", { status: 503 });
  }
}
