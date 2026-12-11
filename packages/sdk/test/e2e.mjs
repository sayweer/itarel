// SDK uçtan uca testi (testnet). scripts/e2e-testnet.sh çalışan sunucularla çağırır.
// Ortam: ENGINE, REGISTRY, CREATOR_SECRET, READER_SECRET, OUTSIDER_SECRET
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { Itarel, MAX_INLINE } from "../dist/index.js";

const PASS = "Test SDF Network ; September 2015";
const env = (k) => process.env[k] ?? (() => { throw new Error(`${k} yok`); })();
const wasm = readFileSync(new URL("../../crypto/wasm/itarel_bg.wasm", import.meta.url));
const it = await Itarel.create(
  { rpcUrl: process.env.ITAREL_RPC_URL ?? "https://soroban-testnet.stellar.org", networkPassphrase: PASS,
    engineId: env("ENGINE"), registryId: env("REGISTRY") },
  wasm,
);
const signer = (secret) => {
  const kp = Keypair.fromSecret(secret);
  return { address: kp.publicKey(), sign: async (x) => { const t = TransactionBuilder.fromXDR(x, PASS); t.sign(kp); return t.toXDR(); } };
};
const creator = signer(env("CREATOR_SECRET"));
const reader = signer(env("READER_SECRET"));
const outsider = signer(env("OUTSIDER_SECRET"));
const ok = (m) => console.log(`  \x1b[32m✓ ${m}\x1b[0m`);

const servers = await it.servers(0);
assert.ok(servers.length >= 3);
ok(`Registry'den ${servers.length} sunucu okundu`);

// 1. Metin, iki cümlecikli kural (okuyucu VEYA gelecekteki bir tarih).
const rule = [
  [{ type: "anyOf", addresses: [reader.address] }],
  [{ type: "timeAfter", at: Math.floor(Date.now() / 1000) + 86400 * 365 }],
];
const text = `SDK e2e ${Date.now()}: çatı katı anahtarı saksının altında`;
const locked = await it.lock({
  creator: creator.address, sign: creator.sign, rule, note: "sdk testi",
  content: { kind: "text", name: "", mime: "text/plain;charset=utf-8", data: new TextEncoder().encode(text) },
});
ok(`kilitlendi ${locked.policyId.slice(0, 16)}…`);
const policy = await it.getPolicy(locked.policyId);
assert.equal(policy.creator, creator.address);
assert.equal(policy.rule.length, 2);
assert.equal(policy.rule[0][0].type, "anyOf");
assert.equal(policy.note, "sdk testi");
ok("yerel policy_id sözleşmeyle aynı, kural geri okundu");

assert.equal(await it.pickClause(policy, outsider.address), null);
assert.equal(await it.pickClause(policy, reader.address), 0);
ok("kural seçimi: yabancı null, okuyucu 0");

const opened = await it.open({ policyId: locked.policyId, caller: reader.address, sign: reader.sign });
assert.equal(new TextDecoder().decode(opened.content.data), text);
ok(`okuyucu açtı: "${new TextDecoder().decode(opened.content.data)}"`);

await assert.rejects(it.open({ policyId: locked.policyId, caller: outsider.address, sign: outsider.sign }), /şartını sağlamıyor/);
ok("yabancı açamadı");

// 2. Blob yolu: 4 KB'den büyük dosya zincir dışında, özeti zincirde.
const blobs = new Map();
const file = randomBytes(MAX_INLINE * 3);
const lockedFile = await it.lock({
  creator: creator.address, sign: creator.sign, rule: [[{ type: "anyOf", addresses: [reader.address] }]],
  content: { kind: "file", name: "rapor.bin", mime: "application/octet-stream", data: file },
  uploadBlob: async (sha, data) => { blobs.set(sha, data); },
});
const pf = await it.getPolicy(lockedFile.policyId);
assert.equal(pf.content.type, "blob");
const got = await it.open({
  policyId: lockedFile.policyId, caller: reader.address, sign: reader.sign,
  fetchBlob: async (sha) => blobs.get(sha),
});
assert.equal(got.content.name, "rapor.bin");
assert.deepEqual(Buffer.from(got.content.data), file);
ok(`blob yolu: ${file.length} baytlık dosya zincir dışından açıldı`);

// Değiştirilmiş blob reddedilir.
await assert.rejects(
  it.open({ policyId: lockedFile.policyId, caller: reader.address, sign: reader.sign,
    fetchBlob: async () => randomBytes(10) }),
  /özetle uyuşmuyor/,
);
ok("değiştirilmiş blob reddedildi");

const after = await it.getPolicy(locked.policyId);
ok(`açılış sayacı: ${after.opens}`);
