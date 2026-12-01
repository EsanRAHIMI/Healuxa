"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { cn } from "@/components/ui/cn";
import { Alert, buttonClass } from "@/components/ui/primitives";

export interface CatalogUploadLabels {
  file: string;
  fileHint: string;
  submit: string;
  uploading: string;
  chooseFile: string;
  tooLarge: string;
  wrongType: string;
  failed: string;
  forbidden: string;
  signIn: string;
}

const ACCEPT = ".xlsx,.csv,.zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/zip";
const NAME_RE = /\.(xlsx|csv|zip)$/i;

/**
 * Sends the file as the raw request body to the BFF (/api/admin/catalog-imports), which streams it to
 * provider-service for the dry run. On success the page opens the new job's report.
 */
export function CatalogImportUpload({ csrf, maxBytes, basePath, labels }: { csrf: string; maxBytes: number; basePath: string; labels: CatalogUploadLabels }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("file");
    if (!(file instanceof File) || file.size === 0) return setError(labels.chooseFile);
    if (!NAME_RE.test(file.name)) return setError(labels.wrongType);
    if (file.size > maxBytes) return setError(labels.tooLarge);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/catalog-imports", {
        method: "POST",
        body: file,
        headers: { "x-csrf-token": csrf, "x-filename": encodeURIComponent(file.name), "content-type": "application/octet-stream" },
        credentials: "same-origin",
      });
      if (res.status === 201) {
        const job = (await res.json()) as { id: string };
        startTransition(() => router.push(`${basePath}?job=${encodeURIComponent(job.id)}`));
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { detail?: string; errors?: { code?: string }[] };
      if (res.status === 401) setError(labels.signIn);
      else if (res.status === 403) setError(labels.forbidden);
      else if (res.status === 413) setError(labels.tooLarge);
      else if (body.errors?.[0]?.code === "unsupported_format") setError(labels.wrongType);
      else setError(body.detail ? `${labels.failed} ${body.detail}` : labels.failed);
    } catch {
      setError(labels.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate aria-busy={busy} data-testid="catalog-import-upload" className="grid gap-4">
      <div>
        <label htmlFor="catalog-file" className="mb-1.5 block text-sm font-medium">
          {labels.file}
        </label>
        <input
          id="catalog-file"
          name="file"
          type="file"
          accept={ACCEPT}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby="catalog-file-hint"
          onChange={() => setError(null)}
          className={cn("hx-control py-1.5 file:me-3 file:rounded file:border-0 file:bg-surface-muted file:px-3 file:py-1.5")}
        />
        <p id="catalog-file-hint" className="mt-1.5 text-sm text-text-muted">
          {labels.fileHint}
        </p>
      </div>
      {error ? (
        <Alert tone="danger" role="alert">
          {error}
        </Alert>
      ) : null}
      <div>
        <button type="submit" disabled={busy} className={buttonClass("primary")} data-testid="catalog-import-submit">
          {busy ? labels.uploading : labels.submit}
        </button>
      </div>
    </form>
  );
}
