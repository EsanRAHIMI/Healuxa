import { IMPORT_SHEETS } from "@/lib/catalog-import";
import { env } from "@/lib/env";
import { forwardHeaders, guardRequest } from "@/lib/records";

export const dynamic = "force-dynamic";

/** Template download (BFF): provider-service generates it from the importer schema and checks catalog:import. */
export async function GET(request: Request) {
  const guard = await guardRequest(request, { write: false });
  if (guard instanceof Response) return guard;
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const sheet = url.searchParams.get("sheet");
  const query = new URLSearchParams({ format });
  if (sheet && (IMPORT_SHEETS as readonly string[]).includes(sheet)) query.set("sheet", sheet);
  let upstream: Response;
  try {
    upstream = await fetch(`${env.providerApiUrl}/admin/catalog-imports/template?${query}`, {
      headers: { authorization: `Bearer ${guard.token}`, ...(await forwardHeaders()) },
      cache: "no-store",
      signal: AbortSignal.timeout(env.apiTimeoutMs),
    });
  } catch (error) {
    console.error("[catalog-import] template proxy failed", error);
    return new Response("Service unavailable", { status: 503 });
  }
  if (!upstream.ok) return new Response(upstream.status === 403 ? "Forbidden" : "Unavailable", { status: upstream.status });
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": upstream.headers.get("content-disposition") ?? "attachment",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
