<div align="center">

<img src="apps/web/public/icon-512.png" alt="itarel" width="104" height="104">

# itarel

**Your contract decides who opens it.**

itarel locks files, votes and messages on Stellar. Your own Soroban contract says who can open each one, and when. For example, a freelancer's file opens when the escrow pays out, and ballots open when voting ends.

[![ci](https://github.com/sayweer/itarel/actions/workflows/ci.yml/badge.svg)](https://github.com/sayweer/itarel/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-orange.svg)](#testnet-deployment)

[Live app](https://itarel.xyz) · [How it works](https://itarel.xyz/how) · [Integration guide](docs/integrate.md) · [Run a key server](operator/README.md) · [Protocol](docs/protocol.md) · [Run it locally](#getting-started)

</div>

> [!WARNING]
> **Testnet prototype.** The cryptography has not been audited. The itarel team currently runs all three key servers, so we could in principle read what you lock. Anyone who opens a secret can copy it. Do not use itarel for anything you cannot afford to leak.

## Contents

- [Overview](#overview)
- [How it works](#how-it-works)
- [Access rules](#access-rules)
- [Security model](#security-model)
- [Testnet deployment](#testnet-deployment)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Using the SDK](#using-the-sdk)
- [Testing](#testing)
- [Deployment](#deployment)
- [Limitations](#limitations)
- [License](#license)

## Overview

- **One function connects your contract.** Add a read-only `can_open` and itarel asks it every time. See the [integration guide](docs/integrate.md).
- **Strict locks.** The person who locks something can bind themselves too: no early opening, no taking it back.
- **Boxes for votes and bids.** Many people seal items to one rule, and a single request opens them all once the rule holds.
- **Works with existing contracts.** Full runs against testnet copies of [Tansu's](examples/secret-ballot.mjs) voting contract and [Trustless Work's](examples/escrow-delivery.mjs) escrow needed no change to either. itarel is not affiliated with them.
- **Rules without a contract.** Token balance, a wallet list, a contract role or a time window are built in.
- **Encrypted in the browser.** The key is split across three key servers and any two are needed. The servers never receive the content.
- **No admin keys.** The contracts have no owner and no upgrade path.

The repository also contains a finished app built on this: [itarel.xyz](https://itarel.xyz), where Stellar token communities share links that only their holders can open. It is available in English and Turkish.

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor C as Creator
    participant E as Engine contract
    participant K as Key servers (2 of 3)
    actor R as Reader

    Note over C: Encrypt content and split the key<br/>in the browser
    C->>E: create(rule, header, content)
    C-->>R: Share the link
    R->>E: request(policy, session key)
    Note over E: Evaluate the rule and<br/>write a short-lived grant
    R->>K: POST /v1/key
    K->>E: Read the policy and grant from the ledger
    K-->>R: Key share, encrypted to the session key
    Note over R: Combine two shares and decrypt<br/>in the browser
```

1. **Lock.** The browser encrypts the content with AES-256-GCM and splits the key 2-of-3 using identity-based encryption on BLS12-381. The identity is bound to the network, the Engine contract and the policy id, so a ciphertext cannot be moved to another deployment.
2. **Store.** The **Engine** contract stores the rule, the encrypted header, and either the ciphertext (up to 4 KB) or the SHA-256 and size of an off-chain blob.
3. **Request.** The reader calls `request` on the Engine. If the rule holds, the contract writes a **grant** that lasts 120 ledgers (about 10 minutes) and is tied to a one-time session key.
4. **Open.** Each key server reads the grant directly from the ledger and returns its key share, encrypted to that session key. The browser verifies every share and decrypts once it has two valid ones.

Key servers are stateless. They register in a permissionless **Registry** contract, which checks a proof of possession of their key on chain.

Byte formats, domain separators and the full opening protocol are in [docs/protocol.md](docs/protocol.md).

## Access rules

A rule has up to 4 clauses, and each clause has up to 4 conditions. **Every** condition in a clause must hold, and **any one** clause is enough to open the link. With `strict: false` the creator can also always open and remove what they locked; with `strict: true` the rule binds them like everyone else.

| Condition | Holds when |
|---|---|
| `TimeAfter(t)` / `TimeBefore(t)` | the ledger time is at or after `t` / before `t` |
| `Balance(token, min)` | the reader holds at least `min` of a Stellar asset (through its SAC) or SEP-41 token |
| `Authorized(token)` | the asset's issuer has authorized the reader's trustline |
| `Role(contract, role)` | `has_role` on the contract returns a role for the reader (OpenZeppelin `stellar-access` interface) |
| `Allows(contract, item)` | the contract's `can_open(reader, policy, item)` returns `true`. `item` says what is being asked about, for example a job id |
| `AnyOf(addresses)` | the reader is on a list of up to 32 addresses. The web app splits longer lists, up to 128, across clauses |

For example, "holds at least 100 tokens **and** it is before Friday, **or** is one of these three wallets" is a rule with two clauses.

## Security model

| Party | What it can do |
|---|---|
| One key server | Learns nothing about the content. It can refuse to answer, but the other two are enough. |
| Two colluding key servers | Can read **everything** locked to that committee. |
| Your app's RPC provider | Can show a false rule, escrow state or sender. Use one the other party does not control. |
| A key server's RPC provider | Can trick that server into releasing its share by reporting a false grant. |
| A reader who opened a link | Can copy the content. Removing the link does not take it back. |
| Anyone watching the chain | Sees the metadata listed below, but not the content. |

**What is public.** The note, the rule (including every address in a wallet list), the creator's address, the address of every wallet that opens a link, and the size of the encrypted payload. Text is padded to a multiple of 64 bytes, so its size reveals only a range. Files are not padded.

**Rule contracts are untrusted.** A token or role contract named in a rule runs while a reader opens the link. The SDK refuses to sign, and the relay refuses to sponsor, anything other than an authorization for the Engine's own `request` call with no nested calls. A malicious rule therefore cannot ask the reader's wallet for a transfer.

**The committee is a trust decision.** All three testnet servers are run by one team, so today the threshold protects against outages, not against us. Before mainnet they will move to separate operators.

The complete trust model is in [docs/protocol.md](docs/protocol.md#trust-model).

## Testnet deployment

The site runs Engine v3. Links made on v2 keep opening.

| | |
|---|---|
| App | <https://itarel.xyz> |
| Engine | [`CA744PAQMRX2P63DKF5IUHIZWMQSEJQ3CSE7F63J7WTLRV22HZVR5PUI`](https://stellar.expert/explorer/testnet/contract/CA744PAQMRX2P63DKF5IUHIZWMQSEJQ3CSE7F63J7WTLRV22HZVR5PUI) |
| Registry | [`CDDQIKMMLFFSGNJWIHVB4TEJWBFOVHYO4JFOURTDJDN36KJ2IQ3G2HCL`](https://stellar.expert/explorer/testnet/contract/CDDQIKMMLFFSGNJWIHVB4TEJWBFOVHYO4JFOURTDJDN36KJ2IQ3G2HCL) |
| Trustless Work gate | [`CDU76AXYJHQ53YMMTSPTAICYLXGWMRP5APCMBGWAUJOLDAO5AD46BDWC`](https://stellar.expert/explorer/testnet/contract/CDU76AXYJHQ53YMMTSPTAICYLXGWMRP5APCMBGWAUJOLDAO5AD46BDWC) |
| Engine v2 (older links) | [`CBYBESUAFPOCDVLD5X6ZULNVYG76LBSCBG2XHYEHFDWEWQDPN3HXOKS5`](https://stellar.expert/explorer/testnet/contract/CBYBESUAFPOCDVLD5X6ZULNVYG76LBSCBG2XHYEHFDWEWQDPN3HXOKS5) |
| Key servers | [`itarel-ks-1`](https://itarel-ks-1.vercel.app/v1/info), [`itarel-ks-2`](https://itarel-ks-2.vercel.app/v1/info), [`itarel-ks-3`](https://itarel-ks-3.vercel.app/v1/info) |

There is no mainnet deployment.

## Repository layout

| Path | Contents |
|---|---|
| [`contracts/engine`](contracts/engine) | Soroban contract: policies, rules, grants, open counter |
| [`contracts/registry`](contracts/registry) | Soroban contract: key server registry with an on-chain proof-of-possession check |
| [`contracts/gate-trustless-work`](contracts/gate-trustless-work) | Soroban contract: lets Trustless Work escrows decide who opens |
| [`contracts/sample-escrow`](contracts/sample-escrow) | Soroban contract: a small escrow that shows `can_open`, used by the site's demo |
| [`examples`](examples) | A secret Tansu vote and an escrow delivery, runnable on testnet |
| [`interop`](interop) | Tests against the real Tansu and Trustless Work contracts |
| [`operator`](operator) | Everything an independent organization needs to run a key server |
| [`crates/itarel-crypto`](crates/itarel-crypto) | Threshold IBE, Shamir, header and payload formats (arkworks on the client, blst on the server) |
| [`crates/itarel-wasm`](crates/itarel-wasm) | `wasm-bindgen` bindings used by the browser |
| [`crates/itarel-cli`](crates/itarel-cli) | `itarel` developer CLI: `encrypt`, `session`, `decrypt` |
| [`services/keyserver`](services/keyserver) | Key server (Axum) |
| [`services/keyserver-vercel`](services/keyserver-vercel) | The same server as a Vercel Rust function, used on testnet |
| [`packages/crypto`](packages/crypto) | `@itarel/crypto`: the built WASM, committed to the repo |
| [`packages/sdk`](packages/sdk) | `@itarel/sdk`: TypeScript client for locking, opening and relay validation |
| [`apps/web`](apps/web) | Next.js app: site, link composer, reader page, relay and upload APIs |
| [`docs/integrate.md`](docs/integrate.md) | How to connect your own contract and app |
| [`docs/protocol.md`](docs/protocol.md) | Protocol specification and trust model |
| [`scripts`](scripts) | Local development, end-to-end tests, deployment and contract keepalive |

## Getting started

### Prerequisites

- Stable Rust with the `wasm32v1-none` target
- [`stellar` CLI](https://developers.stellar.org/docs/tools/cli) 30 or later
- Node.js 22 or later and pnpm 11
- `jq`
- [`wasm-pack`](https://github.com/rustwasm/wasm-pack), only if you change the crypto crates

### Run locally against testnet

```sh
git clone https://github.com/sayweer/itarel.git
cd itarel
pnpm install
scripts/dev-local.sh
```

On its first run, `dev-local.sh` creates funded testnet accounts, deploys the contracts, registers three local key servers and writes `apps/web/.env.local`. It then keeps the servers running, so start the app in a second terminal:

```sh
pnpm --filter @itarel/web dev     # http://localhost:3000
```

- Local master keys and contract ids are kept in `.dev/`, which is gitignored. `scripts/dev-local.sh --reset` starts over with new ones.
- Without a blob store, only content that fits on chain can be locked. Without Redis, the "My links" and statistics pages are disabled.
- In `next dev` only, you can sign without a wallet by setting a testnet secret in `localStorage["itarel:dev-secret"]`. Production builds strip this out.

### Rebuild the WASM

The built WASM is committed. After changing `itarel-crypto` or `itarel-wasm`, rebuild it:

```sh
pnpm --filter @itarel/crypto build
```

## Using the SDK

`@itarel/sdk` is a workspace package and is not published to npm yet. This is the core flow:

```ts
import { Itarel } from "@itarel/sdk";

const itarel = await Itarel.create({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  engineId: "C…",
  registryId: "C…",
  committee: ["…", "…", "…"], // key_ids of the key servers you trust
});

// Lock: only this wallet can open it
const { policyId } = await itarel.lock({
  creator,         // G… address
  sign: signTx,    // (xdr, { networkPassphrase, address }) => Promise<signed xdr>
  strict: false,   // true: the creator is bound by the rule and cannot remove it
  rule: [[{ type: "anyOf", addresses: [reader] }]],
  note: "Visible to everyone",
  content: {
    kind: "text",
    name: "",
    mime: "text/plain;charset=utf-8",
    data: new TextEncoder().encode("hello"),
  },
});

// Open
const { content } = await itarel.open({ policyId, caller: reader, sign: signTx });
console.log(new TextDecoder().decode(content.data));
```

`committee` is required for locking: anyone can register a key server, so the SDK refuses to pick servers for you. For contract rules and boxes see the [integration guide](docs/integrate.md). Content over 4 KB also needs `uploadBlob` when locking and `fetchBlob` when opening. [`packages/sdk/test/e2e.mjs`](packages/sdk/test/e2e.mjs) covers files, multi-clause rules and sponsored opens.

## Testing

```sh
# Rust: crypto, cross-library and contract tests
cargo test --workspace --features itarel-crypto/server
cargo clippy --workspace --all-targets --features itarel-crypto/server -- -D warnings

# TypeScript: type checks, SDK tests and the WASM roundtrip (needs the key server binary)
cargo build --release -p itarel-keyserver
pnpm test
pnpm --filter @itarel/web lint

# Votes and escrows against the real Tansu and Trustless Work contracts, in the Soroban test host
scripts/interop.sh

# Full flow on testnet: deploys contracts, starts three servers, runs the CLI, the SDK and both examples
scripts/e2e-testnet.sh
ONLY=apps scripts/e2e-testnet.sh   # only the examples
```

CI runs the Rust and TypeScript checks and a production web build on every pull request and every push to `main`.

`apps/web/test/live.mjs` checks a deployed site end to end: upload, sponsored open, wallet activation, share image and removal. Run it from `apps/web` with `ENGINE`, `REGISTRY`, `COMMITTEE`, `CREATOR_SECRET` and `READER_SECRET` set. `SITE` and `BLOB` override the target site and blob store.

## Deployment

### Contracts

```sh
stellar contract build --package itarel-engine
stellar contract build --package itarel-registry
stellar contract deploy --wasm target/wasm32v1-none/release/itarel_engine.wasm   --source-account <account> --network testnet
stellar contract deploy --wasm target/wasm32v1-none/release/itarel_registry.wasm --source-account <account> --network testnet
```

Contracts do not extend their own lifetime. Their operator must run `scripts/keepalive.sh <engine> <registry> [<package>:<contract>…]` regularly (monthly is enough). If they are archived, no link opens until they are restored.

### Key servers

To run a server for someone else's app, use the [operator kit](operator/README.md): Docker, automatic HTTPS and one script. The underlying steps are:

```sh
itarel-keyserver keygen > key.json            # {msk, mpk, key_id}; keep msk secret
ITAREL_MSK=… itarel-keyserver pop G…          # proof bound to the operator address
stellar contract invoke --id $REGISTRY --source-account <operator> --network testnet -- \
  register --operator G… --url https://… --mpk … --pop …
```

Then start the server by running `itarel-keyserver` with these variables:

| Variable | Required | Description |
|---|---|---|
| `ITAREL_MSK` or `ITAREL_MSK_FILE` | yes | Master key in hex, or the path to a file containing only that hex |
| `ITAREL_RPC_URL` | yes | Stellar RPC endpoint. The server trusts it to report grants, so choose it carefully |
| `ITAREL_NETWORK_PASSPHRASE` | yes | Network passphrase |
| `ITAREL_ENGINES` | yes | Comma-separated Engine contract ids to serve |
| `ITAREL_BIND` | no | Listen address, default `0.0.0.0:8787`. `PORT` takes precedence if set |
| `ITAREL_TRUST_PROXY` | no | Set to `1` behind a proxy to read the client IP from `X-Forwarded-For` |
| `ITAREL_RATE_PER_MIN` | no | Rate limit per minute, default `60` |

The server exposes `GET /health`, `GET /v1/info` and `POST /v1/key`. CI publishes a container image as `ghcr.io/sayweer/itarel-keyserver`. To build it yourself, run this from the repo root:

```sh
docker build -f services/keyserver/Dockerfile -t itarel-keyserver .
```

The testnet servers run as Vercel functions in three regions. `scripts/deploy-keyservers.sh <engine>` creates or updates them, keeps the master keys in `.dev/` and uploads only tracked files.

### Web app

Deploy `apps/web` to Vercel as the root directory. Every variable is listed in [`apps/web/.env.example`](apps/web/.env.example). These need attention in production:

| Variable | Why it matters |
|---|---|
| `NEXT_PUBLIC_ENGINE_ID`, `NEXT_PUBLIC_REGISTRY_ID` | The contracts to use |
| `NEXT_PUBLIC_LEGACY_ENGINE_IDS` | Earlier Engine contracts whose links must keep opening. The key servers need them in `ITAREL_ENGINES` too |
| `NEXT_PUBLIC_DEMO_ENGINE_ID`, `NEXT_PUBLIC_SAMPLE_ESCROW_ID` | The `/demo` pages. A separate Engine keeps their throwaway accounts out of the statistics |
| `NEXT_PUBLIC_COMMITTEE` | `key_id`s of your key servers. Without it nothing can be locked |
| `NEXT_PUBLIC_SITE_URL` | Base URL for share links and preview images |
| `BLOB_READ_WRITE_TOKEN`, `NEXT_PUBLIC_BLOB_BASE_URL` | Vercel Blob store, required for content over 4 KB |
| `ITAREL_SPONSOR_SECRET` | Funded account that pays readers' fees and activates empty wallets |
| `ITAREL_RELAY_DAILY`, `ITAREL_ACTIVATE_DAILY` | Daily caps on sponsored opens and wallet activations |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Limits shared across instances, plus "My links" and statistics. Without it, limits are per instance and only suitable for a demo |

<details>
<summary><strong>How sponsored opens work</strong></summary>

- The sponsor is the transaction source. The reader's wallet signs only a Soroban authorization entry for that one `request` call, so it shows no fee and needs no balance.
- Wallets that cannot sign authorization entries sign a transaction instead, which the sponsor wraps in a fee bump. The wallet may display a fee, but the sponsor pays it.
- The relay simulates every request before sponsoring it and refuses failing or inflated transactions.
- A reader whose wallet has no account yet gets one opened at 0 XLM, with the sponsor covering the reserve. The address must meet the link's rule at that moment, and activations are rate-limited.
- If the sponsor cannot send a request because of quota, balance or load, the reader's wallet is asked to pay the fee.
- All sponsored opens share one account sequence, so throughput is a few opens per ledger. Higher volume needs channel accounts.

</details>

## Limitations

- **Links expire unless extended.** A policy lives about 180 days on chain, the network maximum. Anyone can renew it by calling `extend` on the Engine. Opening a link does not renew it, so readers and the sponsor never pay its rent.
- **Rules are checked once, when the grant is written.** A reader who sells their tokens right after that can still finish opening for about 10 minutes.
- **A balance proves possession at one moment.** The same tokens can be moved or borrowed to open a link from several wallets. A frozen trustline still counts as a balance; add an `Authorized` condition if that matters.
- **Removal does not erase history.** `remove` wipes the header, ciphertext, rule and note from contract storage and blocks further opens, but earlier ledger history still contains them.

## License

[MIT](LICENSE). The fonts bundled in `apps/web/assets` are under the SIL Open Font License; their license texts are next to them.
