// Sponsorlu gönderim: okuyucunun imzaladığı `request` işlemini, ücretini sponsor
// hesabın ödediği bir fee-bump ile sarar. Okuyucunun hesabı var olmalı ama XLM'i gerekmez.
// Sponsor yalnızca kendi Engine sözleşmesinin `request` çağrısını ve yalnızca
// çağıranın kendi adına yaptığı isteği öder; ücret tavanı aşılırsa reddeder.

import {
  Account,
  Address,
  BASE_FEE,
  FeeBumpTransaction,
  Keypair,
  Operation,
  Transaction,
  StrKey,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";

export interface RelayPolicy {
  /** Ücreti ödenecek Engine sözleşmeleri: güncel olan ve açılmaya devam eden eskiler. */
  engineIds: readonly string[];
  networkPassphrase: string;
  /** İç işlemin toplam ücret tavanı (stroop). */
  maxFee: number;
}

/** Dahil etme (inclusion) ücreti tavanı, işlem başına stroop. Yoğunlukta bile yeterli. */
export const MAX_INCLUSION_FEE = 10_000;

function resourceFeeOf(tx: Transaction): number {
  const env = tx.toEnvelope();
  const ext = env.type === "envelopeTypeTx" ? env.v1.tx.ext : undefined;
  return ext?.type === "sorobanData" ? Number(ext.sorobanData.resourceFee) : 0;
}

/**
 * Zincirde başarısız olacak işlemin ücreti de sponsordan kesilir. Bu yüzden işlem
 * gönderilmeden simüle edilir: başarılı olmalı ve beyan edilen kaynak ücreti simülasyonun
 * bulduğunu fazla aşmamalı. Böylece sponsoru boşaltmak için şişirilmiş ya da başarısız
 * işlem gönderilemez.
 */
export async function vetBySimulation(server: rpc.Server, tx: Transaction): Promise<void> {
  const declared = resourceFeeOf(tx);
  const inclusion = Number(tx.fee) - declared;
  if (inclusion > MAX_INCLUSION_FEE) throw new RelayRejected("inclusion_fee_too_high");
  // "enforce": yetki girdisi işlemde olduğu gibi denetlenir. Varsayılan kipte eksik girdi
  // simülasyonda tamamlanmış sayılır, zincirde ise işlem düşer ve ücretini sponsor öder.
  const sim = await server.simulateTransaction(tx, undefined, "enforce");
  if (!rpc.Api.isSimulationSuccess(sim)) throw new RelayRejected(simulationCode(sim));
  const needed = Number(sim.minResourceFee);
  if (declared > needed * 1.5 + 50_000) throw new RelayRejected("resource_fee_too_high");
}

export class RelayRejected extends Error {}

/** Simülasyon Engine hatasıyla bittiyse onu (`contract_<n>`), değilse genel kodu döndürür. */
function simulationCode(sim: rpc.Api.SimulateTransactionResponse): string {
  const m = String((sim as { error?: string }).error ?? "").match(/Error\(Contract, #(\d+)\)/);
  return m ? `contract_${m[1]}` : "simulation_failed";
}

/** Okuyucunun yetkisinin en çok kaç defter sonra dolabileceği (istemci 60 kullanır). */
export const MAX_AUTH_LEDGERS = 120;

/**
 * Yetki girdileri yalnızca Engine'in kendi çağrısını kapsamalı, alt çağrı içermemeli.
 * Kuraldaki bir token ya da rol sözleşmesi kötü niyetliyse `balance`/`has_role` içinde
 * okuyucudan transfer isteyebilir; simülasyon bunu `request`in alt yetkisi olarak kaydeder
 * ve okuyucu "aç" diye imzalarken parasını da yetkilendirmiş olur. Böyle bir girdi reddedilir.
 */
export function assertPlainAuth(entries: readonly xdr.SorobanAuthorizationEntry[], engineId: string): void {
  for (const e of entries) {
    const fn = e.rootInvocation.function;
    if (
      fn.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
      Address.fromScAddress(fn.contractFn.contractAddress).toString() !== engineId ||
      e.rootInvocation.subInvocations.length !== 0
    ) {
      throw new RelayRejected("unsafe_auth");
    }
  }
}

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
  // Sponsorun ödeyeceği tutar iç işlemin kaynak ücreti + dahil etme ücretidir; iç işlemin
  // ücret alanı düşük yazılarak tavan aşılamasın diye ikisi de denetlenir.
  const resource = resourceFeeOf(tx);
  // Fee-bump iki işlem sayılır: `sponsor` dahil etme ücretini iki kez öder.
  if (Number(tx.fee) > p.maxFee || resource + 2 * MAX_INCLUSION_FEE > p.maxFee) throw new RelayRejected("fee_too_high");
  if (Number(tx.fee) < resource) throw new RelayRejected("bad_fee");
  if (Number(tx.fee) - resource > MAX_INCLUSION_FEE) throw new RelayRejected("inclusion_fee_too_high");

  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new RelayRejected("not_contract_call");
  if (op.source && op.source !== tx.source) throw new RelayRejected("bad_op_source");
  const fn = op.func;
  if (fn.type !== "hostFunctionTypeInvokeContract") throw new RelayRejected("not_contract_call");
  const call = fn.invokeContract;
  const engineId = Address.fromScAddress(call.contractAddress).toString();
  if (!p.engineIds.includes(engineId)) throw new RelayRejected("wrong_contract");
  if (call.functionName.toString() !== "request") throw new RelayRejected("wrong_function");
  const caller = call.args[1];
  if (!caller || caller.type !== "scvAddress") throw new RelayRejected("bad_args");
  if (Address.fromScAddress(caller.address).toString() !== tx.source) {
    throw new RelayRejected("caller_not_source");
  }
  if (!StrKey.isValidEd25519PublicKey(tx.source)) throw new RelayRejected("bad_source");
  // İmza gerçekten kaynağın anahtarından olmalı: yoksa biri başkasının adresiyle çöp istek
  // gönderip o adresin sponsor kotasını tüketebilir. (Çok imzalı kaynaklar desteklenmez.)
  const source = Keypair.fromPublicKey(tx.source);
  const digest = tx.hash();
  if (!tx.signatures.some((sg) => source.verify(digest, sg.signature))) throw new RelayRejected("bad_signature");
  const auth = op.auth ?? [];
  if (auth.length !== 1) throw new RelayRejected("one_auth_only");
  assertPlainAuth(auth, engineId);
  return tx;
}

/** Doğrulanmış iç işlemi sponsor imzalı fee-bump ile sarar. */
export function sponsor(inner: Transaction, sponsorKey: Keypair, networkPassphrase: string): FeeBumpTransaction {
  const resourceFee = resourceFeeOf(inner);
  const inclusion = Math.max(Number(BASE_FEE), Number(inner.fee) - resourceFee);
  const bump = TransactionBuilder.buildFeeBumpTransaction(sponsorKey, String(inclusion), inner, networkPassphrase);
  bump.sign(sponsorKey);
  return bump;
}

// ---------- sponsorlu hesap etkinleştirme (CAP-33) ----------
// Ağda hesabı olmayan okuyucu `request` işlemi kuramaz. Sponsor, hesabı 0 XLM ile açar
// ve taban rezervini kendisi üstlenir. İşlemi önce sponsor imzalar, sonra yeni hesabın
// sahibi (cüzdan) imzalar: biri değiştirirse sponsor imzası geçersizleşir.

export function buildActivationTx(
  sponsorAccount: Account,
  newAccount: string,
  sponsorKey: Keypair,
  networkPassphrase: string,
): string {
  const tx = new TransactionBuilder(sponsorAccount, { fee: String(Number(BASE_FEE) * 3), networkPassphrase })
    .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: newAccount }))
    .addOperation(Operation.createAccount({ destination: newAccount, startingBalance: "0" }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: newAccount }))
    .setTimeout(120)
    .build();
  tx.sign(sponsorKey);
  return tx.toXDR();
}

