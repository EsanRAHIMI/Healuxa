"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Saves the surrounding form a few seconds after the person stops typing (by submitting it, so the
 * same server action and validation run). Shows a quiet status line; never submits an untouched form.
 */
export function AutoSave({ delayMs = 3000, idleLabel, pendingLabel, savedLabel }: { delayMs?: number; idleLabel: string; pendingLabel: string; savedLabel: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"idle" | "pending" | "saved">("idle");

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onInput = () => {
      setState("pending");
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (form.getAttribute("aria-busy") === "true") return;
        form.requestSubmit();
        setState("saved");
      }, delayMs);
    };
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    const onSubmit = () => clearTimeout(timer);
    form.addEventListener("submit", onSubmit);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onInput);
      form.removeEventListener("submit", onSubmit);
    };
  }, [delayMs]);

  return (
    <p ref={ref} className="text-sm text-text-muted" aria-live="polite" data-testid="autosave-status">
      {state === "pending" ? pendingLabel : state === "saved" ? savedLabel : idleLabel}
    </p>
  );
}
