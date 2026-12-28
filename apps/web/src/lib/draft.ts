// Formdaki kural taslağı ve onun zincire yazılacak kurala çevrilmesi. Arayüzden bağımsızdır;
// testi `test/draft.test.mjs`.

import type { Cond, Rule } from "@itarel/sdk";
import { StrKey } from "@stellar/stellar-sdk";
import { mergeLists, parseAmount } from "./format.ts";
import type { Lang } from "./i18n";
import type { TokenChoice } from "./tokens";

/** Formda kurulabilen koşullar. `allows` bir uygulamanın kontratını gerektirir; SDK ile kurulur. */
export type CondType = Exclude<Cond["type"], "allows">;
export interface Draft {
  id: number;
  type: CondType;
  addresses: string;
  asset: TokenChoice | null;
  min: string;
  contract: string;
  role: string;
  date: string;
}
/** Formun iki hazır kitlesi. Diğer her şey "Gelişmiş" altında kurulur. */
export const AUDIENCES = ["holders", "wallets"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const MAX_CLAUSES = 4;
export const MAX_CONDS = 4;
/** Sözleşme tek listede en çok bu kadar adres kabul eder; uzun liste "veya" yollarına bölünür. */
const LIST_SIZE = 32;
export const MAX_WALLETS = LIST_SIZE * MAX_CLAUSES;
export const DAY = 24 * 60 * 60_000;

let nextId = 1;
export const draft = (type: CondType, patch: Partial<Draft> = {}): Draft => ({
  id: nextId++,
  type,
  addresses: "",
  asset: null,
  min: "",
  contract: "",
  role: "",
  date: "",
  ...patch,
});

const MAIN: Record<Audience, CondType> = { holders: "balance", wallets: "anyOf" };
/** "Token sahipleri" bir token ile başlar: en yaygın istek, sahip olan herkesin açabilmesi. */
export const audienceDraft = (a: Audience): Draft => draft(MAIN[a], a === "holders" ? { min: "1" } : {});

/** datetime-local alanının beklediği yerel saat biçimi: 2026-12-24T18:30 */
export function localInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Kural hazır bir kitleye denk geliyorsa o kitle: tek yol, tek kitle koşulu, en çok birer başlangıç ve bitiş. */
export function audienceOf(clauses: Draft[][]): Audience | null {
  const [clause, ...others] = clauses;
  if (!clause || others.length) return null;
  const a = AUDIENCES.find((k) => MAIN[k] === clause[0]?.type);
  const times = clause.slice(1).map((d) => d.type);
  const simple = times.every((t) => t === "timeAfter" || t === "timeBefore") && new Set(times).size === times.length;
  return a && simple ? a : null;
}

const isAccountOrContract = (s: string) => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s);
export const walletList = (s: string) => [...new Set(s.split(/[\s,;]+/).filter(Boolean))];

function toCond(d: Draft, lang: Lang, now: number): Cond | null {
  switch (d.type) {
    case "anyOf": {
      const list = walletList(d.addresses);
      return list.length && list.length <= MAX_WALLETS && list.every(isAccountOrContract) ? { type: "anyOf", addresses: list } : null;
    }
    case "balance": {
      // Sözleşmesi kurulmamış token'ın bakiyesi okunamaz: link kimseye açılmaz.
      if (!d.asset?.ready) return null;
      const min = parseAmount(d.min, d.asset.decimals, lang);
      // Üst sınır sözleşmedeki i128'dir.
      return min !== null && min > 0n && min < 2n ** 127n ? { type: "balance", token: d.asset.contract, min } : null;
    }
    case "authorized":
      return d.asset?.ready ? { type: "authorized", token: d.asset.contract } : null;
    case "role": {
      const [contract, role] = [d.contract.trim(), d.role.trim()];
      return StrKey.isValidContract(contract) && /^[A-Za-z0-9_]{1,32}$/.test(role) ? { type: "role", contract, role } : null;
    }
    case "timeAfter":
    case "timeBefore": {
      const ms = Date.parse(d.date);
      // Geçmişte biten bir "şu tarihe kadar" kuralı, kimsenin açamayacağı bir link üretir.
      if (Number.isNaN(ms) || ms <= 0 || (d.type === "timeBefore" && ms <= now)) return null;
      return { type: d.type, at: Math.floor(ms / 1000) };
    }
  }
}

