// Hazır köprüler: başka projelerin sözleşmelerini `allows` koşuluna çeviren yardımcılar.

import { Address, Contract, hash, nativeToScVal, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { ItarelError, type Itarel } from "./index.js";
import type { Cond } from "./scval.js";

/** Trustless Work anlaşmasının, dosyanın kime açılacağını ve paranın nereye gideceğini belirleyen şartları. */
export interface EscrowTerms {
  /**
   * Emanet sözleşmesinin kod (wasm) özeti, hex. Platformunuzun dağıttığı gerçek Trustless Work
   * sürümünün özetini yazın; emanetten okuyup buraya koymayın. Alıcı, aynı şartları gösteren
   * kendi sözleşmesini "emanet" diye sunabilir.
   */
  code: string;
  /** Alıcı: ödeme çıkınca dosyayı o açar. */
  approver: string;
  /** Hakem: anlaşmazlıkta ve sonrasında dosyayı o açar. */
  disputeResolver: string;
  /** Paranın gideceği hesap. */
  receiver: string;
  receiverMemo?: number;
  /** Token'ın en küçük birimiyle. Aşamalı emanette aşamanın tutarı. */
  amount: bigint;
  token: string;
  /** Emaneti kuran platform. Bakiye sıfırken kaydı o değiştirebilir; aşamalıda ona güvenilir. */
  platform: string;
  /** Platformun payı, on binde. */
  platformFee: number;
}

const NO_STAGE = 0xffffffff;

/** Köprünün `Terms` yapısı: alanlar ada göre sıralı. */
function termsToScVal(t: EscrowTerms): xdr.ScVal {
  const who = (a: string) => new Address(a).toScVal();
  const fields: [string, xdr.ScVal][] = [
    ["amount", nativeToScVal(t.amount, { type: "i128" })],
    ["approver", who(t.approver)],
    ["code", xdr.ScVal.scvBytes(Buffer.from(t.code, "hex"))],
    ["dispute_resolver", who(t.disputeResolver)],
    ["platform", who(t.platform)],
    ["platform_fee", xdr.ScVal.scvU32(t.platformFee)],
    ["receiver", who(t.receiver)],
    ["receiver_memo", xdr.ScVal.scvU32(t.receiverMemo ?? 0)],
    ["token", who(t.token)],
  ];
  return xdr.ScVal.scvMap(fields.map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })));
}

/** Kuraldaki başvuru: emanetin kimliği ‖ aşama ‖ şartların özeti. Biçimi köprü sözleşmesi belirler. */
export function escrowItem(escrow: string, terms: EscrowTerms, milestone?: number): Uint8Array {
  const stage = Buffer.alloc(4);
  stage.writeUInt32BE(milestone ?? NO_STAGE);
  const digest = hash(Buffer.from(termsToScVal(terms).toXDR())).subarray(0, 28);
  return Uint8Array.from(Buffer.concat([StrKey.decodeContract(escrow), stage, digest]));
}

/**
 * Trustless Work emaneti karar verir: ödeme çıkınca alıcı, anlaşmazlıkta ve sonrasında hakem
 * açar. Aşamalı emanette `milestone` aşama sırasıdır.
 *
 * `terms` satıcının kabul ettiği anlaşmadır ve kural yalnızca ondan hesaplanır: yalan söyleyen
 * bir RPC dosyayı başka bir anlaşmaya bağlayamaz. Zincirdeki emanet farklıysa `terms_changed`
 * fırlatılır, çünkü o dosya hiç kimseye açılmazdı. Platform emaneti sonradan değiştirirse de
 * açılmaz; bunun nasıl önleneceği docs/integrate.md içindedir.
 *
 * Emanet daha önce ödenmiş ya da tartışılmışsa `escrow_used`, parası eksikse `escrow_unfunded`
 * fırlatılır. Kod özeti bunları göstermez: alıcı "ödendi" yazılmış bir kaydı sonradan gerçek
 * koda yükseltebilir. Bu iki denetim, kullandığınız RPC'nin doğru söylemesine dayanır.
 */
export async function trustlessWork(
  itarel: Itarel,
  opts: { gate: string; escrow: string; milestone?: number; terms: EscrowTerms },
): Promise<Cond> {
  const { gate, escrow, milestone, terms } = opts;
  if (!StrKey.isValidContract(escrow)) throw new ItarelError("bad_escrow", "Emanet adresi C… ile başlayan bir sözleşme olmalı.");
  if (!/^[0-9a-f]{64}$/i.test(terms.code)) throw new ItarelError("bad_escrow", "`terms.code` 32 baytlık kod özeti olmalı (hex).");
  if (milestone !== undefined && !(Number.isInteger(milestone) && milestone >= 0 && milestone < NO_STAGE)) {
    throw new ItarelError("bad_escrow", "Aşama sırası 0 ya da daha büyük bir tam sayı olmalı.");
  }
  if (milestone !== undefined && terms.platform === terms.approver) {
    throw new ItarelError("bad_escrow", "Aşamalı emanette platform ile alıcı aynı olamaz: alıcı ödemeden dosyayı açabilir.");
  }
  const found = await itarel.simulate(new Contract(gate), "state", [
    new Address(escrow).toScVal(),
    milestone === undefined ? xdr.ScVal.scvVoid() : xdr.ScVal.scvU32(milestone),
  ]);
  const flat = (v: xdr.ScVal) =>
    Object.entries(scValToNative(v) as Record<string, unknown>).map(([k, x]) => [k, x instanceof Uint8Array ? Buffer.from(x).toString("hex") : x] as const);
  const agreed = new Map(flat(termsToScVal(terms)));
  const part = (name: string): xdr.ScVal => {
    const hit = found.type === "scvMap" ? found.map?.find((e) => e.key.type === "scvSymbol" && e.key.sym.toString() === name) : undefined;
    if (!hit) throw new ItarelError("bad_escrow", "Köprü sözleşmesi emanetin durumunu bildirmiyor.");
    return hit.val;
  };
  const wrong = flat(part("terms")).filter(([k, v]) => agreed.get(k) !== v).map(([k]) => k);
  if (wrong.length) throw new ItarelError("terms_changed", `Emanet anlaşılandan farklı: ${wrong.join(", ")}`);
  if (scValToNative(part("untouched")) !== true) {
    throw new ItarelError("escrow_used", "Bu emanet daha önce ödenmiş ya da tartışılmış; dosya hemen açılabilirdi.");
  }
  if ((scValToNative(part("held")) as bigint) < (scValToNative(part("due")) as bigint)) {
    throw new ItarelError("escrow_unfunded", "Emanetin parası henüz tamamlanmamış.");
  }
  return { type: "allows", contract: gate, item: escrowItem(escrow, terms, milestone) };
}
