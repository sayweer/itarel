// SDK uçtan uca testi (testnet). scripts/e2e-testnet.sh çalışan sunucularla çağırır.
// Ortam: ENGINE, REGISTRY, CREATOR_SECRET, READER_SECRET, OUTSIDER_SECRET
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Keypair, TransactionBuilder, authorizeEntry, hash } from "@stellar/stellar-sdk";
import { Itarel, MAX_INLINE, validateRequestTx, vetBySimulation, sponsor, buildActivationTx, buildSponsoredRequest, RelayRejected, Session } from "../dist/index.js";

const PASS = "Test SDF Network ; September 2015";
const env = (k) => process.env[k] ?? (() => { throw new Error(`${k} yok`); })();
const wasm = readFileSync(new URL("../../crypto/wasm/itarel_bg.wasm", import.meta.url));
const it = await Itarel.create(
  { rpcUrl: process.env.ITAREL_RPC_URL ?? "https://soroban-testnet.stellar.org", networkPassphrase: PASS,
    engineId: env("ENGINE"), registryId: env("REGISTRY"), committee: env("COMMITTEE").split(",") },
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
  creator: creator.address, sign: creator.sign, strict: false, rule, note: "sdk testi",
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
const order = [];
const lockedFile = await it.lock({
  creator: creator.address, strict: false, rule: [[{ type: "anyOf", addresses: [reader.address] }]],
  sign: async (x) => { order.push("create"); return creator.sign(x); },
  content: { kind: "file", name: "rapor.bin", mime: "application/octet-stream", data: file },
  authorizeUpload: async () => { order.push("authorize"); },
  uploadBlob: async (ref, data) => { order.push("upload"); blobs.set(ref.policyId, data); },
});
// Yükleme onayı ödemeden önce alınır: sonradan reddedilen onay ölü politika bırakmasın.
assert.deepEqual(order, ["authorize", "create", "upload"]);
// Onay reddedilirse hiçbir şey imzalanmaz, zincire hiçbir şey yazılmaz.
let signedAnything = false;
await assert.rejects(it.lock({
  creator: creator.address, strict: false, rule: [[{ type: "anyOf", addresses: [reader.address] }]],
  sign: async (x) => { signedAnything = true; return creator.sign(x); },
  content: { kind: "file", name: "rapor.bin", mime: "application/octet-stream", data: file },
  authorizeUpload: async () => { throw new Error("reddedildi"); },
  uploadBlob: async () => {},
}), /reddedildi/);
assert.equal(signedAnything, false);
const pf = await it.getPolicy(lockedFile.policyId);
assert.equal(pf.content.type, "blob");
const got = await it.open({
  policyId: lockedFile.policyId, caller: reader.address, sign: reader.sign,
  fetchBlob: async (ref) => blobs.get(ref.policyId),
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

// 3. Sponsorlu açma: ücreti sponsor öder, okuyucunun bakiyesi değişmez.
const relay = { engineIds: [env("ENGINE")], networkPassphrase: PASS, maxFee: 5_000_000 };
const sponsorKey = Keypair.fromSecret(env("CREATOR_SECRET"));
const relaySubmit = async (signed) => {
  const inner = validateRequestTx(signed, relay);
  await vetBySimulation(it.rpc, inner);
  const bump = sponsor(inner, sponsorKey, PASS);
  const sent = await it.rpc.sendTransaction(bump);
  assert.notEqual(sent.status, "ERROR", JSON.stringify(sent.errorResult));
  return it.waitFor(sent.hash);
};
const balance = async (a) => (await it.rpc.getAccount(a)) && (await fetch(`https://horizon-testnet.stellar.org/accounts/${a}`).then((r) => r.json())).balances.find((b) => b.asset_type === "native").balance;
const before = await balance(reader.address);
const relayed = await it.open({ policyId: locked.policyId, caller: reader.address, sign: reader.sign, submit: relaySubmit });
assert.equal(new TextDecoder().decode(relayed.content.data), text);
assert.equal(await balance(reader.address), before);
ok(`sponsorlu açma: okuyucu bakiyesi değişmedi (${before} XLM)`);

// Sponsor yalnızca Engine'in request çağrısını, çağıranın kendi adına öder.
const removeXdr = await it.buildRemoveTx(creator.address, locked.policyId);
const removeSigned = await creator.sign(removeXdr);
assert.throws(() => validateRequestTx(removeSigned, relay), /wrong_function/);
const s2 = new Session();
const reqXdr = await it.buildRequestTx(reader.address, locked.policyId, s2.publicKey(), 0);
assert.throws(() => validateRequestTx(reqXdr, relay), /unsigned/);
assert.throws(() => validateRequestTx(reqXdr, { ...relay, engineIds: [env("REGISTRY")] }), RelayRejected);
ok("sponsor yanlış işlemleri reddetti (remove, imzasız, başka sözleşme)");

// 4. Hiç XLM'i olmayan yeni cüzdan: sponsor hesabı 0 XLM ile açar, okuyucu ücretsiz açar.
const fresh = Keypair.random();
const freshSigner = { address: fresh.publicKey(), sign: async (x) => { const t = TransactionBuilder.fromXDR(x, PASS); t.sign(fresh); return t.toXDR(); } };
const forFresh = await it.lock({
  creator: creator.address, sign: creator.sign, strict: false, rule: [[{ type: "anyOf", addresses: [fresh.publicKey()] }]],
  content: { kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode("yeni cüzdana hoş geldin") },
});
const actXdr = buildActivationTx(await it.rpc.getAccount(sponsorKey.publicKey()), fresh.publicKey(), sponsorKey, PASS);
await it.submitDirect(await freshSigner.sign(actXdr));
const freshOpened = await it.open({ policyId: forFresh.policyId, caller: fresh.publicKey(), sign: freshSigner.sign, submit: relaySubmit });
assert.equal(new TextDecoder().decode(freshOpened.content.data), "yeni cüzdana hoş geldin");
assert.equal(await balance(fresh.publicKey()), "0.0000000");
ok("0 XLM'lik yeni cüzdan: sponsorlu etkinleştirme + sponsorlu açma");

// İmzalı, geçerli görünen ama artık zincirde başarısız olacak istek: sponsor ödemez.
const stale = await freshSigner.sign(await it.buildRequestTx(fresh.publicKey(), forFresh.policyId, new Session().publicKey(), 0));
await it.submitDirect(await creator.sign(await it.buildRemoveTx(creator.address, forFresh.policyId)));
await assert.rejects(vetBySimulation(it.rpc, validateRequestTx(stale, relay)), /contract_2/);
ok("başarısız olacak istek simülasyonda reddedildi, sponsor ödemedi");

// Yetki girdisi yolu: işlemin kaynağı sponsor, okuyucu yalnızca yetki imzalar.
{
  const readerKp = Keypair.fromSecret(env("READER_SECRET"));
  const outsiderKp = Keypair.fromSecret(env("OUTSIDER_SECRET"));
  let lastSig;
  const authSigner = (kp) => async (preimageXdr) => (lastSig = kp.sign(hash(Buffer.from(preimageXdr, "base64"))));
  const viaSponsor = (tamper) => async (req) => {
    const tx = await buildSponsoredRequest(it.rpc, relay, sponsorKey, tamper ? tamper(req) : req);
    const sent = await it.rpc.sendTransaction(tx);
    assert.notEqual(sent.status, "ERROR");
    return it.waitFor(sent.hash);
  };
  const lk = await it.lock({ creator: creator.address, sign: creator.sign, strict: false, note: "auth entry",
    rule: [[{ type: "anyOf", addresses: [reader.address] }]],
    content: { kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode("yetki girdisiyle açıldı") } });
  const before = await balance(reader.address);
  const open = (signer, tamper) => it.open({ policyId: lk.policyId, caller: reader.address, sign: reader.sign,
    sponsored: { sponsor: sponsorKey.publicKey(), signAuthEntry: authSigner(signer), submit: viaSponsor(tamper) } });
  const got = await open(readerKp);
  assert.equal(new TextDecoder().decode(got.content.data), "yetki girdisiyle açıldı");
  assert.equal(await balance(reader.address), before);
  ok("yetki girdisiyle sponsorlu açma: okuyucu işlem imzalamadı, bakiyesi değişmedi");

  await assert.rejects(open(outsiderKp));
  await assert.rejects(open(readerKp, (r) => ({ ...r, sessionPk: "ab".repeat(48) })), /auth_wrong_call/);
  await assert.rejects(open(readerKp, (r) => ({ ...r, caller: outsider.address })), /auth_not_caller/);
  // İmza baytları bozulursa sunucudaki simülasyon reddetmeli (sponsor ödemez).
  await assert.rejects(open(readerKp, (r) => {
    const b = Buffer.from(r.auth, "base64"); b[b.indexOf(lastSig) + 7] ^= 1; return { ...r, auth: b.toString("base64") };
  }), /simulation_failed/);
  ok("sahte yetki, değiştirilmiş oturum anahtarı, başka çağıran ve bozuk imza reddedildi");

  // Aynı okuyucu hemen yeniden açar: yeni oturum anahtarı, sunucular eski Grant'i vermemeli.
  const again = await open(readerKp);
  assert.equal(new TextDecoder().decode(again.content.data), "yetki girdisiyle açıldı");
  ok("arka arkaya ikinci açma da çalıştı (oturum anahtarı sunucuda denetlendi)");

  // Aylarca geçerli bir yetki sponsora fazladan kira ödetir: reddedilmeli.
  const spk = new Session().publicKey();
  const { entry, validUntil } = await it.buildRequestAuth(reader.address, lk.policyId, spk, 0, sponsorKey.publicKey());
  const longLived = await authorizeEntry(entry, readerKp, validUntil + 1_000_000, PASS);
  await assert.rejects(
    buildSponsoredRequest(it.rpc, relay, sponsorKey, { policy: lk.policyId, caller: reader.address,
      sessionPk: Buffer.from(spk).toString("hex"), clause: 0, auth: longLived.toXDR("base64") }),
    /auth_expiry_too_far/,
  );
  // Ücret alanı düşük yazılmış ama kaynak ücreti tavanı aşan işlem de reddedilmeli.
  const cheapLooking = await reader.sign(await it.buildRequestTx(reader.address, lk.policyId, spk, 0));
  assert.throws(() => validateRequestTx(cheapLooking, { ...relay, maxFee: 5000 }), /fee_too_high/);
  ok("uzun ömürlü yetki ve tavanı aşan kaynak ücreti reddedildi");
}

// Bağlayıcı kilit: yazar kuralın üstünde değildir; sponsorlu yol da aynı kurala bağlıdır.
{
  const lk = await it.lock({ creator: creator.address, sign: creator.sign, strict: true,
    rule: [[{ type: "anyOf", addresses: [reader.address] }]],
    content: { kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode("teslim edildi") } });
  assert.equal((await it.getPolicy(lk.policyId)).strict, true);
  await assert.rejects(it.open({ policyId: lk.policyId, caller: creator.address, sign: creator.sign }), { code: "not_allowed" });
  await assert.rejects(it.buildRequestTx(creator.address, lk.policyId, new Session().publicKey(), 0), { code: "contract_3" });
  await assert.rejects(it.buildRemoveTx(creator.address, lk.policyId), { code: "contract_9" });
  const got = await it.open({ policyId: lk.policyId, caller: reader.address, sign: reader.sign });
  assert.equal(new TextDecoder().decode(got.content.data), "teslim edildi");
  ok("bağlayıcı kilit: yazar erken açamadı, geri çekemedi; okuyucu açtı");
}

const after = await it.getPolicy(locked.policyId);
ok(`açılış sayacı: ${after.opens}`);
