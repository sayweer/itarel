// `/demo` denemelerinin zincirle konuşan parçası. Cüzdan istemez: tarayıcı testnet'te geçici
// hesaplar üretir, anahtarları yalnızca bu sekmenin belleğinde durur ve sayfa kapanınca kaybolur.

import type { Itarel, SignTx } from "@itarel/sdk";
import type { xdr as Xdr } from "@stellar/stellar-sdk";
import { demo, isTestnet, itarelConfig } from "./config";

export const demoReady = Boolean(isTestnet && demo.engineId && demo.escrowId);

let clientP: Promise<Itarel> | undefined;
export function demoClient(): Promise<Itarel> {
  clientP ??= import("@itarel/sdk")
    .then(({ Itarel }) => Itarel.create({ ...itarelConfig, engineId: demo.engineId, legacyEngineIds: [] }, "/itarel_bg.wasm"))
    .catch((e) => {
      clientP = undefined;
      throw e;
    });
  return clientP;
}

export interface Actor {
  address: string;
  sign: SignTx;
}

/** Friendbot'un para koyduğu geçici bir testnet hesabı. */
export async function newActor(): Promise<Actor> {
  const { Keypair, TransactionBuilder } = await import("@stellar/stellar-sdk");
  const key = Keypair.random();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`).catch(() => null);
    if (res?.ok) break;
    if (attempt === 2) throw Object.assign(new Error("friendbot"), { code: res ? "try_again" : "network" });
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  return {
    address: key.publicKey(),
    sign: async (txXdr, { networkPassphrase }) => {
      const tx = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
      tx.sign(key);
      return tx.toXDR();
    },
  };
}

/** Bir sözleşme fonksiyonunu çağırır, deftere girmesini bekler. */
async function call(who: Actor, contractId: string, method: string, args: Xdr.ScVal[]): Promise<{ hash: string }> {
  const [c, { BASE_FEE, Contract, TransactionBuilder }] = await Promise.all([demoClient(), import("@stellar/stellar-sdk")]);
  const { networkPassphrase } = c.cfg;
  const tx = new TransactionBuilder(await c.rpc.getAccount(who.address), { fee: BASE_FEE, networkPassphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const ready = await c.rpc.prepareTransaction(tx);
  return { hash: await c.submitDirect(await who.sign(ready.toXDR(), { networkPassphrase, address: who.address })) };
}

// ---------- örnek emanet (contracts/sample-escrow) ----------

const ONE_XLM = 10_000_000n;

/** Alıcı 1 test XLM'ini emanete yatırır. `job` işin rastgele kimliğidir; kuraldaki `item` da odur. */
export async function fundJob(buyer: Actor, seller: Actor, arbiter: Actor): Promise<{ hash: string; job: Uint8Array }> {
  const { Address, Asset, nativeToScVal, xdr } = await import("@stellar/stellar-sdk");
  const people = [buyer.address, seller.address, arbiter.address, Asset.native().contractId(itarelConfig.networkPassphrase)];
  const job = crypto.getRandomValues(new Uint8Array(32));
  const { hash } = await call(buyer, demo.escrowId, "fund", [
    xdr.ScVal.scvBytes(job),
    ...people.map((a) => new Address(a).toScVal()),
    nativeToScVal(ONE_XLM, { type: "i128" }),
  ]);
  return { hash, job };
}

export async function jobStep(who: Actor, job: Uint8Array, step: "release" | "dispute" | "pay" | "refund"): Promise<string> {
  const { Address, xdr } = await import("@stellar/stellar-sdk");
  const id = xdr.ScVal.scvBytes(job);
  if (step === "release") return (await call(who, demo.escrowId, "release", [id])).hash;
  if (step === "dispute") return (await call(who, demo.escrowId, "dispute", [id, new Address(who.address).toScVal()])).hash;
  return (await call(who, demo.escrowId, "resolve", [id, xdr.ScVal.scvBool(step === "pay")])).hash;
}

// ---------- zaman ----------

/** Sözleşmenin gördüğü saat: son defterin kapanışı (unix saniye). */
export async function ledgerTime(): Promise<number> {
  return Number((await (await demoClient()).rpc.getLatestLedger()).closeTime);
}

export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
