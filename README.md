# itarel

Locked links on Stellar. You write a message or attach a file, pick who may open it (holders of a token, a list of wallets, members with a role, a time window) and share one link. Only wallets that meet the rule can decrypt it.

Live on testnet: <https://itarel.xyz>

> **Status: testnet prototype.** The cryptography is unaudited. While the itarel team runs the key servers, we could in principle read what you lock. Anyone who opens a secret can copy it.

## How it works

1. The browser encrypts the content (AES-256-GCM) and splits the key 2-of-3 across three key servers using identity-based encryption on BLS12-381. The identity is bound to the network, the Engine contract and the policy id.
2. A Soroban **Engine** contract stores the rule, the encrypted header and either the ciphertext itself (up to 4 KB) or the SHA-256 and size of an off-chain blob.
3. To open, the reader calls `request` on the Engine. If the rule holds, the contract writes a short-lived **grant** that is tied to a one-time session key.
4. Each key server reads that grant straight from the ledger. If it is there, the server returns its key share encrypted to the session key. Two shares decrypt the content in the browser.

Key servers keep no state and never see the content. They register themselves in a permissionless **Registry** contract with a proof of possession of their key.

## Repository

| Path | What |
|---|---|
| `crates/itarel-crypto` | Threshold IBE, Shamir, header and payload formats. arkworks on the client side, blst on the server side |
| `crates/itarel-wasm` | wasm-bindgen bindings that the browser uses |
| `crates/itarel-cli` | `itarel` dev CLI: encrypt, make a session, decrypt |
| `contracts/engine` | Policies, DNF rules, grants, open counter |
| `contracts/registry` | Key server registry with on-chain PoP check |
| `services/keyserver` | Axum HTTP server: `GET /v1/info`, `POST /v1/key` |
| `services/keyserver-vercel` | The same server as a Vercel Rust function (testnet hosting) |
| `packages/crypto` | `@itarel/crypto`, the built WASM (committed) |
| `packages/sdk` | `@itarel/sdk`, a TypeScript client: lock, open, relay validation |
| `apps/web` | Next.js app |
| `docs/protocol.md` | Formats, domains and the trust model |

## Develop

Requirements:
- stable Rust
- the `stellar` CLI 30+
- `wasm-pack`
- Node 22+
- pnpm 11
- `jq`

```sh
pnpm install
cargo test --workspace --features itarel-crypto/server   # unit, cross-library and contract tests
pnpm test                                                # TypeScript type checks and the WASM roundtrip
scripts/e2e-testnet.sh                                   # full flow on testnet: deploy, 3 servers, CLI + SDK
```

To run the app locally against testnet:

```sh
scripts/dev-local.sh              # first run deploys contracts, registers 3 local key servers, writes apps/web/.env.local
pnpm --filter @itarel/web dev     # in another terminal → http://localhost:3000
```

`.dev/` holds the local master keys and contract ids. It is gitignored.

Only in `next dev`, you can sign without a wallet extension by setting a testnet secret in `localStorage["itarel:dev-secret"]`. Production builds strip this out.

Rebuild the WASM after changing the crypto crate:

```sh
pnpm --filter @itarel/crypto build
```

## Deploy

**Contracts.** Build with `stellar contract build --package itarel-engine` (and the same for `itarel-registry`), then `stellar contract deploy`. Neither contract has an admin and neither is upgradeable.

**Key servers.** Each operator runs:

```sh
itarel-keyserver keygen > key.json      # {msk, mpk, key_id}; keep msk secret
ITAREL_MSK=… itarel-keyserver pop G…    # proof of possession, bound to the operator address
stellar contract invoke --id $REGISTRY -- register --operator G… --url https://… --mpk … --pop …
ITAREL_MSK_FILE=… ITAREL_RPC_URL=… ITAREL_NETWORK_PASSPHRASE=… ITAREL_ENGINES=C… itarel-keyserver
```

