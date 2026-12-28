// Yalnızca tarayıcıda kullanılır: cüzdan, WASM'lı istemci, gönderim ve blob.

import type { BlobRefInfo, Itarel, SignAuthEntry, SignTx, SubmitSponsored } from "@itarel/sdk";
import { blobBaseUrl, blobPath, isTestnet, itarelConfig, siteUrl } from "./config";

let clientP: Promise<Itarel> | undefined;
export function client(): Promise<Itarel> {
  clientP ??= import("@itarel/sdk")
    .then(({ Itarel }) => Itarel.create(itarelConfig, "/itarel_bg.wasm"))
    .catch((e) => {
      // Geçici bir yükleme hatası kalıcı olmasın: sonraki deneme yeniden yükler.
      clientP = undefined;
      throw e;
    });
  return clientP;
}

// ---------- cüzdan ----------

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
type Module = import("@creit.tech/stellar-wallets-kit/types").ModuleInterface;
let kitP: Promise<Kit> | undefined;

const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID || "";
const WALLET_CONNECT = "wallet_connect";

/** Telefon ve tablet: tarayıcı eklentisi kurulamaz. iPadOS kendini Mac olarak tanıtır. */
function isMobile(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]).catch(() => fallback);
}

/** WalletConnect: telefondaki cüzdan uygulamalarına (Varial, Lobstr…) bağlanmanın yolu. */
async function walletConnect(): Promise<Module | null> {
  if (!WC_PROJECT_ID) return null;
  const { WalletConnectModule, WalletConnectTargetChain } = await import("@creit.tech/stellar-wallets-kit/modules/wallet-connect");
  const wc = new WalletConnectModule({
    projectId: WC_PROJECT_ID,
    metadata: {
      name: "itarel",
      description: "Links only your token holders can open.",
      url: siteUrl,
      icons: [`${siteUrl}/icon-512.png`],
    },
    allowedChains: [isTestnet ? WalletConnectTargetChain.TESTNET : WalletConnectTargetChain.PUBLIC],
  });
  // İstemci arka planda açılır; hazır olmadan pencere açılırsa liste onu "kurulu değil" sayar.
  for (let i = 0; i < 50; i++) {
    if (await wc.isAvailable()) return wc;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

function kit(): Promise<Kit> {
  kitP ??= (async () => {
    const [{ StellarWalletsKit }, { defaultModules }, { Networks }, wc] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
      import("@creit.tech/stellar-wallets-kit/types"),
      walletConnect().catch(() => null),
    ]);
    let modules: Module[] = [...(wc ? [wc] : []), ...defaultModules()];
    // Telefonda yalnızca gerçekten çalışanları göster: web cüzdanları, WalletConnect ve
    // uygulama içi tarayıcının eklediği cüzdan. Eklenti "kur" bağlantıları orada çıkmaz yoldur.
    if (isMobile()) {
      const ok = await Promise.all(modules.map((m) => within(m.isAvailable(), 1000, false)));
      modules = modules.filter((_, i) => ok[i]);
    }
    StellarWalletsKit.init({
      modules,
      network:
        itarelConfig.networkPassphrase === Networks.TESTNET ? Networks.TESTNET : Networks.PUBLIC,
      authModal: { hideUnsupportedWallets: false, showInstallLabel: true },
    });
    return StellarWalletsKit;
  })().catch((e) => {
    kitP = undefined;
    throw e;
  });
  return kitP;
}

const ADDR_KEY = "itarel:address";

/**
 * Yalnızca `next dev`: localStorage'daki "itarel:dev-secret" (testnet S… anahtarı) ile
 * eklentisiz imzalama; tarayıcıda uçtan uca test için. Production derlemesinde
 * NODE_ENV sabit olduğundan bu dal tamamen çıkarılır.
 */
async function devKeypair() {
  if (process.env.NODE_ENV !== "development") return null;
  const secret = localStorage.getItem("itarel:dev-secret");
  if (!secret) return null;
  const { Keypair } = await import("@stellar/stellar-sdk");
  return Keypair.fromSecret(secret);
}

/**
 * Kullanıcı cüzdan eklentisinde başka hesaba geçtiyse yeni adresi döndürür (kayıtlı adresi
 * de günceller); değişmediyse ya da sorulamıyorsa null. Yalnızca izin penceresi açmadan
 * yanıt veren cüzdanlara sorulur; ötekilerde `getAddress` kullanıcıyı yeniden bağlanmaya
 * zorlar. Kit bu sayfada henüz kurulmadıysa (imza atılmadıysa) yalnızca bunun için yüklenmez.
 */
