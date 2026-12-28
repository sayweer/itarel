// Hazır köprüler: başka projelerin sözleşmelerini `allows` koşuluna çeviren yardımcılar.

import { StrKey } from "@stellar/stellar-sdk";
import type { Cond } from "./scval.js";

/**
 * Trustless Work emaneti karar verir: ödeme çıkınca alıcı (`approver`), anlaşmazlıkta ve
 * sonrasında hakem (`dispute_resolver`) açar. Aşamalı emanette `milestone` aşama sırasıdır.
 *
 * Dosyayı emanete para girdikten SONRA kilitleyin: rolleri platform o ana kadar değiştirebilir.
 */
export function trustlessWork(gateId: string, escrowId: string, milestone?: number): Cond {
  if (!StrKey.isValidContract(escrowId)) throw new Error("Emanet adresi C… ile başlayan bir sözleşme olmalı.");
  if (milestone !== undefined && !(Number.isInteger(milestone) && milestone >= 0 && milestone < 2 ** 32)) {
    throw new Error("Aşama sırası 0 ya da daha büyük bir tam sayı olmalı.");
  }
  const item = new Uint8Array(milestone === undefined ? 56 : 60);
  item.set(new TextEncoder().encode(escrowId));
  if (milestone !== undefined) new DataView(item.buffer).setUint32(56, milestone);
  return { type: "allows", contract: gateId, item };
}
