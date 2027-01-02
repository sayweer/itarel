// itarel TS SDK: kilitle, aç, sunucuları bul.
// Kripto işleri @itarel/crypto (Rust → WASM) içinde; bu katman zincir ve ağ işidir.

import init, {
  committeeHeader,
  encrypt,
  headerInfo,
  keyId as keyIdOf,
  sealItem,
  Session,
  type Content as WasmContent,
  type InitInput,
  type OpenBox,
} from "@itarel/crypto";
import {
  Account,
  Address,
  Asset,
  authorizeEntry,
  BASE_FEE,
  Contract,
  hash,
  Operation,
  rpc,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { assertPlainAuth, requestArgs, type SponsoredRequest } from "./relay.js";
import {
  contentToScVal,
  policyFromScVal,
  ruleToScVal,
  type Cond,
  type ContentRef,
  type PolicyView,
  type Rule,
} from "./scval.js";

export * from "./scval.js";
export { escrowItem, trustlessWork, type EscrowTerms } from "./gates.js";
export { Session };

export interface ItarelConfig {
  rpcUrl: string;
  networkPassphrase: string;
  engineId: string;
  /**
   * Önceki Engine sürümleri. Sözleşme yükseltilemediği için yeni sürüm yeni adres demektir:
   * yeni kilitler hep `engineId`'ye yazılır, buradakiler okunmaya ve açılmaya devam eder.
   */
  legacyEngineIds?: string[];
  registryId: string;
  /**
   * Güvendiğiniz sunucuların anahtar kimlikleri (hex). Registry'ye herkes kayıt olabilir:
   * bu liste olmadan kilitleme reddedilir, yoksa içerik yabancı bir sunucuya kilitlenebilir.
   * Yalnızca okuyan ya da açan istemci için gerekmez.
   */
  committee?: string[];
  /** Yalnızca yerel geliştirme: komite verilmezse Registry'deki ilk üç etkin sunucuyu kullan. */
  allowUnpinned?: boolean;
}

export interface KeyServer {
  id: number;
  url: string;
  mpk: Uint8Array;
  keyId: string;
  active: boolean;
  operator: string;
}

/** Bir sırrın anahtar sunucuları: başlıktaki sıra numarasıyla birlikte. */
export interface Committee {
  targets: { index: number; server: KeyServer }[];
  threshold: number;
}

export interface Content {
  kind: "text" | "file";
  name: string;
  mime: string;
  data: Uint8Array;
}

/** Cüzdan imzası: işlem XDR'ını imzalayıp imzalı XDR döndürür. */
export type SignTx = (txXdr: string, opts: { networkPassphrase: string; address: string }) => Promise<string>;

/**
 * Cüzdanın yetki imzası: Soroban yetki ön-görüntüsünü (HashIdPreimage, base64 XDR) imzalar,
 * 64 baytlık ed25519 imzasını döndürür. İşlem imzalamaktan farkı: cüzdanda ücret görünmez.
 */
export type SignAuthEntry = (
  preimageXdr: string,
  opts: { networkPassphrase: string; address: string },
) => Promise<Uint8Array>;

/** Sponsorun kaynak olduğu `request` isteğini sunucuya iletir; işlem özetini döndürür. */
export type SubmitSponsored = (req: SponsoredRequest) => Promise<string>;

/** İmzalı işlemi gönderir (doğrudan RPC ya da ücretini ödeyen relayer). İşlem özetini döndürür. */
export type Submit = (signedXdr: string) => Promise<string>;

/** Zincir dışı içerik adresi: blob yolu politika kimliğidir, özet zincirdedir. */
export interface BlobRefInfo {
  policyId: string;
  sha256: string;
  size: number;
}
export type UploadBlob = (ref: BlobRefInfo, data: Uint8Array) => Promise<void>;
export type FetchBlob = (ref: BlobRefInfo) => Promise<Uint8Array>;

/** Kutudaki bir parça: kilitli baytları ve kilitlenirken verilen bağlam. */
export interface BoxItem {
  item: Uint8Array;
  /** Parçanın sahibi (ör. oy verenin adresi). Kilitlerkenkiyle aynı olmalı. */
  context: string;
}

export type OpenedItem =
  | { ok: true; content: Content }
  /** Bozuk, başka kutuya ait, başka komiteye kilitli ya da kopyalanmış parça. */
  | { ok: false; error: string };

/** Açma isteğinin imzalanması ve gönderilmesi. */
export interface OpenRequest {
  policyId: string;
  caller: string;
  sign: SignTx;
  submit?: Submit;
  /**
   * Verilirse `request` sponsor üzerinden gider ve okuyucu işlem yerine yalnızca
   * yetki imzalar (cüzdanda ücret görünmez). `sign` ve `submit` bu durumda kullanılmaz.
   */
  sponsored?: { sponsor: string; signAuthEntry: SignAuthEntry; submit: SubmitSponsored };
}

export interface PreparedLock {
  policyId: string;
  salt: Uint8Array;
  header: Uint8Array;
  sealed: Uint8Array;
  sha256: Uint8Array;
}

/** Bu boyuttan büyük mühürlü içerik zincir dışına (blob) gider. Sözleşme sınırı 4096. */
export const MAX_INLINE = 4096;

/**
 * İçeriğin mühürlendikten sonraki boyutu, şifrelemeden. Biçim `itarel-crypto` payload.rs'dedir:
 * nonce 12 + etiket 16 + düz metin (10 bayt alan başlığı, ad, tür, veri). Metin 64'ün katına
 * doldurulur, dosya doldurulmaz.
 */
export function sealedSize(c: { kind: "text" | "file"; name: string; mime: string; size: number }): number {
  const utf8 = (s: string) => new TextEncoder().encode(s).length;
  const plain = 10 + utf8(c.name) + utf8(c.mime) + c.size;
  return 28 + (c.kind === "text" ? Math.ceil(plain / 64) * 64 : plain);
}
const POLICY_DOMAIN = new TextEncoder().encode("itarel/policy/v3");
/** `allows` koşulundaki başvurunun üst sınırı (sözleşmedeki `MAX_ITEM`). */
export const MAX_RULE_ITEM = 64;
/** Simülasyon kaynağı: okuma için hesabın var olması gerekmez. */
const SIM_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

export class ItarelError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const unhex = (s: string) => Uint8Array.from(Buffer.from(s, "hex"));
const concat = (arrs: Uint8Array[]) => Uint8Array.from(Buffer.concat(arrs.map((a) => Buffer.from(a))));
const majority = (n: number) => Math.floor(n / 2) + 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bytesVal = (b: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(b));

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

let wasmReady: Promise<unknown> | undefined;

/** WASM'ı bir kez yükler. Tarayıcıda wasm dosyasının URL'si, Node'da baytları verilir. */
export function loadWasm(wasm?: InitInput): Promise<unknown> {
  wasmReady ??= init(wasm ? { module_or_path: wasm } : undefined);
  return wasmReady;
}

export class Itarel {
  readonly rpc: rpc.Server;
  private engine: Contract;
  private registry: Contract;
  private engineBytes: Uint8Array;
  /** Politikanın hangi Engine'de olduğu; bulunan kayıt taşınmaz. */
  private homes = new Map<string, string>();
  private serversCache?: { at: number; list: KeyServer[] };
  /** Anahtar kimliği açık anahtarın özetidir: doğrulanmış eşleşme hiç değişmez. */
  private mpkCache = new Map<string, Uint8Array>();

  private constructor(readonly cfg: ItarelConfig) {
    this.rpc = new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith("http://") });
    this.engine = new Contract(cfg.engineId);
    this.registry = new Contract(cfg.registryId);
    this.engineBytes = Uint8Array.from(StrKey.decodeContract(cfg.engineId));
  }

  /** Yalnızca okuma için (sunucu tarafı): WASM yüklemez. */
  static connect(cfg: ItarelConfig): Itarel {
    return new Itarel(cfg);
  }

  /** WASM'ı yükleyip istemci kurar (kilitleme/açma için). */
  static async create(cfg: ItarelConfig, wasm?: InitInput): Promise<Itarel> {
    await loadWasm(wasm);
    return new Itarel(cfg);
  }

  /** `sha256("itarel/policy/v3" ‖ xdr(engine) ‖ xdr(creator) ‖ salt)`, sözleşmeyle aynı. */
  policyId(creator: string, salt: Uint8Array): Uint8Array {
    const [engine, who] = [this.cfg.engineId, creator].map((a) => new Address(a).toScVal().toXDR());
    return Uint8Array.from(hash(Buffer.concat([POLICY_DOMAIN, engine!, who!, salt])));
  }

  // ---------- okuma ----------

  /** @internal Salt okuma: işlem göndermeden bir sözleşme fonksiyonunun cevabını alır. */
  async simulate(contract: Contract, method: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    const tx = new TransactionBuilder(new Account(SIM_SOURCE, "0"), {
      fee: BASE_FEE,
      networkPassphrase: this.cfg.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.rpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ItarelError("simulation", sim.error);
    if (!sim.result) throw new ItarelError("simulation", "sonuç yok");
    return sim.result.retval;
  }

  async servers(maxAgeMs = 60_000): Promise<KeyServer[]> {
    if (this.serversCache && Date.now() - this.serversCache.at < maxAgeMs) return this.serversCache.list;
    const v = await this.simulate(this.registry, "list", [xdr.ScVal.scvU32(0), xdr.ScVal.scvU32(50)]);
    const list = (scValToNative(v) as Array<Record<string, unknown>>).map(toServer);
    this.serversCache = { at: Date.now(), list };
    return list;
  }

  /**
   * Tek bir sunucuyu anahtar kimliğiyle bulur (yoksa null). Registry herkese açıktır ve
   * `list` sayfalıdır; gereken sunucu listeyle değil doğrudan kimliğiyle aranır.
   *
   * Yanıt RPC'den gelir ve RPC yalan söyleyebilir: kayıt istenen kimliğe ait değilse ya da
   * anahtarı kimliğiyle tutmuyorsa `key_mismatch` fırlatır.
   */
  async serverByKey(keyId: string): Promise<KeyServer | null> {
    await loadWasm();
    try {
      const v = await this.simulate(this.registry, "by_key", [bytesVal(unhex(keyId))]);
      const server = toServer(scValToNative(v) as Record<string, unknown>);
      assertKey(server.mpk, keyId);
      this.mpkCache.set(keyId, server.mpk);
      return server;
    } catch (e) {
      if (e instanceof ItarelError && /Error\(Contract, #1\)/.test(e.message)) return null;
      throw e;
    }
  }

  /** Güncel Engine ve hâlâ açılabilen eskileri, bakılacak sırayla. */
  private get engines(): string[] {
    return [this.cfg.engineId, ...(this.cfg.legacyEngineIds ?? [])];
  }

  /** Politikanın kayıtlı olduğu Engine; eski sürüm yoksa sorgu yapmadan günceli döndürür. */
  private async homeOf(policyId: string): Promise<string> {
    if (this.engines.length === 1) return this.cfg.engineId;
    if (!this.homes.has(policyId)) await this.getPolicy(policyId);
    return this.homes.get(policyId) ?? this.cfg.engineId;
  }

  private dataKey(engineId: string, variant: string, policyId: string): xdr.LedgerKey {
    return xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(engineId).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant), bytesVal(unhex(policyId))]),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
  }

  /**
   * Politikayı ve açılış sayacını tek çağrıda, doğrudan defter kayıtlarından okur
   * (simülasyon yok). Kayıt yoksa ya da ömrü dolmuşsa (arşive düşmüşse) null.
   */
  async getPolicy(policyId: string): Promise<PolicyView | null> {
    const keys = this.engines.map((engineId) => ({
      engineId,
      policy: this.dataKey(engineId, "Policy", policyId),
      opens: this.dataKey(engineId, "Opens", policyId),
    }));
    const res = await this.rpc.getLedgerEntries(...keys.flatMap((k) => [k.policy, k.opens]));
    const live = new Map<string, xdr.ScVal>();
    for (const e of res.entries) {
      if (e.liveUntilLedgerSeq !== undefined && e.liveUntilLedgerSeq < res.latestLedger) continue;
      if (e.val.type === "contractData") live.set(e.key.toXDR("base64"), e.val.contractData.val);
    }
    for (const k of keys) {
      const policy = live.get(k.policy.toXDR("base64"));
      if (!policy) continue;
      const opens = live.get(k.opens.toXDR("base64"));
      this.homes.set(policyId, k.engineId);
      return policyFromScVal(policyId, k.engineId, policy, opens ? Number(scValToNative(opens)) : 0);
    }
    return null;
  }

  /** Çağıranın sağladığı ilk cümlecik (kuraldan muaf yazar için 0). Hiçbiri sağlanmıyorsa null. */
  async pickClause(policy: PolicyView, caller: string): Promise<number | null> {
    if (caller === policy.creator && !policy.strict) return 0;
    for (let i = 0; i < policy.rule.length; i++) {
      // Bir daldaki sözleşme hata verirse o dal "sağlanmadı" sayılır; diğer dallar denenir.
      const v = await this.simulate(new Contract(policy.engineId), "check", [
        bytesVal(unhex(policy.id)),
        new Address(caller).toScVal(),
        xdr.ScVal.scvU32(i),
      ]).catch((e) => {
        // Yalnızca sözleşmenin kendi yanıtı "sağlanmadı" sayılır; başka bir simülasyon
        // hatası (kaynak sınırı, arşivlenmiş kayıt) "bu cüzdan açamaz" diye gösterilmez.
        if (e instanceof ItarelError && /Error\(Contract, #\d+\)/.test(e.message)) return null;
        throw e;
      });
      if (v && scValToNative(v) === true) return i;
    }
    return null;
  }

  // ---------- kilitleme ----------

  /** Sabitlenmiş komite, eşik çoğunluk. Komite sabitlenmemişse reddeder (bkz. `ItarelConfig`). */
  async defaultCommittee(n = 3): Promise<{ servers: KeyServer[]; threshold: number }> {
    const pinned = this.cfg.committee;
    if (!pinned?.length && !this.cfg.allowUnpinned) throw noCommittee();
    const servers = pinned?.length
      ? await Promise.all(
          pinned.map(async (kid) => {
            const s = await this.serverByKey(kid);
            if (!s?.active) {
              throw new ItarelError("no_servers", `Sabitlenmiş anahtar sunucusu kayıtlı ya da etkin değil: ${kid}`);
            }
            return s;
          }),
        )
      : (await this.servers()).filter((s) => s.active).slice(0, n);
    if (servers.length === 0) throw new ItarelError("no_servers", "Kayıtlı etkin anahtar sunucusu yok.");
    return { servers, threshold: majority(servers.length) };
  }

  async prepareLock(
    creator: string,
    content: Content,
    committee?: { servers: KeyServer[]; threshold: number },
  ): Promise<PreparedLock> {
    await loadWasm();
    const { servers, threshold } = committee ?? (await this.defaultCommittee());
    for (const s of servers) assertKey(s.mpk, s.keyId);
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const policyId = this.policyId(creator, salt);
    const enc = encrypt(
      this.cfg.networkPassphrase,
      this.engineBytes,
      policyId,
      concat(servers.map((s) => s.mpk)),
      threshold,
      content.kind === "text" ? 0 : 1,
      content.name,
      content.mime,
      content.data,
    );
    const sealed = enc.sealed;
    return { policyId: hex(policyId), salt, header: enc.header, sealed, sha256: await sha256(sealed) };
  }

  /** `create` işlemini kurar ve simüle eder; imzalanmaya hazır XDR döndürür. */
  buildCreateTx(creator: string, p: PreparedLock, rule: Rule, note: string, strict: boolean): Promise<string> {
    const content: ContentRef =
      p.sealed.length <= MAX_INLINE
        ? { type: "inline", sealed: p.sealed }
        : { type: "blob", sha256: p.sha256, size: p.sealed.length };
    return this.buildCreate(creator, p.salt, strict, rule, p.header, content, note);
  }

  private buildCreate(
    creator: string,
    salt: Uint8Array,
    strict: boolean,
    rule: Rule,
    header: Uint8Array,
    content: ContentRef,
    note: string,
  ): Promise<string> {
    return this.buildTx(
      creator,
      this.engine.call(
        "create",
        new Address(creator).toScVal(),
        bytesVal(salt),
        xdr.ScVal.scvBool(strict),
        ruleToScVal(rule),
        bytesVal(header),
        contentToScVal(content),
        xdr.ScVal.scvString(note),
      ),
    );
  }

  // ---------- kutu: çok kişinin parçası, tek kural ----------

  /**
   * İçeriksiz bir politika açar. Herkes `sealItem` ile buna parça kilitleyebilir (oy, teklif);
   * kural sağlanınca tek `openBox` hepsini açar. Parçaları uygulama saklar.
   *
   * Kutu her zaman bağlayıcıdır: oylamayı açan kişi de oyları kuraldan önce okuyamaz.
   */
  async createBox(opts: {
    creator: string;
    rule: Rule;
    note?: string;
    sign: SignTx;
    submit?: Submit;
  }): Promise<{ policyId: string; txHash: string }> {
    await loadWasm();
    const { servers, threshold } = await this.defaultCommittee();
    for (const s of servers) assertKey(s.mpk, s.keyId);
    const header = committeeHeader(concat(servers.map((s) => s.mpk)), threshold);
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const txXdr = await this.buildCreate(
      opts.creator, salt, true, opts.rule, header, { type: "box" }, opts.note ?? "",
    );
    const signed = await opts.sign(txXdr, { networkPassphrase: this.cfg.networkPassphrase, address: opts.creator });
    const txHash = await (opts.submit ?? this.submitDirect)(signed);
    return { policyId: hex(this.policyId(opts.creator, salt)), txHash };
  }

  /**
   * Kutuya bir parça kilitler. İşlem göndermez; dönen baytları uygulama kendi sözleşmesine ya
   * da deposuna yazar. `context` parçayı sahibine bağlar: başkasının kilitli oyunu kopyalayan
   * kişi onu kendi adresiyle sunarsa parça açılmaz.
   *
   * Kutunun komitesi zincirden okunur; sabitlenmiş listenizde olmayan bir sunucu varsa ya da
   * açmak için kendi kilitlerinizden daha az sunucu yetiyorsa kilitleme reddedilir. Kuralı
   * uygulama denetler: `earliestOpen(policy.rule)` oylamanın bitişinden önceyse oy vermeyin.
   */
  async sealItem(box: string | PolicyView, content: Content, context: string): Promise<Uint8Array> {
    await loadWasm();
    const policy = typeof box === "string" ? await this.getPolicy(box) : box;
    if (!policy) throw new ItarelError("not_found", "Böyle bir kutu yok.");
    if (policy.removed) throw new ItarelError("removed", "Bu kutu kaldırılmış.");
    if (policy.content.type !== "box") throw new ItarelError("not_a_box", "Bu politika kutu değil.");
    const { threshold, keyIds } = committeeIn(policy.header);
    const pinned = this.cfg.committee;
    if (!pinned?.length && !this.cfg.allowUnpinned) throw noCommittee();
    const known = !pinned?.length || keyIds.every((k) => pinned.some((p) => p.toLowerCase() === k));
    // Kutuyu kuran, eşiği ya da listeyi küçültüp tek bir sunucuya yetki veremesin.
    const size = Math.max(keyIds.length, pinned?.length ?? 0);
    const sound = String.fromCharCode(...policy.header.slice(0, 4)) === "ITC1";
    if (!known || !sound || threshold < majority(size)) {
      throw new ItarelError("untrusted_committee", "Bu kutu, güvendiğiniz anahtar sunucularına kilitli değil.");
    }
    const mpks = await Promise.all(
      keyIds.map(async (kid) => {
        const mpk = this.mpkCache.get(kid) ?? (await this.serverByKey(kid))?.mpk;
        if (!mpk) throw new ItarelError("no_servers", `Kutunun anahtar sunucusu kayıtlı değil: ${kid}`);
        return mpk;
      }),
    );
    return sealItem(
      this.cfg.networkPassphrase, engineBytes(policy), unhex(policy.id), concat(mpks), threshold,
      content.kind === "text" ? 0 : 1, content.name, content.mime, content.data, new TextEncoder().encode(context),
    );
  }

  /**
   * Kutunun kilidini tek istekle açar. Dönen nesne parçaları istenildiği kadar çözer; işi
   * bitince `close()` çağrılmalıdır.
   */
  async openBox(opts: OpenRequest): Promise<UnlockedBox> {
    const { policy, clause } = await this.openable(opts);
    if (policy.content.type !== "box") throw new ItarelError("not_a_box", "Bu politika kutu değil.");
    await loadWasm();
    const committee = await this.committeeOf(policy);
    const session = new Session();
    try {
      await this.requestGrant(opts, policy, clause, session);
      const s = await this.collectShares(policy, opts.caller, session, committee);
      const box = session.unlockBox(
        this.cfg.networkPassphrase, engineBytes(policy), unhex(policy.id), policy.header, s.indices, s.mpks, s.c1s, s.c2s,
      );
      return new UnlockedBox(policy, box);
    } finally {
      session.free();
    }
  }

  async buildRemoveTx(creator: string, policyId: string): Promise<string> {
    const home = await this.homeOf(policyId);
    return this.buildTx(creator, new Contract(home).call("remove", bytesVal(unhex(policyId))), home);
  }

  /** Herkes bir politikanın zincirdeki ömrünü en uzun süreye uzatabilir; ücreti çağıran öder. */
  async buildExtendTx(caller: string, policyId: string): Promise<string> {
    const home = await this.homeOf(policyId);
    return this.buildTx(caller, new Contract(home).call("extend", bytesVal(unhex(policyId))), home);
  }

  /** Klasik bir varlığın Soroban sözleşme adresi. Sözleşme henüz kurulmamış olabilir. */
  assetContract(code: string, issuer: string): string {
    return new Asset(code, issuer).contractId(this.cfg.networkPassphrase);
  }

  /**
   * Klasik varlığın Soroban sözleşmesini (SAC) kurar. Bakiye kuralı bu sözleşmeye sorar; kurulmadan
   * hiçbir cüzdan kuralı sağlayamaz. Herkes kurabilir, kurana varlık üzerinde yetki vermez.
   */
  buildAssetContractTx(source: string, code: string, issuer: string): Promise<string> {
    return this.buildTx(source, Operation.createStellarAssetContract({ asset: new Asset(code, issuer) }));
  }

  /**
   * Politika kayıtlarının zincirde yaklaşık ne zamana kadar yaşayacağı (ms). Süre dolunca
   * kayıt arşivlenir ve link açılamaz olur; `extend` süre dolmadan çağrılmalıdır. Kaydı bulunmayan kimlik
   * sonuçta yer almaz. Defter kapanışı ~5 sn sayılır; sonuç gün hassasiyetindedir.
   */
  async expiries(policyIds: string[]): Promise<Record<string, number>> {
    if (policyIds.length === 0) return {};
    const pairs = policyIds.flatMap((id) => this.engines.map((e) => [this.dataKey(e, "Policy", id), id] as const));
    const keys = pairs.map(([k]) => k);
    const byKey = new Map(pairs.map(([k, id]) => [k.toXDR("base64"), id]));
    const res = await this.rpc.getLedgerEntries(...keys);
    const out: Record<string, number> = {};
    for (const e of res.entries) {
      const id = byKey.get(e.key.toXDR("base64"));
      if (id && e.liveUntilLedgerSeq) out[id] = Date.now() + (e.liveUntilLedgerSeq - res.latestLedger) * 5000;
    }
    return out;
  }

  async buildRequestTx(caller: string, policyId: string, sessionPk: Uint8Array, clause: number): Promise<string> {
    const home = await this.homeOf(policyId);
    const call = new Contract(home).call("request", ...requestArgs(policyId, caller, hex(sessionPk), clause));
    return this.buildTx(caller, call, home);
  }

  /**
   * Sponsorun göndereceği `request` için okuyucunun imzalaması gereken yetki girdisini
   * hazırlar. Yetki yaklaşık 5 dakika (60 defter) geçerlidir.
   */
  async buildRequestAuth(
    caller: string,
    policyId: string,
    sessionPk: Uint8Array,
    clause: number,
    sponsor: string,
  ): Promise<{ entry: xdr.SorobanAuthorizationEntry; validUntil: number }> {
    await this.account(caller);
    const home = await this.homeOf(policyId);
    const tx = new TransactionBuilder(new Account(sponsor, "0"), {
      fee: BASE_FEE,
      networkPassphrase: this.cfg.networkPassphrase,
    })
      .addOperation(new Contract(home).call("request", ...requestArgs(policyId, caller, hex(sessionPk), clause)))
      .setTimeout(60)
      .build();
    const sim = await this.rpc.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim)) {
      const raw = String((sim as { error?: string }).error ?? "");
      throw new ItarelError(contractErrorCode(raw) ?? "simulation", contractErrorMessage(raw));
    }
    const entries = sim.result?.auth ?? [];
    if (entries.length !== 1) throw new ItarelError("unsafe_auth", "Beklenmeyen yetki girdisi.");
    this.checkAuth(entries, home);
    // RPC'ye güvenilmez: imzalanacak girdi tam olarak bu `request` çağrısı olmalı. Yoksa
    // kötü niyetli bir RPC aynı sözleşmenin başka bir fonksiyonunu (ör. `remove`) imzalatabilir.
    const root = entries[0]!.rootInvocation.function;
    const fn = root.type === "sorobanAuthorizedFunctionTypeContractFn" ? root.contractFn : null;
    const want = requestArgs(policyId, caller, hex(sessionPk), clause);
    if (
      !fn ||
      fn.functionName.toString() !== "request" ||
      fn.args.length !== want.length ||
      fn.args.some((a, i) => a.toXDR("base64") !== want[i]!.toXDR("base64"))
    ) {
      throw new ItarelError("unsafe_auth", "Beklenmeyen yetki girdisi.");
    }
    const latest = await this.rpc.getLatestLedger();
    return { entry: entries[0]!, validUntil: latest.sequence + 60 };
  }

  /** Hesabı okur. Yalnızca "hesap yok" yanıtı `no_account` olur; ağ hatası ağ hatası kalır. */
  private async account(address: string): Promise<Account> {
    try {
      return await this.rpc.getAccount(address);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (/not found/i.test(msg)) {
        throw new ItarelError("no_account", "Bu cüzdanın Stellar ağında hesabı yok (en az 1 XLM ile etkinleştirilmeli).");
      }
      throw new ItarelError("network", `Ağa ulaşılamadı: ${msg}`);
    }
  }

  private async buildTx(source: string, op: xdr.Operation, engineId = this.cfg.engineId): Promise<string> {
    const account = await this.account(source);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.cfg.networkPassphrase })
      .addOperation(op)
      .setTimeout(120)
      .build();
    let prepared;
    try {
      prepared = await this.rpc.prepareTransaction(tx);
    } catch (e) {
      const raw = String((e as Error).message ?? e);
      throw new ItarelError(contractErrorCode(raw) ?? "simulation", contractErrorMessage(raw));
    }
    const first = prepared.operations[0];
    this.checkAuth(first?.type === "invokeHostFunction" ? (first.auth ?? []) : [], engineId);
    return prepared.toXDR();
  }

  /** İmzalanacak yetkiler yalnızca Engine çağrısını kapsamalı (bkz. `assertPlainAuth`). */
  private checkAuth(entries: readonly xdr.SorobanAuthorizationEntry[], engineId: string): void {
    try {
      assertPlainAuth(entries, engineId);
    } catch {
      throw new ItarelError(
        "unsafe_auth",
        "Bu sırrın kuralındaki bir sözleşme, açma sırasında cüzdanından ek yetki istiyor. Güvenli değil; imzalanmadı.",
      );
    }
  }

  /** İmzalı işlemi doğrudan RPC'ye gönderir ve sonucunu bekler. */
  submitDirect: Submit = async (signedXdr) => {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.cfg.networkPassphrase);
    // Ağ yoğunken RPC "sonra dene" der; işlem kuyruğa girmemiştir, yeniden gönderilir.
    let sent = await this.rpc.sendTransaction(tx);
    for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 5; i++) {
      await sleep(2000);
      sent = await this.rpc.sendTransaction(tx);
    }
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      const result = sent.errorResult?.result.type ?? sent.status;
      // Ücrete yetmeyen bakiye ayrı kodla bildirilir; arayüz anlaşılır mesaj gösterir.
      throw new ItarelError(result === "txInsufficientBalance" ? "insufficient_balance" : "submit", `İşlem reddedildi: ${result}`);
    }
    return this.waitFor(sent.hash);
  };

  async waitFor(txHash: string): Promise<string> {
    // İşlemler en çok 120 sn geçerlidir; ondan önce vazgeçilirse sonradan gerçekleşen
    // bir işlem "başarısız" sanılır (ör. tekrar denenince ikinci bir link oluşur).
    const res = await this.rpc.pollTransaction(txHash, { attempts: 130, sleepStrategy: () => 1000 });
    if (res.status !== "SUCCESS") throw new ItarelError("tx_failed", `İşlem başarısız: ${res.status}`);
    return txHash;
  }

  // ---------- açma ----------

  /**
   * Sırrın başlığındaki sunucuları Registry'de bulur. `request` işleminden ÖNCE çağrılır:
   * sunucular yoksa okuyucu boşuna imza atmasın, ücret ve kota harcanmasın.
   */
  async committeeOf(policy: PolicyView): Promise<Committee> {
    await loadWasm();
    const { threshold, keyIds } = committeeIn(policy.header);
    const found = await Promise.all(
      keyIds.map((kid) =>
        // Kaydı bozuk görünen sunucu elenir; kalanlar eşiğe yetiyorsa açma sürer.
        this.serverByKey(kid).catch((e) => {
          if (e instanceof ItarelError && e.code === "key_mismatch") return null;
          throw e;
        }),
      ),
    );
    const targets = found
      .map((server, index) => ({ index, server }))
      .filter((t): t is { index: number; server: KeyServer } => t.server !== null);
    if (targets.length < threshold) {
      throw new ItarelError("servers_missing", "Bu sırrın anahtar sunucularından yeterlisi kayıtlı değil.");
    }
    return { targets, threshold };
  }

  /** Grant'ten sonra başlıktaki sunuculardan eşik kadar pay toplar ve içeriği çözer. */
  async decryptWithGrant(
    policy: PolicyView,
    caller: string,
    session: Session,
    sealed: Uint8Array,
    committee?: Committee,
  ): Promise<Content> {
    const s = await this.collectShares(policy, caller, session, committee ?? (await this.committeeOf(policy)));
    return toContent(
      session.decrypt(
        this.cfg.networkPassphrase, engineBytes(policy), unhex(policy.id), policy.header, sealed,
        s.indices, s.mpks, s.c1s, s.c2s,
      ),
    );
  }

  /** Eşik kadar doğrulanmış sunucu payı, WASM'ın beklediği bitişik dizilerle. */
  private async collectShares(
    policy: PolicyView,
    caller: string,
    session: Session,
    { targets, threshold }: Committee,
  ): Promise<{ indices: Uint8Array; mpks: Uint8Array; c1s: Uint8Array; c2s: Uint8Array }> {
    const sessionPk = hex(session.publicKey());

    // Tüm sunuculara aynı anda sor; her yanıtı geldiği anda ayrı ayrı doğrula. Bozuk pay
    // veren sunucu elenir, eşik kadar geçerli pay toplanınca beklemeden çöz.
    const policyBytes = unhex(policy.id);
    type Valid = { index: number; server: KeyServer; c1: Uint8Array; c2: Uint8Array };
    const ok = await new Promise<Valid[]>((resolve) => {
      const valid: Valid[] = [];
      let pending = targets.length;
      for (const t of targets) {
        this.askServer(t.server, policy, caller, sessionPk)
          .then((r) => {
            const c1 = unhex(r.c1);
            const c2 = unhex(r.c2);
            const good = session.checkShare(
              this.cfg.networkPassphrase, engineBytes(policy), policyBytes, t.server.mpk, c1, c2,
            );
            if (good && valid.length < threshold) valid.push({ ...t, c1, c2 });
          })
          .catch(() => undefined)
          .finally(() => {
            pending--;
            if (valid.length >= threshold || pending === 0) resolve(valid);
          });
      }
    });
    if (ok.length < threshold) {
      throw new ItarelError("not_enough_shares", `Yeterli anahtar sunucusu yanıt vermedi (${ok.length}/${threshold}).`);
    }
    return {
      indices: Uint8Array.from(ok.map((r) => r.index)),
      mpks: concat(ok.map((r) => r.server.mpk)),
      c1s: concat(ok.map((r) => r.c1)),
      c2s: concat(ok.map((r) => r.c2)),
    };
  }

  /** Grant RPC'lere birkaç saniyede yayılır; `no_grant` için kısa süre yeniden dener. */
  private async askServer(
    s: KeyServer,
    policy: PolicyView,
    caller: string,
    sessionPk: string,
  ): Promise<{ c1: string; c2: string }> {
    if (!isServerUrl(s.url)) throw new ItarelError("bad_server", `${s.url}: geçersiz sunucu adresi`);
    for (let attempt = 0; attempt < 6; attempt++) {
      // Ağ hatası, zaman aşımı, 5xx (soğuk başlangıç) ve hız sınırı (aynı ağdan çok okuyucu)
      // geçicidir: Grant'in bedeli ödendi, tek bir takılma yüzünden sunucuyu eleme.
      const res = await fetch(`${s.url}/v1/key`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Oturum anahtarı da gider: sunucunun RPC'si gerideyse önceki açılışın Grant'ini
        // görür; o zaman "henüz yok" der ve burada yeniden denenir.
        body: JSON.stringify({ engine: policy.engineId, policy: policy.id, caller, session_pk: sessionPk }),
        // Yanıt vermeyen tek sunucu açmayı sonsuza dek bekletmesin.
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!res || res.status >= 500 || res.status === 429) {
        await sleep(1000 + attempt * 500);
        continue;
      }
      if (res.ok) {
        const r = (await res.json()) as { key_id: string; c1: string; c2: string };
        // Aynı adreste başka anahtar çalışıyorsa payı kullanma: çözmeyi bozar.
        if (r.key_id !== s.keyId) throw new ItarelError("wrong_key", `${s.url}: beklenmeyen anahtar`);
        return r;
      }
      const err = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status);
      if (err !== "no_grant") throw new ItarelError(err, `${s.url}: ${err}`);
      await sleep(1000 + attempt * 500);
    }
    throw new ItarelError("timeout", `${s.url}: Grant görülmedi`);
  }

  async sealedContent(policy: PolicyView, fetchBlob?: FetchBlob): Promise<Uint8Array> {
    if (policy.content.type === "inline") return policy.content.sealed;
    if (policy.content.type === "box") throw new ItarelError("is_a_box", "Bu bir kutu; openBox ile açılır.");
    if (!fetchBlob) throw new ItarelError("blob", "Zincir dışı içerik için fetchBlob gerekli.");
    const want = hex(policy.content.sha256);
    const blob = await fetchBlob({ policyId: policy.id, sha256: want, size: policy.content.size });
    if (hex(await sha256(blob)) !== want) {
      throw new ItarelError("blob_mismatch", "İndirilen dosya zincirdeki özetle uyuşmuyor.");
    }
    return blob;
  }

  /**
   * Tam açma akışı: kural seçimi → oturum → request işlemi (imza + gönderim) → paylar → çözme.
   * `fetchBlob`, içerik zincir dışındaysa blob'u getirir; özet burada denetlenir.
   */
  async open(opts: OpenRequest & { fetchBlob?: FetchBlob }): Promise<{ content: Content; policy: PolicyView }> {
    const { policy, clause } = await this.openable(opts);
    const sealed = await this.sealedContent(policy, opts.fetchBlob);
    await loadWasm();
    const committee = await this.committeeOf(policy);
    const session = new Session();
    try {
      await this.requestGrant(opts, policy, clause, session);
      return { content: await this.decryptWithGrant(policy, opts.caller, session, sealed, committee), policy };
    } finally {
      // Oturum gizli anahtarı WASM belleğinde çöp toplayıcıyı beklemesin.
      session.free();
    }
  }

  /** Politikayı okur ve çağıranın sağladığı yolu bulur; açılamayacaksa imza istemeden durur. */
  private async openable(opts: OpenRequest): Promise<{ policy: PolicyView; clause: number }> {
    const policy = await this.getPolicy(opts.policyId);
    if (!policy) throw new ItarelError("not_found", "Böyle bir sır yok.");
    if (policy.removed) throw new ItarelError("removed", "Bu sır oluşturan tarafından kaldırıldı.");
    const clause = await this.pickClause(policy, opts.caller);
    if (clause === null) throw new ItarelError("not_allowed", "Bu cüzdan kilidi açma şartını sağlamıyor.");
    return { policy, clause };
  }

  /** `request` işlemini imzalatıp gönderir; dönünce Grant zincirdedir. */
  private async requestGrant(opts: OpenRequest, policy: PolicyView, clause: number, session: Session): Promise<void> {
    const who = { networkPassphrase: this.cfg.networkPassphrase, address: opts.caller };
    if (opts.sponsored) {
      const { sponsor, signAuthEntry, submit } = opts.sponsored;
      const sessionPk = session.publicKey();
      const { entry, validUntil } = await this.buildRequestAuth(opts.caller, policy.id, sessionPk, clause, sponsor);
      const signed = await authorizeEntry(
        entry,
        async (preimage) => signAuthEntry(preimage.toXDR("base64"), who),
        validUntil,
        this.cfg.networkPassphrase,
      );
      await submit({
        policy: policy.id,
        caller: opts.caller,
        sessionPk: hex(sessionPk),
        clause,
        auth: signed.toXDR("base64"),
      });
    } else {
      const txXdr = await this.buildRequestTx(opts.caller, policy.id, session.publicKey(), clause);
      const signed = await opts.sign(txXdr, who);
      await (opts.submit ?? this.submitDirect)(signed);
    }
  }

  /**
   * Tam kilitleme akışı. İçerik büyükse önce zincire özet ve boyut yazılır, sonra
   * `uploadBlob` çağrılır: depolama yalnızca zincirde kaydı olan politikaya yükleme izni verir.
   */
  async lock(opts: {
    creator: string;
    content: Content;
    rule: Rule;
    /**
     * `true`: kural sizi de bağlar; erken açamaz, geri çekemezsiniz (teslim dosyası, kanıt).
     * `false`: siz her zaman açabilir ve kaldırabilirsiniz (paylaşılan link). Geri alınamaz
     * bir güvenlik seçimi olduğu için varsayılanı yoktur.
     */
    strict: boolean;
    note?: string;
    sign: SignTx;
    submit?: Submit;
    uploadBlob?: UploadBlob;
    /**
     * Büyük içerikte, `create` imzalanmadan önce çağrılır. Yükleme için ayrıca bir cüzdan
     * onayı gerekiyorsa burada alınmalı: `create` ödendikten sonra reddedilen bir onay,
     * içeriği olmayan (açılamayan) bir politika bırakır.
     */
    authorizeUpload?: (ref: BlobRefInfo) => Promise<void>;
  }): Promise<{ policyId: string; txHash: string; prepared: PreparedLock }> {
    const p = await this.prepareLock(opts.creator, opts.content);
    const isBlob = p.sealed.length > MAX_INLINE;
    if (isBlob && !opts.uploadBlob) throw new ItarelError("blob", "Büyük içerik için uploadBlob gerekli.");
    const ref = { policyId: p.policyId, sha256: hex(p.sha256), size: p.sealed.length };
    const txXdr = await this.buildCreateTx(opts.creator, p, opts.rule, opts.note ?? "", opts.strict);
    if (isBlob) await opts.authorizeUpload?.(ref);
    const signed = await opts.sign(txXdr, { networkPassphrase: this.cfg.networkPassphrase, address: opts.creator });
    const txHash = await (opts.submit ?? this.submitDirect)(signed);
    if (isBlob) await opts.uploadBlob!(ref, p.sealed);
    return { policyId: p.policyId, txHash, prepared: p };
  }

  /**
   * Kuralın her koşulu bu çağıran için şu an tutuyor mu. Sözleşmedeki `holds` ile aynı
   * mantık; yalnızca "neden açamıyorum" açıklaması içindir, yetkiyi sözleşme verir.
   * Sözleşmenin hatası koşulu sağlanmamış sayar (Engine de öyle sayar); ağ hatası fırlatılır,
   * yoksa meşgul bir RPC "bakiyen yok" diye gösterilirdi.
   */
  async explainRule(rule: Rule, caller: string, policyId: string): Promise<CondStatus[][]> {
    const who = new Address(caller).toScVal();
    const call = async (contract: string, method: string, args: xdr.ScVal[]) =>
      scValToNative(await this.simulate(new Contract(contract), method, args)) as unknown;
    const unmet = (e: unknown) => {
      if (e instanceof ItarelError) return null;
      throw e;
    };
    // Sözleşme zamanı defterden okur; tarayıcı saati yanlışsa açıklama da yanlış olurdu.
    const closed = Number((await this.rpc.getLatestLedger()).closeTime);
    const now = Number.isFinite(closed) && closed > 0 ? closed : Date.now() / 1000;
    const one = async (cond: Cond): Promise<CondStatus> => {
      switch (cond.type) {
        case "timeAfter":
          return { cond, met: now >= cond.at };
        case "timeBefore":
          return { cond, met: now < cond.at };
        case "anyOf":
          return { cond, met: cond.addresses.includes(caller) };
        case "balance": {
          const b = await call(cond.token, "balance", [who]).catch(unmet);
          const balance = typeof b === "bigint" ? b : 0n;
          return { cond, met: balance >= cond.min, balance };
        }
        case "authorized":
          return { cond, met: (await call(cond.token, "authorized", [who]).catch(unmet)) === true };
        case "role": {
          const r = await call(cond.contract, "has_role", [who, xdr.ScVal.scvSymbol(cond.role)]).catch(unmet);
          // Sözleşme `Option<u32>` bekler; başka türde yanıt (ör. bool) sağlanmış sayılmaz.
          return { cond, met: typeof r === "number" };
        }
        case "allows": {
          const args = [who, bytesVal(unhex(policyId)), bytesVal(cond.item)];
          return { cond, met: (await call(cond.contract, "can_open", args).catch(unmet)) === true };
        }
      }
    };
    return Promise.all(rule.map((clause) => Promise.all(clause.map(one))));
  }

  /**
   * Token adını ve ondalık sayısını getirir. Adres bir token değilse null; ağ hatası ise
   * fırlatır (çağıran "geçersiz token" ile "ulaşılamadı"yı ayırabilsin).
   */
  async tokenInfo(token: string): Promise<{ symbol: string; decimals: number } | null> {
    // Yerel varlığın SAC'ı kendine "native" der. Adres karşılaştırılır, sembol değil:
    // başka bir token kendine "native" diyerek XLM gibi görünemesin.
    if (token === Asset.native().contractId(this.cfg.networkPassphrase)) return { symbol: "XLM", decimals: 7 };
    try {
      const c = new Contract(token);
      const [sym, dec] = await Promise.all([this.simulate(c, "symbol", []), this.simulate(c, "decimals", [])]);
      // Değerler yabancı sözleşmeden gelir: uç değerler arayüzü kilitlemesin ya da yanıltmasın.
      const decimals = Number(scValToNative(dec));
      const symbol = String(scValToNative(sym)).replace(/[^\x21-\x7e]/g, "").slice(0, 12);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 38 || !symbol) return null;
      return { symbol, decimals };
    } catch (e) {
      // Simülasyon hatası: sözleşme yok ya da token arayüzünü sunmuyor.
      if (e instanceof ItarelError) return null;
      throw e;
    }
  }

  /**
   * Token sözleşmesi klasik bir varlığın SAC'ı ise kodu ve ihraççısı; değilse null. `name` yabancı
   * sözleşmeden geldiği için sonuç yalnızca adres yeniden hesaplanıp tuttuğunda döner.
   */
  async classicAsset(token: string): Promise<{ code: string; issuer: string } | null> {
    try {
      const name = String(scValToNative(await this.simulate(new Contract(token), "name", [])));
      const m = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(name);
      if (!m || !StrKey.isValidEd25519PublicKey(m[2]!)) return null;
      return this.assetContract(m[1]!, m[2]!) === token ? { code: m[1]!, issuer: m[2]! } : null;
    } catch (e) {
      if (e instanceof ItarelError) return null;
      throw e;
    }
  }
}

