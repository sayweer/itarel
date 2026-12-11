// Yükleme yetkisi: yazar, asla ağa gönderilemeyecek bir işlem imzalar (sıra numarası 1;
// gerçek hesapların sırası çok daha büyüktür). İşlem politika kimliğini ve kısa bir
// geçerlilik süresi taşır. Her cüzdan işlem imzalayabildiği için mesaj imzalama
// (SEP-53) desteği gerekmez.

import { Account, BASE_FEE, FeeBumpTransaction, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";

const NAME = "itarel-upload";
const VALID_SECONDS = 300;
const SKEW_SECONDS = 600;

export function buildUploadChallenge(creator: string, policyId: string, networkPassphrase: string): string {
  return new TransactionBuilder(new Account(creator, "0"), { fee: BASE_FEE, networkPassphrase })
    .addOperation(Operation.manageData({ name: NAME, value: Buffer.from(policyId, "hex") }))
    .setTimeout(VALID_SECONDS)
    .build()
    .toXDR();
}

/** Geçerliyse sessiz döner, değilse neden ile hata atar. */
export function verifyUploadChallenge(
  signedXdr: string,
  expect: { policyId: string; creator: string; networkPassphrase: string; nowSeconds?: number },
): void {
  const fail = (why: string): never => {
    throw new Error(`challenge_${why}`);
  };
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, expect.networkPassphrase);
  } catch {
    return fail("bad_xdr");
  }
  if (tx instanceof FeeBumpTransaction) return fail("bad_xdr");
  if (tx.source !== expect.creator) fail("wrong_source");
  if (tx.sequence !== "1") fail("submittable");
  if (tx.operations.length !== 1) fail("bad_ops");
  const op = tx.operations[0]!;
  if (op.type !== "manageData" || op.name !== NAME || !op.value) fail("bad_ops");
  if (op.type === "manageData" && Buffer.from(op.value!).toString("hex") !== expect.policyId) fail("wrong_policy");
  const now = expect.nowSeconds ?? Math.floor(Date.now() / 1000);
  const max = Number(tx.timeBounds?.maxTime ?? 0);
  // İstemcinin saati kayık olabilir ve ikinci cüzdan onayı zaman alır: iki yönde 10 dakika
  // pay bırakılır. İmza yalnızca yüklemeye yarar ve tek politikaya bağlıdır.
  if (!(max > now - SKEW_SECONDS && max <= now + VALID_SECONDS + SKEW_SECONDS)) fail("expired");
  const kp = Keypair.fromPublicKey(expect.creator);
  const hash = tx.hash();
  const signed = tx.signatures.some((s) => {
    try {
      return kp.verify(hash, Buffer.from(s.signature.toBytes()));
    } catch {
      return false;
    }
  });
  if (!signed) fail("bad_signature");
}
