// Kuraldaki kötü niyetli bir sözleşme, `request` yetkisinin altına kendi çağrısını
// (ör. okuyucudan transfer) ekletebilir. Böyle bir yetki imzalanmamalı ve sponsorlanmamalı.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { assertPlainAuth, RelayRejected } from "../dist/index.js";

const ENGINE = "CAKXQFO6BRQN655H6ESNU6PRGEIBBEQDY5BHVYOE743R34Y7KVVFDHRE";
const TOKEN = "CAMNCRPBLQO6MPP5HOEWQCG4XLNKOW4BQWR6Q6QJYMXWKYPFLVF2IKEU";
const reader = Keypair.random().publicKey();

const invocation = (contract, fn, subs = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args: [] }),
    ),
    subInvocations: subs,
  });
const entry = (root) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(reader).toScAddress(),
        nonce: xdr.Int64.fromString("1"),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: root,
  });

test("yalnızca Engine çağrısını kapsayan yetki kabul edilir", () => {
  assertPlainAuth([entry(invocation(ENGINE, "request"))], ENGINE);
  assertPlainAuth([], ENGINE);
});

test("alt çağrı (ör. transfer) taşıyan yetki reddedilir", () => {
  const draining = entry(invocation(ENGINE, "request", [invocation(TOKEN, "transfer")]));
  assert.throws(() => assertPlainAuth([draining], ENGINE), RelayRejected);
});

test("başka sözleşmeye verilen yetki reddedilir", () => {
  assert.throws(() => assertPlainAuth([entry(invocation(TOKEN, "transfer"))], ENGINE), RelayRejected);
});
