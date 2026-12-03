import { formatDate, formatNumber, type Locale } from "@healuxa/i18n";
import Link from "next/link";
import type { ReactNode } from "react";

import { Badge, Card } from "@/components/ui/primitives";

/** One KPI tile: label, big number, optional sub-line and link. */
export function StatTile({ label, value, sub, href, tone }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; tone?: "warning" | "danger" }) {
  return (
    <Card as="li" className="flex flex-col gap-1 py-4 md:py-5">
      <p className="text-sm text-text-muted">{label}</p>
      <p className={`text-3xl font-semibold hx-ltr-nums ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : ""}`}>{value}</p>
      {sub ? <p className="text-sm text-text-muted">{sub}</p> : null}
      {href ? (
        <Link href={href} className="mt-1 text-sm">
          →
        </Link>
      ) : null}
    </Card>
  );
}

/** Daily bars (no chart library): accessible as a table for screen readers. */
export function DailyBars({ title, days, locale, valueLabel }: { title: string; days: { date: string; value: number }[]; locale: Locale; valueLabel: (v: number) => string }) {
  const max = Math.max(1, ...days.map((d) => d.value));
  const total = days.reduce((sum, d) => sum + d.value, 0);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg">{title}</h3>
        <p className="text-sm text-text-muted hx-ltr-nums">{valueLabel(total)}</p>
      </div>
      <div className="flex h-36 items-end gap-[3px]" aria-hidden="true" dir="ltr">
        {days.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t bg-[var(--hx-button-primary-bg)] opacity-80 transition-opacity group-hover:opacity-100"
              style={{ height: `${Math.max(d.value ? 4 : 1, (d.value / max) * 100)}%` }}
              title={`${formatDate(d.date, locale)}: ${valueLabel(d.value)}`}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-text-muted" dir="ltr">
        <span>{days[0] ? formatDate(days[0].date, locale, { day: "numeric", month: "short" }) : ""}</span>
        <span>{days.at(-1) ? formatDate(days.at(-1)!.date, locale, { day: "numeric", month: "short" }) : ""}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{formatDate(d.date, locale)}</th>
              <td>{valueLabel(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** A labelled share list (account types, countries, payment statuses). */
export function ShareList({ title, items, locale }: { title: string; items: { label: string; value: number }[]; locale: Locale }) {
  const total = Math.max(1, items.reduce((s, i) => s + i.value, 0));
  return (
    <Card>
      <h3 className="mb-4 text-lg">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-text-muted">—</p>
      ) : (
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={i.label}>
              <div className="mb-1 flex justify-between gap-2 text-sm">
                <span>{i.label}</span>
                <span className="hx-ltr-nums text-text-muted">{formatNumber(i.value, locale)}</span>
              </div>
              <div className="h-2 rounded-full bg-surface-muted">
                <div className="h-2 rounded-full bg-[var(--hx-button-primary-bg)]" style={{ width: `${(i.value / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function UserStatusBadge({ status, label }: { status: string; label: string }) {
  return <Badge tone={status === "active" ? "success" : status === "suspended" ? "danger" : "neutral"}>{label}</Badge>;
}

export function RoleBadges({ roles, labelFor }: { roles: string[]; labelFor: (r: string) => string }) {
  const shown = roles.filter((r) => r !== "user");
  if (!shown.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {shown.map((r) => (
        <Badge key={r} tone={r === "superadmin" ? "accent" : "info"}>
          {labelFor(r)}
        </Badge>
      ))}
    </span>
  );
}
