import type { AccessAuditEntry } from "@healuxa/api-client";
import { formatDateTime, type Locale } from "@healuxa/i18n";

import { Badge } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";

const ROLES = new Set(["facility_admin", "scheduler", "billing"]);

/** Who invited, accepted, changed or removed access, and when (ids and enums only on the server). */
export function AccessHistory({ entries, locale }: { entries: AccessAuditEntry[]; locale: Locale }) {
  const t = getT(locale);
  if (!entries.length) return <p className="text-sm text-text-muted">{t("access.historyEmpty")}</p>;
  const roleOf = (value: unknown) => (typeof value === "string" && ROLES.has(value) ? t(`enums.staffRole.${value}`) : null);
  return (
    <ol className="space-y-2" data-testid="access-history">
      {entries.map((e) => {
        const detail = (e.detail ?? {}) as Record<string, unknown>;
        const to = (detail.to ?? detail) as Record<string, unknown>;
        const role = roleOf(to.role);
        const subject = e.subject_user_id && e.subject_user_id !== e.actor_id ? e.subject_name || t("access.someone") : null;
        return (
          <li key={e.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-text-muted">{formatDateTime(e.created_at, locale, { dateStyle: "medium", timeStyle: "short" })}</span>
            <span className="font-medium">{t(`access.action_${e.action}`)}</span>
            {role ? <Badge>{role}</Badge> : null}
            {to.finance_access === true ? <Badge tone="info">{t("access.financeBadge")}</Badge> : null}
            {subject ? <span dir="auto">{t("access.historyFor", { name: subject })}</span> : null}
            <span className="text-text-muted" dir="auto">
              {t("access.historyBy", { name: e.actor_name || t("access.someone") })}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