/** Kilidi açılmış kutu. Çözme cihazda yapılır; parçalar hiçbir sunucuya gitmez. */
export class UnlockedBox {
  /** @internal `Itarel.openBox` kurar. */
  constructor(
    readonly policy: PolicyView,
    private box: OpenBox,
  ) {}

  /** Tek bir parçayı çözer. Kötü parça yalnızca kendisi açılmaz, diğerlerini etkilemez. */
  openItem({ item, context }: BoxItem): OpenedItem {
    try {
      return { ok: true, content: toContent(this.box.openItem(item, new TextEncoder().encode(context))) };
    } catch (e) {
      return { ok: false, error: String((e as Error).message ?? e) };
    }
  }

  /** Anahtarı WASM belleğinden siler; sonra çağrılan `openItem` hata döndürür. */
  close(): void {
    this.box.free();
  }
}

/** Şifrelemenin bağlandığı Engine adresi: politikanın kayıtlı olduğu sözleşme. */
const engineBytes = (p: PolicyView) => Uint8Array.from(StrKey.decodeContract(p.engineId));

/** WASM içeriğini düz nesneye çevirir ve WASM belleğini hemen bırakır. */
function toContent(c: WasmContent): Content {
  try {
    return { kind: c.kind === 0 ? "text" : "file", name: c.name, mime: c.mime, data: c.data };
  } finally {
    c.free();
  }
}