export async function switchedAddress(): Promise<string | null> {
  const saved = savedAddress();
  if (!saved || !kitP) return null;
  try {
    const m = (await kitP).selectedModule;
    if (!["varial", "cactuslink"].includes(m.productId)) return null;
    const ask = m.getAddress as (p?: { skipRequestAccess?: boolean }) => Promise<{ address: string }>;
    const { address } = await ask.call(m, { skipRequestAccess: true });
    if (!address || address === saved) return null;
    localStorage.setItem(ADDR_KEY, address);
    return address;
  } catch {
    return null;
  }
}

export function savedAddress(): string | null {
  try {
    return localStorage.getItem(ADDR_KEY);
  } catch {
    return null;
  }
}

export async function connectWallet(): Promise<string> {
  const dev = await devKeypair();
  if (dev) {
    localStorage.setItem(ADDR_KEY, dev.publicKey());
    return dev.publicKey();
  }
  const k = await kit();
  const { address } = await k.authModal();
  localStorage.setItem(ADDR_KEY, address);
  return address;
}

export async function disconnectWallet(): Promise<void> {
  localStorage.removeItem(ADDR_KEY);
  try {
    await (await kit()).disconnect();
  } catch {
    // seçili cüzdan yoksa sorun değil
  }
}

export const signTx: SignTx = async (xdr, opts) => {
  const dev = await devKeypair();
  if (dev) {
    const { TransactionBuilder } = await import("@stellar/stellar-sdk");
    const tx = TransactionBuilder.fromXDR(xdr, opts.networkPassphrase);
    tx.sign(dev);
    return tx.toXDR();
  }
  const k = await kit();
  const { signedTxXdr } = await withTap(k, () => k.signTransaction(xdr, opts));
  return signedTxXdr;
};

// ---------- dokunuş kapısı ----------

/** İmzayı açılır pencerede soran web cüzdanları. */
const POPUP_WALLETS = new Set(["albedo", "xbull", "ghostsig"]);

export interface TapRequest {
  wallet: string;
  /** Tıklama işleyicisi içinde çağrılmalı: pencere bu dokunuşla açılır. */
  go: () => void;
  cancel: () => void;
}

let tapListener: ((r: TapRequest | null) => void) | null = null;

/** Arayüz, imzadan önce dokunuş istendiğinde haber alır (null: istek kapandı). */
export function onTapRequest(fn: (r: TapRequest | null) => void): () => void {
  tapListener = fn;
  return () => {
    if (tapListener === fn) tapListener = null;
  };
}

/**
 * Tarayıcı açılır pencereye yalnızca taze bir dokunuşla izin verir. Benzetim ve ağ çağrıları
 * o izni tüketir (telefonda hemen, masaüstünde birkaç saniyede); pencere sessizce engellenir.
 * Bu yüzden web cüzdanında imzadan önce kullanıcıya tek bir düğme gösterilir ve imza o
 * tıklamanın içinde başlatılır.
 */
function withTap<T>(k: Kit, run: () => Promise<T>): Promise<T> {
  const m = k.selectedModule;
  const stale = isMobile() || navigator.userActivation?.isActive === false;
  if (!tapListener || !POPUP_WALLETS.has(m.productId) || !stale) return run();
  const show = tapListener;
  return new Promise<T>((resolve, reject) => {
    show({
      wallet: m.productName,
      go: () => {
        show(null);
        run().then(resolve, reject);
      },
      cancel: () => {
        show(null);
        reject({ code: -4, message: "The user cancelled the signature." });
      },
    });
  });
}

/** Cüzdan yetki imzalamayı desteklemiyorsa (xBull, Lobstr, Albedo…) bu kodla düşer. */
export const AUTH_UNSUPPORTED = "auth_entry_unsupported";

/**
 * Soroban yetki girdisi imzası. İşlem imzasından farkı: cüzdan ücret göstermez ve bakiye
 * aramaz. Cüzdanlar imzayı base64 döndürür; 64 bayt değilse desteklenmiyor sayılır.
 */
