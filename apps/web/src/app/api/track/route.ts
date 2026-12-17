// Huni sayacı: yalnızca izinli adım adları, IP başına sınırlı. Kimlik ya da adres saklanmaz.

import { K } from "@/lib/indexer";
import { clientIp, limiter } from "@/lib/limit";
import { store } from "@/lib/store";
import { STEPS, type Step } from "@/lib/track";

const perIp = limiter(60, 60_000);

export async function POST(request: Request) {
  if (!store) return new Response(null, { status: 204 });
  if (perIp(clientIp(request))) return new Response(null, { status: 429 });
  const body = (await request.text().then(JSON.parse).catch(() => null)) as { step?: unknown } | null;
  const step = body?.step;
  if (typeof step !== "string" || !STEPS.includes(step as Step)) return new Response(null, { status: 400 });
  await store.hincrby(K.funnel, step, 1);
  return new Response(null, { status: 204 });
}
