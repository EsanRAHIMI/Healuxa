import { IMPORT_FILENAME_RE, MAX_IMPORT_BYTES } from "@/lib/catalog-import";
import { env } from "@/lib/env";
import { forwardHeaders, guardRequest } from "@/lib/records";

export const dynamic = "force-dynamic";

/**
 * Catalogue file upload (BFF). The raw file body is streamed to provider-service, which parses it
 * safely and runs the dry run; nothing is parsed or stored here. Same-site + CSRF checks and a hard
 * byte limit first; provider-service enforces the permission (catalog:import) and its own limits.
 */
export async function POST(request: Request) {
  const guard = await guardRequest(request, { write: true });
  if (guard instanceof Response) return guard;
  let filename = "";
  try {
    filename = decodeURIComponent(request.headers.get("x-filename") ?? "");
  } catch {
    // malformed percent-encoding: rejected below like any other bad name
  }
  if (!IMPORT_FILENAME_RE.test(filename)) return Response.json({ code: "unprocessable", errors: [{ field: "file", code: "unsupported_format" }] }, { status: 422 });
  const declared = Number(request.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > MAX_IMPORT_BYTES) return Response.json({ code: "too_large" }, { status: 413 });
  if (!request.body) return Response.json({ code: "unprocessable" }, { status: 422 });

  let seen = 0;
  const limited = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > MAX_IMPORT_BYTES) controller.error(new RangeError("too_large"));
        else controller.enqueue(chunk);
      },
    }),
  );
  let upstream: Response;
  try {
    upstream = await fetch(`${env.providerApiUrl}/admin/catalog-imports?filename=${encodeURIComponent(filename)}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${guard.token}`,
        "content-type": "application/octet-stream",
        ...(Number.isFinite(declared) ? { "content-length": String(declared) } : {}),
        ...(await forwardHeaders()),
      },
      body: limited,
      // @ts-expect-error -- Node fetch needs half duplex for a streamed request body.
      duplex: "half",
      cache: "no-store",
      signal: AbortSignal.timeout(Math.max(env.apiTimeoutMs, 120_000)),
    });
  } catch (error) {
    if (seen > MAX_IMPORT_BYTES) return Response.json({ code: "too_large" }, { status: 413 });
    console.error("[catalog-import] upload proxy failed", error);
    return Response.json({ code: "service_unavailable" }, { status: 503 });
  }
  const body = await upstream.text();
  return new Response(body, { status: upstream.status, headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
}
