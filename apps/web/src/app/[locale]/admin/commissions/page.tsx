import { redirect } from "next/navigation";

import { resolveLocale } from "@/lib/i18n";

/** Healuxa's rate per business is set on each business page, reached from the admin dashboard. */
export default async function Moved({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  redirect(`/${locale}/admin?tab=businesses#directory`);
}
