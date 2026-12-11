// Sponsorlu gönderim: okuyucunun imzaladığı `request` işlemini, ücretini sponsor
// hesabın ödediği bir fee-bump ile sarar. Okuyucunun hesabı var olmalı ama XLM'i gerekmez.
// Sponsor yalnızca kendi Engine sözleşmesinin `request` çağrısını ve yalnızca
// çağıranın kendi adına yaptığı isteği öder; ücret tavanı aşılırsa reddeder.

import {
  Address,
  BASE_FEE,
  FeeBumpTransaction,
  Keypair,
  Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

export interface RelayPolicy {
  engineId: string;
  networkPassphrase: string;
  /** İç işlemin toplam ücret tavanı (stroop). */
  maxFee: number;
}

export class RelayRejected extends Error {}

/** İşlemi doğrular; geçerliyse ayrıştırılmış iç işlemi döndürür. */
export function validateRequestTx(txXdr: string, p: RelayPolicy): Transaction {
  let tx: Transaction | FeeBumpTransaction;
  try {
    tx = TransactionBuilder.fromXDR(txXdr, p.networkPassphrase);
  } catch {
    throw new RelayRejected("bad_xdr");
  }
  if (tx instanceof FeeBumpTransaction) throw new RelayRejected("already_bumped");
  if (tx.operations.length !== 1) throw new RelayRejected("one_operation_only");
  if (tx.signatures.length === 0) throw new RelayRejected("unsigned");
  if (Number(tx.fee) > p.maxFee) throw new RelayRejected("fee_too_high");

  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new RelayRejected("not_contract_call");
  const fn = op.func;
  if (fn.type !== "hostFunctionTypeInvokeContract") throw new RelayRejected("not_contract_call");
  const call = fn.invokeContract;
  if (Address.fromScAddress(call.contractAddress).toString() !== p.engineId) {
    throw new RelayRejected("wrong_contract");
  }
  if (call.functionName.toString() !== "request") throw new RelayRejected("wrong_function");
  const caller = call.args[1];
  if (!caller || caller.type !== "scvAddress") throw new RelayRejected("bad_args");
  if (Address.fromScAddress(caller.address).toString() !== tx.source) {
    throw new RelayRejected("caller_not_source");
  }
  return tx;
}

/** Doğrulanmış iç işlemi sponsor imzalı fee-bump ile sarar. */
export function sponsor(inner: Transaction, sponsorKey: Keypair, networkPassphrase: string): FeeBumpTransaction {
  const env = inner.toEnvelope();
  const ext = env.type === "envelopeTypeTx" ? env.v1.tx.ext : undefined;
  const resourceFee = ext?.type === "sorobanData" ? Number(ext.sorobanData.resourceFee) : 0;
  const inclusion = Math.max(Number(BASE_FEE), Number(inner.fee) - resourceFee);
  const bump = TransactionBuilder.buildFeeBumpTransaction(sponsorKey, String(inclusion), inner, networkPassphrase);
  bump.sign(sponsorKey);
  return bump;
}
