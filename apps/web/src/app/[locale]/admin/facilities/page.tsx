import { redirect } from "next/navigation";

import { resolveLocale } from "@/lib/i18n";

/** Business reviews now happen in the admin dashboard (businesses waiting for a decision). */
export default async function Moved({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  redirect(`/${locale}/admin?tab=businesses&group=attention#directory`);
}
