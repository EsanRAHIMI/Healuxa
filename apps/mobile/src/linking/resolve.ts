/**
 * Maps a web or custom-scheme URL to an in-app path. The web site prefixes every page with a locale
 * (https://healuxa.ae/en/book/<serviceId>), campaigns add utm_* parameters, and booking e-mails
 * link to /<locale>/account/bookings/<id>. Anything unknown opens Home rather than a dead end.
 * Pure function: used by app/+native-intent.tsx, push taps and tests.
 */
const ID = /^[A-Za-z0-9-]{10,36}$/;
/** One-time secret in a doctor-profile claim link (/provider/claim/<token>). */
const CLAIM_TOKEN = /^[A-Za-z0-9_-]{20,128}$/;
const LOCALES = new Set(['en', 'ar', 'fa', 'ru']);
const CATEGORY = /^[a-z0-9_-]{1,64}$/;
/** Query parameters an in-app screen may receive. Tracking parameters (utm_*, gclid…) are dropped. */
const KEEP = new Set(['category', 'q', 'milestoneId']);

export interface ResolvedLink {
  /** in-app path with an optional query, e.g. `/book/01ABC…` or `/services?category=dental` */
  path: string;
  /** the language the link was written in, when it names one */
  locale?: string;
  /** campaign attribution carried by the link, kept for analytics hand-off only */
  campaign?: string;
}

function withQuery(path: string, params: URLSearchParams): string {
  const kept = new URLSearchParams();
  params.forEach((value, key) => {
    if (!KEEP.has(key)) return;
    if (key === 'category' && !CATEGORY.test(value)) return;
    if (key === 'milestoneId' && !ID.test(value)) return;
    if (key === 'q') value = value.slice(0, 100);
    kept.set(key, value);
  });
  const qs = kept.toString();
  return qs ? `${path}?${qs}` : path;
}

export function resolveLink(raw: string, linkDomain = 'healuxa.ae'): ResolvedLink {
  let url: URL;
  try {
    // healuxa://book/ID parses with host "book"; normalise it to a path first.
    const custom = raw.match(/^healuxa:\/\/\/?(.*)$/i);
    url = new URL(custom ? `https://${linkDomain}/${custom[1]}` : raw, `https://${linkDomain}`);
  } catch {
    return { path: '/' };
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || (host !== linkDomain && host !== `www.${linkDomain}`)) return { path: '/' };

  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  let locale: string | undefined;
  if (parts.length && LOCALES.has(parts[0]!)) locale = parts.shift();
  const campaign = url.searchParams.get('utm_campaign')?.slice(0, 100) || undefined;
  const out = (path: string): ResolvedLink => ({ path: withQuery(path, url.searchParams), locale, campaign });
  const [a, b, c] = parts;

  if (!a) return out('/');
  // App-only routes (healuxa://appointments/<id>, push payload paths).
  if ((a === 'appointments' || a === 'concierge') && b && ID.test(b) && !c) return out(`/${a}/${b}`);
  if (['records', 'notifications', 'bookings', 'directory', 'concierge'].includes(a) && !b) return out(`/${a}`);
  if (a === 'providers' && b && ID.test(b)) return out(`/providers/${b}`);
  if (a === 'providers') return out('/directory');
  if (a === 'facilities' && b && ID.test(b)) return out(`/facilities/${b}`);
  if (a === 'facilities') return out('/directory');
  if (a === 'services') return out('/services');
  if (a === 'book' && b && ID.test(b)) return out(`/book/${b}`);
  if (a === 'journey' && b === 'intake') return out('/journey/intake');
  if (a === 'journey') return out('/journey');
  if (a === 'assistant') return out('/assistant');
  if (a === 'medical-travel') return { path: '/concierge/new?category=medical_travel', locale, campaign };
  if (a === 'account') {
    if (!b) return out('/');
    if (b === 'bookings' && c && ID.test(c)) return out(`/appointments/${c}`);
    if (b === 'bookings') return out('/bookings');
    if (b === 'concierge' && c && ID.test(c)) return out(`/concierge/${c}`);
    if (b === 'concierge') return out('/concierge');
    if (b === 'records') return out('/records');
    if (b === 'notifications' && c === 'preferences') return out('/account/notifications');
    if (b === 'notifications') return out('/notifications');
    if (b === 'sessions') return out('/account/sessions');
    return out('/account');
  }
  // E-mailed claim link: an invited doctor takes over their profile.
  if (a === 'provider' && b === 'claim' && c && CLAIM_TOKEN.test(c)) return { path: `/provider/claim/${c}`, locale, campaign };
  if (a === 'login') return out('/sign-in');
  if (a === 'register') return out('/register');
  return out('/');
}

/** Route for a notification-service entity (inbox rows and push payloads). */
export function entityPath(entityType: unknown, entityId: unknown): string | null {
  if (typeof entityId !== 'string' || !ID.test(entityId)) return null;
  switch (entityType) {
    case 'appointment':
      return `/appointments/${entityId}`;
    case 'concierge_case':
      return `/concierge/${entityId}`;
    case 'provider':
      return `/providers/${entityId}`;
    case 'facility':
      return `/facilities/${entityId}`;
    case 'record_grant':
    case 'record':
      return '/records';
    default:
      return null;
  }
}
