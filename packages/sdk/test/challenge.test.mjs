// Yükleme yetkisi işleminin çevrimdışı testi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { buildUploadChallenge, verifyUploadChallenge } from "../dist/index.js";

const PASS = "Test SDF Network ; September 2015";
const policyId = "ab".repeat(32);
const signWith = (kp, xdr) => {
  const t = TransactionBuilder.fromXDR(xdr, PASS);
  t.sign(kp);
  return t.toXDR();
};

test("yazarın imzası kabul edilir, diğerleri reddedilir", () => {
  const creator = Keypair.random();
  const other = Keypair.random();
  const xdr = buildUploadChallenge(creator.publicKey(), policyId, PASS);
  const expect = { policyId, creator: creator.publicKey(), networkPassphrase: PASS };

  verifyUploadChallenge(signWith(creator, xdr), expect);
  assert.throws(() => verifyUploadChallenge(xdr, expect), /bad_signature/);
  assert.throws(() => verifyUploadChallenge(signWith(other, xdr), expect), /bad_signature/);
  assert.throws(
    () => verifyUploadChallenge(signWith(creator, xdr), { ...expect, policyId: "cd".repeat(32) }),
    /wrong_policy/,
  );
  assert.throws(
    () => verifyUploadChallenge(signWith(creator, xdr), { ...expect, creator: other.publicKey() }),
    /wrong_source/,
  );
  assert.throws(
    () => verifyUploadChallenge(signWith(creator, xdr), { ...expect, nowSeconds: Math.floor(Date.now() / 1000) + 3600 }),
    /expired/,
  );
  assert.throws(
    () => verifyUploadChallenge(signWith(creator, xdr), { ...expect, networkPassphrase: "Public Global Stellar Network ; September 2015" }),
  );
});
