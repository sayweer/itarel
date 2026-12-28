// Secret voting on Tansu's governance contract, unchanged.
//
// Today every secret ballot of a Tansu project is encrypted to one RSA key, and whoever holds
// that key file can read the votes while the vote is still running. Here the ballots are
// sealed to an itarel box instead: nobody can open them before the vote ends, not even the
// maintainer who created it.
//
//   Tansu keeps doing its part: it stores the ballots, adds up their commitments and refuses
//   a tally that does not match them. itarel only replaces the key file.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { earliestOpen } from "@itarel/sdk";
import { bls12_381 } from "@noble/curves/bls12-381";
import { connect, env, itarel, ok, read, stopOneServer, text, untilLedgerTime, wallet } from "./setup.mjs";

const maintainer = wallet(env("CREATOR_SECRET"));
const voters = [wallet(env("READER_SECRET")), wallet(env("OUTSIDER_SECRET"))];
const TANSU = env("TANSU");
const PROJECT_NAME = "itarel";
const VOTE_SECONDS = 75;

// ---------- Tansu's own arithmetic: a commitment is g·vote + h·seed ----------

const G1 = bls12_381.G1.ProjectivePoint;
const ORDER = bls12_381.fields.Fr.ORDER;
const times = (p, n) => (n % ORDER === 0n ? G1.ZERO : p.multiply(n % ORDER));
const commit = ({ g, h }, votes, seeds) =>
  votes.map((v, i) => Buffer.from(times(g, v).add(times(h, seeds[i])).toRawBytes(false)));
const randomSeed = () => BigInt(`0x${randomBytes(48).toString("hex")}`) % ORDER;

// ---------- 0. A Tansu project that allows one-minute votes ----------

const tansu = await connect(TANSU, maintainer);
const project_key = await tansu.send("register", {
  maintainer: maintainer.address,
  name: PROJECT_NAME,
  maintainers: [maintainer.address],
  url: "https://github.com/sayweer/itarel",
  ipfs: "2ef4f49fdd8fa9dc463f1f06a094c26b88710990",
  min_voting_period: 60n,
  execute_delay: 1n,
  attestation_threshold: undefined,
});
// Tansu stores a public key here. There is no key file any more, so it only names the lock.
await tansu.send("anonymous_voting_setup", { maintainer: maintainer.address, project_key, public_key: "itarel:v3" });

// ---------- 1. The maintainer opens the vote ----------

const ends = Number((await itarel.rpc.getLatestLedger()).closeTime) + VOTE_SECONDS;

const { policyId: box } = await itarel.createBox({
  creator: maintainer.address,
  sign: maintainer.sign,
  note: `${PROJECT_NAME}: ballots`,
  // Only the maintainer counts, and only after the vote ends.
  rule: [[{ type: "timeAfter", at: ends }, { type: "anyOf", addresses: [maintainer.address] }]],
});
const proposal = await tansu.send("create_proposal", {
  proposer: maintainer.address,
  project_key,
  title: "Fund the documentation",
  ipfs: "bafybeib6ioupho3p3pliusx7tgs7dvi6mpu2bwfhayj6w6ie44lo3vvc4i",
  voting_ends_at: BigInt(ends),
  public_voting: false,
  outcome_contracts: undefined,
});
ok(`proposal ${proposal} is open for ${VOTE_SECONDS} seconds, ballots go to box ${box.slice(0, 12)}…`);

// ---------- 2. Members vote ----------

const config = (await tansu.client.get_anonymous_voting_config({ project_key })).result;
const generators = {
  g: G1.fromHex(Buffer.from(config.vote_generator_point)),
  h: G1.fromHex(Buffer.from(config.seed_generator_point)),
};
/** Binds a ballot to its voter, so that a copied ballot does not count for the copier. */
const owner = (voter) => `${voter}:${PROJECT_NAME}:${proposal}`;

async function vote(voter, choice) {
  // The voter's own app checks the box before sealing: nobody may be able to open it early.
  const { rule } = await itarel.getPolicy(box);
  assert.ok(earliestOpen(rule) >= ends, "this box can be opened before the vote ends");
  const votes = [0n, 0n, 0n];
  votes[choice] = 1n;
  const seeds = votes.map(randomSeed);
  // Sealed on the voter's device; only the sealed bytes leave it.
  const ballot = JSON.stringify({ votes: votes.map(String), seeds: seeds.map(String) });
  const sealed = await itarel.sealItem(box, text(ballot), owner(voter.address));
  const { send } = await connect(TANSU, voter);
  await send("vote", {
    voter: voter.address,
    project_key,
    proposal_id: proposal,
    vote: {
      tag: "AnonymousVote",
      values: [{
        address: voter.address,
        weight: 1,
        encrypted_votes: [Buffer.from(sealed).toString("base64"), "", ""],
        encrypted_seeds: ["", "", ""],
        commitments: commit(generators, votes, seeds),
      }],
    },
    ipfs: undefined,
  });
}
// One after the other: every vote updates the same running sums in Tansu.
for (const v of voters) await vote(v, 0);
ok(`${voters.length} members voted; Tansu accepted the sealed ballots as they are`);

// ---------- 3. The maintainer tries to look early ----------

const asMaintainer = { policyId: box, caller: maintainer.address, sign: maintainer.sign };
await assert.rejects(itarel.openBox(asMaintainer), { code: "not_allowed" });
await assert.rejects(itarel.buildRemoveTx(maintainer.address, box), { code: "contract_9" });
ok("the maintainer who opened the vote can neither read the ballots early nor delete the box");

// ---------- 4. The vote ends, the maintainer counts ----------

await untilLedgerTime(ends);
if (stopOneServer()) ok("one of the three key servers is down");
const opened = await itarel.openBox(asMaintainer);
const stored = (await tansu.client.get_proposal({ project_key, proposal_id: proposal })).result.vote_data.votes;
const tallies = [0n, 0n, 0n];
const seedSums = [0n, 0n, 0n];
let counted = 0;
for (const { values: [b] } of stored) {
  if (b.weight === 0) continue; // the proposer's automatic abstention, stored in the clear
  const r = opened.openItem({ item: Buffer.from(b.encrypted_votes[0], "base64"), context: owner(b.address) });
  assert.ok(r.ok, `${b.address}: ${r.error}`);
  const { votes, seeds } = JSON.parse(read(r.content));
  // The ballot must be the one its voter committed to.
  assert.deepEqual(commit(generators, votes.map(BigInt), seeds.map(BigInt)), b.commitments.map((c) => Buffer.from(c)));
  for (let i = 0; i < 3; i++) {
    tallies[i] += BigInt(votes[i]) * BigInt(b.weight);
    seedSums[i] = (seedSums[i] + BigInt(seeds[i]) * BigInt(b.weight)) % ORDER;
  }
  counted++;
}
// The same bytes under someone else's name do not open.
const first = stored.find(({ values: [b] }) => b.weight !== 0).values[0];
const copied = opened.openItem({ item: Buffer.from(first.encrypted_votes[0], "base64"), context: owner(maintainer.address) });
assert.equal(copied.ok, false);
opened.close();
assert.equal(counted, voters.length);
ok(`one request opened all ${counted} ballots: ${tallies.join(" / ")} (approve / reject / abstain)`);

const status = await tansu.send("execute", { maintainer: maintainer.address, project_key, proposal_id: proposal, tallies, seeds: seedSums });
assert.equal(status.tag, "Approved");
ok("Tansu checked the tally against its commitments and approved the proposal");
