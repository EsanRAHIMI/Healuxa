/**
 * Browser side of analytics. Every call goes through `sanitiseEvent`; nothing here can send a
 * parameter the sanitiser does not allow. Until the consent-gated loader (components/analytics/
 * Analytics.tsx) installs a sender, events are queued in memory and dropped on navigation away.
 */
import { META_EVENT, sanitiseEvent, sanitiseReferrer, sanitiseUrl, normalisePath, type AnalyticsEvent, type EventParams, type SafeEvent } from "./events";

type Sender = (event: SafeEvent) => void;

interface HxAnalyticsWindow {
  __hxAnalytics?: { send: Sender | null; queue: SafeEvent[] };
}

function state() {
  const w = window as unknown as HxAnalyticsWindow;
  w.__hxAnalytics ??= { send: null, queue: [] };
  return w.__hxAnalytics;
}

/** Queue or send one allowlisted event. No-op on the server and for anything the sanitiser rejects. */
export function track<E extends Exclude<AnalyticsEvent, "page_view">>(name: E, params?: EventParams[E]): void {
  if (typeof window === "undefined") return;
  const safe = sanitiseEvent(name, (params ?? {}) as Record<string, unknown>);
  if (!safe) return;
  const s = state();
  if (s.send) s.send(safe);
  else if (s.queue.length < 20) s.queue.push(safe);
}

export function installSender(send: Sender | null): void {
  const s = state();
  s.send = send;
  if (send) for (const e of s.queue.splice(0)) send(e);
}

/** Sanitised page context for one vendor. */
export function pageContext(vendor: "ga" | "meta", referrer = document.referrer) {
  const location = sanitiseUrl(window.location.href, vendor) ?? `${window.location.origin}/`;
  return {
    page_location: location,
    page_title: normalisePath(window.location.pathname),
    page_referrer: sanitiseReferrer(referrer, window.location.origin, vendor),
  };
}

type Gtag = (...args: unknown[]) => void;
interface GtagWindow {
  dataLayer?: unknown[];
  gtag?: Gtag;
}

/** gtag.js, consent-mode defaults and a config that never reads the real URL or title. */
export function setupGa(id: string, secure: boolean): Gtag {
  const w = window as unknown as GtagWindow & Record<string, unknown>;
  w[`ga-disable-${id}`] = false;
  w.dataLayer = w.dataLayer ?? [];
  // gtag.js requires the `arguments` object itself, not an array copy.
  w.gtag =
    w.gtag ??
    function gtag() {
      // eslint-disable-next-line prefer-rest-params
      (w.dataLayer as unknown[]).push(arguments);
    };
  const gtag = w.gtag;
  // Measurement only: no ad personalisation / remarketing, no Google signals.
  gtag("consent", "default", { analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "denied" });
  gtag("set", "allow_google_signals", false);
  gtag("set", "allow_ad_personalization_signals", false);
  gtag("js", new Date());
  gtag("config", id, {
    send_page_view: false,
    // Host-only cookies, so withdrawing consent can delete them server-side.
    cookie_domain: "none",
    cookie_flags: secure ? "SameSite=Lax;Secure" : "SameSite=Lax",
    ...pageContext("ga"),
  });
  if (!document.querySelector(`script[data-hx-ga="${id}"]`)) {
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    s.dataset.hxGa = id;
    document.head.appendChild(s);
  }
  return gtag;
}

export function gaSender(id: string, gtag: Gtag): Sender {
  return (event) => {
    if (event.name === "page_view") {
      // Pin page fields so no automatic event can fall back to the real URL or document title.
      gtag("set", { page_location: event.params.page_location, page_title: event.params.page_title, page_referrer: event.params.page_referrer });
      gtag("event", "page_view", { ...event.params, send_to: id });
      return;
    }
    gtag("event", event.name, { ...event.params, ...pageContext("ga", ""), send_to: id });
  };
}

/**
 * Meta via its documented image tag rather than fbevents.js: no Meta script runs on Healuxa pages,
 * so Meta cannot scrape titles, buttons or form fields, and the URL it receives is the sanitised one.
 */
export function metaSender(pixelId: string): Sender {
  return (event) => {
    const ev = META_EVENT[event.name];
    if (!ev) return;
    const ctx = pageContext("meta");
    const q = new URLSearchParams({ id: pixelId, ev, dl: ctx.page_location, noscript: "1" });
    if (ctx.page_referrer) q.set("rl", ctx.page_referrer);
    if (event.name === "purchase") {
      q.set("cd[value]", String(event.params.value));
      q.set("cd[currency]", event.params.currency);
    }
    const img = new Image(1, 1);
    img.referrerPolicy = "no-referrer";
    img.src = `https://www.facebook.com/tr?${q.toString()}`;
  };
}
