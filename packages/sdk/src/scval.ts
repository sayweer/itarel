// Engine sözleşmesinin türlerini ScVal'e çevirme ve geri okuma.
// `#[contracttype]` kodlaması: tuple enum varyantı `Vec[Symbol(ad), alanlar…]`,
// struct ise alan adına göre sıralı `Map`.

import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";

export type Cond =
  | { type: "timeAfter"; at: number }
  | { type: "timeBefore"; at: number }
  | { type: "balance"; token: string; min: bigint }
  | { type: "authorized"; token: string }
  | { type: "role"; contract: string; role: string }
  | { type: "anyOf"; addresses: string[] }
  /**
   * Kararı uygulamanın sözleşmesi verir: `can_open(caller, policy, item) -> bool`.
   * `item` (en çok 64 bayt) neyin sorulduğunu söyler: iş numarası, emanet adresi…
   */
  | { type: "allows"; contract: string; item: Uint8Array };

/** DNF: cümleciklerin VEYA'sı; her cümlecik koşulların VE'si. */
export type Rule = Cond[][];

/**
 * Kuralın en erken sağlanabileceği an (unix saniye). Zaman koşulu olmayan tek bir yol bile
 * varsa 0'dır: o yoldan hemen açılabilir. Kutuya parça kilitlemeden önce buna bakın.
 */
export function earliestOpen(rule: Rule): number {
  return Math.min(...rule.map((clause) => Math.max(0, ...clause.map((c) => (c.type === "timeAfter" ? c.at : 0)))));
}

export type ContentRef =
  | { type: "inline"; sealed: Uint8Array }
  | { type: "blob"; sha256: Uint8Array; size: number }
  /** İçeriksiz politika: parçalar başka yerde durur, hepsi bu kurala kilitlidir. */
  | { type: "box" };

export interface PolicyView {
  id: string;
  /** Politikanın kayıtlı olduğu Engine sözleşmesi; açma ve kaldırma buraya gider. */
  engineId: string;
  creator: string;
  /** Kural yazarı da bağlar: erken açamaz, kaldıramaz. Eski (v2) politikalarda hep `false`. */
  strict: boolean;
  rule: Rule;
  header: Uint8Array;
  content: ContentRef;
  note: string;
  createdAt: number;
  removed: boolean;
  /** Sayılan açılışlar (yazarın kendi açışları hariç); zincirde ayrı bir kayıtta durur. */
  opens: number;
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const u64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
const addr = (a: string) => new Address(a).toScVal();
const variant = (name: string, ...fields: xdr.ScVal[]) => xdr.ScVal.scvVec([sym(name), ...fields]);

export function condToScVal(c: Cond): xdr.ScVal {
  switch (c.type) {
    case "timeAfter":
      return variant("TimeAfter", u64(c.at));
    case "timeBefore":
      return variant("TimeBefore", u64(c.at));
    case "balance":
      return variant("Balance", addr(c.token), nativeToScVal(c.min, { type: "i128" }));
    case "authorized":
      return variant("Authorized", addr(c.token));
    case "role":
      return variant("Role", addr(c.contract), sym(c.role));
    case "anyOf":
      return variant("AnyOf", xdr.ScVal.scvVec(c.addresses.map(addr)));
    case "allows":
      return variant("Allows", addr(c.contract), xdr.ScVal.scvBytes(Buffer.from(c.item)));
  }
}

export function ruleToScVal(rule: Rule): xdr.ScVal {
  return xdr.ScVal.scvVec(rule.map((clause) => xdr.ScVal.scvVec(clause.map(condToScVal))));
}

export function contentToScVal(c: ContentRef): xdr.ScVal {
  if (c.type === "box") return variant("Box");
  if (c.type === "inline") return variant("Inline", xdr.ScVal.scvBytes(Buffer.from(c.sealed)));
  return variant(
    "Blob",
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: sym("sha256"), val: xdr.ScVal.scvBytes(Buffer.from(c.sha256)) }),
      new xdr.ScMapEntry({ key: sym("size"), val: u64(c.size) }),
    ]),
  );
}

type NativeVariant = [string, ...unknown[]];

function condFromNative(v: NativeVariant): Cond {
  const [name, a, b] = v;
  switch (name) {
    case "TimeAfter":
      return { type: "timeAfter", at: Number(a) };
    case "TimeBefore":
      return { type: "timeBefore", at: Number(a) };
    case "Balance":
      return { type: "balance", token: String(a), min: BigInt(b as bigint) };
    case "Authorized":
      return { type: "authorized", token: String(a) };
    case "Role":
      return { type: "role", contract: String(a), role: String(b) };
    case "AnyOf":
      return { type: "anyOf", addresses: (a as string[]).map(String) };
    case "Allows":
      return { type: "allows", contract: String(a), item: bytes(b) };
    default:
      throw new Error(`bilinmeyen koşul: ${name}`);
  }
}

function contentFromNative([kind, value]: NativeVariant): ContentRef {
  switch (kind) {
    case "Inline":
      return { type: "inline", sealed: bytes(value) };
    case "Blob": {
      const { sha256, size } = value as { sha256: Buffer; size: bigint };
      return { type: "blob", sha256: bytes(sha256), size: Number(size) };
    }
    case "Box":
      return { type: "box" };
    default:
      throw new Error(`bilinmeyen içerik: ${kind}`);
  }
}

const bytes = (b: unknown) => Uint8Array.from(b as Uint8Array);

/** Engine v2 ve v3 kayıtlarını okur (v2'de `strict` alanı yoktur). */
export function policyFromScVal(id: string, engineId: string, v: xdr.ScVal, opens: number): PolicyView {
  const n = scValToNative(v) as {
    creator: string;
    strict?: boolean;
    rule: NativeVariant[][];
    header: Buffer;
    content: NativeVariant;
    note: string;
    created_at: bigint;
    removed: boolean;
  };
  return {
    id,
    engineId,
    creator: n.creator,
    strict: n.strict ?? false,
    rule: n.rule.map((clause) => clause.map(condFromNative)),
    header: bytes(n.header),
    content: contentFromNative(n.content),
    // UTF-8 olmayan not Buffer olarak gelir; metne çevrilmezse sayfa oluşturulamaz.
    note: typeof n.note === "string" ? n.note : new TextDecoder().decode(n.note as Uint8Array),
    createdAt: Number(n.created_at),
    removed: n.removed,
    opens,
  };
}
