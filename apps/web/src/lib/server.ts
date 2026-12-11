import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { Itarel, type PolicyView } from "@itarel/sdk";
import { itarelConfig } from "./config";
import { tokensInRule, type TokenMeta } from "./format";
import { LANG_COOKIE, pickLang, type Lang } from "./i18n";

let instance: Itarel | undefined;
/** Sunucu tarafı salt-okur istemci (WASM yüklemez). İlk kullanımda kurulur. */
export function reader(): Itarel {
  instance ??= Itarel.connect(itarelConfig);
  return instance;
}

/** Aynı istek içinde (sayfa + meta veri) politikayı bir kez okur. */
export const policyById = cache(async (id: string) => reader().getPolicy(id));

export async function currentLang(): Promise<Lang> {
  const [c, h] = await Promise.all([cookies(), headers()]);
  return pickLang(c.get(LANG_COOKIE)?.value, h.get("accept-language"));
}

export async function tokenMeta(policy: PolicyView): Promise<TokenMeta> {
  const ids = tokensInRule(policy.rule);
  const metas = await Promise.all(ids.map((id) => reader().tokenInfo(id)));
  const out: TokenMeta = {};
  ids.forEach((id, i) => {
    const m = metas[i];
    // Yerel varlığın SAC'ı sembol olarak "native" döndürür.
    if (m) out[id] = m.symbol === "native" ? { ...m, symbol: "XLM" } : m;
  });
  return out;
}
