import type { CommissionAgreement } from "@healuxa/api-client";
import { formatDateTime, formatMoney, type Locale } from "@healuxa/i18n";

import { decideCommissionAction, proposeCommissionAction } from "@/actions/commissions";
import { SubmitButton, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Badge, Card, EmptyState } from "@/components/ui/primitives";
import { getT } from "@/lib/i18n";

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/**
 * Doctor–business commission agreements for one business or one doctor: the agreed split, a worked
 * example, the pending proposal with the actions this person may take, a form to propose a new share,
 * and the full shared history. ``readOnly`` is for Healuxa staff.
 */
export function CommissionPanel({
  agreements,
  locale,
  platformBps,
  readOnly = false,
}: {
  agreements: CommissionAgreement[];
  locale: Locale;
  platformBps: number;
  readOnly?: boolean;
}) {
  const t = getT(locale);
  if (!agreements.length) return <EmptyState title={t("commission.none")} body={t("commission.noneBody")} />;
  const sample = 100_000; // 1,000.00 AED
  return (
    <ul className="space-y-6" data-testid="commission-agreements">
      {agreements.map((a) => {
        const businessBps = a.business_share_bps;
        // The business's own rate when the super admin set one, otherwise the platform default.
        const rateBps = a.platform_fee_bps ?? platformBps;
        const healuxa = Math.round((sample * rateBps) / 10_000);
        const remainder = sample - healuxa;
        const business = businessBps == null ? null : Math.round((remainder * businessBps) / 10_000);
        const p = a.pending;
        const iProposed = p ? a.my_sides.includes(p.proposed_by_side) : false;
        const iCanDecide = p ? a.my_sides.some((s) => s !== p.proposed_by_side) : false;
        return (
          <Card as="li" key={`${a.facility_id}|${a.provider_id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg">
                  {a.facility_name} · {a.provider_name}
                </h3>
                {businessBps == null ? (
                  <p className="text-sm text-text-muted">{t("commission.noAgreement")}</p>
                ) : (
                  <p className="text-sm text-text-muted">
                    {t("commission.agreedSince", { date: a.agreed_at ? formatDateTime(a.agreed_at, locale) : "—" })}
                  </p>
                )}
              </div>
              {businessBps != null ? (
                <div className="flex flex-wrap gap-2">
                  <Badge tone="primary">{t("commission.businessShare", { pct: pct(businessBps) })}</Badge>
                  <Badge tone="info">{t("commission.doctorShare", { pct: pct(10_000 - businessBps) })}</Badge>
                </div>
              ) : null}
            </div>

            <p className="mt-3 text-sm text-text-muted">
              {t("commission.example", {
                price: formatMoney(sample, "AED", locale, { trimWholeUnits: true }),
                healuxa: `${formatMoney(healuxa, "AED", locale, { trimWholeUnits: true })} (${pct(rateBps)})`,
                business: business == null ? "—" : formatMoney(business, "AED", locale, { trimWholeUnits: true }),
                doctor: business == null ? "—" : formatMoney(remainder - business, "AED", locale, { trimWholeUnits: true }),
              })}
            </p>

            {p ? (
              <div className="mt-4 rounded-md border border-[var(--hx-button-primary-bg)] p-4" data-testid="commission-pending">
                <p className="font-medium">
                  {t("commission.pendingTitle", { side: t(`commission.side_${p.proposed_by_side}`), pct: pct(p.business_share_bps) })}
                </p>
                {p.note ? <p className="mt-1 text-sm" dir="auto">“{p.note}”</p> : null}
                {!readOnly && (iCanDecide || iProposed) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {iCanDecide
                      ? (["accept", "decline"] as const).map((action) => (
                          <Form key={action} action={decideCommissionAction} locale={locale} hidden={{ proposal_id: p.id, action }} label={t(`commission.${action}`)}>
                            <SubmitButton variant={action === "accept" ? "primary" : "secondary"} pendingLabel={t("common.saving")}>
                              {t(`commission.${action}`)}
                            </SubmitButton>
                          </Form>
                        ))
                      : null}
                    {iProposed ? (
                      <Form action={decideCommissionAction} locale={locale} hidden={{ proposal_id: p.id, action: "withdraw" }} label={t("commission.withdraw")}>
                        <SubmitButton variant="ghost" pendingLabel={t("common.saving")}>
                          {t("commission.withdraw")}
                        </SubmitButton>
                      </Form>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-text-muted">{t("commission.waitingOther")}</p>
                )}
              </div>
            ) : null}

            {!readOnly && a.my_sides.length === 1 ? (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium">{t("commission.proposeTitle")}</summary>
                <Form action={proposeCommissionAction} locale={locale} hidden={{ facility_id: a.facility_id, provider_id: a.provider_id, as_side: a.my_sides[0]! }} label={t("commission.proposeTitle")}>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <TextField
                      name="business_share_pct"
                      label={t("commission.businessPct")}
                      hint={t("commission.businessPctHint", { pct: pct(rateBps) })}
                      inputMode="decimal"
                      required
                      dir="ltr"
                      defaultValue={businessBps != null ? String(businessBps / 100) : ""}
                    />
                    <TextField name="note" label={t("commission.note")} maxLength={1000} dir="auto" />
                  </div>
                  <p className="mt-2 text-sm text-text-muted">{t("commission.proposeHint")}</p>
                  <div className="mt-3">
                    <SubmitButton pendingLabel={t("common.saving")}>{t("commission.send")}</SubmitButton>
                  </div>
                </Form>
              </details>
            ) : null}

            {a.history.length ? (
              <details className="mt-4" open={readOnly}>
                <summary className="cursor-pointer text-sm font-medium">{t("commission.history", { count: String(a.history.length) })}</summary>
                <ol className="mt-3 space-y-2 text-sm" data-testid="commission-history">
                  {a.history.map((h) => (
                    <li key={h.id} className="rounded-md bg-surface-muted px-3 py-2">
                      <span className="font-medium">{t(`commission.status_${h.status}`)}</span> · {t("commission.historyLine", { side: t(`commission.side_${h.proposed_by_side}`), pct: pct(h.business_share_bps) })}
                      <span className="text-text-muted"> · {formatDateTime(h.created_at, locale)}</span>
                      {h.decided_at && h.status !== "pending" ? <span className="text-text-muted"> → {formatDateTime(h.decided_at, locale)}</span> : null}
                      {h.note ? <span className="block text-text-muted" dir="auto">“{h.note}”</span> : null}
                      {h.decision_note ? <span className="block text-text-muted" dir="auto">↳ “{h.decision_note}”</span> : null}
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
          </Card>
        );
      })}
    </ul>
  );
}
