"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { gaSender, installSender, metaSender, pageContext, setupGa } from "@/lib/analytics/client";
import { FLASH_COOKIE, parseFlash, sanitiseEvent, type SafeEvent } from "@/lib/analytics/events";

function consumeFlash(secure: boolean) {
  const raw = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${FLASH_COOKIE}=`))
    ?.slice(FLASH_COOKIE.length + 1);
  if (raw === undefined) return [];
  document.cookie = `${FLASH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure ? "; Secure" : ""}`;
  return parseFlash(raw);
}

/**
 * Consent-gated loader. The server renders this ONLY when a vendor ID is configured AND this device
 * accepted optional analytics (app/[locale]/layout.tsx), so nothing third-party loads before that.
 */
export function Analytics({ gaId, pixelId, secure }: { gaId: string | null; pixelId: string | null; secure: boolean }) {
  const pathname = usePathname();
  const ready = useRef(false);
  const referrer = useRef<string>("");

  useEffect(() => {
    const senders: ((e: SafeEvent) => void)[] = [];
    if (gaId) senders.push(gaSender(gaId, setupGa(gaId, secure)));
    if (pixelId) senders.push(metaSender(pixelId));
    installSender((e) => senders.forEach((send) => send(e)));
    ready.current = true;
    referrer.current = document.referrer;
    return () => {
      // Consent withdrawn (or vendors removed): stop every sender, including gtag's own events.
      installSender(null);
      ready.current = false;
      if (gaId) (window as unknown as Record<string, unknown>)[`ga-disable-${gaId}`] = true;
    };
  }, [gaId, pixelId, secure]);

  useEffect(() => {
    if (!ready.current) return;
    const send = (window as unknown as { __hxAnalytics?: { send: ((e: SafeEvent) => void) | null } }).__hxAnalytics?.send;
    if (!send) return;
    // Each vendor receives its own sanitised URL (its click id only); GA's context is the superset shape.
    const page = sanitiseEvent("page_view", pageContext("ga", referrer.current));
    if (page) send(page);
    referrer.current = window.location.href;
    for (const name of consumeFlash(secure)) {
      const safe = sanitiseEvent(name, {});
      if (safe) send(safe);
    }
  }, [pathname, gaId, pixelId, secure]);

  return null;
}
