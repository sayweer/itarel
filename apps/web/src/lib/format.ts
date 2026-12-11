import type { Cond, Rule } from "@itarel/sdk";
import type { Lang } from "./i18n";

export type TokenMeta = Record<string, { symbol: string; decimals: number }>;

export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export function formatBytes(n: number, lang: Lang): string {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: i === 0 ? 0 : 1 }).format(v)} ${units[i]}`;
}

export function formatDate(unix: number, lang: Lang, withTime = true): string {
  return new Intl.DateTimeFormat(lang, {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone: "UTC",
  }).format(new Date(unix * 1000)) + (withTime ? " UTC" : "");
}

/** Taban birimdeki tam sayıyı ondalıklı metne çevirir (bigint hassasiyetiyle). */
export function formatAmount(raw: bigint, decimals: number, lang: Lang): string {
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  const w = new Intl.NumberFormat(lang).format(whole);
  if (!frac) return w;
  const sep = lang === "tr" ? "," : ".";
  return `${w}${sep}${frac}`;
}

/** "12.5" → taban birim. Geçersizse null. */
export function parseAmount(s: string, decimals: number): bigint | null {
  const t = s.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
}

export function describeCond(c: Cond, lang: Lang, tokens: TokenMeta): string {
  const tr = lang === "tr";
  switch (c.type) {
    case "anyOf":
      return c.addresses.length === 1
        ? tr
          ? `${shortAddr(c.addresses[0]!)} adresi olan`
          : `are ${shortAddr(c.addresses[0]!)}`
        : tr
          ? `belirlenen ${c.addresses.length} adresten biri olan`
          : `are one of ${c.addresses.length} listed wallets`;
    case "balance": {
      const m = tokens[c.token];
      const amt = m ? `${formatAmount(c.min, m.decimals, lang)} ${m.symbol}` : `${c.min} × ${shortAddr(c.token)}`;
      return tr ? `en az ${amt} tutan` : `hold at least ${amt}`;
    }
    case "authorized": {
      const m = tokens[c.token];
      const name = m?.symbol ?? shortAddr(c.token);
      return tr ? `${name} ihraççısınca yetkilendirilmiş` : `are authorized by the ${name} issuer`;
    }
    case "role":
      return tr
        ? `${shortAddr(c.contract)} sözleşmesinde “${c.role}” rolü olan`
        : `have the “${c.role}” role in ${shortAddr(c.contract)}`;
    case "timeAfter":
      return tr ? `${formatDate(c.at, lang)} sonrasında açan` : `open after ${formatDate(c.at, lang)}`;
    case "timeBefore":
      return tr ? `${formatDate(c.at, lang)} öncesinde açan` : `open before ${formatDate(c.at, lang)}`;
  }
}

export function tokensInRule(rule: Rule): string[] {
  const s = new Set<string>();
  for (const clause of rule)
    for (const c of clause) if (c.type === "balance" || c.type === "authorized") s.add(c.token);
  return [...s];
}

/** OG kartı gibi tek satırlık özetler için. */
export function ruleSummary(rule: Rule, lang: Lang, tokens: TokenMeta): string {
  const and = lang === "tr" ? " ve " : " and ";
  const or = lang === "tr" ? " — veya — " : " — or — ";
  return rule.map((cl) => cl.map((c) => describeCond(c, lang, tokens)).join(and)).join(or);
}
