// Kutu akışı, zincirsiz: sunucu payları gerçek anahtar sunucusu ikilisinden gelir, zincir
// okumaları ve gönderim taklit edilir. Gerçek ağdaki akış e2e.mjs içindedir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { committeeHeader, headerInfo } from "@itarel/crypto";
import { Address, Keypair, nativeToScVal, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { contentToScVal, earliestOpen, escrowItem, Itarel, policyFromScVal, ruleToScVal, trustlessWork } from "../dist/index.js";

const PASS = "Test SDF Network ; September 2015";
const contract = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const wasm = readFileSync(new URL("../../crypto/wasm/itarel_bg.wasm", import.meta.url));
const ks = fileURLToPath(new URL("../../../target/release/itarel-keyserver", import.meta.url));
const run = (args, msk) => JSON.parse(execFileSync(ks, args, { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, ITAREL_MSK: msk ?? "" } }));
const servers = [0, 1, 2, 3].map(() => run(["keygen"]));
const ids = servers.map((s) => s.key_id);

const creator = Keypair.random().publicKey();
const teller = Keypair.random().publicKey();
const text = (s) => ({ kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode(s) });
const rule = [[{ type: "timeAfter", at: 1_900_000_000 }, { type: "anyOf", addresses: [teller] }]];

async function sdkWith(cfg) {
  const sdk = await Itarel.create({ rpcUrl: "https://rpc.invalid", networkPassphrase: PASS, engineId: contract(1), registryId: contract(2), ...cfg }, wasm);
  sdk.serverByKey = async (kid) => {
    const s = servers.find((x) => x.key_id === kid);
    return s ? { id: 1, url: "https://ks.example", mpk: Uint8Array.from(Buffer.from(s.mpk, "hex")), keyId: kid, active: true, operator: creator } : null;
  };
  return sdk;
}

/** `createBox`ın zincire yazacağı argümanlardan, zincirin geri vereceği politikayı kurar. */
async function openBoxPolicy(sdk) {
  let args;
  sdk.buildTx = async (_source, op) => ((args = op.body.invokeHostFunctionOp.hostFunction.invokeContract.args), "tx");
  const { policyId } = await sdk.createBox({ creator, rule, sign: async (x) => x, submit: async () => "hash", note: "oylama" });
  const [who, salt, strict, ruleVal, header, content, note] = args;
  assert.equal(Buffer.from(sdk.policyId(creator, scValToNative(salt))).toString("hex"), policyId);
  const field = (key, val) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  const record = xdr.ScVal.scvMap([
    field("content", content), field("created_at", xdr.ScVal.scvU32(1)), field("creator", who), field("header", header),
    field("note", note), field("removed", xdr.ScVal.scvBool(false)), field("rule", ruleVal), field("strict", strict),
  ]);
  return policyFromScVal(policyId, sdk.cfg.engineId, record, 0);
}

/** Kural sağlanmış gibi davranır; `up` ayakta olan sunuculardır. */
function chainSays(sdk, policy, clause, up = [0, 1, 2]) {
  sdk.getPolicy = async () => policy;
  sdk.pickClause = async () => clause;
  sdk.requestGrant = async () => undefined;
  sdk.askServer = async (s, p, _caller, sessionPk) => {
    const i = ids.indexOf(s.keyId);
    if (!up.includes(i)) throw new Error("kapalı");
    return run(["derive", PASS, p.engineId, p.id, sessionPk], servers[i].msk);
  };
}

test("kutu yazarını bağlar, içeriği yoktur ve sabitlenmiş komiteye kilitlidir", async () => {
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  const p = await openBoxPolicy(sdk);
  assert.equal(p.strict, true);
  assert.deepEqual(p.content, { type: "box" });
  assert.deepEqual(p.rule, rule);
  assert.equal(p.note, "oylama");
  assert.equal(headerInfo(p.header).threshold, 2);
  assert.equal(Buffer.from(headerInfo(p.header).keyIds).toString("hex"), ids.slice(0, 3).join(""));
});

