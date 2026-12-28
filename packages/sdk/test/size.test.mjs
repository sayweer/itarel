// Formun gösterdiği boyut sınırı, gerçek mühürlemenin ürettiği boyutla birebir aynı olmalı.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { keyId } from "@itarel/crypto";
import { Itarel, MAX_INLINE, sealedSize } from "../dist/index.js";

const PASS = "Test SDF Network ; September 2015";
const contract = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const wasm = readFileSync(new URL("../../crypto/wasm/itarel_bg.wasm", import.meta.url));
const sdk = await Itarel.create({ rpcUrl: "https://rpc.invalid", networkPassphrase: PASS, engineId: contract(1), registryId: contract(2) }, wasm);
// Geçerli bir ana açık anahtar: /how sayfasının tek kullanımlık örnek komitesinden.
const fixture = readFileSync(new URL("../../../apps/web/src/components/how/fixture.ts", import.meta.url), "utf8");
const mpk = Uint8Array.from(Buffer.from(/mpk: "([0-9a-f]+)"/.exec(fixture)[1], "hex"));
const committee = { servers: [{ mpk, keyId: Buffer.from(keyId(mpk)).toString("hex") }], threshold: 1 };
const creator = Keypair.random().publicKey();

const sealed = async (kind, name, mime, size) => {
  const p = await sdk.prepareLock(creator, { kind, name, mime, data: new Uint8Array(size).fill(65) }, committee);
  return p.sealed.length;
};

test("metin: dolgu dahil gerçek boyut", async () => {
  const mime = "text/plain;charset=utf-8";
  for (const size of [1, 29, 30, 31, 94, 95, 158, 1000, 3998, 3999, 4060]) {
    assert.equal(sealedSize({ kind: "text", name: "", mime, size }), await sealed("text", "", mime, size), `${size} bayt`);
  }
  // Zincire sığan en uzun metin 3998 bayttır; bir fazlası yeni bir 64 baytlık basamak açar.
  assert.ok(sealedSize({ kind: "text", name: "", mime, size: 3998 }) <= MAX_INLINE);
  assert.ok(sealedSize({ kind: "text", name: "", mime, size: 3999 }) > MAX_INLINE);
});

test("dosya: ad UTF-8 bayt sayılır, dolgu yok", async () => {
  for (const name of ["a.pdf", "çağrı-kaydı-şubat.mp3", "🌿.png"]) {
    assert.equal(sealedSize({ kind: "file", name, mime: "application/pdf", size: 777 }), await sealed("file", name, "application/pdf", 777), name);
  }
});

test("SAC adresi yalnızca koddan ve ihraççıdan hesaplanır", () => {
  // Testnet USDC (Circle); sözleşme adresi Horizon'un `contract_id` alanıyla aynı.
  assert.equal(
    sdk.assetContract("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"),
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  );
});