// ---------- sponsorlu istek: okuyucu yalnızca yetki imzalar ----------
// Fee-bump yolunda okuyucu, içinde ücret alanı olan bir işlem imzalar; cüzdanlar bu ücreti
// gösterir ve bakiyesi olmayan hesapta "yetersiz XLM" diye uyarır. Bu yolda işlemin kaynağı
// sponsordur; okuyucu yalnızca `request` çağrısı için bir Soroban yetki girdisi imzalar.
// Cüzdanda ücret görünmez, bakiye gerekmez. İşlemi sunucu kendi kurduğu için sponsor
// yalnızca bu çağrıyı öder; girdi başka bir çağrıyı yetkilendiriyorsa reddedilir.

export interface SponsoredRequest {
  /** Politika kimliği (64 hex). */
  policy: string;
  /** Okuyucunun G… adresi. */
  caller: string;
  /** Oturum açık anahtarı (96 hex). */
  sessionPk: string;
  clause: number;
  /** Okuyucunun imzaladığı SorobanAuthorizationEntry (base64 XDR). */
  auth: string;
}

/** `request` çağrısının argümanları; istemci ve sunucu aynısını kurar. */
export function requestArgs(policy: string, caller: string, sessionPk: string, clause: number): xdr.ScVal[] {
  return [
    xdr.ScVal.scvBytes(Buffer.from(policy, "hex")),
    new Address(caller).toScVal(),
    xdr.ScVal.scvBytes(Buffer.from(sessionPk, "hex")),
    xdr.ScVal.scvU32(clause),
  ];
}

