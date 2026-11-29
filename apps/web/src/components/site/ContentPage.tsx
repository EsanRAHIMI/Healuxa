import type { Locale } from "@healuxa/i18n";
import type { ReactNode } from "react";

import { getT } from "@/lib/i18n";

/** Removes a leading "1. " / "۱. " / "١. " ordinal from a catalog title (the layout numbers sequences itself). */
export function stripOrdinal(title: string): string {
  return title.replace(/^[\d٠-٩۰-۹]+[.)]\s*/u, "");
}

/**
 * Editorial page rendered from catalog keys `<ns>.title`, `<ns>.lead` and `<ns>.sections.<id>.{title,body}`.
 * Bodies may contain several paragraphs separated by blank lines. `numbered` marks the sections as a
 * sequence (steps); otherwise they read as a ruled list.
 */
export function ContentPage({
  locale,
  ns,
  sections,
  reviewNotice = false,
  numbered = false,
  children,
}: {
  locale: Locale;
  ns: string;
  sections: string[];
  reviewNotice?: boolean;
  numbered?: boolean;
  children?: ReactNode;
}) {
  const t = getT(locale);
  const Wrapper = numbered ? "ol" : "div";
  return (
    <>
      <header className="hx-glow">
        <div className="hx-container pt-12 pb-10 md:pt-20 md:pb-14">
          <h1 className="hx-display max-w-4xl text-5xl md:text-6xl">{t(`${ns}.title`)}</h1>
          <p className="mt-6 max-w-2xl text-xl text-text-muted">{t(`${ns}.lead`)}</p>
          {reviewNotice ? <p className="mt-6 max-w-3xl text-sm text-text-muted">{t("legal.reviewNotice")}</p> : null}
        </div>
      </header>
      <div className="hx-container pb-6">
        <Wrapper className="max-w-5xl">
          {sections.map((id, i) => {
            const Item = numbered ? "li" : "section";
            return (
              <Item key={id} aria-labelledby={`s-${id}`} className="grid gap-x-12 gap-y-3 border-t border-border py-9 md:grid-cols-[minmax(12rem,1fr)_2fr]">
                <div className="flex items-baseline gap-4">
                  {numbered ? (
                    <span aria-hidden="true" className="hx-ltr-nums font-serif text-3xl text-text-muted">
                      {(i + 1).toLocaleString(locale)}
                    </span>
                  ) : null}
                  <h2 id={`s-${id}`} className="text-2xl">
                    {numbered ? stripOrdinal(t(`${ns}.sections.${id}.title`)) : t(`${ns}.sections.${id}.title`)}
                  </h2>
                </div>
                <div className="hx-prose max-w-prose text-[1.0625rem]">
                  {t(`${ns}.sections.${id}.body`)
                    .split(/\n\n+/)
                    .map((para, j) => (
                      <p key={j}>{para}</p>
                    ))}
                </div>
              </Item>
            );
          })}
        </Wrapper>
        {children ? <div className="hx-prose max-w-3xl">{children}</div> : null}
      </div>
    </>
  );
}
