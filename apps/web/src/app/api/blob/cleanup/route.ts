// Kaldırılmış bir politikanın blob'unu siler. İzin gerekmez: zincirde kaldırıldığı
// doğrulanmadan hiçbir şey silinmez.

import { del } from "@vercel/blob";
import { blobPath, isPolicyId } from "@/lib/config";
import { clientIp, jsonBody, limiter } from "@/lib/limit";
import { reader } from "@/lib/server";

const perIp = limiter(30, 60_000);

export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return Response.json({ deleted: false });
  if (perIp(clientIp(request))) return Response.json({ error: "rate_limited" }, { status: 429 });
  const { policy } = (await jsonBody<{ policy?: string }>(request, 1000)) ?? {};
  if (typeof policy !== "string" || !isPolicyId(policy)) {
    return Response.json({ error: "bad_policy" }, { status: 400 });
  }
  const p = await reader().getPolicy(policy).catch(() => undefined);
  if (p === undefined) return Response.json({ error: "network" }, { status: 502 });
  if (!p?.removed) return Response.json({ error: "not_removed" }, { status: 409 });
  try {
    await del(blobPath(policy));
  } catch (e) {
    console.error("blob cleanup", e);
    return Response.json({ deleted: false }, { status: 502 });
  }
  return Response.json({ deleted: true });
}
