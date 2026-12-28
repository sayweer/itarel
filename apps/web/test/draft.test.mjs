// Formdaki kural taslağının zincire yazılacak kurala çevrilmesi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Asset, Keypair, StrKey } from "@stellar/stellar-sdk";
import { audienceDraft, audienceOf, draft, fromRule, localInput, toRule } from "../src/lib/draft.ts";
import { itemLabel, mergeLists, ruleSummary } from "../src/lib/format.ts";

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

const wallets = (n) => Array.from({ length: n }, () => Keypair.random().publicKey());
const listed = (addresses) => draft("anyOf", { addresses: addresses.join("\n") });

test("32'den uzun liste veya yollarına bölünür, kimse kaybolmaz ve diğer koşullar her yolda kalır", () => {
  for (const [n, sizes] of [[1, [1]], [32, [32]], [33, [32, 1]], [40, [32, 8]], [128, [32, 32, 32, 32]]]) {
    const all = wallets(n);
    const { rule, invalid } = toRule([[listed(all), draft("timeBefore", { date: at(5) })]], "en", NOW);
    assert.equal(invalid.size, 0, `${n}`);
    assert.deepEqual(rule.map((c) => c[0].addresses.length), sizes);
    assert.deepEqual(rule.flatMap((c) => c[0].addresses), all);
    for (const c of rule) assert.deepEqual(c.slice(1), [{ type: "timeBefore", at: NOW / 1000 + 5 * 3600 }]);
  }
});

test("sözleşmenin 4 yolunu aşan liste reddedilir", () => {
  const long = listed(wallets(129));
  assert.deepEqual([...toRule([[long]], "en", NOW).invalid], [long.id]);
  // Tek başına sığan 100 adres, başka bir yolla birlikte beş yol eder.
  const [hundred, other] = [listed(wallets(100)), draft("balance", { asset: fern, min: "1" })];
  assert.equal(toRule([[hundred]], "en", NOW).invalid.size, 0);
  assert.deepEqual([...toRule([[hundred], [other]], "en", NOW).invalid], [hundred.id]);
});

test("bölünen liste okuyana ve yeniden kullanana tek liste görünür", () => {
  const all = wallets(40);
  const { rule } = toRule([[listed(all), draft("timeBefore", { date: at(5) })]], "en", NOW);
  assert.equal(rule.length, 2);
  assert.match(ruleSummary(rule, "en", {}), /^Wallets that are on a list of 40 and open before [^;]+$/);
  const copy = fromRule(rule, {}, "en", NOW);
  assert.equal(audienceOf(copy), "wallets");
  assert.deepEqual(toRule(copy, "en", NOW).rule, rule);
});

test("koşulları farklı yollar birleştirilmez", () => {
  const [a, b] = [wallets(2), wallets(2)].map((addresses) => ({ type: "anyOf", addresses }));
  const before = { type: "timeBefore", at: 1 };
  for (const rule of [[[a, before], [b]], [[a, before], [b, { ...before, at: 2 }]], [[a, b], [b, a]], [[before], [a]]]) {
    assert.deepEqual(mergeLists(rule), rule);
  }
  const min = (n) => ({ type: "balance", token: contract, min: n });
  assert.equal(mergeLists([[a, min(1n)], [b, min(2n)]]).length, 2);
  assert.equal(mergeLists([[a, min(1n)], [b, min(1n)]]).length, 1);
});

// Yalnızca o koşulu düşürmek yolu herkese açardı.
test("uygulama kontratına soran yol yeniden kullanılırken bütünüyle atılır", () => {
  const allows = { type: "allows", contract, item: new TextEncoder().encode("job-42") };
  const later = { type: "timeAfter", at: NOW / 1000 };
  assert.deepEqual(fromRule([[later, allows]], {}, "en", NOW), []);
  const kept = fromRule([[later, allows], [later]], {}, "en", NOW);
  assert.deepEqual(kept.map((c) => c.map((d) => d.type)), [["timeAfter"]]);
  assert.match(ruleSummary([[allows]], "en", {}), /are allowed by the .+ app for job-42$/);
});

test("başvuru okunur yazılır: adres kısalır, aşama birden sayılır, okunamayan gösterilmez", () => {
  const staged = new Uint8Array(60);
  staged.set(new TextEncoder().encode(contract));
  staged[59] = 1;
  const short = `${contract.slice(0, 4)}…${contract.slice(-4)}`;
  assert.equal(itemLabel(new TextEncoder().encode(contract)), short);
  assert.equal(itemLabel(staged), `${short} #2`);
  assert.equal(itemLabel(new Uint8Array([0, 1, 2])), "");
  assert.equal(itemLabel(new Uint8Array()), "");
});
