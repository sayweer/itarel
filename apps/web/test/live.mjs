// Canlı site testi (testnet): tarayıcı kodunun yaptığını Node'dan, gerçek production rotalarına karşı yapar.
// ENGINE, REGISTRY, COMMITTEE (virgülle), CREATOR_SECRET, READER_SECRET gerekir; bkz. README.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Keypair, TransactionBuilder, Horizon, hash } from "@stellar/stellar-sdk";
import { createMultipartUploader, upload } from "@vercel/blob/client";
import { Itarel, buildUploadChallenge } from "@itarel/sdk";
const SITE = process.env.SITE ?? "https://itarel.xyz";
const BLOB = process.env.BLOB ?? "https://x5ugfzqikgnyaah1.public.blob.vercel-storage.com";
const PASS = "Test SDF Network ; September 2015";
const env = process.env;
const it = await Itarel.create({ rpcUrl: "https://soroban-testnet.stellar.org", networkPassphrase: PASS, engineId: env.ENGINE, registryId: env.REGISTRY, committee: env.COMMITTEE.split(",") }, readFileSync("../../packages/crypto/wasm/itarel_bg.wasm"));
const signer = (kp) => async (x) => { const t = TransactionBuilder.fromXDR(x, PASS); t.sign(kp); return t.toXDR(); };
const creator = Keypair.fromSecret(env.CREATOR_SECRET), reader = Keypair.fromSecret(env.READER_SECRET);
const ok = (m) => console.log("  ✓ " + m);
const post = (path, body) => fetch(SITE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const relaySubmit = async (xdr) => { const r = await post("/api/relay", { xdr }); const b = await r.json(); assert.ok(r.ok && b.hash, `relay ${r.status} ${b.error}`); return it.waitFor(b.hash); };
// Sitenin asıl yolu: okuyucu yalnızca yetki girdisi imzalar, işlemi sponsor kurar ve gönderir.
const sponsorAddr = (await (await fetch(SITE + "/api/relay")).json()).address;
const viaAuth = (kp) => ({ sponsor: sponsorAddr,
  signAuthEntry: async (pre) => kp.sign(hash(Buffer.from(pre, "base64"))),
  submit: async (req) => { const r = await post("/api/relay", req); const b = await r.json(); assert.ok(r.ok && b.hash, `relay ${r.status} ${b.error}`); return it.waitFor(b.hash); } });
const fetchBlob = async (ref) => { const r = await fetch(`${BLOB}/b/${ref.policyId}`, { cache: "no-store" }); assert.ok(r.ok, `blob ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };

assert.equal((await (await fetch(SITE + "/api/relay")).json()).enabled, true); ok("sponsor açık");

// 1) Dosya: yazar imzalı yetkiyle gerçek Vercel Blob'a yükleme
let held, heldParts;
const data = new Uint8Array(20_000).map((_, i) => (i * 7) % 256);
const fileLock = await it.lock({ creator: creator.publicKey(), sign: signer(creator), strict: false, note: "Canlı dosya testi",
  rule: [[{ type: "anyOf", addresses: [reader.publicKey()] }]],
  content: { kind: "file", name: "veri.bin", mime: "application/octet-stream", data },
  uploadBlob: async (ref, bytes) => {
    const challenge = await signer(creator)(buildUploadChallenge(creator.publicKey(), ref.policyId, PASS));
    // Doğru dosyadan önce açılıp bekletilen çöp yükleme; sonra tamamlanmaya çalışılacak.
    const { clientToken } = await (await post("/api/blob", { type: "blob.generate-client-token", payload: { pathname: `b/${ref.policyId}`, clientPayload: challenge, multipart: true } })).json();
    held = await createMultipartUploader(`b/${ref.policyId}`, { access: "public", token: clientToken, contentType: "application/octet-stream" });
    heldParts = [await held.uploadPart(1, new Blob([new Uint8Array(10)]))];
    await upload(`b/${ref.policyId}`, new Blob([bytes]), { access: "public", handleUploadUrl: SITE + "/api/blob", clientPayload: challenge, contentType: "application/octet-stream" });
  } });
ok(`dosya kilitlendi ve Blob'a yüklendi ${fileLock.policyId.slice(0, 12)}…`);
// Yetkisiz yükleme reddedilmeli
const forged = await signer(reader)(buildUploadChallenge(creator.publicKey(), fileLock.policyId, PASS));
await assert.rejects(upload(`b/${fileLock.policyId}`, new Blob([new Uint8Array(10)]), { access: "public", handleUploadUrl: SITE + "/api/blob", clientPayload: forged, contentType: "application/octet-stream" }));
ok("yazar olmayanın yüklemesi reddedildi");
// Yazar da doğru dosyanın üstüne yazamaz: teslim ettiği dosyayı sonradan bozamaz.
const again = await signer(creator)(buildUploadChallenge(creator.publicKey(), fileLock.policyId, PASS));
await assert.rejects(upload(`b/${fileLock.policyId}`, new Blob([new Uint8Array(10)]), { access: "public", handleUploadUrl: SITE + "/api/blob", clientPayload: again, contentType: "application/octet-stream" }));
await assert.rejects(held.complete(heldParts), "bekletilen yükleme doğru dosyanın üstüne yazdı");
ok("yüklenmiş dosyanın üstüne yazılamadı (yeni ve bekletilmiş yükleme)");

// 2) Sponsorlu açma (canlı /api/relay) + dosyanın bayt bayt aynı gelmesi
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const bal = async (a) => (await horizon.loadAccount(a)).balances.find((b) => b.asset_type === "native").balance;
const before = await bal(reader.publicKey());
const opened = await it.open({ policyId: fileLock.policyId, caller: reader.publicKey(), sign: signer(reader), sponsored: viaAuth(reader), fetchBlob });
assert.equal(opened.content.name, "veri.bin"); assert.deepEqual(new Uint8Array(opened.content.data), data);
assert.equal(await bal(reader.publicKey()), before);
ok("sponsorlu açma (yetki imzası): dosya bayt bayt aynı, okuyucu ücret ödemedi");
// Yetki imzalayamayan cüzdanlar için eski yol (imzalı işlem + fee-bump) da çalışmalı.
await it.open({ policyId: fileLock.policyId, caller: reader.publicKey(), sign: signer(reader), submit: relaySubmit, fetchBlob });
assert.equal(await bal(reader.publicKey()), before);
ok("fee-bump yedek yolu da çalışıyor");

// 3) Boş cüzdan: canlı /api/activate
const fresh = Keypair.random();
const textLock = await it.lock({ creator: creator.publicKey(), sign: signer(creator), strict: false, note: "Canlı mesaj testi",
  rule: [[{ type: "anyOf", addresses: [fresh.publicKey()] }]],
  content: { kind: "text", name: "", mime: "text/plain;charset=utf-8", data: new TextEncoder().encode("Canlı sitede hiç XLM olmadan açıldı.") } });
const act = await (await post("/api/activate", { address: fresh.publicKey(), policy: textLock.policyId })).json();
assert.ok(act.xdr, `activate ${act.error}`);
await it.submitDirect(await signer(fresh)(act.xdr));
const msg = await it.open({ policyId: textLock.policyId, caller: fresh.publicKey(), sign: signer(fresh), sponsored: viaAuth(fresh) });
assert.equal(new TextDecoder().decode(msg.content.data), "Canlı sitede hiç XLM olmadan açıldı.");
ok("0 XLM'lik cüzdan canlı sitede etkinleşti ve açtı");
const denied = await post("/api/activate", { address: Keypair.random().publicKey(), policy: textLock.policyId });
assert.equal(denied.status, 403); ok("kurala uymayan adrese hesap açılmadı (403)");

// 4) Link sayfası ve paylaşım görseli
const page = await (await fetch(`${SITE}/l/${textLock.policyId}`)).text();
assert.ok(page.includes("Canlı mesaj testi")); ok("link sayfası notu gösteriyor");
const og = await fetch(`${SITE}/l/${textLock.policyId}/opengraph-image`);
assert.equal(og.status, 200); assert.match(og.headers.get("content-type"), /image\/png/); ok("paylaşım görseli üretiliyor");

// 5) Kaldırma + blob temizliği
await it.submitDirect(await signer(creator)(await it.buildRemoveTx(creator.publicKey(), fileLock.policyId)));
await post("/api/blob/cleanup", { policy: fileLock.policyId });
// Depodan hemen silinir ama CDN eski kopyayı bir süre daha verir (belgede 60 sn, ölçülen ~100 sn).
const stillServed = async () => (await fetch(`${BLOB}/b/${fileLock.policyId}`, { cache: "no-store" })).ok;
for (const end = Date.now() + 180_000; (await stillServed()) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 5_000));
assert.equal(await stillServed(), false, "blob silinmedi"); ok("kaldırılan sırrın dosyası Blob'dan silindi");
console.log(`\nLink: ${SITE}/l/${textLock.policyId}`);
