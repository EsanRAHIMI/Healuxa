import { unwrap } from "@healuxa/api-client";
import { formatDate } from "@healuxa/i18n";

import { requestFacilityChangesAction, reviewFacilityAction } from "@/actions/admin";
import { CheckboxField, SubmitButton, TextArea } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { DecisionForm } from "@/components/portal/DecisionForm";
import { CursorPager } from "@/components/ui/filters";
import { Badge, Card, DefinitionList, EmptyState, PageHeader } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getT, resolveLocale } from "@/lib/i18n";
import { qp } from "@/lib/query";

/** Facility licence verification queue; verifying also activates the facility (provider-service rule). */
export default async function FacilityQueue({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const cursor = qp(await searchParams, "cursor", 512);
  const api = await userApi();
  const res = await settle(() => unwrap(api.provider.GET("/admin/facilities", { params: { query: { verification_status: "under_review", limit: 20, cursor } } })));
  return (
    <>
      <PageHeader title={t("admin.facilities")} lead={t("admin.facilitiesLead")} />
      {!res.ok ? (
        <ServiceError error={res.error} locale={locale} />
      ) : res.value.data.length === 0 ? (
        <EmptyState title={t("admin.queueEmpty")} />
      ) : (
        <ul className="space-y-4" data-testid="facility-queue">
          {res.value.data.map((f) => (
            <Card as="li" key={f.id} className="grid gap-6 lg:grid-cols-[3fr_2fr]" data-testid="queue-facility">
              <div>
                <p className="flex flex-wrap items-center gap-2 text-lg font-medium">
                  {f.name}
                  {f.is_test ? <Badge tone="warning">{t("biz.testBadge")}</Badge> : null}
                </p>
                <DefinitionList
                  className="mt-3"
                  items={[
                    { term: t("fp.type"), value: t(`enums.facilityType.${f.type}`) },
                    { term: t("fp.licenceAuthority"), value: f.license_authority ?? "—" },
                    { term: t("fp.licenceNumber"), value: <span className="hx-ltr-nums">{f.license_number ?? "—"}</span> },
                    ...(f.website ? [{ term: t("fp.website"), value: <span dir="ltr">{f.website}</span> }] : []),
                    ...(f.created_at ? [{ term: t("admin.submittedAt"), value: formatDate(f.created_at, locale) }] : []),
                    { term: t("common.id"), value: <span className="hx-ltr-nums text-sm">{f.id}</span> },
                  ]}
                />
              </div>
              <div className="space-y-6">
                <DecisionForm action={reviewFacilityAction} locale={locale} hidden={{ facility_id: f.id }} testId="facility-decision" />
                <details className="rounded-md border border-border p-4">
                  <summary className="cursor-pointer font-medium">{t("biz.requestChanges")}</summary>
                  <Form action={requestFacilityChangesAction} locale={locale} hidden={{ facility_id: f.id }} label={t("biz.requestChanges")} testId="facility-request-changes">
                    <fieldset className="mt-3 grid grid-cols-2 gap-2">
                      <legend className="mb-2 text-sm text-text-muted">{t("biz.fieldsToFix")}</legend>
                      {(["license_number", "license_authority", "name", "description", "contact_email", "branches", "website", "phone"] as const).map((k) => (
                        <CheckboxField key={k} name="fields" value={k} label={t(`biz.field_${k}`)} />
                      ))}
                    </fieldset>
                    <TextArea name="note" label={t("admin.note")} required rows={2} maxLength={1000} className="mt-3" />
                    <div className="mt-3">
                      <SubmitButton variant="secondary" pendingLabel={t("common.saving")}>
                        {t("biz.requestChanges")}
                      </SubmitButton>
                    </div>
                  </Form>
                </details>
              </div>
            </Card>
          ))}
        </ul>
      )}
      {res.ok ? (
        <CursorPager basePath={`/${locale}/admin/facilities`} params={{}} nextCursor={res.value.page.next_cursor} isFirst={!cursor} nextLabel={t("common.next")} firstLabel={t("common.firstPage")} navLabel={t("a11y.pagination")} />
      ) : null}
    </>
  );
}
