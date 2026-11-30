import type { Metadata } from "next";

import { CookieChoiceForm } from "@/components/analytics/ConsentBanner";
import { ContentPage } from "@/components/site/ContentPage";
import { getCookieChoice } from "@/lib/analytics/server";
import { getT, resolveLocale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  return pageMetadata(locale, "/legal/cookies", { title: t("legal.cookies.title"), description: t("legal.cookies.lead") });
}

export default async function Page({ params }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const choice = await getCookieChoice();
  return (
    <ContentPage locale={locale} ns="legal.cookies" sections={["what", "essential", "preferences", "analytics", "campaigns", "manage"]} reviewNotice>
      <section id="cookie-choice" aria-labelledby="s-cookie-choice" className="scroll-mt-24 space-y-4 border-t border-border py-9">
        <h2 id="s-cookie-choice" className="text-2xl">
          {t("consent.cookies.choiceTitle")}
        </h2>
        <CookieChoiceForm locale={locale} current={choice} />
      </section>
    </ContentPage>
  );
}