export const signAuthEntry: SignAuthEntry = async (preimageXdr, opts) => {
  const { hash } = await import("@stellar/stellar-sdk");
  const { Buffer } = await import("buffer");
  const dev = await devKeypair();
  if (dev) return dev.sign(hash(Buffer.from(preimageXdr, "base64")));
  const k = await kit();
  const unsupported = () => Object.assign(new Error(AUTH_UNSUPPORTED), { code: AUTH_UNSUPPORTED });
  // Bu web cüzdanları yetki imzası sunmuyor; boşuna "imzala" dokunuşu istemeden işleme geç.
  if (["albedo", "xbull"].includes(k.selectedModule.productId)) throw unsupported();
  // WalletConnect'te yöntemi cüzdan oturumda bildirir; bildirmediyse istek hiç gönderilmez.
  if (k.selectedModule.productId === WALLET_CONNECT) {
    const wc = k.selectedModule as import("@creit.tech/stellar-wallets-kit/modules/wallet-connect").WalletConnectModule;
    const session = (await wc.getSessions()).find((s) => s.namespaces.stellar?.accounts.some((a) => a.endsWith(`:${opts.address}`)));
    if (session && !session.namespaces.stellar.methods.includes("stellar_signAuthEntry")) throw unsupported();
  }
  let signed: string;
  try {
    ({ signedAuthEntry: signed } = await withTap(k, () => k.signAuthEntry(preimageXdr, opts)));
  } catch (e) {
    // -3: modül bu işlevi desteklemiyor. Kullanıcının reddi (-4) olduğu gibi yükselir.
    if ((e as { code?: number }).code === -3) throw unsupported();
    throw e;
  }
  const sig = Buffer.from(signed, "base64");
  // Bazı cüzdanlar özet yerine ham veriyi ya da başka hesapla imzalar. İmza bu adres için
  // geçerli değilse desteklenmiyor sayılır ve işlem imzalama yoluna düşülür.
  const { Keypair } = await import("@stellar/stellar-sdk");
  const good =
    sig.length === 64 && Keypair.fromPublicKey(opts.address).verify(hash(Buffer.from(preimageXdr, "base64")), sig);
  if (!good) throw unsupported();
  return sig;
};

// ---------- gönderim ----------

/** Yetki girdili isteği sponsora iletir; sponsor işlemi kurar, imzalar ve gönderir. */
export const relaySponsored: SubmitSponsored = async (req) => {
  const c = await client();
  const res = await fetch("/api/relay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  const body = (await res.json().catch(() => ({}))) as { hash?: string; error?: string };
  if (!res.ok || !body.hash) throw Object.assign(new Error(body.error ?? `relay ${res.status}`), { code: body.error });
  return c.waitFor(body.hash);
};


/** request işlemini sponsor üzerinden gönderir; sponsor yoksa okuyucu kendi öder. */
export async function relaySubmit(signedXdr: string): Promise<string> {
  const c = await client();
  const res = await fetch("/api/relay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ xdr: signedXdr }),
  });
  if (res.status === 503) return c.submitDirect(signedXdr);
  const body = (await res.json().catch(() => ({}))) as { hash?: string; error?: string };
  if (!res.ok || !body.hash) throw Object.assign(new Error(body.error ?? `relay ${res.status}`), { code: body.error });
  return c.waitFor(body.hash);
}

/** Hesabı olmayan okuyucu için sponsorlu hesap açar (kural şu an sağlanıyorsa). */
export async function activateAccount(address: string, policyId: string): Promise<void> {
  const c = await client();
  // İşlem sponsorun sıra numarasını taşır; araya başka bir sponsorlu işlem girerse geçersiz
  // kalır. O durumda yenisi istenir. Önceki deneme aslında geçtiyse `already_active` döner.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/activate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, policy: policyId }),
    });
    const body = (await res.json().catch(() => ({}))) as { xdr?: string; error?: string };
    if (attempt > 0 && body.error === "already_active") return;
    if (!res.ok || !body.xdr) throw Object.assign(new Error(body.error ?? "activate"), { code: body.error });
    const signed = await signTx(body.xdr, { networkPassphrase: c.cfg.networkPassphrase, address });
    try {
      await c.submitDirect(signed);
      return;
    } catch (e) {
      if (attempt >= 2) throw e;
    }
  }
}

/** Sponsor açıksa adresini döndürür (yetki girdisi bu kaynağa göre hazırlanır), yoksa null. */
export async function sponsorAddress(): Promise<string | null> {
  const res = await fetch("/api/relay", { method: "GET" }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json()) as { enabled: boolean; address?: string | null };
  return body.enabled ? (body.address ?? null) : null;
}

// ---------- blob ----------

/** Yükleme yetkisi: yazar, cüzdanında gönderilemeyen bir işlem imzalar (~15 dk geçerli). */
export async function signUploadChallenge(creator: string, policyId: string): Promise<string> {
  const { buildUploadChallenge } = await import("@itarel/sdk");
  const { networkPassphrase } = itarelConfig;
  return signTx(buildUploadChallenge(creator, policyId, networkPassphrase), { networkPassphrase, address: creator });
}

