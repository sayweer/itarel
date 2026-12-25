// Token seçici için arama. Topluluk yöneticisi token'ını kodu ve ihraççısıyla tanır; kural ise
// Soroban sözleşme adresi ister. Bu dosya birini ötekine çevirir ve seçime yardım eden bilgiyi
// (kaç cüzdan eklemiş, ihraççı onayı zorunlu mu, sözleşmesi kurulu mu) toplar.

import { Asset, StrKey } from "@stellar/stellar-sdk";
import { client } from "./browser";
import { isTestnet, itarelConfig } from "./config";

export interface TokenChoice {
  /** Kuralın soracağı sözleşme. */
  contract: string;
  code: string;
  /** Klasik varlıkta ihraççı; XLM'de ve yalnızca Soroban'da yaşayan token'larda null. */
  issuer: string | null;
  decimals: number;
  /** Token'ı ekleyen cüzdan sayısı; bilinmiyorsa null. */
  holders: number | null;
  /** İhraççının hesabında yazan alan adı. İhraççının kendi beyanıdır, doğrulanmaz. */
  domain: string | null;
  /** Sözleşmesi zincirde kurulu mu; değilse bakiye kuralını kimse sağlayamaz. */
  ready: boolean;
  /** İhraççı cüzdanları tek tek onaylıyor mu (AUTH_REQUIRED). Klasik varlık değilse null. */
  approves: boolean | null;
}
/** Listede görünen aday: ayrıntılar seçilince okunur. */
export interface TokenHit {
  code: string;
  issuer: string;
  holders: number | null;
  domain: string | null;
  balance?: string;
}
export type TokenQuery =
  | { type: "native" }
  | { type: "contract"; id: string }
  | { type: "asset"; code: string; issuer: string }
  | { type: "code"; code: string };

const HORIZON = isTestnet ? "https://horizon-testnet.stellar.org" : "https://horizon.stellar.org";
const EXPERT = `https://api.stellar.expert/explorer/${isTestnet ? "testnet" : "public"}`;
export const XLM = Asset.native().contractId(itarelConfig.networkPassphrase);
export const XLM_CHOICE: TokenChoice = { contract: XLM, code: "XLM", issuer: null, decimals: 7, holders: null, domain: null, ready: true, approves: null };

/** Yapıştırılan metin: kod, "KOD:G…", "KOD-G…" (stellar.expert adresi dahil) ya da "C…". */
export function parseTokenQuery(input: string): TokenQuery | null {
  const s = input.trim();
  if (/^(xlm|native)$/i.test(s)) return { type: "native" };
  const contract = /C[A-Z2-7]{55}/.exec(s)?.[0];
  if (contract && StrKey.isValidContract(contract)) return contract === XLM ? { type: "native" } : { type: "contract", id: contract };
  const asset = /([A-Za-z0-9]{1,12})[\s:/-]+(G[A-Z2-7]{55})/.exec(s);
  if (asset && StrKey.isValidEd25519PublicKey(asset[2]!)) return { type: "asset", code: asset[1]!, issuer: asset[2]! };
  return /^[A-Za-z0-9]{1,12}$/.test(s) ? { type: "code", code: s } : null;
}

async function json<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new TypeError(`fetch ${r.status}`);
  return (await r.json()) as T;
}

interface HorizonAsset {
  accounts: Record<string, number>;
  flags: { auth_required: boolean };
}

/** Klasik varlığın ayrıntıları. Ağda böyle bir varlık yoksa null. */
export async function loadAsset(code: string, issuer: string): Promise<TokenChoice | null> {
  const c = await client();
  const contract = c.assetContract(code, issuer);
  const [page, account, info] = await Promise.all([
    json<{ _embedded: { records: HorizonAsset[] } }>(`${HORIZON}/assets?asset_code=${encodeURIComponent(code)}&asset_issuer=${issuer}`),
    json<{ home_domain?: string; flags: { auth_required: boolean } }>(`${HORIZON}/accounts/${issuer}`),
    c.tokenInfo(contract),
  ]);
  const row = page?._embedded.records[0];
  if (!row && !info) return null;
  return {
    contract,
    code,
    issuer,
    decimals: 7,
    holders: row ? Object.values(row.accounts).reduce((a, b) => a + b, 0) : 0,
    domain: account?.home_domain || null,
    ready: info !== null,
    approves: (account ?? row)?.flags.auth_required ?? null,
  };
}

/** Sözleşme adresinden: klasik varlığın sözleşmesiyse ayrıntılarıyla, değilse yalın token olarak. */
export async function loadContract(id: string): Promise<TokenChoice | null> {
  if (id === XLM) return XLM_CHOICE;
  const c = await client();
  const classic = await c.classicAsset(id);
  if (classic) return loadAsset(classic.code, classic.issuer);
  const info = await c.tokenInfo(id);
  return info && { contract: id, code: info.symbol, issuer: null, decimals: info.decimals, holders: null, domain: null, ready: true, approves: null };
}

/** Cüzdanın eklediği token'lar. Topluluk yöneticisi kendi token'ını çoğunlukla burada bulur. */
export async function walletTokens(address: string): Promise<TokenHit[]> {
  if (!StrKey.isValidEd25519PublicKey(address)) return [];
  const a = await json<{ balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] }>(`${HORIZON}/accounts/${address}`);
  return (a?.balances ?? [])
    .filter((b) => b.asset_type.startsWith("credit_") && b.asset_code && b.asset_issuer)
    .map((b) => ({ code: b.asset_code!, issuer: b.asset_issuer!, holders: null, domain: null, balance: b.balance }))
    .sort((x, y) => Number(y.balance) - Number(x.balance));
}

/**
 * Koda göre arama. Aynı kodu herkes çıkarabildiği için Horizon'un ihraççı sırasıyla gelen ilk
 * sayfası asıl token'ı içermeyebilir; bu yüzden sıralı bir dizin (stellar.expert) kullanılır.
 */
export async function searchTokens(code: string): Promise<TokenHit[]> {
  const page = await json<{ _embedded: { records: { asset: string; domain?: string; trustlines?: { total?: number } | number[] }[] } }>(
    `${EXPERT}/asset?search=${encodeURIComponent(code)}&sort=rating&order=desc&limit=30`,
  );
  const hits: TokenHit[] = [];
  for (const r of page?._embedded.records ?? []) {
    const m = /^([A-Za-z0-9]{1,12})-(G[A-Z2-7]{55})/.exec(r.asset);
    if (!m || m[1]!.toLowerCase() !== code.toLowerCase()) continue;
    const t = r.trustlines;
    hits.push({ code: m[1]!, issuer: m[2]!, holders: (Array.isArray(t) ? t[0] : t?.total) ?? null, domain: r.domain ?? null });
  }
  return hits.sort((x, y) => (y.holders ?? 0) - (x.holders ?? 0)).slice(0, 5);
}
