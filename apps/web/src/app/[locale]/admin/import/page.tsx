import type { CatalogImportJob, CatalogImportJobDetail } from "@healuxa/api-client";
import { formatDateTime, formatNumber } from "@healuxa/i18n";
import Link from "next/link";
import { notFound } from "next/navigation";

import { commitCatalogImportAction } from "@/actions/admin";
import { CatalogImportUpload } from "@/components/admin/CatalogImportUpload";
import { ServiceError, settle } from "@/components/domain/ServiceError";
import { ConfirmButton } from "@/components/forms/ConfirmButton";
import { Form } from "@/components/forms/Form";
import { cn } from "@/components/ui/cn";
import { CursorPager } from "@/components/ui/filters";
import { Alert, Badge, buttonClass, Card, EmptyState, PageHeader, Section } from "@/components/ui/primitives";
import { hasPermission, requireSession } from "@/lib/auth/session";
import { IMPORT_PERMISSION, MAX_IMPORT_BYTES, importHistory, importJob } from "@/lib/catalog-import";
import { getCsrfToken } from "@/lib/csrf";
import { getT, resolveLocale } from "@/lib/i18n";
import { qp } from "@/lib/query";

type T = ReturnType<typeof getT>;
const STATUS_TONE = { validated: "info", invalid: "danger", committed: "success", failed: "danger" } as const;
const SHOWN_ISSUES = 500;

