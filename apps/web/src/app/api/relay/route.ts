// Sponsorlu request: okuyucunun imzaladığı işlemi doğrular, simüle eder, fee-bump ile
// sarıp ağa gönderir. Doğrulama @itarel/sdk içinde (testnet e2e ile sınanıyor).

import { Keypair } from "@stellar/stellar-sdk";
import { RelayRejected, sponsor, validateRequestTx, vetBySimulation } from "@itarel/sdk";
import { itarelConfig } from "@/lib/config";
import { clientIp, envInt, limiter } from "@/lib/limit";
import { reader } from "@/lib/server";

export const maxDuration = 30;

const secret = process.env.ITAREL_SPONSOR_SECRET;
const maxFee = envInt("ITAREL_SPONSOR_MAX_FEE", 5_000_000);
const perIp = limiter(20, 60_000);
const perSource = limiter(10, 60 * 60_000);

export async function GET() {
  return Response.json({ enabled: Boolean(secret) });
}

export async function POST(request: Request) {
  if (!secret) return Response.json({ error: "sponsor_disabled" }, { status: 503 });
  if (perIp(clientIp(request))) return Response.json({ error: "rate_limited" }, { status: 429 });

  const body = (await request.json().catch(() => null)) as { xdr?: unknown } | null;
  const xdr = body?.xdr;
  if (typeof xdr !== "string" || xdr.length > 20_000) {
    return Response.json({ error: "bad_xdr" }, { status: 400 });
  }

  try {
    const inner = validateRequestTx(xdr, {
      engineId: itarelConfig.engineId,
      networkPassphrase: itarelConfig.networkPassphrase,
      maxFee,
    });
    if (perSource(inner.source)) return Response.json({ error: "rate_limited" }, { status: 429 });
    await vetBySimulation(reader().rpc, inner);
    const bump = sponsor(inner, Keypair.fromSecret(secret), itarelConfig.networkPassphrase);
    const sent = await reader().rpc.sendTransaction(bump);
    if (sent.status === "ERROR") return Response.json({ error: "tx_rejected" }, { status: 422 });
    return Response.json({ hash: sent.hash });
  } catch (e) {
    if (e instanceof RelayRejected) return Response.json({ error: e.message }, { status: 400 });
    console.error("relay", e);
    return Response.json({ error: "relay_failed" }, { status: 502 });
  }
}