There is a container recipe in `services/keyserver/Dockerfile`, built from the repo root; CI publishes it as `ghcr.io/sayweer/itarel-keyserver`. Other settings:
- `ITAREL_BIND` or `PORT`
- `ITAREL_TRUST_PROXY=1` behind a proxy
- `ITAREL_RATE_PER_MIN`

The testnet demo runs its three servers as Vercel Rust functions (`services/keyserver-vercel`) in three regions: `scripts/deploy-keyservers.sh <engine>` creates or updates the projects, keeps the master keys in the gitignored `.dev/` and uploads only tracked files. All three are in one team's account, so this spreads load and outages, not trust. Before mainnet they move to separate operators on paid hosting.

**Web (Vercel).** Set the root directory to `apps/web`; the variables are listed in `apps/web/.env.example`. For files over 4 KB, connect a Vercel Blob store, which provides `BLOB_READ_WRITE_TOKEN`, and set `NEXT_PUBLIC_BLOB_BASE_URL` to the store's public URL. To pay readers' network fees and activate empty wallets, fund a sponsor account and set `ITAREL_SPONSOR_SECRET`. Readers do not sign a transaction to open: the sponsor is the transaction source and the reader's wallet signs only a Soroban authorization entry for that one `request` call, so the wallet shows no fee and needs no balance. Wallets that cannot sign authorization entries fall back to a signed transaction wrapped in a fee-bump, where the wallet may display a fee that the sponsor pays. The sponsor's sequence number is shared: the relay queues sponsored opens, waits for each to land and rebuilds one that lost a race, so throughput is a few opens per ledger; real volume needs channel accounts. If the sponsor cannot send a request (quota, balance, load), the reader's wallet is asked to pay the fee instead. Before sponsoring, the relay simulates every request: failing or inflated transactions are refused, and a daily cap (`ITAREL_RELAY_DAILY`) bounds total spend. Set `NEXT_PUBLIC_COMMITTEE` to the `key_id`s of your key servers: the registry is open to anyone, so without it new secrets are locked to whichever three entries come first. The limits that protect the sponsor and the blob store are shared across instances when an Upstash Redis store is connected (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`); without it they fall back to per-instance memory, which is only good for a demo.

`apps/web/test/live.mjs` checks a deployed site end to end (upload, sponsored open, wallet activation, share image, removal); it needs `ENGINE`, `REGISTRY`, `CREATOR_SECRET` and `READER_SECRET`.

## Limits worth knowing

- **Rule contracts are untrusted.** A token or role contract named in a rule runs while a reader opens the link. If it asks for anything from the reader's wallet (a transfer, say), the SDK refuses to sign and the relay refuses to sponsor: only an authorization for the Engine's own `request` call, with no nested calls, is accepted.
- **Wallets with no account.** When a sponsor is configured, a reader whose wallet has no account yet gets one opened at 0 XLM, with the sponsor covering the reserve. This only happens if the address meets the link's rule at that moment, and it is rate-limited.
- **The rule is checked when the grant is written.** Key servers only read the grant, which lasts about 10 minutes, so a reader who sells their tokens right after a grant can still finish opening.
- **A balance rule proves possession at one moment.** The same tokens can be passed from wallet to wallet (or borrowed) to open a link from each of them, and a frozen trustline still counts as a balance. Add an "authorized" condition if that matters.
- **Links expire unless extended.** A policy lives about 180 days on chain (the network maximum). Anyone can call `extend` on the Engine to renew it; opening does not renew it, so a reader or the sponsor never pays a link's rent. The contracts themselves must be kept alive by their operator with `scripts/keepalive.sh`.
- **What is public.** The note, the rule (including every address in a wallet list), the creator's address and the address of every wallet that opens a link are on chain. The encrypted payload size is also visible. Text and its metadata are padded together to a multiple of 64 bytes, so this size reveals only a range for the message length. Files have no padding.
- **Removing deletes the copy on chain only.** `remove` wipes the header and ciphertext from contract storage, but past ledger history still contains them, and whoever opened the content already has it.

## License

MIT, see [LICENSE](LICENSE). The bundled fonts in `apps/web/assets` are under the SIL Open Font License; their license texts sit next to them.
