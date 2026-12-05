import { unwrap } from "@healuxa/api-client";
import { redirect } from "next/navigation";

import { updateProviderAction } from "@/actions/provider";
import { AccessHistory } from "@/components/access/AccessHistory";
import { HandoverPanel } from "@/components/access/HandoverPanel";
import { SubmitButton } from "@/components/forms/fields";
import { Form } from "@/components/forms/Form";
import { ProviderProfileFields } from "@/components/portal/ProviderProfileFields";
import { Alert, Card, PageHeader, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getT, resolveLocale } from "@/lib/i18n";
import { getMyProvider } from "@/lib/portal";

export default async function ProviderProfileEdit({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const mine = await getMyProvider();
  if (!mine) redirect(`/${locale}/provider`);
  const { provider, etag } = mine;
  const api = await userApi();
  const path = { params: { path: { id: provider.id } } };
  const [handover, history] = await Promise.all([
    unwrap(api.provider.GET("/providers/{id}/ownership-invitation", path)).then((r) => r.invitation ?? null).catch(() => null),
    unwrap(api.provider.GET("/providers/{id}/access-log", path)).then((r) => r.data).catch(() => []),
  ]);
  return (
    <>
      <PageHeader title={t("pp.profile")} lead={t("pp.profileLead")} />
      {provider.verification_status === "verified" ? <Alert tone="warning" role="note" className="mb-6 max-w-3xl" title={t("pp.reverifyWarning")} /> : null}
      <Card className="max-w-3xl">
        {/* key forces fresh defaults after each save (new ETag). */}
        <Form key={etag} action={updateProviderAction} locale={locale} label={t("pp.profile")} hidden={{ provider_id: provider.id, etag }} testId="profile-form">
          <ProviderProfileFields locale={locale} provider={provider} />
          <div className="mt-6">
            <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
          </div>
        </Form>
      </Card>
      <Section title={t("access.handoverTitle")} description={t("access.handoverLead")} id="handover">
        <Card className="max-w-3xl">
          <HandoverPanel providerId={provider.id} pending={handover} locale={locale} />
        </Card>
      </Section>
      <Section title={t("access.historyTitle")} description={t("access.historyLead")} id="access-history">
        <Card className="max-w-3xl">
          <AccessHistory entries={history} locale={locale} />
        </Card>
      </Section>
    </>
  );
}
