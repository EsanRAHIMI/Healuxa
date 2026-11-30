import { appleAssociation } from "@/lib/app-links";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const doc = appleAssociation();
  if (!doc) return new Response("Not found", { status: 404 });
  return Response.json(doc, { headers: { "cache-control": "public, max-age=3600" } });
}
