"use client";

import { useState } from "react";

import { Alert, buttonClass } from "@/components/ui/primitives";

type Lang = "en" | "ar" | "fa";
const LANGS: Lang[] = ["en", "ar", "fa"];

export interface LocalizedLabels {
  tabs: Record<Lang, string>;
  label: string;
  hint?: string;
  suggest: string;
  suggesting: string;
  suggested: string;
  failed: string;
  empty: string;
}

/**
 * One text in three languages, as tabs. Every language posts as ``{name}_{lang}``. "Suggest translations"
 * fills the other languages from the active one (via /api/translate); suggestions are marked until edited.
 * Persian and Arabic are right-to-left. Names in ``keep`` (brand, address) are kept as written.
 */
export function LocalizedTextArea({
  name,
  values,
  initial,
  csrf,
  keep = [],
  maxLength = 4000,
  rows = 4,
  labels,
}: {
  name: string;
  values: Partial<Record<Lang, string>>;
  initial: Lang;
  csrf: string;
  keep?: string[];
  maxLength?: number;
  rows?: number;
  labels: LocalizedLabels;
}) {
  const [active, setActive] = useState<Lang>(initial);
  const [texts, setTexts] = useState<Record<Lang, string>>({ en: values.en ?? "", ar: values.ar ?? "", fa: values.fa ?? "" });
  const [suggested, setSuggested] = useState<Set<Lang>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);

  const suggest = async () => {
    const text = texts[active].trim();
    if (!text) return setMessage({ tone: "danger", text: labels.empty });
    const targets = LANGS.filter((l) => l !== active);
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": csrf },
        body: JSON.stringify({ text, source: active, targets, keep }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { translations } = (await res.json()) as { translations: Partial<Record<Lang, string>> };
      const filled = targets.filter((l) => translations[l]);
      setTexts((cur) => ({ ...cur, ...Object.fromEntries(filled.map((l) => [l, translations[l]!])) }));
      setSuggested((cur) => new Set([...cur, ...filled]));
      setMessage({ tone: "info", text: labels.suggested });
    } catch {
      setMessage({ tone: "danger", text: labels.failed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sm:col-span-2">
      <p className="mb-2 font-medium">{labels.label}</p>
      <div role="tablist" aria-label={labels.label} className="mb-2 flex flex-wrap gap-1">
        {LANGS.map((l) => (
          <button
            key={l}
            type="button"
            role="tab"
            id={`${name}-tab-${l}`}
            aria-selected={active === l}
            aria-controls={`${name}-panel-${l}`}
            onClick={() => setActive(l)}
            className={`rounded-md px-3 py-1.5 text-sm ${active === l ? "bg-[var(--hx-button-primary-bg)] text-[var(--hx-button-primary-fg)]" : "bg-surface-muted"}`}
          >
            {labels.tabs[l]}
            {texts[l].trim() ? " ✓" : ""}
            {suggested.has(l) ? " •" : ""}
          </button>
        ))}
      </div>
      {LANGS.map((l) => (
        <div key={l} role="tabpanel" id={`${name}-panel-${l}`} aria-labelledby={`${name}-tab-${l}`} hidden={active !== l}>
          <textarea
            name={`${name}_${l}`}
            lang={l}
            dir={l === "en" ? "ltr" : "rtl"}
            rows={rows}
            maxLength={maxLength}
            value={texts[l]}
            onChange={(e) => {
              const value = e.target.value;
              setTexts((cur) => ({ ...cur, [l]: value }));
              setSuggested((cur) => {
                const next = new Set(cur);
                next.delete(l);
                return next;
              });
            }}
            className="w-full rounded-md border border-border-strong bg-surface-raised px-4 py-3"
            aria-describedby={labels.hint ? `${name}-hint` : undefined}
          />
        </div>
      ))}
      {labels.hint ? (
        <p id={`${name}-hint`} className="mt-1 text-sm text-text-muted">
          {labels.hint}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass("secondary", "sm")} onClick={suggest} disabled={busy}>
          {busy ? labels.suggesting : labels.suggest}
        </button>
      </div>
      {message ? (
        <Alert tone={message.tone} className="mt-2" role="status">
          {message.text}
        </Alert>
      ) : null}
    </div>
  );
}
