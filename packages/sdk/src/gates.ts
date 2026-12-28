// Hazır köprüler: başka projelerin sözleşmelerini `allows` koşuluna çeviren yardımcılar.

import { Address, Contract, nativeToScVal, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { ItarelError, type Itarel } from "./index.js";
import type { Cond } from "./scval.js";

/** Trustless Work anlaşmasının, dosyanın kime açılacağını ve paranın nereye gideceğini belirleyen şartları. */
export interface EscrowTerms {
  /** Alıcı: ödeme çıkınca dosyayı o açar. */
  approver: string;
  /** Hakem: anlaşmazlıkta ve sonrasında dosyayı o açar. */
  disputeResolver: string;
  /** Paranın gideceği hesap. */
  receiver: string;
  /** Token'ın en küçük birimiyle. Aşamalı emanette aşamanın tutarı. */
  amount: bigint;
  token: string;
  /** Platformun payı, on binde. */
  platformFee: number;
}

/**
 * Trustless Work emaneti karar verir: ödeme çıkınca alıcı, anlaşmazlıkta ve sonrasında hakem
 * açar. Aşamalı emanette `milestone` aşama sırasıdır.
 *
 * `terms` satıcının kabul ettiği anlaşmadır. Zincirdeki emanet bundan farklıysa `terms_changed`
 * fırlatılır. Kural bu şartlara bağlanır: platform emaneti sonradan değiştirirse dosya kimseye
 * açılmaz. Bu yüzden alıcı, ödemeden sonra dosyayı bekletmeden açmalıdır.
 */
export async function trustlessWork(
  itarel: Itarel,
  opts: { gate: string; escrow: string; milestone?: number; terms: EscrowTerms },
): Promise<Cond> {
  const { gate, escrow, milestone, terms } = opts;
  if (!StrKey.isValidContract(escrow)) throw new ItarelError("bad_escrow", "Emanet adresi C… ile başlayan bir sözleşme olmalı.");
  if (milestone !== undefined && !(Number.isInteger(milestone) && milestone >= 0 && milestone < 50)) {
    throw new ItarelError("bad_escrow", "Aşama sırası 0 ile 49 arasında bir tam sayı olmalı.");
  }
  const got = scValToNative(
    await itarel.simulate(new Contract(gate), "terms", [
      new Address(escrow).toScVal(),
      milestone === undefined ? xdr.ScVal.scvVoid() : nativeToScVal(milestone, { type: "u32" }),
    ]),
  ) as { [k in "approver" | "dispute_resolver" | "receiver" | "token"]: string } & { amount: bigint; platform_fee: number; item: Uint8Array };
  const pairs: [keyof EscrowTerms, unknown][] = [
    ["approver", got.approver],
    ["disputeResolver", got.dispute_resolver],
    ["receiver", got.receiver],
    ["amount", got.amount],
    ["token", got.token],
    ["platformFee", got.platform_fee],
  ];
  const wrong = pairs.filter(([k, v]) => terms[k] !== v).map(([k]) => k);
  if (wrong.length) throw new ItarelError("terms_changed", `Emanet anlaşılandan farklı: ${wrong.join(", ")}`);
  return { type: "allows", contract: gate, item: Uint8Array.from(got.item) };
}
