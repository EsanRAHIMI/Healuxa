import "server-only";

import { unwrap, type CatalogImportJob, type CatalogImportJobDetail, type PageMeta } from "@healuxa/api-client";

import { userApi } from "@/lib/api";

/** Same limit as provider-service (5 MB); the web tier rejects bigger uploads before forwarding. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const IMPORT_FILENAME_RE = /^[^/\\\x00-\x1f]{1,250}\.(xlsx|csv|zip)$/i;
export const IMPORT_PERMISSION = "catalog:import";
export const IMPORT_SHEETS = ["facilities", "branches", "opening_hours", "practitioners", "services", "offerings", "affiliations", "availability"] as const;

export async function importHistory(cursor?: string): Promise<{ data: CatalogImportJob[]; page: PageMeta }> {
  const api = await userApi();
  return unwrap(api.provider.GET("/admin/catalog-imports", { params: { query: { limit: 20, cursor } } }));
}

export async function importJob(id: string): Promise<CatalogImportJobDetail> {
  const api = await userApi();
  return unwrap(api.provider.GET("/admin/catalog-imports/{job_id}", { params: { path: { job_id: id } } }));
}
