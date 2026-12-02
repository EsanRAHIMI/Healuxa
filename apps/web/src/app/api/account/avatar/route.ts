import { env } from "@/lib/env";
import { forwardHeaders, guardRequest } from "@/lib/records";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Profile photo upload (BFF): the raw image body goes to identity-service, which checks it again. */
export async function PUT(request: Request) {
  const guard = await guardRequest(request, { write: true });
  if (guard instanceof Response) return guard;
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!TYPES.has(type)) return Response.json({ code: "unsupported_media_type" }, { status: 415 });
  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return Response.json({ code: "unprocessable" }, { status: 422 });
  if (body.byteLength > MAX_BYTES) return Response.json({ code: "too_large" }, { status: 413 });
  return relay(
    fetch(`${env.identityApiUrl}/auth/me/avatar`, {
      method: "PUT",
      headers: { ...(await forwardHeaders()), Authorization: `Bearer ${guard.token}`, "Content-Type": type },
      body,
      cache: "no-store",
    }),
  );
}

export async function DELETE(request: Request) {
  const guard = await guardRequest(request, { write: true });
  if (guard instanceof Response) return guard;
  return relay(
    fetch(`${env.identityApiUrl}/auth/me/avatar`, {
      method: "DELETE",
      headers: { ...(await forwardHeaders()), Authorization: `Bearer ${guard.token}` },
      cache: "no-store",
    }),
  );
}

async function relay(pending: Promise<Response>): Promise<Response> {
  try {
    const upstream = await pending;
    const data = await upstream.json().catch(() => ({}));
    const { avatar_key = null } = data as { avatar_key?: string | null };
    return Response.json(upstream.ok ? { avatar_key } : { code: (data as { code?: string }).code ?? "error" }, {
      status: upstream.status,
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ code: "service_unavailable" }, { status: 503 });
  }
}