/**
 * İsteği doğrular, sponsor kaynaklı işlemi kurar, simüle eder ve imzalar.
 * Simülasyon yetki imzasını da denetler: geçersiz imza ya da kuralı sağlamayan
 * çağıran burada düşer, sponsor ücret ödemez.
 */
export async function buildSponsoredRequest(
  server: rpc.Server,
  p: RelayPolicy,
  sponsorKey: Keypair,
  req: SponsoredRequest,
): Promise<Transaction> {
  if (!/^[0-9a-f]{64}$/.test(req.policy)) throw new RelayRejected("bad_policy");
  if (!/^[0-9a-f]{96}$/.test(req.sessionPk)) throw new RelayRejected("bad_session_key");
  if (!StrKey.isValidEd25519PublicKey(req.caller)) throw new RelayRejected("bad_caller");
  if (!Number.isInteger(req.clause) || req.clause < 0 || req.clause > 255) throw new RelayRejected("bad_clause");

  let entry: xdr.SorobanAuthorizationEntry;
  try {
    entry = xdr.SorobanAuthorizationEntry.fromXDR(req.auth, "base64");
  } catch {
    throw new RelayRejected("bad_auth");
  }
  const args = requestArgs(req.policy, req.caller, req.sessionPk, req.clause);
  const c = entry.credentials;
  const creds =
    c.type === "sorobanCredentialsAddress" ? c.address : c.type === "sorobanCredentialsAddressV2" ? c.addressV2 : null;
  if (!creds || Address.fromScAddress(creds.address).toString() !== req.caller) {
    throw new RelayRejected("auth_not_caller");
  }
  const root = entry.rootInvocation;
  const fn = root.function;
  const engineId =
    fn.type === "sorobanAuthorizedFunctionTypeContractFn"
      ? Address.fromScAddress(fn.contractFn.contractAddress).toString()
      : "";
  if (
    fn.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
    root.subInvocations.length !== 0 ||
    !p.engineIds.includes(engineId) ||
    fn.contractFn.functionName.toString() !== "request" ||
    fn.contractFn.args.length !== args.length ||
    fn.contractFn.args.some((a, i) => a.toXDR("base64") !== args[i]!.toXDR("base64"))
  ) {
    throw new RelayRejected("auth_wrong_call");
  }

  // Yetki girdisinin (nonce) kirasını sponsor öder ve kira geçerlilik süresiyle büyür:
  // okuyucu aylarca geçerli bir yetki imzalayıp sponsora 20 kat ücret ödetemesin.
  const latest = await server.getLatestLedger();
  if (creds.signatureExpirationLedger > latest.sequence + MAX_AUTH_LEDGERS) {
    throw new RelayRejected("auth_expiry_too_far");
  }

  const account = await server.getAccount(sponsorKey.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: p.networkPassphrase })
    .addOperation(
      Operation.invokeContractFunction({ contract: engineId, function: "request", args, auth: [entry] }),
    )
    .setTimeout(60)
    .build();
  // "enforce": yetki imzası simülasyonda gerçekten doğrulanır (RPC varsayılanına bırakılmaz).
  const sim = await server.simulateTransaction(tx, undefined, "enforce");
  if (!rpc.Api.isSimulationSuccess(sim)) throw new RelayRejected(simulationCode(sim));
  if (Number(sim.minResourceFee) + MAX_INCLUSION_FEE > p.maxFee) throw new RelayRejected("fee_too_high");
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(sponsorKey);
  return ready;
}