test("yüz oy, bir sunucu kapalıyken tek istekle açılır; kopya ve bozuk oy elenir", async () => {
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  const policy = await openBoxPolicy(sdk);
  const votes = await Promise.all(
    Array.from({ length: 100 }, async (_, i) => ({ context: `voter-${i}`, item: await sdk.sealItem(policy, text(`oy ${i % 3}`), `voter-${i}`) })),
  );
  // Tansu'nun şifreli alan sınırı 1024 karakter; base64 kilitli oy buna sığmalı.
  assert.ok(Buffer.from(votes[0].item).toString("base64").length <= 1024);

  chainSays(sdk, policy, 0, [0, 2]);
  const box = await sdk.openBox({ policyId: policy.id, caller: teller, sign: async (x) => x });
  votes.forEach((v, i) => {
    const r = box.openItem(v);
    assert.ok(r.ok, r.error);
    assert.equal(new TextDecoder().decode(r.content.data), `oy ${i % 3}`);
  });
  assert.equal(box.openItem({ item: votes[0].item, context: "eve" }).ok, false);
  assert.equal(box.openItem({ item: votes[0].item.slice(0, 40), context: "voter-0" }).ok, false);
  assert.equal(box.openItem({ item: Uint8Array.from(randomBytes(500)), context: "x" }).ok, false);
  assert.equal(box.openItem(votes[1]).ok, true);
  box.close();
  assert.equal(box.openItem(votes[1]).ok, false);
});

test("tek sunucu yetmez, kural sağlanmıyorsa imza bile istenmez", async () => {
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  const policy = await openBoxPolicy(sdk);
  const never = async () => assert.fail("imza istenmemeliydi");
  chainSays(sdk, policy, 0, [1]);
  await assert.rejects(sdk.openBox({ policyId: policy.id, caller: teller, sign: async (x) => x }), { code: "not_enough_shares" });
  chainSays(sdk, policy, null);
  sdk.requestGrant = never;
  await assert.rejects(sdk.openBox({ policyId: policy.id, caller: creator, sign: never }), { code: "not_allowed" });
});

test("güvenilmeyen komiteye oy kilitlenmez", async () => {
  const other = await sdkWith({ committee: [ids[0], ids[1], ids[3]] });
  const foreign = await openBoxPolicy(other);
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  await assert.rejects(sdk.sealItem(foreign, text("oy"), "a"), { code: "untrusted_committee" });

  // Eşik bire indirilmiş kutu: tek sunucu bütün oyları okuyabilirdi.
  const weak = await openBoxPolicy(sdk);
  const header = Uint8Array.from(weak.header);
  header[4] = 1;
  await assert.rejects(sdk.sealItem({ ...weak, header }, text("oy"), "a"), { code: "untrusted_committee" });

  // Hepsi güvenilen sunuculardan kurulmuş ama kendi kilitlerimizden zayıf kutular: tek sunuculu,
  // aynı sunucuyu üç kez sayan, içerik başlığı taşıyan.
  const mpk = (i) => Uint8Array.from(Buffer.from(servers[i].mpk, "hex"));
  const joined = (list) => Uint8Array.from(Buffer.concat(list.map(mpk)));
  const twice = Uint8Array.from(weak.header);
  twice.set(twice.slice(6, 38), 38);
  const { header: ofContent } = await sdk.prepareLock(creator, text("x"));
  await assert.rejects(sdk.sealItem({ ...weak, header: twice }, text("oy"), "a"), /geçersiz başlık/);
  for (const h of [committeeHeader(joined([0]), 1), ofContent]) {
    await assert.rejects(sdk.sealItem({ ...weak, header: h }, text("oy"), "a"), { code: "untrusted_committee" });
  }
  // İki güvenilen sunucunun ikisi de gerekiyorsa kutu en az bizimki kadar güçlüdür.
  assert.ok((await sdk.sealItem({ ...weak, header: committeeHeader(joined([0, 1]), 2) }, text("oy"), "a")).length > 0);
});

test("oy vermeden önce kutunun en erken ne zaman açılabileceği görülür", () => {
  const after = (at) => ({ type: "timeAfter", at });
  const who = { type: "anyOf", addresses: [creator] };
  assert.equal(earliestOpen([[after(100), who]]), 100);
  assert.equal(earliestOpen([[after(100), after(300)], [after(200)]]), 200);
  assert.equal(earliestOpen([[after(100)], [who]]), 0, "gizli ikinci yol");
});

test("politika kimliği Engine'e bağlıdır", async () => {
  const [a, b] = await Promise.all([1, 9].map((n) => sdkWith({ engineId: contract(n) })));
  const salt = new Uint8Array(32);
  assert.notDeepEqual(a.policyId(creator, salt), b.policyId(creator, salt));
});

test("komite belirtilmeden hiçbir şey kilitlenmez", async () => {
  const pinned = await sdkWith({ committee: ids.slice(0, 3) });
  const policy = await openBoxPolicy(pinned);
  const sdk = await sdkWith({});
  await assert.rejects(sdk.prepareLock(creator, text("x")), { code: "no_committee" });
  await assert.rejects(sdk.sealItem(policy, text("x"), "a"), { code: "no_committee" });
  await assert.rejects(sdk.createBox({ creator, rule, sign: async (x) => x }), { code: "no_committee" });
});

