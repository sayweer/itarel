// Formdaki kural taslağının zincire yazılacak kurala çevrilmesi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Asset, Keypair, StrKey } from "@stellar/stellar-sdk";
import { audienceDraft, audienceOf, draft, fromRule, localInput, toRule } from "../src/lib/draft.ts";

const issuer = Keypair.random().publicKey();
const contract = new Asset("FERN", issuer).contractId("Test SDF Network ; September 2015");
const fern = { contract, code: "FERN", issuer, decimals: 7, holders: 3, domain: null, ready: true, approves: false };
const NOW = Date.parse("2026-12-25T12:00:00Z");
const at = (h) => localInput(NOW + h * 3_600_000);

test("token sahipleri: varsayılan taslak, token seçilince geçerli", () => {
  const d = audienceDraft("holders");
  assert.deepEqual([...toRule([[d]], "en", NOW).invalid], [d.id]);
  assert.deepEqual(toRule([[{ ...d, asset: fern }]], "en", NOW).rule, [[{ type: "balance", token: contract, min: 10_000_000n }]]);
});

test("sözleşmesi kurulmamış token ile link oluşturulamaz", () => {
  const d = draft("balance", { asset: { ...fern, ready: false }, min: "1" });
  assert.equal(toRule([[d]], "en", NOW).invalid.size, 1);
});

test("binlik ayırıcı ve sıfır miktar reddedilir", () => {
  for (const [min, lang] of [["1,000", "en"], ["1.000", "tr"], ["0", "en"], ["", "en"], ["-1", "en"]]) {
    assert.equal(toRule([[draft("balance", { asset: fern, min })]], lang, NOW).invalid.size, 1, `${min} ${lang}`);
  }
});

test("geçmiş bitiş ve ters tarih aralığı reddedilir", () => {
  const main = draft("balance", { asset: fern, min: "1" });
  assert.equal(toRule([[main, draft("timeBefore", { date: at(-1) })]], "en", NOW).invalid.size, 1);
  assert.equal(toRule([[main, draft("timeAfter", { date: at(5) }), draft("timeBefore", { date: at(2) })]], "en", NOW).invalid.size, 2);
  assert.equal(toRule([[main, draft("timeAfter", { date: at(2) }), draft("timeBefore", { date: at(5) })]], "en", NOW).invalid.size, 0);
});

test("hazır kitle yalnızca yalın kuralda tanınır", () => {
  const h = audienceDraft("holders");
  assert.equal(audienceOf([[h]]), "holders");
  assert.equal(audienceOf([[h, draft("timeBefore")]]), "holders");
  assert.equal(audienceOf([[audienceDraft("wallets"), draft("timeAfter"), draft("timeBefore")]]), "wallets");
  assert.equal(audienceOf([[h, draft("role")]]), null);
  assert.equal(audienceOf([[h], [audienceDraft("wallets")]]), null);
  assert.equal(audienceOf([[draft("timeAfter")]]), null);
});

test("aynı kuralla yeni link: kural gidip gelince değişmez", () => {
  const role = StrKey.encodeContract(Buffer.alloc(32, 7));
  const rule = [
    [{ type: "balance", token: contract, min: 12_345_678n }, { type: "timeBefore", at: NOW / 1000 + 7200 }],
    [{ type: "anyOf", addresses: [issuer] }, { type: "role", contract: role, role: "member" }],
  ];
  for (const lang of ["en", "tr"]) {
    const back = toRule(fromRule(rule, { [contract]: fern }, lang, NOW), lang, NOW);
    assert.equal(back.invalid.size, 0);
    assert.deepEqual(back.rule, rule);
  }
});

test("üç haneli kesir binlik sanılmaz", () => {
  const rule = [[{ type: "balance", token: contract, min: 11_250_000n }]];
  for (const lang of ["en", "tr"]) assert.deepEqual(toRule(fromRule(rule, { [contract]: fern }, lang, NOW), lang, NOW).rule, rule);
});

test("geçmişte kalan bitiş kopyalanmaz", () => {
  const rule = [[{ type: "balance", token: contract, min: 1n }, { type: "timeBefore", at: NOW / 1000 - 60 }]];
  assert.deepEqual(fromRule(rule, { [contract]: fern }, "en", NOW)[0].map((d) => d.type), ["balance"]);
});
