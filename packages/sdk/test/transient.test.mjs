// Geçici ağ hataları: "şartı sağlamıyorsun" ya da "sunucu yok" diye gösterilmemeli.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, nativeToScVal, StrKey } from "@stellar/stellar-sdk";
import { Itarel, ItarelError } from "../dist/index.js";

const contract = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const caller = Keypair.random().publicKey();
const policyId = "ab".repeat(32);
const sdkWith = (simulate) => {
  const sdk = Itarel.connect({ rpcUrl: "https://rpc.invalid", networkPassphrase: "Test SDF Network ; September 2015", engineId: contract(1), registryId: contract(2) });
  sdk.rpc.getLatestLedger = async () => ({ closeTime: "1900000000" });
  sdk.simulate = simulate;
  return sdk;
};

const asks = [
  { type: "balance", token: contract(3), min: 5n },
  { type: "authorized", token: contract(3) },
  { type: "role", contract: contract(4), role: "member" },
  { type: "allows", contract: contract(5), item: new Uint8Array([1]) },
];

test("explainRule: ağ hatası koşul sağlanmadı diye gösterilmez", async () => {
  // Ortak RPC yoğunken SDK'ya düz nesne olarak gelir.
  const sdk = sdkWith(async () => Promise.reject({ code: -32004, message: "preflight queue full; retry later" }));
  for (const cond of asks) await assert.rejects(sdk.explainRule([[cond]], caller, policyId), { code: -32004 }, cond.type);
});

test("explainRule: sözleşmenin hatası sağlanmadı sayılır, yanıtı okunur", async () => {
  const broken = sdkWith(async () => Promise.reject(new ItarelError("simulation", "Error(WasmVm, MissingValue)")));
  const [clause] = await broken.explainRule([asks], caller, policyId);
  assert.deepEqual(clause.map((s) => s.met), [false, false, false, false]);
  const rich = sdkWith(async () => nativeToScVal(7n, { type: "i128" }));
  assert.deepEqual(await rich.explainRule([[asks[0]]], caller, policyId), [[{ cond: asks[0], met: true, balance: 7n }]]);
});

test("askServer: hız sınırına takılan sunucu elenmez, yeniden sorulur", async (t) => {
  const answers = [[429, { error: "rate_limited" }], [200, { key_id: "k", c1: "01", c2: "02" }]];
  t.mock.method(globalThis, "fetch", async () => {
    const [status, body] = answers.shift();
    return Response.json(body, { status });
  });
  const server = { url: "https://ks.example", keyId: "k" };
  const share = await sdkWith().askServer(server, { engineId: contract(1), id: policyId }, caller, "00");
  assert.equal(share.c1, "01");
  assert.equal(answers.length, 0);
});
