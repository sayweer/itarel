# itarel protocol, v3

This document describes what the code does today, so the formats can be checked and reimplemented. If any constant changes, existing ciphertexts can no longer be opened, so a change means a new protocol version.

Version 3 adds strict policies, rules decided by an app's own contract (`Allows`) and boxes. The formats of version 2 are unchanged, and clients and key servers keep serving the earlier Engine.

Version 2 changed the header (`ITR2`, with a key commitment), the sealing AAD (now also bound to the header), the plaintext layout (explicit length, padded text) and the Engine (open counter in its own entry, `grant` refuses removed policies, `remove` also wipes the rule and note). Version 1 headers are refused; they were only ever used on testnet.

## Notation

- BLS12-381 with generators `g1` and `g2`, and `e(·,·)` the pairing.
- Group elements use the zcash big-endian encoding, which arkworks, blst and the Soroban host all share. The one exception is the GT element hashed in the KDF (see below).
  - G1: compressed 48 bytes, uncompressed 96 bytes.
  - G2: compressed 96 bytes, uncompressed 192 bytes.
- `H(x)` is RFC 9380 hash-to-curve into G1 (`XMD:SHA-256_SSWU_RO_`) with domain separation tag `ITAREL-V1-ID-BLS12381G1_XMD:SHA-256_SSWU_RO_`.
- `‖` means concatenation and `sha256` is SHA-256.

## Key servers

- Each server holds a secret scalar `msk`.
- Its public key is `mpk = msk·g2`, sent as the 192-byte uncompressed encoding.
- `key_id = sha256("itarel/keyid/v1" ‖ mpk)`.
- Proof of possession: `pop = msk·H_pop(mpk ‖ xdr(operator))`, where `H_pop` is hash-to-curve with DST `ITAREL-V1-POP-BLS12381G1_XMD:SHA-256_SSWU_RO_`.
- The Registry accepts a server only if `e(pop, g2) = e(H_pop(mpk ‖ xdr(operator)), mpk)` holds, checked with `pairing_check` on chain. This stops someone registering a key they do not control, and because the proof names the operator address, a copied proof is useless to anyone else. Rogue-key attacks do not apply here, because keys are never aggregated.
- A server URL must be `https://` followed by a host (plain `http://` only for `localhost` and `127.0.0.1`), with no whitespace, `@` or backslash. Clients check the URL again before using it.
- `set_operator` hands a record to a new operator address; both the old and the new operator sign. The key and `key_id` never change.

## Identity

```
identity (112 bytes) = "itarel/id/v1\0\0\0\0" (16) ‖ sha256(network passphrase) (32) ‖ engine contract id (32) ‖ policy id (32)
policy id            = sha256("itarel/policy/v3" ‖ XDR(ScVal::Address(engine)) ‖ XDR(ScVal::Address(creator)) ‖ salt32)
```

The contract computes the policy id when the policy is created, and clients compute the same value locally. Because the identity includes the network and the Engine, a ciphertext cannot be moved to another deployment. The policy id includes the Engine too, so a creator cannot reuse an id on a newer Engine to swap what an existing link shows. (Version 2 ids were `sha256("itarel/policy/v1" ‖ creator ‖ salt32)`.)

## Encryption (client)

With `n ≤ 8` servers and threshold `t`:

The client resolves each pinned `key_id` through the Registry. The reply comes from an RPC node, so the client recomputes `key_id` from the returned `mpk` and refuses to encrypt if it differs from the pinned value. Without this check a lying RPC could substitute its own key and read everything locked afterwards.

1. Pick a random 32-byte DEK and seal the content.
   - `sealed = nonce12 ‖ AES-256-GCM(DEK, nonce, plaintext, aad = identity ‖ sha256(header))`. The header does not depend on the sealed content, so it is built first (steps 2 to 5).
   - `plaintext = 0x02 ‖ kind(0 text, 1 file) ‖ u16 len ‖ name ‖ u16 len ‖ mime ‖ u32 len ‖ data ‖ zero padding`, where lengths are big-endian and name/mime are UTF-8. Text is padded so the plaintext length is a multiple of 64 bytes: the size visible on chain reveals a 64-byte bucket, not the exact message length. Files are not padded. A decoder rejects non-zero padding.
