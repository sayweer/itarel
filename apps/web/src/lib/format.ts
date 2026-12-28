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
  const date = new Date(unix * 1000);
  // Sözleşmeye doğrudan yazılmış uç değerler sayfayı düşürmesin.
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(lang, {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone: "UTC",
  }).format(date) + (withTime ? " UTC" : "");
}

/** "4 dk önce" gibi göreli zaman (ms). */
export function timeAgo(ms: number, lang: Lang, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" });
  const s = (ms - now) / 1000;
  if (Math.abs(s) < 45) return rtf.format(0, "second");
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["minute", 60],
    ["hour", 3600],
    ["day", 86400],
    ["month", 2_592_000],
    ["year", 31_536_000],
  ];
  const [unit, size] = units.findLast(([, size]) => Math.abs(s) >= size) ?? units[0]!;
  return rtf.format(Math.round(s / size), unit);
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

/**
 * "12.5" ya da "12,5" → taban birim. Geçersizse null.
 * Binlik ayırıcı kabul edilmez: dilin binlik işareti ve ardından tam üç rakam ("1.000"
 * Türkçede, "1,000" İngilizcede) bin mi bir mi belli olmadığı için reddedilir; aksi halde
 * bin token isteyen kural sessizce bir token'a düşerdi.
 */
export function parseAmount(s: string, decimals: number, lang: Lang): bigint | null {
  const m = /^(\d+)(?:([.,])(\d+))?$/.exec(s.trim());
  if (!m) return null;
  const [, w, sep, f = ""] = m;
  const grouping = lang === "tr" ? "." : ",";
  if (sep === grouping && f.length === 3) return null;
  if (f.length > decimals) return null;
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
}

/**
 * `allows` koşulundaki başvurunun okunur hâli: adres kısaltılır, köprünün eklediği aşama
 * sırası yazılır. Okunamayan baytlar gösterilmez.
 */
export function itemLabel(item: Uint8Array): string {
  const s = new TextDecoder().decode(item.length === 60 ? item.slice(0, 56) : item);
  if (!/^[\x21-\x7e]+$/.test(s)) return "";
  const name = /^C[A-Z2-7]{55}$/.test(s) ? shortAddr(s) : s;
  return item.length === 60 ? `${name} #${new DataView(item.buffer, item.byteOffset).getUint32(56) + 1}` : name;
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
          ? `${c.addresses.length} adreslik listede olan`
          : `are on a list of ${c.addresses.length}`;
    case "balance": {
      const m = tokens[c.token];
      const amt = m ? `${formatAmount(c.min, m.decimals, lang)} ${m.symbol}` : `${c.min} × ${shortAddr(c.token)}`;
      return tr ? `en az ${amt} tutan` : `hold at least ${amt}`;
    }
    case "authorized": {
      const m = tokens[c.token];
      const name = m?.symbol ?? shortAddr(c.token);
      return tr ? `${name} ihraççısının onayladığı` : `are approved by the ${name} issuer`;
    }
    case "role":
      return tr
        ? `${shortAddr(c.contract)} sözleşmesinde “${c.role}” rolü olan`
        : `have the “${c.role}” role in ${shortAddr(c.contract)}`;
    case "allows": {
      const about = itemLabel(c.item);
      const app = shortAddr(c.contract);
      return tr
        ? `${app} uygulamasının${about ? ` ${about} için` : ""} izin verdiği`
        : `are allowed by the ${app} app${about ? ` for ${about}` : ""}`;
    }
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

/**
 * Yalnızca cüzdan listesi farklı olan yolları tek yolda birleştirir; kuralın anlamı değişmez.
 * Uzun listeler zincire 32'lik yollara bölünerek yazılır, okuyan ise tek liste görmelidir.
 */
export function mergeLists(rule: Rule): Rule {
  const merged = new Map<string, Rule[number]>();
  rule.forEach((clause, i) => {
    const lists = clause.filter((c) => c.type === "anyOf");
    const key = lists.length === 1
      ? JSON.stringify(clause, (_, v: unknown) => (v === lists[0] ? null : typeof v === "bigint" ? `${v}` : v))
      : String(i);
    const same = merged.get(key);
    merged.set(key, same
      ? same.map((c) => (c.type === "anyOf" ? { ...c, addresses: [...new Set([...c.addresses, ...lists[0]!.addresses])] } : c))
      : clause);
  });
  return [...merged.values()];
}

/** Bir yolun düz cümlesi: "Wallets that hold at least 100 KALE". */
export function describeClause(clause: Rule[number], lang: Lang, tokens: TokenMeta): string {
  const conds = clause.map((c) => describeCond(c, lang, tokens)).join(lang === "tr" ? " ve " : " and ");
  return lang === "tr" ? `${conds.charAt(0).toLocaleUpperCase("tr")}${conds.slice(1)} cüzdanlar` : `Wallets that ${conds}`;
}

/** OG kartı gibi tek satırlık özetler için. */
export function ruleSummary(rule: Rule, lang: Lang, tokens: TokenMeta): string {
  return mergeLists(rule).map((cl) => describeClause(cl, lang, tokens)).join(lang === "tr" ? "; veya " : "; or ");
}

/**
 * Link kimin için: her yol aynı token'ı istiyorsa o token'ın kodu, her yol bir listeyse "wallets".
 * Başka bir karışımda null; öyle bir kural tek bir kitleyle anlatılamaz.
 */
export function ruleAudience(rule: Rule, tokens: TokenMeta): { holders: string } | "wallets" | null {
  if (!rule.length) return null;
  const held = rule.map((cl) => cl.find((c) => c.type === "balance")?.token);
  const symbol = held[0] && held.every((x) => x === held[0]) ? tokens[held[0]]?.symbol : undefined;
  if (symbol) return { holders: symbol };
  return rule.every((cl) => cl.some((c) => c.type === "anyOf")) ? "wallets" : null;
}
