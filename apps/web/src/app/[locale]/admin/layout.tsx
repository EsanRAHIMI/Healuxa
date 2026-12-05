import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { PortalNav } from "@/components/site/PortalNav";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { privateMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = await resolveLocale(params);
  return privateMetadata(locale, getT(locale)("admin.title"));
}

/** Staff console. Sections appear per permission from the verified access token; services re-check. */
export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  const can = (p: string) => hasPermission(session, p);
  if (!["users:read", "providers:verify", "facilities:verify", "catalog:import", "concierge:coordinate", "payments:manage", "payments:refund", "finance:reconcile", "commission:manage", "email_settings:manage"].some(can)) notFound();
  const t = getT(locale);
  const base = `/${locale}/admin`;
  // Doctors, businesses, accounts, reviews and Healuxa's rates all live on the dashboard and on one
  // page per doctor or business; the menu keeps only the separate work areas.
  const items = [
    { href: base, label: can("users:read") ? t("adminDash.title") : t("admin.overview"), exact: true },
    ...(can("payments:manage") || can("finance:reconcile") ? [{ href: `${base}/transactions`, label: t("adminTx.title") }] : []),
    ...(can("payments:manage") || can("payments:refund") || can("finance:reconcile") ? [{ href: `${base}/payments`, label: t("admin.payments") }] : []),
    ...(can("concierge:coordinate") ? [{ href: `${base}/concierge`, label: t("admin.concierge") }] : []),
    ...(can("catalog:import") ? [{ href: `${base}/import`, label: t("catalogImport.nav") }] : []),
    ...(can("audit:read") ? [{ href: `${base}/audit`, label: t("adminAudit.title") }] : []),
    ...(can("email_settings:manage") ? [{ href: `${base}/email`, label: t("adminEmail.nav") }] : []),
  ];
  return (
    <div className="hx-container py-10">
      <p className="hx-kicker mb-2">{t("admin.title")}</p>
      <PortalNav label={t("admin.navLabel")} items={items} />
      {children}
    </div>
  );
}