2. Split the DEK with Shamir `t`-of-`n` over GF(256). Share `i` gets x coordinate `i+1`.
3. Pick a random scalar `r`. Set `U = r·g2`, compressed to 96 bytes.
4. For each server `i`:
   - `k_i = sha256("itarel/kdf/v1" ‖ GT(e(r·H(identity), mpk_i)) ‖ U ‖ mpk_i ‖ identity ‖ [i])`
   - `enc_share_i = share_i XOR k_i`
5. `commit = sha256("itarel/commit/v2" ‖ DEK ‖ identity)`.

```
header = "ITR2" ‖ t ‖ n ‖ key_id[0..n] (32 each) ‖ U (96) ‖ enc_share[0..n] (32 each) ‖ commit (32)
```

For 2-of-3 the header is 326 bytes.

Why the commitment: AES-GCM is not key-committing, and nothing forces a creator to put all shares on one polynomial. Without it, a creator could craft shares so that different server subsets yield different DEKs, and a ciphertext that decrypts to a different plaintext under each. With it, every reader either recovers the one committed DEK or fails.

### Boxes: many items under one policy

A box is a policy with `Content::Box`. The Engine refuses a box that is not strict. It has no content of its own, and its header only names the committee:

```
committee header = "ITC1" ‖ t ‖ n ‖ key_id[0..n] (32 each)
item             = header("ITR2", as above) ‖ sealed
```

Anyone can seal an item to an existing box. It uses the steps above with the box's identity and two additions:

- The item must be sealed to exactly the committee and threshold in the box. A client that opens the box rejects any other item.
- `aad = identity ‖ sha256(header) ‖ context`. The context is chosen by the app and names the item's owner, for example the voter's address. An item copied under another name does not open. For a policy's own content the context is empty.

The Engine does not see items. The app stores them wherever it likes. One grant yields the identity key shares, and those open every item of the box: the client verifies the shares once, then does `t` pairings per item. A malformed item fails alone.

Before sealing, the client reads the box from chain and refuses if a server is not in its own pinned list, or if the threshold is below a majority of either that list or the box's committee. It does not judge the rule: the app checks that the box cannot open too early (`earliestOpen` in the SDK).

`GT(·)` is the arkworks `PairingOutput::serialize_compressed` encoding of the Fq12 element: 576 bytes, coefficients in arkworks tower order, with each Fp in **little-endian**. This differs from the big-endian point encoding. Only clients hash it, so an implementation must reproduce exactly this layout.

## Opening

1. The reader creates a session secret `s` and its public point `S = s·g1`, compressed to 48 bytes.
2. The reader calls `Engine.request(policy, caller, S, clause)`.
   - The contract checks `caller.require_auth()` and evaluates rule clause `clause` for the caller. The creator always passes, unless the policy is strict.
   - It then writes `Grant{session_pk: S, expires_ledger: now + 120}` into temporary storage under the key `(policy, caller)`.
   - If the caller had no live grant and is not a creator who passed without the rule, it increments the open counter (a separate `Opens(policy)` entry, so an open never rewrites the policy) and emits `Opened`. The number of `Opened` events equals the counter.
   - `request` does not extend any entry's lifetime. Only `create` and `extend` do, for the policy and its counter together; whoever calls them pays the rent. A policy that is not extended within about 180 days is archived and can no longer be opened.
3. The reader sends `POST /v1/key {engine, policy, caller}` to each server.
   - The server fetches the Policy and the Grant with one `getLedgerEntries` call. It refuses if the grant is missing, expired or removed. It does no simulation and keeps no state.
   - The server returns its share of the identity key `usk = msk·H(identity)`, ElGamal-encrypted to the session key in G1: `c1 = k·g1`, `c2 = usk + k·S`.
