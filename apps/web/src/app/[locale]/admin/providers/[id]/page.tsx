import { NotFoundError, unwrap } from "@healuxa/api-client";
import { formatDate, formatList, languageName } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { changeProviderStatusAction, reviewCredentialAction } from "@/actions/admin";
import { ProviderQuickActions } from "@/components/admin/Hub";
import { StatusBadge, VerificationBadge } from "@/components/domain/badges";
import { SelectField, SubmitButton, TextArea } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { CommissionPanel } from "@/components/portal/CommissionPanel";
import { DecisionForm } from "@/components/portal/DecisionForm";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { Card, DefinitionList, PageHeader, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { platformCommissionBps } from "@/lib/commission";
import { getT, resolveLocale } from "@/lib/i18n";

/** Staff view of one provider: credentials (with review) and lifecycle status change with reason. */
export default async function AdminProvider({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const t = getT(locale);
  const api = await userApi();
  const [commissions, commissionBps] = await Promise.all([
    settle(() => unwrap(api.provider.GET("/commissions", { params: { query: { provider_id: id } } }))),
    platformCommissionBps(),
  ]);
  const provider = await unwrap(api.provider.GET("/providers/{id}", { params: { path: { id } } })).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const credentials = await unwrap(api.provider.GET("/providers/{id}/credentials", { params: { path: { id } } })).then((r) => r.data).catch(() => []);
  // The same one-step decision as on the dashboard: verify the licence and make the doctor live.
  const today = new Date().toISOString().slice(0, 10);
  const licences = credentials.filter((c) => c.kind === "professional_license");
  const submitted = licences.filter((c) => c.status === "submitted").length;
  const verified = licences.some((c) => c.status === "verified" && (!c.valid_until || c.valid_until >= today));
  const needs =
    provider.status === "offboarded" || provider.status === "suspended" || (provider.status === "active" && verified)
      ? null
      : submitted
        ? ("review_licence" as const)
        : verified
          ? ("activate" as const)
          : ("add_licence" as const);
  const quickRow = {
    id: provider.id,
    display_name: provider.display_name,
    title: provider.title ?? null,
    type: provider.type,
    specialties: provider.specialties,
    languages: provider.languages,
    status: provider.status,
    verification_status: provider.verification_status,
    user_id: provider.user_id ?? null,
    licences_submitted: submitted,
    licence_verified: verified,
    businesses: [],
    created_at: "",
    needs,
  };
  const next: Record<string, string[]> = { pending: ["active", "offboarded"], active: ["suspended", "offboarded"], suspended: ["active", "offboarded"], offboarded: [] };
  const options = next[provider.status] ?? [];
  return (
    <>
      <PageHeader
        title={provider.display_name}
        lead={provider.title ?? undefined}
        actions={
          <div className="flex gap-2">
            <VerificationBadge status={provider.verification_status} locale={locale} />
            <span data-testid="admin-provider-status">
              <StatusBadge status={provider.status} kind="providerStatus" locale={locale} />
            </span>
          </div>
        }
      />
      <p className="mb-4 text-sm">
        <Link href={`/${locale}/admin?tab=doctors#directory`}>← {t("hub.backToList")}</Link>
      </p>
      {needs ? (
        <Card className="mb-8 border-[var(--hx-button-primary-bg)]" data-testid="doctor-decision">
          <h2 className="text-lg">{t(`hub.need_${needs}`)}</h2>
          <p className="mt-1 text-sm text-text-muted">{t(`hub.needHelp_${needs}`)}</p>
          <div className="mt-3 max-w-md">
            <ProviderQuickActions row={quickRow} locale={locale} />
          </div>
        </Card>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-8">
          <Card>
            <DefinitionList
              items={[
                { term: t("pp.type"), value: t(`enums.providerType.${provider.type}`) },
                { term: t("providers.specialties"), value: provider.specialties.join(", ") },
                { term: t("providers.languages"), value: formatList(provider.languages.map((l) => languageName(l, locale)), locale) },
                { term: t("admin.ownerAccount"), value: <span className="hx-ltr-nums text-sm">{provider.user_id ?? "—"}</span> },
                { term: t("common.id"), value: <span className="hx-ltr-nums text-sm">{provider.id}</span> },
              ]}
            />
            {provider.status === "active" ? (
              <p className="mt-4">
                <Link href={`/${locale}/providers/${provider.id}`}>{t("pp.viewPublic")}</Link>
              </p>
            ) : null}
          </Card>
          <Section title={t("pp.credentials")} id="credentials">
            <ul className="space-y-3">
              {credentials.map((c) => (
                <Card as="li" key={c.id} className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{t(`enums.credentialKind.${c.kind}`)} · {c.issuing_authority}</p>
                      <p className="text-sm text-text-muted">
                        <span className="hx-ltr-nums">{c.number}</span>
                        {c.valid_until ? ` · ${t("profile.validUntil", { date: formatDate(c.valid_until, locale) })}` : ""}
                      </p>
                      {c.review_note ? <p className="text-sm">{t("pp.reviewNote")}: {c.review_note}</p> : null}
                    </div>
                    <StatusBadge status={c.status} kind="credentialStatus" locale={locale} />
                  </div>
                  {c.status === "submitted" ? <DecisionForm action={reviewCredentialAction} locale={locale} hidden={{ provider_id: provider.id, credential_id: c.id }} /> : null}
                </Card>
              ))}
            </ul>
          </Section>
        </div>
        <Card className="h-fit">
          <h2 className="text-lg">{t("admin.changeStatus")}</h2>
          {options.length === 0 ? (
            <p className="mt-2 text-text-muted">{t("admin.noTransitions")}</p>
          ) : (
            <Form action={changeProviderStatusAction} locale={locale} hidden={{ provider_id: provider.id }} label={t("admin.changeStatus")} testId="status-form">
              <div className="mt-3 space-y-4">
                <SelectField name="status" label={t("admin.newStatus")} required requiredLabel={t("common.required")} options={options.map((s) => ({ value: s, label: t(`enums.providerStatus.${s}`) }))} />
                <TextArea name="reason" label={t("admin.reason")} hint={t("admin.reasonHint")} required requiredLabel={t("common.required")} maxLength={1000} rows={3} />
                <SubmitButton pendingLabel={t("common.saving")} testId="status-submit">
                  {t("admin.applyStatus")}
                </SubmitButton>
              </div>
            </Form>
          )}
          {provider.verification_status !== "verified" && options.includes("active") ? <p className="mt-3 text-sm text-text-muted">{t("admin.activationRule")}</p> : null}
        </Card>
      </div>
      <Section title={t("commission.title")} description={t("commission.leadStaff")} id="commissions">
        {commissions.ok ? (
          <CommissionPanel agreements={commissions.value.data} locale={locale} platformBps={commissionBps} readOnly />
        ) : (
          <ServiceError error={commissions.error} locale={locale} />
        )}
      </Section>
    </>
  );
}
