import { unwrap } from "@healuxa/api-client";

import { userApi } from "@/lib/api";
import { guardRequest } from "@/lib/records";

export const dynamic = "force-dynamic";

const LANGS = new Set(["en", "ar", "fa"]);

/** Suggested translations of profile text (BFF for ai-orchestrator's /ai/translate). Same-site + CSRF. */
export async function POST(request: Request) {
  const guard = await guardRequest(request, { write: true });
  if (guard instanceof Response) return guard;
  const body = (await request.json().catch(() => null)) as { text?: unknown; source?: unknown; targets?: unknown; keep?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 4000) : "";
  const source = typeof body?.source === "string" && LANGS.has(body.source) ? (body.source as "en" | "ar" | "fa") : null;
  const targets = Array.isArray(body?.targets) ? body.targets.filter((t): t is "en" | "ar" | "fa" => typeof t === "string" && LANGS.has(t) && t !== source) : [];
  const keep = Array.isArray(body?.keep) ? body.keep.filter((k): k is string => typeof k === "string" && k.length <= 200).slice(0, 10) : [];
  if (!text || !source || !targets.length) return Response.json({ code: "unprocessable" }, { status: 422 });
  try {
    const api = await userApi();
    const result = await unwrap(api.ai.POST("/ai/translate", { body: { text, source, targets: targets.slice(0, 2), keep } }));
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : 503;
    return Response.json({ code: "unavailable" }, { status: status === 403 ? 403 : 503 });
  }
}
