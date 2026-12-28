# Add itarel to your app

itarel keeps something encrypted until your contract says a person may open it. You need one read-only function in your contract and two calls in your app. No server of yours ever holds a key.

> [!WARNING]
> Testnet only and not audited. The itarel team runs all three key servers today, and any two of them can open what you lock. Independent operators have to take them over before this is safe for anything real ([run one](../operator/README.md)).

## Which path fits you?

| You have | Do this |
|---|---|
| Your own contract (escrow, marketplace, game…) | [Add `can_open`](#1-your-contract-decides) |
| Trustless Work escrows | [Use the ready-made gate](#trustless-work-escrows), change nothing |
| A vote or sealed bids: many people, one opening | [Use a box](#many-items-one-rule-votes-and-bids) |
| Only a token balance, a wallet list or a date | Skip the contract part, use a [built-in rule](../README.md#access-rules) |

## 1. Your contract decides

Add this function. itarel calls it each time someone asks to open:

```rust
/// May `caller` open this now? `item` is whatever you wrote in the rule, for example a job id.
pub fn can_open(env: Env, caller: Address, policy: BytesN<32>, item: Bytes) -> bool {
    let Ok(id) = BytesN::<32>::try_from(item) else { return false };
    let Ok(job) = load(&env, &id) else { return false };
    match job.status {
        Status::Paid => caller == job.buyer,
        Status::Disputed => caller == job.arbiter,
        _ => false,
    }
}
```

- Only read. Do not write state or call `require_auth`: the SDK refuses to sign if your contract asks the reader's wallet for anything extra.
- `false`, an error or a wrong return type all mean "no". Nothing opens by accident.
- `item` is at most 64 bytes.
- `policy` is the id of the lock. Use it if you store lock ids in your contract; otherwise ignore it.

[`contracts/sample-escrow`](../contracts/sample-escrow/src/lib.rs) is a complete contract with tests.

**If your contract is already deployed and cannot change,** write a small separate contract that has `can_open` and reads yours. [`contracts/gate-trustless-work`](../contracts/gate-trustless-work/src/lib.rs) does exactly that and holds no state.

## 2. Your app locks and opens

`@itarel/sdk` is not on npm yet. Use it from this repository's workspace.

```ts
import { Itarel } from "@itarel/sdk";

const itarel = await Itarel.create({
  rpcUrl, networkPassphrase,
  engineId, registryId,
  committee: ["…", "…", "…"], // key ids of the servers you trust, required to lock
});

// The seller delivers
const { policyId } = await itarel.lock({
  creator: seller,
  sign,             // (xdr, { networkPassphrase, address }) => signed xdr, from the user's wallet
  strict: true,     // the seller is bound too: no early opening, no taking it back
  rule: [[{ type: "allows", contract: ESCROW, item: jobId }]],
  note: "Final files",                       // public
  content: { kind: "file", name: "logo.svg", mime: "image/svg+xml", data },
});

// The buyer opens, once your contract says yes
try {
  const { content } = await itarel.open({ policyId, caller: buyer, sign });
} catch (e) {
  if (e.code === "not_allowed") { /* your contract said no */ }
}
```

Store `policyId` next to the job. It is public.

`strict` has no default because it changes what you can promise. With `strict: false` the person who locked it can always open and delete it. With `strict: true` they are bound by the rule like everyone else.

Content over 4 KB is not stored on chain. Pass `uploadBlob` to `lock` and `fetchBlob` to `open`, and keep the encrypted bytes wherever you like. The hash is on chain, so changed bytes are refused.

### Before you lock against an escrow

- Lock after the escrow is funded and its roles can no longer change.
- Have the seller's app read the job first and check the buyer, amount and arbiter.
- Decide what happens after a refund. In the sample nobody can open the file then.

## Trustless Work escrows

```ts
import { trustlessWork } from "@itarel/sdk";

rule: [[trustlessWork(GATE, escrowId)]]                // single release
rule: [[trustlessWork(GATE, escrowId, milestoneIndex)]] // multi release, one file per milestone
```

| Escrow state | Who can open |
|---|---|
| Funded | nobody |
| Released | `approver` (the buyer) |
| Disputed, or resolved by the arbiter | `dispute_resolver` |

After an arbiter resolves a dispute, the escrow does not record who was paid. The gate therefore keeps the file open to the arbiter only, and the arbiter passes it on if the buyer should have it.

Full run on testnet: [`examples/escrow-delivery.mjs`](../examples/escrow-delivery.mjs).

## Many items, one rule: votes and bids

A box is a lock without content of its own. Anyone can seal an item to it, and one permission opens them all.

```ts
// Whoever runs the vote opens a box. It is strict by default: they cannot look early either.
const { policyId: box } = await itarel.createBox({
  creator: organizer, sign,
  rule: [[{ type: "timeAfter", at: votingEnds }, { type: "anyOf", addresses: [organizer] }]],
});

// Each voter, on their own device. No transaction: you store the returned bytes in your contract.
const sealed = await itarel.sealItem(box, content, voterAddress);

// After voting ends
const opened = await itarel.openBox({ policyId: box, caller: organizer, sign });
for (const { voter, sealed } of ballots) {
  const r = opened.openItem({ item: sealed, context: voter });
  if (r.ok) count(r.content); // a broken or copied ballot fails alone
}
opened.close();
```

- The last argument of `sealItem` ties the item to its owner. Someone who copies a sealed vote and submits it as their own gets an item that does not open. Take it from data the voter cannot fake, such as the address your contract recorded.
- The person who counts sees each vote after voting ends. This hides votes *during* the vote, not forever.
- A rule can name your contract here too, with `allows`.

We ran this against a testnet copy of Tansu's voting contract, unmodified, including its on-chain check of the tally: [`examples/secret-ballot.mjs`](../examples/secret-ballot.mjs).

## Before you ship

- [ ] `committee` lists servers run by people you trust to not collude. Any two of three can read everything.
- [ ] You tell users that whoever opens a file can copy it.
- [ ] Someone extends long-lived locks. They live about 180 days on chain, then need `extend`.
- [ ] You tested the "no" answers: before payment, a stranger, a refund.
- [ ] You do not put anything private in `note`, `item` or the rule. They are public.

Formats and trust model: [protocol.md](protocol.md). Not affiliated with Tansu or Trustless Work.
