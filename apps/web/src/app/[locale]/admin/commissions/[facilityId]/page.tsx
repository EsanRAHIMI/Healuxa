import { unwrap } from "@healuxa/api-client";
import { formatDateTime } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { setPlatformFeeAction } from "@/actions/commissions";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { CheckboxField, SubmitButton, TextArea, TextField } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { Card, PageHeader, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/** Super admin: set one business's Healuxa commission and see every change to it. */
export default async function AdminBusinessCommission({ params }: { params: Promise<{ locale: string; facilityId: string }> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const session = await requireSession(locale);
  if (!hasPermission(session, "commission:manage") || !/^[A-Za-z0-9-]{10,36}$/.test(facilityId)) notFound();
  const t = getT(locale);
  const api = await userApi();
  const [res, defaultBps] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/admin/facilities/{facility_id}/platform-fee", { params: { path: { facility_id: facilityId } } }))),
    platformCommissionBps(),
  ]);
  if (!res.ok) return <ServiceError error={res.error} locale={locale} />;
  const f = res.value;
  const label = (bps: number | null | undefined) => (bps == null ? t("adminFee.default", { pct: pct(defaultBps) }) : pct(bps));
  return (
    <>
      <p className="mb-4 text-sm">
        <Link href={`/${locale}/admin/commissions`}>← {t("adminFee.title")}</Link>
      </p>
      <PageHeader title={f.facility_name} lead={t("adminFee.current", { rate: label(f.platform_fee_bps) })} />
      <Section title={t("adminFee.setTitle")} description={t("adminFee.setLead")} id="set">
        <Card className="max-w-2xl">
          <Form key={String(f.platform_fee_bps)} action={setPlatformFeeAction} locale={locale} hidden={{ facility_id: f.facility_id }} label={t("adminFee.setTitle")} testId="fee-form">
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                name="fee_pct"
                label={t("adminFee.ratePct")}
                hint={t("adminFee.ratePctHint")}
                inputMode="decimal"
                dir="ltr"
                defaultValue={f.platform_fee_bps == null ? "" : String(f.platform_fee_bps / 100)}
              />
              <CheckboxField name="use_default" label={t("adminFee.useDefault", { pct: pct(defaultBps) })} defaultChecked={f.platform_fee_bps == null} />
              <TextArea className="sm:col-span-2" name="note" label={t("admin.note")} hint={t("adminFee.noteHint")} required rows={2} maxLength={1000} />
            </div>
            <div className="mt-5">
              <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
            </div>
          </Form>
        </Card>
      </Section>
      <Section title={t("adminFee.history", { count: String(f.history.length) })} id="history">
        {f.history.length ? (
          <ol className="max-w-2xl space-y-2 text-sm" data-testid="fee-history">
            {f.history.map((h) => (
              <li key={h.id} className="rounded-md bg-surface-muted px-3 py-2">
                <span className="font-medium">{label(h.old_bps)} → {label(h.new_bps)}</span>
                <span className="text-text-muted"> · {formatDateTime(h.created_at, locale)}</span>
                {h.note ? <span className="block text-text-muted" dir="auto">“{h.note}”</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-text-muted">{t("adminFee.noHistory")}</p>
        )}
      </Section>
    </>
  );
}
