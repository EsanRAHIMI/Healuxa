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
  if (!["users:read", "providers:verify", "facilities:verify", "catalog:import", "concierge:coordinate", "payments:manage", "payments:refund", "finance:reconcile", "commission:manage"].some(can)) notFound();
  const t = getT(locale);
  const base = `/${locale}/admin`;
  const items = [
    { href: base, label: can("users:read") ? t("adminDash.title") : t("admin.overview"), exact: true },
    ...(can("users:read") ? [{ href: `${base}/users`, label: t("adminUsers.title") }] : []),
    ...(can("payments:manage") || can("finance:reconcile") ? [{ href: `${base}/transactions`, label: t("adminTx.title") }] : []),
    ...(can("commission:manage") ? [{ href: `${base}/commissions`, label: t("adminFee.title") }] : []),
    ...(can("providers:verify") ? [{ href: `${base}/credentials`, label: t("admin.credentials") }, { href: `${base}/providers`, label: t("admin.providers") }] : []),
    ...(can("facilities:verify") ? [{ href: `${base}/facilities`, label: t("admin.facilities") }] : []),
    ...(can("catalog:import") ? [{ href: `${base}/import`, label: t("catalogImport.nav") }] : []),
    ...(can("concierge:coordinate") ? [{ href: `${base}/concierge`, label: t("admin.concierge") }] : []),
    ...(can("payments:manage") || can("payments:refund") || can("finance:reconcile") ? [{ href: `${base}/payments`, label: t("admin.payments") }] : []),
    ...(can("audit:read") ? [{ href: `${base}/audit`, label: t("adminAudit.title") }] : []),
  ];
  return (
    <div className="hx-container py-10">
      <p className="hx-kicker mb-2">{t("admin.title")}</p>
      <PortalNav label={t("admin.navLabel")} items={items} />
      {children}
    </div>
  );
}
