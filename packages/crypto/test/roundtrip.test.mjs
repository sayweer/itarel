// WASM bağlamalarının gerçek sunucu anahtarlarıyla çevrimdışı gidiş-dönüş testi.
// Sunucu tarafı `itarel-keyserver keygen` ve `derive` (blst) ile üretilir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import init, { committeeHeader, encrypt, headerInfo, keyId, sealItem, Session } from "../wasm/itarel.js";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const ks = `${root}target/release/itarel-keyserver`;
const PASS = "Test SDF Network ; September 2015";
const ENGINE_STR = "CASZAP6FWUMUU6ZVIY4TZOO6MVUIJLVQ24FMRL3XZKW3H3T33WXSHQK5";
// Strkey çözme SDK'nın işi; burada sabit bayt yeterli, sunucuya strkey veriyoruz.
const ENGINE = Buffer.from("25903fc5b5194a7b3546393cb9de656884aeb0d70ac8af77caadb3ee7bddaf23", "hex");

const hex = (b) => Buffer.from(b).toString("hex");
const unhex = (s) => Uint8Array.from(Buffer.from(s, "hex"));
const concat = (arrs) => Uint8Array.from(Buffer.concat(arrs.map((a) => Buffer.from(a))));

await init({ module_or_path: readFileSync(new URL("../wasm/itarel_bg.wasm", import.meta.url)) });

test("keyserver ikilisi derlenmiş olmalı", () => {
  assert.ok(existsSync(ks), "önce: cargo build --release -p itarel-keyserver");
});

test("WASM şifrele → blst sunucu payları → WASM çöz", () => {
  const servers = [0, 1, 2].map(() => JSON.parse(execFileSync(ks, ["keygen"], { stdio: ["ignore", "pipe", "ignore"] }).toString()));
  const mpks = servers.map((s) => unhex(s.mpk));
  const policy = randomBytes(32);
  const secret = "WASM gidiş-dönüş: şifre 4417";

  const enc = encrypt(PASS, ENGINE, policy, concat(mpks), 2, 0, "", "text/plain", new TextEncoder().encode(secret));
  const info = headerInfo(enc.header);
  assert.equal(info.threshold, 2);
  assert.equal(hex(info.keyIds.slice(32, 64)), servers[1].key_id);
  assert.equal(hex(keyId(mpks[2])), servers[2].key_id);

  const session = new Session();
  const pick = [0, 2];
  const replies = pick.map((i) =>
    JSON.parse(
      execFileSync(ks, ["derive", PASS, ENGINE_STR, hex(policy), hex(session.publicKey())], {
        env: { ...process.env, ITAREL_MSK: servers[i].msk },
      }).toString(),
    ),
  );
  const content = session.decrypt(
    PASS, ENGINE, policy, enc.header, enc.sealed,
    Uint8Array.from(pick),
    concat(pick.map((i) => mpks[i])),
    concat(replies.map((r) => unhex(r.c1))),
    concat(replies.map((r) => unhex(r.c2))),
  );
  assert.equal(content.kind, 0);
  assert.equal(new TextDecoder().decode(content.data), secret);

  // Oturum baytlarından yeniden kurulan oturum da açar.
  const again = Session.fromBytes(session.toBytes());
  assert.equal(hex(again.publicKey()), hex(session.publicKey()));

  // Tek pay yetmez.
  assert.throws(() =>
    session.decrypt(PASS, ENGINE, policy, enc.header, enc.sealed, Uint8Array.from([0]),
      mpks[0], unhex(replies[0].c1), unhex(replies[0].c2)),
  );
});

test("checkShare: geçerli payı kabul eder, bozuk ya da başka sunucunun payını reddeder", () => {
  const servers = [0, 1].map(() => JSON.parse(execFileSync(ks, ["keygen"], { stdio: ["ignore", "pipe", "ignore"] }).toString()));
  const policy = randomBytes(32);
  const session = new Session();
  const r = JSON.parse(
    execFileSync(ks, ["derive", PASS, ENGINE_STR, hex(policy), hex(session.publicKey())], {
      env: { ...process.env, ITAREL_MSK: servers[0].msk },
    }).toString(),
  );
  const mpk0 = unhex(servers[0].mpk);
  assert.equal(session.checkShare(PASS, ENGINE, policy, mpk0, unhex(r.c1), unhex(r.c2)), true);
  // Başka bir sunucunun mpk'siyle eşleşmez.
  assert.equal(session.checkShare(PASS, ENGINE, policy, unhex(servers[1].mpk), unhex(r.c1), unhex(r.c2)), false);
  // c1 ve c2 yer değiştirince (geçerli noktalar, yanlış pay) reddedilir.
  assert.equal(session.checkShare(PASS, ENGINE, policy, mpk0, unhex(r.c2), unhex(r.c1)), false);
  // Başka politika kimliği için geçersiz.
  assert.equal(session.checkShare(PASS, ENGINE, randomBytes(32), mpk0, unhex(r.c1), unhex(r.c2)), false);
  // Başka oturum açamaz.
  assert.equal(new Session().checkShare(PASS, ENGINE, policy, mpk0, unhex(r.c1), unhex(r.c2)), false);
});

test("kutu: ayrı ayrı kilitlenen parçalar tek açmayla çözülür, bozuk ve kopya parça elenir", () => {
  const servers = [0, 1, 2].map(() => JSON.parse(execFileSync(ks, ["keygen"], { stdio: ["ignore", "pipe", "ignore"] }).toString()));
  const mpks = concat(servers.map((s) => unhex(s.mpk)));
  const policy = randomBytes(32);
  const utf8 = (s) => new TextEncoder().encode(s);
  const header = committeeHeader(mpks, 2);
  assert.equal(headerInfo(header).threshold, 2);
  assert.equal(hex(headerInfo(header).keyIds), servers.map((s) => s.key_id).join(""));

  const seal = (text, who) => sealItem(PASS, ENGINE, policy, mpks, 2, 0, "", "text/plain", utf8(text), utf8(who));
  const items = ["alice", "bob", "carol"].map((who, i) => ({ who, item: seal(`oy ${i}`, who) }));

  const session = new Session();
  const pick = [1, 2];
  const replies = pick.map((i) =>
    JSON.parse(
      execFileSync(ks, ["derive", PASS, ENGINE_STR, hex(policy), hex(session.publicKey())], {
        env: { ...process.env, ITAREL_MSK: servers[i].msk },
      }).toString(),
    ),
  );
  const box = session.unlockBox(
    PASS, ENGINE, policy, header, Uint8Array.from(pick),
    concat(pick.map((i) => unhex(servers[i].mpk))),
    concat(replies.map((r) => unhex(r.c1))),
    concat(replies.map((r) => unhex(r.c2))),
  );
  items.forEach(({ who, item }, i) => {
    assert.equal(new TextDecoder().decode(box.openItem(item, utf8(who)).data), `oy ${i}`);
  });
  assert.throws(() => box.openItem(items[0].item, utf8("eve")), /şifre çözme/);
  assert.throws(() => box.openItem(items[0].item.slice(0, 100), utf8("alice")));
});