test("kutu ile içerikli politika birbirinin yerine açılmaz", async () => {
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  const box = await openBoxPolicy(sdk);
  chainSays(sdk, box, 0);
  await assert.rejects(sdk.open({ policyId: box.id, caller: teller, sign: async (x) => x }), { code: "is_a_box" });
  const inline = { ...box, content: { type: "inline", sealed: new Uint8Array(60) } };
  await assert.rejects(sdk.sealItem(inline, text("x"), "a"), { code: "not_a_box" });
  chainSays(sdk, inline, 0);
  await assert.rejects(sdk.openBox({ policyId: box.id, caller: teller, sign: async (x) => x }), { code: "not_a_box" });
});

test("bağlayıcı politikada yazar da kurala sorulur, eski kayıtlar yazara açık kalır", async () => {
  const sdk = await sdkWith({ committee: ids.slice(0, 3) });
  const strict = await openBoxPolicy(sdk);
  let asked = 0;
  sdk.simulate = async () => (asked++, xdr.ScVal.scvBool(false));
  assert.equal(await sdk.pickClause(strict, creator), null);
  assert.equal(asked, 1);

  // Engine v2 kaydında `strict` alanı yoktur.
  const field = (key, val) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  const v2 = policyFromScVal("00".repeat(32), contract(1), xdr.ScVal.scvMap([
    field("content", contentToScVal({ type: "inline", sealed: new Uint8Array([1]) })), field("created_at", xdr.ScVal.scvU32(1)),
    field("creator", new Address(creator).toScVal()), field("header", xdr.ScVal.scvBytes(Buffer.alloc(1))),
    field("note", xdr.ScVal.scvString("")), field("removed", xdr.ScVal.scvBool(false)), field("rule", ruleToScVal(rule)),
  ]), 0);
  assert.equal(v2.strict, false);
  assert.equal(await sdk.pickClause(v2, creator), 0);
  assert.equal(asked, 1);
});

test("allows koşulu zincir biçimine gidip gelir", () => {
  const r = [[{ type: "allows", contract: contract(7), item: new TextEncoder().encode("job-42") }]];
  const back = scValToNative(ruleToScVal(r));
  assert.equal(back[0][0][0], "Allows");
  assert.equal(back[0][0][1], contract(7));
  assert.equal(Buffer.from(back[0][0][2]).toString(), "job-42");
});

// Sözleşme yükseltilemez: yeni sürüm yeni adrestir, eski linkler eski adreste açılmayı sürdürür.
test("eski Engine'deki politika bulunur ve bütün çağrılar oraya gider", async () => {
  const [current, old] = [contract(1), contract(9)];
  const sdk = await sdkWith({ committee: ids.slice(0, 3), legacyEngineIds: [old] });
  const id = "ab".repeat(32);
  const field = (key, val) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  const record = xdr.ScVal.scvMap([
    field("content", contentToScVal({ type: "inline", sealed: new Uint8Array([1]) })), field("created_at", xdr.ScVal.scvU32(1)),
    field("creator", new Address(creator).toScVal()), field("header", xdr.ScVal.scvBytes(Buffer.alloc(1))),
    field("note", xdr.ScVal.scvString("")), field("removed", xdr.ScVal.scvBool(false)), field("rule", ruleToScVal(rule)),
  ]);
  const at = (k) => Address.fromScAddress(k.contractData.contract).toString();
  let reads = 0;
  sdk.rpc.getLedgerEntries = async (...keys) => {
    reads++;
    assert.deepEqual([...new Set(keys.map(at))], [current, old]);
    const hit = keys.find((k) => at(k) === old && scValToNative(k.contractData.key)[0] === "Policy");
    return { latestLedger: 10, entries: [{ key: hit, liveUntilLedgerSeq: 20, val: { type: "contractData", contractData: { val: record } } }] };
  };
  const calls = [];
  sdk.buildTx = async (_source, op, engineId) => {
    const c = op.body.invokeHostFunctionOp.hostFunction.invokeContract;
    calls.push([Address.fromScAddress(c.contractAddress).toString(), c.functionName.toString(), engineId]);
    return "tx";
  };
  await sdk.buildRemoveTx(creator, id);
  await sdk.buildExtendTx(creator, id);
  await sdk.buildRequestTx(teller, id, new Uint8Array(48), 0);
  assert.deepEqual(calls, ["remove", "extend", "request"].map((f) => [old, f, old]));
  assert.equal(reads, 1, "adres bir kez bulunur");
  assert.equal((await sdk.getPolicy(id)).engineId, old);
  assert.ok((await sdk.expiries([id]))[id] > Date.now());
});

