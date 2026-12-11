# itarel protocol, v1

This document describes what the code does today, so the formats can be checked and reimplemented. If any constant changes, existing ciphertexts can no longer be opened, so a change means a new protocol version.

## Notation

- BLS12-381 with generators `g1` and `g2`, and `e(·,·)` the pairing.
- Points use the zcash big-endian encoding, which arkworks, blst and the Soroban host all share.
  - G1: compressed 48 bytes, uncompressed 96 bytes.
  - G2: compressed 96 bytes, uncompressed 192 bytes.
- `H(x)` is RFC 9380 hash-to-curve into G1 (`XMD:SHA-256_SSWU_RO_`) with domain separation tag `ITAREL-V1-ID-BLS12381G1_XMD:SHA-256_SSWU_RO_`.
- `‖` means concatenation and `sha256` is SHA-256.

## Key servers

- Each server holds a secret scalar `msk`.
- Its public key is `mpk = msk·g2`, sent as the 192-byte uncompressed encoding.
- `key_id = sha256("itarel/keyid/v1" ‖ mpk)`.
- Proof of possession: `pop = msk·H_pop(mpk)`, where `H_pop` is hash-to-curve with DST `ITAREL-V1-POP-BLS12381G1_XMD:SHA-256_SSWU_RO_`.
- The Registry accepts a server only if `e(pop, g2) = e(H_pop(mpk), mpk)` holds, checked with `pairing_check` on chain. This stops someone registering a key they do not control. Rogue-key attacks do not apply here, because keys are never aggregated.

## Identity

```
identity (112 bytes) = "itarel/id/v1\0\0\0\0" (16) ‖ sha256(network passphrase) (32) ‖ engine contract id (32) ‖ policy id (32)
policy id            = sha256("itarel/policy/v1" ‖ XDR(ScVal::Address(creator)) ‖ salt32)
```

The contract computes the policy id when the policy is created, and clients compute the same value locally. Because the identity includes the network and the Engine, a ciphertext cannot be moved to another deployment.

## Encryption (client)

With `n ≤ 8` servers and threshold `t`:

1. Pick a random 32-byte DEK and seal the content.
   - `sealed = nonce12 ‖ AES-256-GCM(DEK, nonce, plaintext, aad = identity)`
   - `plaintext = 0x01 ‖ kind(0 text, 1 file) ‖ u16 len ‖ name ‖ u16 len ‖ mime ‖ data`, where lengths are big-endian and name/mime are UTF-8.
2. Split the DEK with Shamir `t`-of-`n` over GF(256). Share `i` gets x coordinate `i+1`.
3. Pick a random scalar `r`. Set `U = r·g2`, compressed to 96 bytes.
4. For each server `i`:
   - `k_i = sha256("itarel/kdf/v1" ‖ GT(e(r·H(identity), mpk_i)) ‖ U ‖ mpk_i ‖ identity ‖ [i])`
   - `enc_share_i = share_i XOR k_i`

```
header = "ITR1" ‖ t ‖ n ‖ key_id[0..n] (32 each) ‖ U (96) ‖ enc_share[0..n] (32 each)
```

For 2-of-3 the header is 294 bytes.

## Opening

1. The reader creates a session secret `s` and its public point `S = s·g1`, compressed to 48 bytes.
2. The reader calls `Engine.request(policy, caller, S, clause)`.
   - The contract checks `caller.require_auth()` and evaluates rule clause `clause` for the caller. The creator always passes.
   - It then writes `Grant{session_pk: S, expires_ledger: now + 120}` into temporary storage under the key `(policy, caller)`.
3. The reader sends `POST /v1/key {engine, policy, caller}` to each server.
   - The server fetches the Policy and the Grant with one `getLedgerEntries` call. It refuses if the grant is missing, expired or removed. It does no simulation and keeps no state.
   - The server returns its share of the identity key `usk = msk·H(identity)`, ElGamal-encrypted to the session key in G1: `c1 = k·g1`, `c2 = usk + k·S`.
4. The client recovers `usk = c2 − s·c1` and checks `e(usk, g2) = e(H(identity), mpk)`. A share that fails the check is discarded, and so is a reply whose `key_id` differs from the one in the header.
5. With `t` valid shares: `k_i` from `e(usk_i, U) = e(r·H(id), mpk_i)`, then each share, then the DEK, then the content.

The grant is bound to `S`, so a third party who replays the HTTP request gets ciphertext it cannot decrypt.

## Rules

A rule is in disjunctive normal form: up to 4 clauses, each with up to 4 conditions. The reader names the clause they satisfy.

| Condition | Meaning |
|---|---|
| `TimeAfter(t)` / `TimeBefore(t)` | ledger timestamp is after / before `t` |
| `Balance(token, min)` | the token's `balance(caller) ≥ min` |
| `Authorized(token)` | the SAC's `authorized(caller)` |
| `Role(contract, symbol)` | `has_role(caller, symbol)` on the given contract |
| `AnyOf([address; ≤32])` | the caller is in the list |

## Content storage

- Up to 4096 bytes of sealed content goes on chain as `Content::Inline`.
- Anything larger is stored as `Content::Blob{sha256, size}`. The bytes live at `b/<policy id>` in the web deployment's blob store.
  - The upload is allowed only after the policy exists on chain, and only at exactly the recorded size.
  - Readers check the digest after downloading.
- `remove` wipes the header and content from storage. The web app then deletes the blob, after confirming the removal on chain.

## Trust model

The parties are the client, the chain and any `t` of `n` key servers.

- Fewer than `t` colluding servers learn nothing about the content.
- `t` colluding servers can derive the key for any identity, so they can read everything encrypted to them. Choosing the committee is therefore a trust decision.
- The key servers trust the chain (through their RPC) to report grants faithfully. A server whose RPC lies can be tricked into releasing its share.
- Openers can copy the plaintext, and removal cannot revoke what was already read.
- None of this has been audited.
