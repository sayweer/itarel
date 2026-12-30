// A freelancer's final file that opens when a Trustless Work escrow pays out.
//
// The seller seals the file before seeing the money and cannot take it back; the buyer sees
// that it was delivered but cannot open it before paying. If they disagree, the arbiter can
// open the real file while the seller is offline. No marketplace server holds the key.

import assert from "node:assert/strict";
import { trustlessWork } from "@itarel/sdk";
import { Asset } from "@stellar/stellar-sdk";
import { connect, env, itarel, networkPassphrase, ok, read, stopOneServer, text, wallet } from "./setup.mjs";

const seller = wallet(env("CREATOR_SECRET"));
const buyer = wallet(env("READER_SECRET"));
const arbiter = wallet(env("OUTSIDER_SECRET"));
const PRICE = 10_000_000n; // 1 XLM

/** Trustless Work's own flow: create the escrow, then the buyer funds it. */
async function fundedEscrow(id) {
  const { send } = await connect(id, buyer);
  const escrow = {
    engagement_id: "logo-1",
    title: "Logo",
    description: "Logo and brand files",
    roles: {
      approver: buyer.address,
      release_signer: buyer.address,
      service_provider: seller.address,
      receiver: seller.address,
      platform: arbiter.address,
      dispute_resolver: arbiter.address,
    },
    amount: PRICE,
    platform_fee: 0,
    milestones: [{ description: "Final files", status: "pending", evidence: "", approved: false }],
    flags: { disputed: false, released: false, resolved: false },
    trustline: { address: Asset.native().contractId(networkPassphrase) },
    receiver_memo: 0,
  };
  await send("initialize_escrow", { escrow_properties: escrow });
  await send("fund_escrow", { signer: buyer.address, expected_escrow: escrow, amount: PRICE });
  return { id, send };
}

/** What the seller agreed to. If the escrow on chain says anything else, nothing gets locked. */
const terms = {
  code: env("ESCROW_CODE"), // hash of the genuine Trustless Work contract, from your platform's own release
  approver: buyer.address,
  disputeResolver: arbiter.address,
  receiver: seller.address,
  amount: PRICE,
  token: Asset.native().contractId(networkPassphrase),
  platform: arbiter.address,
  platformFee: 0,
};

/** The seller delivers: the escrow alone decides who opens the file, and when. */
async function deliver(escrow, file) {
  const gate = env("GATE");
  await assert.rejects(trustlessWork(itarel, { gate, escrow: escrow.id, terms: { ...terms, amount: PRICE * 2n } }), { code: "terms_changed" });
  const { policyId } = await itarel.lock({
    creator: seller.address,
    sign: seller.sign,
    strict: true, // the seller is bound too: no early access, no taking it back
    rule: [[await trustlessWork(itarel, { gate, escrow: escrow.id, terms })]],
    note: "Final files",
    content: text(file),
  });
  return policyId;
}

const open = (policyId, who) => itarel.open({ policyId, caller: who.address, sign: who.sign });
const refused = (policyId, who) => assert.rejects(open(policyId, who), { code: "not_allowed" });

const [paid, disputed] = await Promise.all([env("ESCROW_1"), env("ESCROW_2")].map(async (id, i) => {
  if (i) await new Promise((r) => setTimeout(r, 12_000)); // both use the buyer's account: keep its transactions in order
  return fundedEscrow(id);
}));
ok("the buyer funded two Trustless Work escrows");

const fileA = await deliver(paid, "logo-final.svg");
const fileB = await deliver(disputed, "draft-only.svg");
await Promise.all([refused(fileA, buyer), refused(fileA, arbiter), refused(fileA, seller)]);
await assert.rejects(itarel.buildRemoveTx(seller.address, fileA), { code: "contract_9" });
ok("before payment nobody can open the file, and the seller cannot take it back");

if (stopOneServer()) ok("one of the three key servers is down");

await paid.send("approve_milestone", { milestone_index: 0, approver: buyer.address });
await refused(fileA, buyer);
await paid.send("release_funds", { release_signer: buyer.address, trustless_work_address: arbiter.address });
assert.equal(read((await open(fileA, buyer)).content), "logo-final.svg");
await refused(fileA, arbiter);
ok("the escrow paid out: the buyer opened the file, the arbiter still cannot");

await disputed.send("dispute_escrow", { signer: buyer.address });
assert.equal(read((await open(fileB, arbiter)).content), "draft-only.svg");
await refused(fileB, buyer);
ok("the other job is in dispute: the arbiter opened the file, the buyer cannot");