export async function uploadBlob(ref: BlobRefInfo, data: Uint8Array, challenge: string): Promise<void> {
  const [{ upload }, { sha256 }] = await Promise.all([import("@vercel/blob/client"), import("@itarel/sdk")]);
  const done = upload(blobPath(ref.policyId), new Blob([data as BlobPart], { type: "application/octet-stream" }), {
    access: "public",
    handleUploadUrl: "/api/blob",
    clientPayload: challenge,
    contentType: "application/octet-stream",
    multipart: data.length > 8 * 1024 * 1024,
  });
  await done.catch(async (e) => {
    // Önceki deneme aslında ulaşmış olabilir; sunucu o zaman yeni jeton vermez. Depodaki dosya
    // zincirdeki özetle aynıysa yükleme tamamdır.
    const stored = await fetchBlob(ref).then(sha256).catch(() => null);
    const hex = stored && Array.from(stored, (b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== ref.sha256) throw e;
  });
}

export async function fetchBlob(ref: BlobRefInfo): Promise<Uint8Array> {
  const res = await fetch(`${blobBaseUrl}/${blobPath(ref.policyId)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`blob ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Kaldırılan sırrın dosyasını siler. Silinemediyse false döner (sır yine de kaldırılmıştır). */
export async function cleanupBlob(policyId: string): Promise<boolean> {
  const res = await fetch("/api/blob/cleanup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ policy: policyId }),
  }).catch(() => null);
  return !!res?.ok;
}

// ---------- hata eşleme ----------

import type { ErrorKey } from "./i18n";

/** Sponsor bu isteği gönderemedi; okuyucu ücreti kendi ödeyerek açabilir. */
export const SPONSOR_FAILED = new Set([
  "rate_limited", "sponsor_disabled", "sponsor_busy", "relay_failed", "tx_rejected", "tx_failed",
  "fee_too_high", "resource_fee_too_high", "bad_signature", "bad_source", "auth_expiry_too_far", "simulation_failed",
]);

export function errorKey(e: unknown): ErrorKey {
  const code = (e as { code?: string | number })?.code;
  const msg = String((e as Error)?.message ?? e);
  const name = (e as Error)?.name;
  const known: ErrorKey[] = [
    "no_account", "not_allowed", "removed", "not_found", "no_servers", "key_mismatch", "not_enough_shares", "blob_mismatch",
    "already_active", "rate_limited", "unsafe_auth", "network", "insufficient_balance",
  ];
  if (typeof code === "string" && (known as string[]).includes(code)) return code as ErrorKey;
  const mapped: Record<string, ErrorKey> = {
    contract_1: "not_found", contract_2: "removed", contract_3: "not_allowed", contract_4: "rule_invalid",
    contract_5: "too_big", contract_7: "not_allowed",
    servers_missing: "no_servers",
    sponsor_disabled: "try_again", sponsor_busy: "try_again", relay_failed: "try_again", tx_rejected: "try_again",
    tx_failed: "try_again", submit: "try_again", simulation_failed: "try_again", simulation: "try_again",
    fee_too_high: "try_again", resource_fee_too_high: "try_again", auth_expiry_too_far: "try_again",
  };
  if (typeof code === "string" && mapped[code]) return mapped[code];
  // Cüzdan kiti: -4 kullanıcı reddi, -3 cüzdan seçili değil / desteklemiyor, -1 pencere kapandı.
  // WalletConnect oturumu cüzdandan kapatıldıysa ya da süresi dolduysa yeniden bağlanmak gerekir.
  if (/no walletconnect session|walletconnect modules? has not been started/i.test(msg)) return "wallet_unavailable";
  // Kit bilinmeyen hatalara da -1 verir; "vazgeçildi" demek için ileti de tutmalı.
  if (code === -4 || /reject|denied|cancel|declin|closed the modal/i.test(msg)) return "rejected";
  if (code === -3 || /not connected|set the wallet first|doesn't support the network/i.test(msg)) return "wallet_unavailable";
  // Ortak RPC yoğun: { code: -32004, message: "preflight queue full; retry later" }.
  if (/retry later/i.test(String((e as { message?: unknown })?.message))) return "try_again";
  if (/upload_quota/.test(msg)) return "rate_limited";
  if (/^blob \d+|^challenge_|BlobError|upload_refused/.test(msg) || name === "BlobError") return "blob_failed";
  if (name === "TypeError" || name === "TimeoutError" || /failed to fetch|load failed|networkerror/i.test(msg)) return "network";
  return "unknown";
}
