import { redirect } from "next/navigation";

import { resolveLocale } from "@/lib/i18n";

/** Healuxa's rate is set on the business page. */
export default async function Moved({ params }: { params: Promise<{ locale: string; facilityId: string }> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  redirect(`/${locale}/admin/businesses/${encodeURIComponent(facilityId)}#rate`);
}
