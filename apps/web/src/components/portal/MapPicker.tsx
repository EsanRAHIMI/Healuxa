"use client";

import "leaflet/dist/leaflet.css";

import { useEffect, useRef, useState } from "react";

import { buttonClass } from "@/components/ui/primitives";

/**
 * Pin a branch on a map (OpenStreetMap tiles): click or drag to place it, or use this device's location.
 * Writes into the form's ``latitude`` / ``longitude`` inputs, which stay editable by hand.
 */
export function MapPicker({ labels, initial }: { labels: { hint: string; locate: string; locating: string; denied: string }; initial?: { lat: number; lng: number } | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = useRef<{ place: (lat: number, lng: number, zoom?: number) => void } | null>(null);

  useEffect(() => {
    let disposed = false;
    let map: import("leaflet").Map | undefined;
    (async () => {
      const L = await import("leaflet");
      if (disposed || !host.current) return;
      const form = host.current.closest("form");
      const lat = form?.querySelector<HTMLInputElement>('[name="latitude"]');
      const lng = form?.querySelector<HTMLInputElement>('[name="longitude"]');
      const start = initial ?? { lat: 25.2048, lng: 55.2708 }; // Dubai
      map = L.map(host.current, { scrollWheelZoom: false }).setView([start.lat, start.lng], initial ? 15 : 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      let pin: import("leaflet").CircleMarker | undefined;
      const place = (la: number, ln: number, zoom?: number) => {
        const p: [number, number] = [Number(la.toFixed(6)), Number(ln.toFixed(6))];
        if (!pin) pin = L.circleMarker(p, { radius: 9, weight: 3 }).addTo(map!);
        else pin.setLatLng(p);
        if (zoom) map!.setView(p, zoom);
        for (const [input, value] of [[lat, p[0]], [lng, p[1]]] as const) {
          if (!input) continue;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, String(value));
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      };
      if (initial) place(initial.lat, initial.lng);
      map.on("click", (e) => place(e.latlng.lat, e.latlng.lng));
      api.current = { place };
    })();
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [initial]);

  const locate = () => {
    if (!navigator.geolocation) return setError(labels.denied);
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        api.current?.place(pos.coords.latitude, pos.coords.longitude, 16);
        setLocating(false);
      },
      () => {
        setError(labels.denied);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="sm:col-span-2" data-testid="map-picker">
      <div ref={host} className="h-64 w-full overflow-hidden rounded-md border border-border" dir="ltr" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass("secondary", "sm")} onClick={locate} disabled={locating}>
          {locating ? labels.locating : labels.locate}
        </button>
        <p className="text-sm text-text-muted">{error ?? labels.hint}</p>
      </div>
    </div>
  );
}
