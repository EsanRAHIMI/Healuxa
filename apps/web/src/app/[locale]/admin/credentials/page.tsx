import { redirect } from "next/navigation";

import { resolveLocale } from "@/lib/i18n";

/** Licence reviews now happen in the admin dashboard (doctors waiting for a decision). */
export default async function Moved({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  redirect(`/${locale}/admin?tab=doctors&group=attention#directory`);
}
