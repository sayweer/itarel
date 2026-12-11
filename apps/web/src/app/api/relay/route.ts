// Sponsorlu request: okuyucunun imzaladığı işlemi doğrular, simüle eder, fee-bump ile
// sarıp ağa gönderir. Doğrulama @itarel/sdk içinde (testnet e2e ile sınanıyor).

import { Keypair } from "@stellar/stellar-sdk";
import {
  buildSponsoredRequest,
  RelayRejected,
  sponsor,
  validateRequestTx,
  vetBySimulation,
  type SponsoredRequest,
} from "@itarel/sdk";
import { itarelConfig } from "@/lib/config";
import { clientIp, envInt, limiter } from "@/lib/limit";
import { reader } from "@/lib/server";

export const maxDuration = 30;

const secret = process.env.ITAREL_SPONSOR_SECRET;
const maxFee = envInt("ITAREL_SPONSOR_MAX_FEE", 1_000_000);
const perIp = limiter(20, 60_000);
const perSource = limiter(10, 60 * 60_000);
// Toplam harcama freni: simülasyon yalnızca başarısız ve şişirilmiş işlemi eler.
const daily = limiter(envInt("ITAREL_RELAY_DAILY", 2000), 24 * 60 * 60_000);
const limited = (who: string) => perSource(who) || daily("all");

export async function GET() {
  // Adres gizli değil: istemci yetki girdisini bu kaynağa göre simüle eder.
  return Response.json({ enabled: Boolean(secret), address: secret ? Keypair.fromSecret(secret).publicKey() : null });
}

export async function POST(request: Request) {
  if (!secret) return Response.json({ error: "sponsor_disabled" }, { status: 503 });
  if (perIp(clientIp(request))) return Response.json({ error: "rate_limited" }, { status: 429 });

  const body = (await request.json().catch(() => null)) as ({ xdr?: unknown } & Partial<SponsoredRequest>) | null;
  if (!body || JSON.stringify(body).length > 20_000) return Response.json({ error: "bad_request" }, { status: 400 });
  const policy = {
    engineId: itarelConfig.engineId,
    networkPassphrase: itarelConfig.networkPassphrase,
    maxFee,
  };
  const key = Keypair.fromSecret(secret);
  const rpc = reader().rpc;

  try {
    // Eski yol: okuyucunun imzaladığı işlem, fee-bump ile sarılır (yetki imzalayamayan cüzdanlar).
    if (typeof body.xdr === "string") {
      // Kota, imza ve simülasyon doğrulandıktan sonra düşülür: başkasının adresiyle
      // gönderilen çöp istek o adresin kotasını tüketemez.
      const inner = validateRequestTx(body.xdr, policy);
      await vetBySimulation(rpc, inner);
      if (limited(inner.source)) return Response.json({ error: "rate_limited" }, { status: 429 });
      const sent = await rpc.sendTransaction(sponsor(inner, key, policy.networkPassphrase));
      if (sent.status === "ERROR") return Response.json({ error: "tx_rejected" }, { status: 422 });
      return Response.json({ hash: sent.hash });
    }

    // Asıl yol: işlemin kaynağı sponsor, okuyucu yalnızca yetki girdisi imzalamıştır.
    const req = body as SponsoredRequest;
    if (typeof req.caller !== "string" || typeof req.auth !== "string" || typeof req.policy !== "string" ||
        typeof req.sessionPk !== "string" || typeof req.clause !== "number") {
      return Response.json({ error: "bad_request" }, { status: 400 });
    }
    // Sponsorun sıra numarası paylaşılır: eşzamanlı istek çakışırsa yeniden kurup dene.
    for (let attempt = 0; ; attempt++) {
      // Simülasyon yetki imzasını doğrular; kota ancak ondan sonra düşülür.
      const tx = await buildSponsoredRequest(rpc, policy, key, req);
      if (attempt === 0 && limited(req.caller)) return Response.json({ error: "rate_limited" }, { status: 429 });
      const sent = await rpc.sendTransaction(tx);
      if (sent.status !== "ERROR") return Response.json({ hash: sent.hash });
      if (attempt >= 3) return Response.json({ error: "tx_rejected" }, { status: 422 });
      await new Promise((r) => setTimeout(r, 700 + Math.random() * 1500));
    }
  } catch (e) {
    if (e instanceof RelayRejected) return Response.json({ error: e.message }, { status: 400 });
    console.error("relay", e);
    return Response.json({ error: "relay_failed" }, { status: 502 });
  }
}
