// Sabitlenmiş komite: RPC yalan söylese bile içerik yabancı bir anahtara kilitlenmemeli.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { headerInfo } from "@itarel/crypto";
import { Keypair, nativeToScVal, scValToNative, StrKey } from "@stellar/stellar-sdk";
import { Itarel } from "../dist/index.js";

const contract = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const wasm = readFileSync(new URL("../../crypto/wasm/itarel_bg.wasm", import.meta.url));
const fixture = readFileSync(new URL("../../../apps/web/src/components/how/fixture.ts", import.meta.url), "utf8");
const mpks = [...fixture.matchAll(/mpk: "([0-9a-f]+)"/g)].map((m) => Buffer.from(m[1], "hex"));
const keyId = (mpk) => createHash("sha256").update("itarel/keyid/v1").update(mpk).digest("hex");
const [good, other, attacker] = mpks;

const record = (mpk, key_id) =>
  nativeToScVal({ id: 1, url: "https://ks.example", mpk, key_id: Buffer.from(key_id, "hex"), active: true, operator: Keypair.random().publicKey() });

/** RPC'nin `by_key` yanıtını `answer(istenen anahtar kimliği)` belirler. */
async function sdkWith(committee, answer) {
  const sdk = await Itarel.create(
    { rpcUrl: "https://rpc.invalid", networkPassphrase: "Test SDF Network ; September 2015", engineId: contract(1), registryId: contract(2), committee },
    wasm,
  );
  sdk.simulate = async (_contract, method, [key]) => {
    assert.equal(method, "by_key");
    return answer(Buffer.from(scValToNative(key)).toString("hex"));
  };
  return sdk;
}

const creator = Keypair.random().publicKey();
const text = { kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode("oy: evet") };
const pinned = [keyId(good), keyId(other)];
const honest = (kid) => record(kid === keyId(good) ? good : other, kid);

test("dürüst yanıt: başlık sabitlenmiş anahtarlara kilitlenir", async () => {
  const sdk = await sdkWith(pinned, honest);
  const p = await sdk.prepareLock(creator, text);
  assert.equal(Buffer.from(headerInfo(p.header).keyIds).toString("hex"), pinned.join(""));
});

test("doğru kimlik altında yabancı anahtar reddedilir", async () => {
  const sdk = await sdkWith(pinned, (kid) => (kid === keyId(good) ? record(attacker, kid) : honest(kid)));
  await assert.rejects(sdk.prepareLock(creator, text), { code: "key_mismatch" });
});

test("istenenden başka, kendi içinde tutarlı bir kayıt reddedilir", async () => {
  const sdk = await sdkWith(pinned, (kid) => (kid === keyId(good) ? record(attacker, keyId(attacker)) : honest(kid)));
  await assert.rejects(sdk.prepareLock(creator, text), { code: "key_mismatch" });
});

test("elle verilen komitede anahtar ile kimlik tutmuyorsa kilitlenmez", async () => {
  const sdk = await sdkWith(undefined, honest);
  const servers = [{ mpk: Uint8Array.from(attacker), keyId: keyId(good) }];
  await assert.rejects(sdk.prepareLock(creator, text, { servers, threshold: 1 }), { code: "key_mismatch" });
});

test("açarken bozuk kayıt o sunucuyu eler, kalanlar yeterse açma sürer", async () => {
  const three = [good, other, attacker].map(keyId);
  const lock = await sdkWith(three, (kid) => record(mpks[three.indexOf(kid)], kid));
  const { header } = await lock.prepareLock(creator, text);
  const open = await sdkWith(three, (kid) => record(kid === three[0] ? attacker : mpks[three.indexOf(kid)], kid));
  const c = await open.committeeOf({ header });
  assert.deepEqual(c.targets.map((t) => t.index), [1, 2]);
});
