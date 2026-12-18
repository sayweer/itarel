// Bir cüzdanın linkleri ve onlara gelen açılışlar. Herkese açıktır: hepsi zaten zincirdeki
// olaylardan (created, opened) okunabilir; burası yalnızca dizinlenmiş hâlidir.

import { StrKey } from "@stellar/stellar-sdk";
import { linksOf, newOpens, syncEvents } from "@/lib/indexer";
import { clientIp, limiter } from "@/lib/limit";
import { store } from "@/lib/store";

const perIp = limiter(120, 60_000);
const headers = { "cache-control": "no-store" };

export async function GET(request: Request) {
  if (!store) return Response.json({ enabled: false }, { headers });
  if (perIp(clientIp(request))) return Response.json({ error: "rate_limited" }, { status: 429, headers });
  const url = new URL(request.url);
  const owner = url.searchParams.get("owner") ?? "";
  if (!StrKey.isValidEd25519PublicKey(owner) && !StrKey.isValidContract(owner)) {
    return Response.json({ error: "bad_owner" }, { status: 400, headers });
  }
  // Dizin bayatsa önce güncellenir; RPC ya da Redis takılırsa eldeki dizinle yanıtlanır.
  await syncEvents().catch((e) => console.error("indexer", e));

  const since = url.searchParams.get("since");
  try {
    if (since !== null) {
      const ms = Number(since);
      if (!Number.isFinite(ms) || ms < 0) return Response.json({ error: "bad_since" }, { status: 400, headers });
      return Response.json({ enabled: true, count: await newOpens(owner, ms) }, { headers });
    }
    return Response.json({ enabled: true, ...(await linksOf(owner)) }, { headers });
  } catch (e) {
    console.error("links", e);
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