// Köprü sözleşmesinin testindeki şartlar ve özet (contracts/gate-trustless-work/src/test.rs).
const terms = {
  amount: 5_000_000_000n, approver: contract(1), code: "02".repeat(32), disputeResolver: contract(3),
  platform: contract(6), platformFee: 100, receiver: contract(4), receiverMemo: 7, token: contract(5),
};

test("trustlessWork: başvuru köprünün hesapladığıyla bayt bayt aynıdır", () => {
  const digest = "8fd6ce3ba8d990138be84ac856eb67c058911186049bee64c85353f7";
  const item = (m) => Buffer.from(escrowItem(contract(9), terms, m)).toString("hex");
  assert.equal(item(), "09".repeat(32) + "ffffffff" + digest);
  assert.equal(item(258), "09".repeat(32) + "00000102" + digest);
});

test("trustlessWork: anlaşma zincirdekiyle aynıysa ona bağlanır, farklıysa reddeder", async () => {
  const sdk = await sdkWith({});
  const [gate, escrow] = [contract(8), contract(9)];
  const calls = [];
  const onChain = (t) => {
    const entry = (k, val) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val });
    const who = (a) => new Address(a).toScVal();
    const shown = xdr.ScVal.scvMap([
      entry("amount", nativeToScVal(t.amount, { type: "i128" })), entry("approver", who(t.approver)),
      entry("code", xdr.ScVal.scvBytes(Buffer.from(t.code, "hex"))), entry("dispute_resolver", who(t.disputeResolver)),
      entry("platform", who(t.platform)), entry("platform_fee", xdr.ScVal.scvU32(t.platformFee)), entry("receiver", who(t.receiver)),
      entry("receiver_memo", xdr.ScVal.scvU32(t.receiverMemo)), entry("token", who(t.token)),
    ]);
    const i128 = (n) => nativeToScVal(n, { type: "i128" });
    return xdr.ScVal.scvMap([
      entry("due", i128(money.due)), entry("held", i128(money.held)), entry("terms", shown), entry("untouched", xdr.ScVal.scvBool(untouched)),
    ]);
  };
  let chain = terms;
  let money = { due: 5n, held: 5n };
  let untouched = true;
  sdk.simulate = async (c, method, args) => (calls.push([c.contractId(), method, ...args.map(scValToNative)]), onChain(chain));
  assert.deepEqual(await trustlessWork(sdk, { gate, escrow, terms }), { type: "allows", contract: gate, item: escrowItem(escrow, terms) });
  await trustlessWork(sdk, { gate, escrow, milestone: 2, terms });
  assert.deepEqual(calls, [[gate, "state", escrow, null], [gate, "state", escrow, 2]]);

  // Şartlar tutsa da ödenmiş bir emanete ya da parası eksik olana kilitlenmez.
  untouched = false;
  await assert.rejects(trustlessWork(sdk, { gate, escrow, terms }), { code: "escrow_used" });
  untouched = true;
  money = { due: 5n, held: 4n };
  await assert.rejects(trustlessWork(sdk, { gate, escrow, terms }), { code: "escrow_unfunded" });
  money = { due: 5n, held: 6n };
  await trustlessWork(sdk, { gate, escrow, terms });

  const other = contract(7);
  const changes = {
    amount: [1n, "amount"], approver: [other, "approver"], code: ["03".repeat(32), "code"], disputeResolver: [other, "dispute_resolver"], platform: [other, "platform"],
    platformFee: [9900, "platform_fee"], receiver: [other, "receiver"], receiverMemo: [0, "receiver_memo"], token: [other, "token"],
  };
  for (const [k, [v, name]] of Object.entries(changes)) {
    chain = { ...terms, [k]: v };
    await assert.rejects(trustlessWork(sdk, { gate, escrow, terms }), { code: "terms_changed", message: new RegExp(`: ${name}$`) });
  }
  for (const bad of [{ escrow: creator }, { milestone: -1 }, { terms: { ...terms, code: "" } }, { milestone: 0, terms: { ...terms, platform: terms.approver } }]) {
    await assert.rejects(trustlessWork(sdk, { gate, escrow, terms, ...bad }), { code: "bad_escrow" });
  }
});
