import { unwrap } from "@healuxa/api-client";
import { formatDateTime, formatMoney } from "@healuxa/i18n";

import { ServiceError, settle } from "@/components/domain/ServiceError";
import { Alert, Card, DefinitionList, Section } from "@/components/ui/primitives";
import { userApi } from "@/lib/api";
import { getT, resolveLocale } from "@/lib/i18n";
import { getFacilityAs } from "@/lib/portal";

const KINDS = new Set(["capture", "refund"]);
const LINES = new Set(["facility_fee", "professional_fee"]);

/** The facility's transactions: for facility admins, billing staff and members granted finance access.
 * payment-service checks that access live with provider-service; customer details are never returned. */
export default async function FacilityTransactions({ params }: { params: Promise<{ locale: string; facilityId: string }> }) {
  const locale = await resolveLocale(params);
  const { facilityId } = await params;
  const t = getT(locale);
  const facility = await getFacilityAs(facilityId);
  if (!facility?.my_finance_access) {
    return (
      <Section title={t("access.financeTitle")} id="transactions">
        <Alert tone="info" title={t("access.financeNoAccess")} />
      </Section>
    );
  }
  const api = await userApi();
  const report = await settle(() =>
    unwrap(api.payment.GET("/payments/settlements/report", { params: { query: { payee_type: "facility", payee_id: facilityId } } })),
  );
  if (!report.ok) return <ServiceError error={report.error} locale={locale} />;
  const r = report.value;
  const money = (minor: number) => formatMoney(minor, r.currency, locale);
  const lines = [...r.lines].reverse();
  return (
    <Section title={t("access.financeTitle")} description={t("access.financeLead")} id="transactions">
      <Card className="max-w-3xl">
        <DefinitionList
          items={[
            { term: t("access.financeGross"), value: <span dir="ltr">{money(r.gross_minor)}</span> },
            { term: t("access.financeReturned"), value: <span dir="ltr">{money(r.refunded_minor)}</span> },
            { term: t("access.financeNet"), value: <span dir="ltr" className="font-semibold">{money(r.net_minor)}</span> },
          ]}
        />
      </Card>
      {lines.length ? (
        <div className="mt-6 max-w-3xl overflow-x-auto">
          <table className="w-full text-sm" data-testid="facility-transactions">
            <thead>
              <tr className="text-start text-text-muted">
                <th className="py-2 text-start font-medium">{t("access.colDate")}</th>
                <th className="py-2 text-start font-medium">{t("access.colType")}</th>
                <th className="py-2 text-start font-medium">{t("access.colItem")}</th>
                <th className="py-2 text-end font-medium">{t("access.colAmount")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={`${l.payment_id}-${l.kind}-${l.line_code}-${i}`} className="border-t border-border">
                  <td className="py-2">{l.occurred_at ? formatDateTime(l.occurred_at, locale) : ""}</td>
                  <td className="py-2">{l.kind && KINDS.has(l.kind) ? t(`access.lineKind_${l.kind}`) : l.kind}</td>
                  <td className="py-2">{l.line_code && LINES.has(l.line_code) ? t(`access.line_${l.line_code}`) : l.line_code}</td>
                  <td className="py-2 text-end" dir="ltr">
                    {money(l.amount_minor ?? 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-6 text-sm text-text-muted">{t("access.financeEmpty")}</p>
      )}
    </Section>
  );
}