/** Bulk catalogue import: template → upload (dry run) → report → confirm → history. */
export default async function CatalogImportPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const locale = await resolveLocale(params);
  const session = await requireSession(locale);
  if (!hasPermission(session, IMPORT_PERMISSION)) notFound();
  const t = getT(locale);
  const query = await searchParams;
  const jobId = qp(query, "job", 26);
  const cursor = qp(query, "cursor", 512);
  const basePath = `/${locale}/admin/import`;
  const mb = Math.round(MAX_IMPORT_BYTES / (1024 * 1024));
  const [history, job, csrf] = await Promise.all([
    settle(() => importHistory(cursor)),
    jobId && /^[0-9A-Z]{26}$/.test(jobId) ? settle(() => importJob(jobId)) : Promise.resolve(null),
    getCsrfToken(),
  ]);

  return (
    <>
      <PageHeader title={t("catalogImport.title")} lead={t("catalogImport.lead")} />

      <div className="mb-10 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 text-xl">{t("catalogImport.templateTitle")}</h2>
          <p className="mb-4 text-sm text-text-muted">{t("catalogImport.templateBody")}</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/catalog-imports/template?format=xlsx" download className={buttonClass("secondary")} data-testid="template-xlsx">
              {t("catalogImport.templateXlsx")}
            </a>
            <a href="/api/admin/catalog-imports/template?format=csv" download className={buttonClass("tertiary")} data-testid="template-csv">
              {t("catalogImport.templateCsv")}
            </a>
          </div>
        </Card>
        <Card>
          <h2 className="mb-2 text-xl">{t("catalogImport.uploadTitle")}</h2>
          <p className="mb-4 text-sm text-text-muted">{t("catalogImport.uploadBody")}</p>
          <CatalogImportUpload
            csrf={csrf}
            maxBytes={MAX_IMPORT_BYTES}
            basePath={basePath}
            labels={{
              file: t("catalogImport.file"),
              fileHint: t("catalogImport.fileHint", { mb }),
              submit: t("catalogImport.submit"),
              uploading: t("catalogImport.uploading"),
              chooseFile: t("catalogImport.chooseFile"),
              tooLarge: t("catalogImport.tooLarge", { mb }),
              wrongType: t("catalogImport.wrongType"),
              failed: t("catalogImport.failed"),
              forbidden: t("errors.forbidden"),
              signIn: t("errors.unauthorized"),
            }}
          />
        </Card>
      </div>

      {job ? (
        job.ok ? (
          <JobReport job={job.value} locale={locale} t={t} />
        ) : (
          <div className="mb-10">
            <ServiceError error={job.error} locale={locale} />
          </div>
        )
      ) : null}

      <Section title={t("catalogImport.historyTitle")}>
        {!history.ok ? (
          <ServiceError error={history.error} locale={locale} />
        ) : history.value.data.length === 0 ? (
          <EmptyState title={t("catalogImport.historyEmpty")} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="import-history">
                <thead>
                  <tr className="text-text-muted">
                    <th scope="col" className="px-2 py-2 text-start font-normal">{t("catalogImport.fileColumn")}</th>
                    <th scope="col" className="px-2 py-2 text-start font-normal">{t("catalogImport.statusColumn")}</th>
                    <th scope="col" className="px-2 py-2 text-end font-normal">{t("catalogImport.rows")}</th>
                    <th scope="col" className="px-2 py-2 text-end font-normal">{t("catalogImport.created")}</th>
                    <th scope="col" className="px-2 py-2 text-end font-normal">{t("catalogImport.updated")}</th>
                    <th scope="col" className="px-2 py-2 text-end font-normal">{t("catalogImport.errors")}</th>
                    <th scope="col" className="px-2 py-2 text-start font-normal">{t("catalogImport.uploadedAt")}</th>
                    <th scope="col" className="px-2 py-2 text-start font-normal">{t("catalogImport.committedAt")}</th>
                    <th scope="col" className="px-2 py-2"><span className="sr-only">{t("catalogImport.open")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {history.value.data.map((j) => {
                    const totals = sum(j);
                    return (
                      <tr key={j.id} className={cn("border-t border-border", j.id === jobId && "bg-surface-muted")}>
                        <td className="max-w-56 truncate py-2" dir="ltr">{j.filename}</td>
                        <td className="whitespace-nowrap px-2 py-2"><Badge tone={STATUS_TONE[j.status]}>{t(`catalogImport.status_${j.status}`)}</Badge></td>
                        <td className="px-2 py-2 text-end hx-ltr-nums">{formatNumber(j.row_count, locale)}</td>
                        <td className="px-2 py-2 text-end hx-ltr-nums">{formatNumber(totals.created, locale)}</td>
                        <td className="px-2 py-2 text-end hx-ltr-nums">{formatNumber(totals.updated, locale)}</td>
                        <td className="px-2 py-2 text-end hx-ltr-nums">{formatNumber(j.error_count, locale)}</td>
                        <td className="whitespace-nowrap px-2 py-2">{formatDateTime(j.created_at, locale)}</td>
                        <td className="whitespace-nowrap px-2 py-2">{j.committed_at ? formatDateTime(j.committed_at, locale) : "—"}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-end">
                          <Link href={`${basePath}?job=${j.id}`}>{t("catalogImport.open")}</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <CursorPager basePath={basePath} params={{}} nextCursor={history.value.page.next_cursor} isFirst={!cursor} nextLabel={t("common.next")} firstLabel={t("common.firstPage")} navLabel={t("a11y.pagination")} />
          </>
        )}
      </Section>
    </>
  );
}

function sum(job: CatalogImportJob): { created: number; updated: number; unchanged: number } {
  const out = { created: 0, updated: 0, unchanged: 0 };
  for (const s of Object.values(job.sheets ?? {})) {
    out.created += s.created;
    out.updated += s.updated;
    out.unchanged += s.unchanged;
  }
  return out;
}

function sheetLabel(t: T, sheet: string | null | undefined): string {
  return sheet ? t(`catalogImport.sheet_${sheet}`) : t("catalogImport.wholeFile");
}

function JobReport({ job, locale, t }: { job: CatalogImportJobDetail; locale: Parameters<typeof getT>[0]; t: T }) {
  const issues = job.issues.slice(0, SHOWN_ISSUES);
  const errorRows = new Set(job.issues.filter((i) => i.severity === "error" && i.row != null).map((i) => `${i.sheet}:${i.row}`));
  return (
    <Section title={t("catalogImport.reportTitle")} id="report">
      <Card className="mb-6" data-testid="import-report">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-lg font-medium" dir="ltr">{job.filename}</p>
          <Badge tone={STATUS_TONE[job.status]} data-testid="import-status">{t(`catalogImport.status_${job.status}`)}</Badge>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {t("catalogImport.reportMeta", { rows: job.row_count, errors: job.error_count, warnings: job.warning_count, when: formatDateTime(job.created_at, locale) })}
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm" data-testid="import-summary">
            <thead>
              <tr className="text-text-muted">
                <th scope="col" className="px-2 py-1.5 text-start font-normal">{t("catalogImport.sheet")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.rows")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.created")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.updated")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.unchanged")}</th>
                <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.errors")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(job.sheets ?? {}).map(([sheet, s]) => (
                <tr key={sheet} className="border-t border-border">
                  <td className="px-2 py-1.5">{sheetLabel(t, sheet)}</td>
                  <td className="px-2 py-1.5 text-end hx-ltr-nums">{formatNumber(s.rows, locale)}</td>
                  <td className="px-2 py-1.5 text-end hx-ltr-nums">{formatNumber(s.created, locale)}</td>
                  <td className="px-2 py-1.5 text-end hx-ltr-nums">{formatNumber(s.updated, locale)}</td>
                  <td className="px-2 py-1.5 text-end hx-ltr-nums">{formatNumber(s.unchanged, locale)}</td>
                  <td className={cn("px-2 py-1.5 text-end hx-ltr-nums", s.errors > 0 && "font-semibold text-danger")}>{formatNumber(s.errors, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {Object.keys(job.sheets ?? {}).includes("services") ? <p className="mt-2 text-sm text-text-muted">{t("catalogImport.servicesNote")}</p> : null}

        <div className="mt-6">
          {job.status === "validated" ? (
            <>
              <h3 className="mb-1 text-lg">{t("catalogImport.commitTitle")}</h3>
              <p className="mb-3 text-sm text-text-muted">{t("catalogImport.commitBody")}</p>
              {job.commit_deadline ? <p className="mb-3 text-sm">{t("catalogImport.commitDeadline", { time: formatDateTime(job.commit_deadline, locale) })}</p> : null}
              <Form action={commitCatalogImportAction} locale={locale} hidden={{ job_id: job.id }} label={t("catalogImport.commitTitle")} testId="import-commit">
                <ConfirmButton
                  variant="primary"
                  trigger={t("catalogImport.commitButton")}
                  title={t("catalogImport.commitConfirmTitle")}
                  description={t("catalogImport.commitConfirmBody", { rows: job.row_count })}
                  confirmLabel={t("catalogImport.commitButton")}
                  cancelLabel={t("common.cancel")}
                  testId="import-commit-button"
                />
              </Form>
            </>
          ) : job.status === "committed" ? (
            <Alert tone="success" role="status">
              {t("catalogImport.committedAt")}: {job.committed_at ? formatDateTime(job.committed_at, locale) : "—"}
            </Alert>
          ) : (
            <Alert tone="danger" role="status">
              {t(job.status === "failed" ? "catalogImport.commitFailed" : "catalogImport.fixAndRetry")}
            </Alert>
          )}
        </div>
      </Card>

      {issues.length === 0 ? (
        <p className="mb-10 text-sm text-text-muted">{t("catalogImport.noIssues")}</p>
      ) : (
        <div className="mb-10">
          {job.issues.length > SHOWN_ISSUES || job.error_count > job.issues.length ? (
            <p className="mb-2 text-sm text-text-muted">{t("catalogImport.issuesTruncated", { shown: issues.length, total: job.error_count + job.warning_count })}</p>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="import-issues">
              <caption className="sr-only">{t("catalogImport.issuesCaption")}</caption>
              <thead>
                <tr className="text-text-muted">
                  <th scope="col" className="px-2 py-1.5 text-start font-normal">{t("catalogImport.severity")}</th>
                  <th scope="col" className="px-2 py-1.5 text-start font-normal">{t("catalogImport.sheet")}</th>
                  <th scope="col" className="px-2 py-1.5 text-end font-normal">{t("catalogImport.row")}</th>
                  <th scope="col" className="px-2 py-1.5 text-start font-normal">{t("catalogImport.column")}</th>
                  <th scope="col" className="px-2 py-1.5 text-start font-normal">{t("catalogImport.message")}</th>
                </tr>
              </thead>
              <tbody>
                {issues.map((issue, index) => {
                  const isError = issue.severity === "error";
                  return (
                    <tr
                      key={index}
                      className={cn("border-t border-border align-top", isError && errorRows.has(`${issue.sheet}:${issue.row}`) ? "bg-danger-soft" : !isError && "bg-warning-soft")}
                      data-severity={issue.severity}
                    >
                      <td className="px-2 py-1.5">
                        <Badge tone={isError ? "danger" : "warning"}>{t(`catalogImport.severity_${issue.severity}`)}</Badge>
                      </td>
                      <td className="px-2 py-1.5">{sheetLabel(t, issue.sheet)}</td>
                      <td className="px-2 py-1.5 text-end hx-ltr-nums">{issue.row ?? "—"}</td>
                      <td className="px-2 py-1.5" dir="ltr">{issue.column ?? "—"}</td>
                      {/* Messages come from the importer in English, like the column names in the template. */}
                      <td className="px-2 py-1.5" dir="ltr" lang="en">{issue.message}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
}
