import { redirect } from "next/navigation";

import { resolveLocale } from "@/lib/i18n";

/** The doctors list now lives in the admin dashboard. */
export default async function Moved({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  redirect(`/${locale}/admin?tab=doctors#directory`);
}
