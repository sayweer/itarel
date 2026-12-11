// Sponsorlu request. Asıl yol: okuyucu yalnızca yetki girdisi imzalar, işlemi sponsor
// kurar ve gönderir. Yedek yol: okuyucunun imzaladığı işlem fee-bump ile sarılır.
// Doğrulama @itarel/sdk içinde (testnet e2e ile sınanıyor).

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

export const maxDuration = 60;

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

/**
 * Sponsor kaynaklı işlemler aynı sıra numarasını paylaşır. Aynı sunucu örneğindeki
 * istekler sıraya alınır; başka örnekle çakışma aşağıda sonuç beklenerek yakalanır.
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (body: object, status = 200) => Response.json(body, { status });

type Rpc = ReturnType<typeof reader>["rpc"];

/**
 * İşlemi kurar, gönderir ve deftere girdiğini görmeden yanıt vermez. Aynı sıra numaralı
 * iki işlem de "beklemede" kabul edilir ama yalnızca biri gerçekleşir; kaybeden sessizce
 * düşer. O durumda (sponsorun sırası ilerlemiş, işlem hâlâ yok) yeniden kurulup gönderilir.
 */
async function sendSponsored(
  rpc: Rpc,
  policy: Parameters<typeof buildSponsoredRequest>[1],
  key: Keypair,
  req: SponsoredRequest,
): Promise<Response> {
  const deadline = Date.now() + 40_000;
  for (let attempt = 0; attempt < 4; attempt++) {
    // Simülasyon yetki imzasını doğrular; kota ancak ondan sonra düşülür.
    const tx = await buildSponsoredRequest(rpc, policy, key, req);
    if (attempt === 0 && limited(req.caller)) return json({ error: "rate_limited" }, 429);
    const sent = await rpc.sendTransaction(tx);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      // Sıra numarası az önce kullanılmış ya da ağ yoğun: kısa bekleyip yeniden kur.
      await sleep(1000 + Math.random() * 1500);
      continue;
    }
    while (Date.now() < deadline) {
      await sleep(1000);
      const got = await rpc.getTransaction(sent.hash);
      if (got.status === "SUCCESS") return json({ hash: sent.hash });
      if (got.status === "FAILED") return json({ error: "tx_failed" }, 422);
      const onChain = BigInt((await rpc.getAccount(key.publicKey())).sequenceNumber());
      if (onChain >= BigInt(tx.sequence)) {
        // Sıra tüketilmiş. Bizim işlemimiz mi? Bir kez daha bak; değilse yeniden kur.
        const again = await rpc.getTransaction(sent.hash);
        if (again.status === "SUCCESS") return json({ hash: sent.hash });
        if (again.status === "FAILED") return json({ error: "tx_failed" }, 422);
        break;
      }
    }
    if (Date.now() >= deadline) return json({ hash: sent.hash });
  }
  return json({ error: "sponsor_busy" }, 503);
}

export async function POST(request: Request) {
  if (!secret) return json({ error: "sponsor_disabled" }, 503);
  if (perIp(clientIp(request))) return json({ error: "rate_limited" }, 429);

  const body = (await request.json().catch(() => null)) as ({ xdr?: unknown } & Partial<SponsoredRequest>) | null;
  if (!body || typeof body !== "object" || JSON.stringify(body).length > 20_000) {
    return json({ error: "bad_request" }, 400);
  }
  const policy = {
    engineId: itarelConfig.engineId,
    networkPassphrase: itarelConfig.networkPassphrase,
    maxFee,
  };
  const key = Keypair.fromSecret(secret);
  const rpc = reader().rpc;

  try {
    // Yedek yol: okuyucunun imzaladığı işlem, fee-bump ile sarılır (yetki imzalayamayan cüzdanlar).
    if (typeof body.xdr === "string") {
      // Kota, imza ve simülasyon doğrulandıktan sonra düşülür: başkasının adresiyle
      // gönderilen çöp istek o adresin kotasını tüketemez.
      const inner = validateRequestTx(body.xdr, policy);
      await vetBySimulation(rpc, inner);
      if (limited(inner.source)) return json({ error: "rate_limited" }, 429);
      const sent = await rpc.sendTransaction(sponsor(inner, key, policy.networkPassphrase));
      if (sent.status === "TRY_AGAIN_LATER") return json({ error: "sponsor_busy" }, 503);
      if (sent.status === "ERROR") return json({ error: "tx_rejected" }, 422);
      return json({ hash: sent.hash });
    }

    const req = body as SponsoredRequest;
    if (typeof req.caller !== "string" || typeof req.auth !== "string" || typeof req.policy !== "string" ||
        typeof req.sessionPk !== "string" || typeof req.clause !== "number") {
      return json({ error: "bad_request" }, 400);
    }
    return await exclusive(() => sendSponsored(rpc, policy, key, req));
  } catch (e) {
    if (e instanceof RelayRejected) return json({ error: e.message }, 400);
    console.error("relay", e);
    return json({ error: "relay_failed" }, 502);
  }
}
