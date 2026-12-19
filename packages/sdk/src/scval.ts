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
  | { type: "anyOf"; addresses: string[] };

/** DNF: cümleciklerin VEYA'sı; her cümlecik koşulların VE'si. */
export type Rule = Cond[][];

export type ContentRef =
  | { type: "inline"; sealed: Uint8Array }
  | { type: "blob"; sha256: Uint8Array; size: number };

export interface PolicyView {
  id: string;
  creator: string;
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
  }
}

export function ruleToScVal(rule: Rule): xdr.ScVal {
  return xdr.ScVal.scvVec(rule.map((clause) => xdr.ScVal.scvVec(clause.map(condToScVal))));
}

export function contentToScVal(c: ContentRef): xdr.ScVal {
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
    default:
      throw new Error(`bilinmeyen koşul: ${name}`);
  }
}

const bytes = (b: unknown) => Uint8Array.from(b as Uint8Array);

export function policyFromScVal(id: string, v: xdr.ScVal, opens: number): PolicyView {
  const n = scValToNative(v) as {
    creator: string;
    rule: NativeVariant[][];
    header: Buffer;
    content: NativeVariant;
    note: string;
    created_at: bigint;
    removed: boolean;
  };
  const [ckind, cval] = n.content;
  const content: ContentRef =
    ckind === "Inline"
      ? { type: "inline", sealed: bytes(cval) }
      : {
          type: "blob",
          sha256: bytes((cval as { sha256: Buffer }).sha256),
          size: Number((cval as { size: bigint }).size),
        };
  return {
    id,
    creator: n.creator,
    rule: n.rule.map((clause) => clause.map(condFromNative)),
    header: bytes(n.header),
    content,
    // UTF-8 olmayan not Buffer olarak gelir; metne çevrilmezse sayfa oluşturulamaz.
    note: typeof n.note === "string" ? n.note : new TextDecoder().decode(n.note as Uint8Array),
    createdAt: Number(n.created_at),
    removed: n.removed,
    opens,
  };
}
