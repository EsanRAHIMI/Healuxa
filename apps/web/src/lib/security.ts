/** CSP + random token helpers (edge/node safe, no server-only import: used by the proxy). */

function randomBase64Url(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newNonce(): string {
  return randomBase64Url(18);
}

export function newCsrfToken(): string {
  return randomBase64Url(32);
}

/**
 * Strict, nonce-based CSP: scripts only from this origin with the per-request nonce
 * ('strict-dynamic' lets Next's nonce'd loader pull its chunks). The browser never talks to backend
 * services directly: all Healuxa API calls go through Server Components/Actions; the only third-party
 * origins are Stripe's hosted payment fields (loaded by the nonce'd bundle, allowed via strict-dynamic)
 * and, only when configured, GA4 (gtag.js injected by our bundle after consent) and Meta's image tag.
 */
const GA_ORIGINS = ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.analytics.google.com"];
const META_ORIGINS = ["https://www.facebook.com"];

export function buildCsp(
  nonce: string,
  { dev = false, https = false, analytics = { ga: false, meta: false } }: { dev?: boolean; https?: boolean; analytics?: { ga: boolean; meta: boolean } } = {},
): string {
  const ga = analytics.ga ? GA_ORIGINS : [];
  const meta = analytics.meta ? META_ORIGINS : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // Inline style attributes/elements (React style props, Radix scroll-lock) are allowed; no remote CSS.
    "style-src": ["'self'", "'unsafe-inline'"],
    // Stripe hosted payment fields (card data never touches Healuxa): frames, API and assets.
    // tile.openstreetmap.org: map tiles for pinning a branch (facility portal).
    "img-src": ["'self'", "data:", "blob:", "https://*.stripe.com", "https://tile.openstreetmap.org", ...ga, ...meta],
    "font-src": ["'self'"],
    "connect-src": ["'self'", "https://api.stripe.com", "https://m.stripe.network", ...ga, ...(dev ? ["ws:", "wss:"] : [])],
    "manifest-src": ["'self'"],
    "worker-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "frame-src": ["https://js.stripe.com", "https://hooks.stripe.com"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (https) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}
