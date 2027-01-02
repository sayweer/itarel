// Ağda hesabı olmayan okuyucu için sponsorlu hesap açılışı (0 XLM, rezervi sponsor öder).
// Yalnızca, belirtilen sırrı ŞU AN açabilecek adresler için. Bu tek başına koruma değildir:
// herkese açık kurallı bir link her adresi geçirir. Kilitlenen rezervi günlük tavan sınırlar. İşlemi sponsor imzalar; okuyucunun
// cüzdanı ikinci imzayı atıp kendisi gönderir.

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { buildActivationTx } from "@itarel/sdk";
import { isPolicyId, itarelConfig } from "@/lib/config";
import { clientIp, envInt, jsonBody, limiter, sharedLimiter } from "@/lib/limit";
import { reader } from "@/lib/server";

export const maxDuration = 30;

const secret = process.env.ITAREL_SPONSOR_SECRET;
const probe = limiter(30, 60_000);
// Sponsorun sıra numarası açma istekleriyle paylaşılır; çakışan etkinleştirme yeniden
// denenebilsin diye birkaç hak bırakılır. Asıl fren günlük tavandır.
const perIp = sharedLimiter("activate", 6, 60 * 60_000);
const daily = sharedLimiter("activate-day", envInt("ITAREL_ACTIVATE_DAILY", 200), 24 * 60 * 60_000);

export async function POST(request: Request) {
  if (!secret) return Response.json({ error: "sponsor_disabled" }, { status: 503 });
  if (probe(clientIp(request))) return Response.json({ error: "rate_limited" }, { status: 429 });
  const body = await jsonBody<{ address?: unknown; policy?: unknown }>(request, 1000);
  const address = body?.address;
  const policyId = body?.policy;
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    return Response.json({ error: "bad_address" }, { status: 400 });
  }
  if (typeof policyId !== "string" || !isPolicyId(policyId)) {
    return Response.json({ error: "bad_policy" }, { status: 400 });
  }

  const r = reader();
  const key = Keypair.fromSecret(secret);
  try {
    const exists = await r.rpc.getAccount(address).then(
      () => true,
      (e: unknown) => {
        if (/account not found/i.test(String((e as Error)?.message))) return false;
        throw e;
      },
    );
    if (exists) return Response.json({ error: "already_active" }, { status: 409 });

    const policy = await r.getPolicy(policyId);
    if (!policy || policy.removed) return Response.json({ error: "not_found" }, { status: 404 });
    if ((await r.pickClause(policy, address)) === null) {
      return Response.json({ error: "not_allowed" }, { status: 403 });
    }
    // Haklardan önce okunur: sponsor hesabı okunamazsa okuyucunun hakkı yanmasın.
    const sponsorAccount = await r.rpc.getAccount(key.publicKey());
    if ((await perIp(clientIp(request))) || (await daily("all"))) {
      return Response.json({ error: "rate_limited" }, { status: 429 });
    }
    const xdr = buildActivationTx(sponsorAccount, address, key, itarelConfig.networkPassphrase);
    return Response.json({ xdr });
  } catch (e) {
    // Ağ hatası "böyle bir link yok" ya da "bu cüzdan açamaz" diye gösterilmez.
    console.error("activate", e);
    return Response.json({ error: "relay_failed" }, { status: 502 });
  }
}