/** Başlıktaki komite: içerikli politika da kutu da olabilir. */
function committeeIn(header: Uint8Array): { threshold: number; keyIds: string[] } {
  const info = headerInfo(header);
  const { threshold, keyIds } = info;
  info.free();
  return {
    threshold,
    keyIds: Array.from({ length: keyIds.length / 32 }, (_, i) => hex(keyIds.slice(i * 32, i * 32 + 32))),
  };
}

const noCommittee = () =>
  new ItarelError("no_committee", "Güvendiğiniz anahtar sunucularını `committee` ile belirtin.");

export interface CondStatus {
  cond: Cond;
  met: boolean;
  /** Yalnızca bakiye koşulunda: çağıranın şu anki bakiyesi. */
  balance?: bigint;
}

/** Kayıttaki adres zincirden gelir: yalnızca https (yerelde http), kimlik bilgisi yok. */
function isServerUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.username || u.password) return false;
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
  } catch {
    return false;
  }
}

/**
 * Açık anahtar bu kimliğe mi ait: `key_id = sha256("itarel/keyid/v1" ‖ mpk)`. Denetlenmezse
 * yalan söyleyen bir RPC kendi anahtarını sabitlenmiş kimlik altında verip yeni kilitlenen
 * her içeriği okuyabilir.
 */