4. The client recovers `usk = c2 − s·c1` and checks `e(usk, g2) = e(H(identity), mpk)` for each reply as soon as it arrives. Replies that fail the check, or whose `key_id` differs from the one in the header, are discarded. The client asks every committee server at once and decrypts once `t` valid shares are in, so one bad server cannot block opening.
5. With `t` valid shares: `k_i` from `e(usk_i, U) = e(r·H(id), mpk_i)`, then each share, then the DEK. The client rejects a header whose `U` is the point at infinity, and rejects the DEK unless it matches `commit`. Then the content.

The grant is bound to `S`, so a third party who replays the HTTP request gets ciphertext it cannot decrypt.

## Rules

A rule is in disjunctive normal form: up to 4 clauses, each with up to 4 conditions. The reader names the clause they satisfy.

| Condition | Meaning |
|---|---|
| `TimeAfter(t)` / `TimeBefore(t)` | ledger timestamp `≥ t` / `< t` |
| `Balance(token, min)` | the token's `balance(caller) ≥ min` |
| `Authorized(token)` | the SAC's `authorized(caller)` |
| `Role(contract, symbol)` | `has_role(caller, symbol)` on the given contract |
| `AnyOf([address; ≤32])` | the caller is in the list |
| `Allows(contract, item)` | `can_open(caller, policy_id, item) -> bool` on the given contract returns `true`. `item` is at most 64 bytes and says what is being asked about |

For every condition that calls another contract, a missing contract, an error or a wrong return type counts as "no". Account addresses (`G…`) are refused in place of a contract when the policy is created.

### Strict policies

`create` takes a `strict` flag, fixed for the life of the policy.

| | `strict = false` | `strict = true` |
|---|---|---|
| Creator opens | always, not counted | only if the rule holds, counted like anyone |
| Creator removes | yes | refused with error `9` |

Version 2 policies behave as `strict = false`.

## Content storage

- Up to 4096 bytes of sealed content goes on chain as `Content::Inline`.
- Anything larger is stored as `Content::Blob{sha256, size}`. The bytes live at `b/<policy id>` in the web deployment's blob store.
  - An upload token is issued only after the policy exists on chain, at most at the recorded size, only to the creator, and only until the right bytes are there. After that nobody can overwrite them. The creator proves this by signing a short-lived transaction that can never be submitted: its sequence number is 1, and it carries a `manageData("itarel-upload", policy id)` operation.
  - After the upload, when the storage provider reports the upload as complete, the server re-hashes the blob and deletes it if the digest does not match (the reader's own digest check is the guarantee; this only keeps junk out of storage). Readers check the digest too.
- `remove` wipes the header, content, rule and note from the policy entry and makes `grant` return nothing, including for grants issued earlier. Ledger history is not erased: earlier values remain readable from archives.
- After a removal is confirmed on chain, the web app tries to delete the blob.

## Trust model

The parties are the client, the chain and any `t` of `n` key servers. On testnet one team runs all three servers, so today the threshold protects against outages, not against that team.

- Fewer than `t` colluding servers learn nothing about the content.
- `t` colluding servers can derive the key for any identity, so they can read everything encrypted to them. Choosing the committee is therefore a trust decision.
- The key servers trust the chain (through their RPC) to report grants faithfully. A server whose RPC lies can be tricked into releasing its share.
- An `Allows` rule is as trustworthy as the contract it names. If that contract can be upgraded, its owner can open the gate.
- The Trustless Work gate ties a file to the escrow's terms: `item = escrow contract id (32) ‖ milestone u32 BE, ffffffff if none (4) ‖ sha256(XDR(Terms))[..28]`. `Terms` holds the escrow's code hash, approver, arbiter, receiver, memo, amount, token and platform fee. The client computes `item` from what the seller agreed to, not from an RPC answer. If the terms differ or are edited later, the gate answers "no" to everyone.
- `strict` protects the policy, not off-chain bytes. Whoever stores a blob can withhold it.
- Opening a box reveals each item to the opener, not just a total.
- Openers can copy the plaintext, and removal cannot revoke what was already read.
- The threshold is the creator's choice. The web app always uses a majority of the committee; a creator who picks `t = 1` through the SDK lets any single server read the content.
- The chain reveals the exact size of the sealed payload. For text, padding limits the length information to a 64-byte range. For files, the unpadded payload includes the file data, filename, MIME type and format overhead.
- None of this has been audited.
