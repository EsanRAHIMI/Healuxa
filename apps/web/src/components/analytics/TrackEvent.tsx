"use client";

import { useEffect } from "react";

import { track } from "@/lib/analytics/client";
import type { EventParams } from "@/lib/analytics/events";

type Props =
  | { event: "assistant_opened" | "begin_booking" | "booking_requested" | "lead_concierge"; params?: undefined; onceKey?: string }
  | { event: "purchase"; params: EventParams["purchase"]; onceKey?: string };

/**
 * Fire one allowlisted event when this renders. `onceKey` dedupes per browser tab (sessionStorage;
 * the key itself never leaves the device). Without consent nothing is sent: `track` only queues.
 */
export function TrackEvent({ event, params, onceKey }: Props) {
  useEffect(() => {
    const key = onceKey ? `hx_tracked:${event}:${onceKey}` : null;
    try {
      if (key && sessionStorage.getItem(key)) return;
      if (key) sessionStorage.setItem(key, "1");
    } catch {
      // Storage blocked: send at most once per mount.
    }
    if (event === "purchase") track("purchase", params);
    else track(event);
  }, [event, params, onceKey]);
  return null;
}