function assertKey(mpk: Uint8Array, keyId: string): void {
  if (hex(keyIdOf(mpk)) !== keyId.toLowerCase()) {
    throw new ItarelError("key_mismatch", `Anahtar sunucusunun açık anahtarı kimliğiyle tutmuyor: ${keyId}`);
  }
}

function toServer(s: Record<string, unknown>): KeyServer {
  return {
    id: Number(s.id),
    url: String(s.url).replace(/\/$/, ""),
    mpk: Uint8Array.from(s.mpk as Buffer),
    keyId: hex(Uint8Array.from(s.key_id as Buffer)),
    active: Boolean(s.active),
    operator: String(s.operator),
  };
}

const ENGINE_ERRORS: Record<string, string> = {
  "1": "Böyle bir sır yok.",
  "2": "Bu sır kaldırılmış.",
  "3": "Bu cüzdan kilidi açma şartını sağlamıyor.",
  "4": "Kural geçersiz.",
  "5": "İçerik çok büyük.",
  "6": "Bu kimlik zaten kullanılmış.",
  "7": "Geçersiz kural seçimi.",
  "8": "İçerik geçersiz.",
  "9": "Bu kilit bağlayıcı: oluşturan da geri çekemez.",
};

/** Engine hata numarasını `contract_<n>` koduna çevirir (arayüz buna göre mesaj seçer). */
export function contractErrorCode(raw: string): string | null {
  const m = raw.match(/Error\(Contract, #(\d+)\)/);
  return m ? `contract_${m[1]}` : null;
}

export function contractErrorMessage(raw: string): string {
  const m = raw.match(/Error\(Contract, #(\d+)\)/);
  return (m && ENGINE_ERRORS[m[1]!]) || raw;
}

export {
  validateRequestTx,
  vetBySimulation,
  sponsor,
  buildActivationTx,
  assertPlainAuth,
  buildSponsoredRequest,
  requestArgs,
  RelayRejected,
  MAX_INCLUSION_FEE,
  type RelayPolicy,
  type SponsoredRequest,
} from "./relay.js";
export { buildUploadChallenge, verifyUploadChallenge } from "./challenge.js";