/** Uzun cüzdan listelerini 32'lik parçalara ayırır; her parça, diğer koşullarla birlikte ayrı bir yoldur. */
function splitLists(clause: Cond[]): Rule {
  const parts = (c: Cond): Cond[] =>
    c.type === "anyOf"
      ? Array.from({ length: Math.ceil(c.addresses.length / LIST_SIZE) }, (_, i) => ({ ...c, addresses: c.addresses.slice(i * LIST_SIZE, (i + 1) * LIST_SIZE) }))
      : [c];
  return clause.reduce<Rule>((paths, c) => paths.flatMap((p) => parts(c).map((part) => [...p, part])), [[]]);
}

/** Taslağı kurala çevirir. `invalid`, düzeltilmesi gereken koşulların kimlikleridir. */
export function toRule(clauses: Draft[][], lang: Lang, now = Date.now()): { rule: Rule; invalid: Set<number> } {
  const invalid = new Set<number>();
  const rule: Rule = [];
  for (const clause of clauses) {
    const out: Cond[] = [];
    for (const d of clause) {
      const cond = toCond(d, lang, now);
      if (cond) out.push(cond);
      else invalid.add(d.id);
    }
    // Aynı yolda "şundan sonra" ile "şuna kadar" çakışıyorsa o yol hiç açılmaz.
    const at = (type: "timeAfter" | "timeBefore") => out.flatMap((c) => (c.type === type ? [c.at] : []));
    if (Math.max(...at("timeAfter")) >= Math.min(...at("timeBefore"))) {
      for (const d of clause) if (d.type === "timeAfter" || d.type === "timeBefore") invalid.add(d.id);
    }
    if (out.length) rule.push(...splitLists(out));
  }
  // Bölünen listeler sözleşmenin yol sınırını aşıyorsa kısaltılması gereken onlardır.
  if (rule.length > MAX_CLAUSES) {
    for (const d of clauses.flat()) if (d.type === "anyOf" && walletList(d.addresses).length > LIST_SIZE) invalid.add(d.id);
  }
  return { rule, invalid };
}

/** Taban birimdeki miktarı form alanına yazılacak yalın metne çevirir (binlik ayırıcı yok). */
function plainAmount(raw: bigint, decimals: number, lang: Lang): string {
  const s = raw.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, "") : "";
  if (!frac) return whole;
  // Tam üç haneli kesir dilin binlik işaretiyle karışabilir; `parseAmount` onu reddeder.
  return `${whole}${lang === "tr" ? "," : "."}${frac}`;
}

/**
 * Zincirdeki bir kuralı yeniden kullanmak için taslağa çevirir. Geçmişte kalan bitiş tarihleri
 * atılır. Formda kurulamayan bir koşul taşıyan yol bütünüyle atılır: yalnızca o koşulu
 * düşürmek yolu herkese açardı.
 */
export function fromRule(rule: Rule, assets: Record<string, TokenChoice>, lang: Lang, now = Date.now()): Draft[][] {
  return mergeLists(rule)
    .filter((clause) => clause.every((c) => c.type !== "allows"))
    .map((clause) =>
      clause.flatMap((c): Draft[] => {
        switch (c.type) {
          case "anyOf":
            return [draft("anyOf", { addresses: c.addresses.join("\n") })];
          case "balance": {
            const asset = assets[c.token] ?? null;
            return [draft("balance", { asset, min: asset ? plainAmount(c.min, asset.decimals, lang) : "" })];
          }
          case "authorized":
            return [draft("authorized", { asset: assets[c.token] ?? null })];
          case "role":
            return [draft("role", { contract: c.contract, role: c.role })];
          case "timeAfter":
            return [draft("timeAfter", { date: localInput(c.at * 1000) })];
          case "timeBefore":
            return c.at * 1000 > now ? [draft("timeBefore", { date: localInput(c.at * 1000) })] : [];
        }
      }),
    )
    .filter((clause) => clause.length > 0);
}
