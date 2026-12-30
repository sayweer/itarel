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

Content over 4 KB is not stored on chain. Pass `uploadBlob` to `lock` and `fetchBlob` to `open`, and keep the encrypted bytes wherever you like. The hash is on chain, so changed bytes are refused. `strict` cannot protect bytes that disappear, though: whoever runs that storage can withhold the file, so do not let the seller overwrite or delete it.

### Before you lock against an escrow

- Have the seller's app read the job from chain first and check the buyer, the amount, **the token** and the arbiter. A buyer could fund the job with a worthless token they made themselves, or name themselves as arbiter.
- If the deal can be edited later, tie the lock to its terms and not only to its id. Otherwise someone can finish the job, rewrite who the buyer is, and open the file.
- Lock only against a job that is **fully funded, unpaid and undisputed**. Otherwise the file may open at once, or for less than the agreed price.
- Decide what happens after a refund. In the sample nobody can open the file then.

## Trustless Work escrows

```ts
import { trustlessWork } from "@itarel/sdk";

const allowed = await trustlessWork(itarel, {
  gate: GATE,
  escrow: escrowId,
  // milestone: 0,   // multi release only: one file per milestone
  terms: {           // what the seller agreed to
    code: TW_CODE_HASH, // wasm hash of the Trustless Work contract your platform deploys
    approver: buyer,
    disputeResolver: arbiter,
    receiver: seller,
    amount: 5_000_000_000n,
    token: USDC,
    platform,         // the platform role of the escrow
    platformFee: 100, // basis points
  },
});
// then: rule: [[allowed]]
```

Nothing gets locked unless the escrow is exactly the agreed one and ready:

| Error | Meaning |
|---|---|
| `terms_changed` | the escrow on chain differs from `terms` |
| `escrow_used` | it was already released, disputed or resolved |
| `escrow_unfunded` | it does not hold the full amount yet. In a multi release escrow, that means all open milestones |

These checks trust the RPC you use. Use one the buyer does not control.

**Set `code` from your own release, never by reading it from the escrow.** A buyer can deploy a look-alike contract that shows the agreed terms and simply says "released". The code hash exposes that. It does not prove the record is honest, because a buyer can write a paid record first and then upgrade their contract to the genuine code. That is what `escrow_used` catches. Get the hash with `stellar contract info hash --wasm escrow.wasm`, or from the platform that deploys the escrows.

| Escrow state | Who can open |
|---|---|
| Funded | nobody |
| Released | `approver` (the buyer) |
| Disputed before release, or resolved by the arbiter | `dispute_resolver` |

The file belongs to these exact terms, not to the escrow address. Trustless Work lets the platform edit an escrow whenever its balance is zero, even after it paid out or refunded. If the buyer, arbiter, receiver, platform, amount, token or fee change, the file closes for everyone, including a buyer who already paid. To prevent that, fund the escrow with one extra unit (0.0000001 of the token). The balance then never reaches zero and Trustless Work refuses every edit. Otherwise the buyer should open and save the file right after paying.

**In a multi release escrow you trust the platform, unless that extra unit stays in.** The escrow does not record how much a milestone paid. At zero balance, a platform working with the buyer can rebuild a refunded milestone at a tiny price, have it released, and write the old price back. The file then opens for the buyer. Fund the extra unit before the seller locks. `trustlessWork` refuses a multi release escrow whose platform is also the buyer.

After an arbiter resolves a dispute, the escrow does not record who was paid. The gate therefore keeps the file open to the arbiter only, and the arbiter passes it on if the buyer should have it.

Full run on testnet: [`examples/escrow-delivery.mjs`](../examples/escrow-delivery.mjs).

## Many items, one rule: votes and bids

A box is a lock without content of its own. Anyone can seal an item to it, and one permission opens them all. Boxes are always strict.

```ts
import { earliestOpen } from "@itarel/sdk";

// Whoever runs the vote opens a box. They cannot look early either.
const { policyId: box } = await itarel.createBox({
  creator: organizer, sign,
  rule: [[{ type: "timeAfter", at: votingEnds }, { type: "anyOf", addresses: [organizer] }]],
});

// Each voter, on their own device. Check the box first: a hidden second path could open it early.
const { rule } = await itarel.getPolicy(box);
if (earliestOpen(rule) < votingEnds) throw new Error("this box can be opened before voting ends");
// No transaction: you store the returned bytes in your contract.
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
- This check is only as honest as the RPC you read from. The box id commits to its creator, not to its rule, so an RPC working with the organizer could show voters a stricter rule than the real one. Use an RPC the organizer does not control, or compare two.
- `sealItem` refuses a box whose committee is weaker than your own pinned one. It does not judge the rule, which is why the check above matters. It ignores `allows` conditions: if your contract also has a say, make sure it says no until voting ends.
- The person who counts sees each vote after voting ends. This hides votes *during* the vote, not forever.
- A rule can name your contract here too, with `allows`.

We ran this against a testnet copy of Tansu's voting contract, unmodified, including its on-chain check of the tally: [`examples/secret-ballot.mjs`](../examples/secret-ballot.mjs). One limit comes from Tansu's design and stays: a member who submits a ballot nobody can read blocks the final tally, because their share of the proof is missing. itarel shows whose ballot it is.

## Before you ship

- [ ] `committee` lists servers run by people you trust to not collude. Any two of three can read everything.
- [ ] You tell users that whoever opens a file can copy it.
- [ ] Someone extends long-lived locks. They live about 180 days on chain, then need `extend`.
- [ ] You tested the "no" answers: before payment, a stranger, a refund, a deal edited afterwards.
- [ ] You do not put anything private in `note`, `item` or the rule. They are public.

Formats and trust model: [protocol.md](protocol.md). Not affiliated with Tansu or Trustless Work.
