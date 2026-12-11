// Sponsorlu request: okuyucunun imzaladığı işlemi fee-bump ile sarıp ağa gönderir.
// Doğrulama @itarel/sdk içindeki validateRequestTx'te (testnet e2e ile sınanıyor).

import { Keypair } from "@stellar/stellar-sdk";
import { RelayRejected, sponsor, validateRequestTx } from "@itarel/sdk";
import { itarelConfig } from "@/lib/config";
import { reader } from "@/lib/server";

export const maxDuration = 30;

const secret = process.env.ITAREL_SPONSOR_SECRET;
const maxFee = Number(process.env.ITAREL_SPONSOR_MAX_FEE || 5_000_000);

// Örnek başına basit sınır. Vercel'de her örnek ayrı sayar; kalıcı sınır için KV gerekir.
const WINDOW_MS = 60_000;
const PER_WINDOW = 10;
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 10_000) hits.clear();
  return list.length > PER_WINDOW;
}

export async function GET() {
  return Response.json({ enabled: Boolean(secret) });
}

export async function POST(request: Request) {
  if (!secret) return Response.json({ error: "sponsor_disabled" }, { status: 503 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (limited(ip)) return Response.json({ error: "rate_limited" }, { status: 429 });

  let xdr: unknown;
  try {
    ({ xdr } = (await request.json()) as { xdr?: unknown });
  } catch {
    return Response.json({ error: "bad_json" }, { status: 400 });
  }
  if (typeof xdr !== "string" || xdr.length > 20_000) {
    return Response.json({ error: "bad_xdr" }, { status: 400 });
  }

  try {
    const inner = validateRequestTx(xdr, {
      engineId: itarelConfig.engineId,
      networkPassphrase: itarelConfig.networkPassphrase,
      maxFee,
    });
    const bump = sponsor(inner, Keypair.fromSecret(secret), itarelConfig.networkPassphrase);
    const sent = await reader().rpc.sendTransaction(bump);
    if (sent.status === "ERROR") {
      return Response.json({ error: "tx_rejected", detail: sent.errorResult?.toXDR("base64") }, { status: 422 });
    }
    return Response.json({ hash: sent.hash });
  } catch (e) {
    if (e instanceof RelayRejected) return Response.json({ error: e.message }, { status: 400 });
    console.error("relay", e);
    return Response.json({ error: "relay_failed" }, { status: 502 });
  }
}
