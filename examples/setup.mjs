// Shared by the examples: configuration from the environment, wallets and contract clients.
// scripts/e2e-testnet.sh sets everything up and runs both examples on testnet.
import { readFileSync } from "node:fs";
import { Itarel } from "@itarel/sdk";
import { contract, Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

export const networkPassphrase = "Test SDF Network ; September 2015";
export const rpcUrl = process.env.ITAREL_RPC_URL ?? "https://soroban-testnet.stellar.org";

export function env(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Run scripts/e2e-testnet.sh.`);
  return v;
}

export const itarel = await Itarel.create(
  {
    rpcUrl,
    networkPassphrase,
    engineId: env("ENGINE"),
    registryId: env("REGISTRY"),
    committee: env("COMMITTEE").split(","), // the key servers you trust
  },
  readFileSync(new URL(import.meta.resolve("@itarel/crypto/itarel_bg.wasm"))),
);

/** A wallet: in an app this is the user's browser wallet. */
export function wallet(secret) {
  const key = Keypair.fromSecret(secret);
  const sign = async (xdr) => {
    const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
    tx.sign(key);
    return tx.toXDR();
  };
  return { address: key.publicKey(), sign };
}

/** A client for any contract, called as `who`. */
export async function connect(contractId, who) {
  const client = await contract.Client.from({
    contractId,
    rpcUrl,
    networkPassphrase,
    publicKey: who.address,
    signTransaction: async (xdr) => ({ signedTxXdr: await who.sign(xdr) }),
  });
  /** Sends the call, waits for the ledger and returns the contract's answer. */
  const send = async (method, args) => {
    const sent = await (await client[method](args)).signAndSend();
    const done = sent.getTransactionResponse;
    if (done?.status !== "SUCCESS") throw new Error(`${method}: ${done?.status ?? "not sent"}`);
    if (!done.returnValue) return undefined; // the function returns nothing
    return sent.result?.unwrap ? sent.result.unwrap() : sent.result;
  };
  return { client, send };
}

export const text = (s) => ({ kind: "text", name: "", mime: "text/plain", data: new TextEncoder().encode(s) });
export const read = (c) => new TextDecoder().decode(c.data);
export const ok = (m) => console.log(`  \x1b[32m✓ ${m}\x1b[0m`);

/** Waits until the network's own clock reaches `unix`: the contract reads that one. */
export async function untilLedgerTime(unix) {
  for (;;) {
    const now = Number((await itarel.rpc.getLatestLedger()).closeTime);
    if (now >= unix) return;
    await new Promise((r) => setTimeout(r, Math.max(1000, Math.min((unix - now) * 1000, 5000))));
  }
}

/** Stops one of the three local key servers, to show that two are enough. */
export function stopOneServer() {
  const pid = Number(process.env.KEYSERVER_PID ?? 0);
  if (!pid) return false;
  try {
    process.kill(pid);
  } catch (e) {
    if (e.code !== "ESRCH") throw e;
  }
  return true;
}
