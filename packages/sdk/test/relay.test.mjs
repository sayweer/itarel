// Yetki girdisi olmayan istek zincirde düşer ama ücretini sponsor öder; sponsorlanmamalı.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Keypair, Networks, Operation, TransactionBuilder, xdr, Address } from "@stellar/stellar-sdk";
import { requestArgs, validateRequestTx } from "../dist/index.js";

const ENGINE = "CAKXQFO6BRQN655H6ESNU6PRGEIBBEQDY5BHVYOE743R34Y7KVVFDHRE";
const reader = Keypair.random();
const policy = { engineIds: [ENGINE], networkPassphrase: Networks.TESTNET, maxFee: 1_000_000 };

const signed = (count) => {
  const args = requestArgs("11".repeat(32), reader.publicKey(), "22".repeat(48), 0);
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(ENGINE).toScAddress(), functionName: "request", args }),
      ),
      subInvocations: [],
    }),
  });
  const tx = new TransactionBuilder(new Account(reader.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: ENGINE, function: "request", args, auth: Array(count).fill(entry) }))
    .setTimeout(60)
    .build();
  tx.sign(reader);
  return tx.toXDR();
};

test("tek yetki girdili istek kabul edilir", () => {
  validateRequestTx(signed(1), policy);
});

test("yetkisiz ya da fazladan yetkili istek sponsorlanmaz", () => {
  assert.throws(() => validateRequestTx(signed(0), policy), /one_auth_only/);
  assert.throws(() => validateRequestTx(signed(2), policy), /one_auth_only/);
});
