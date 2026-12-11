// Yalnızca tarayıcıda kullanılır: cüzdan, WASM'lı istemci, gönderim ve blob.

import type { BlobRefInfo, Itarel, SignAuthEntry, SignTx, SubmitSponsored } from "@itarel/sdk";
import { blobBaseUrl, blobPath, itarelConfig } from "./config";

let clientP: Promise<Itarel> | undefined;
export function client(): Promise<Itarel> {
  clientP ??= import("@itarel/sdk").then(({ Itarel }) => Itarel.create(itarelConfig, "/itarel_bg.wasm"));
  return clientP;
}

// ---------- cüzdan ----------

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
let kitP: Promise<Kit> | undefined;

function kit(): Promise<Kit> {
  kitP ??= (async () => {
    const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
      import("@creit.tech/stellar-wallets-kit/types"),
    ]);
    StellarWalletsKit.init({
      modules: defaultModules(),
      network:
        itarelConfig.networkPassphrase === Networks.TESTNET ? Networks.TESTNET : Networks.PUBLIC,
      authModal: { hideUnsupportedWallets: false, showInstallLabel: true },
    });
    return StellarWalletsKit;
  })();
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
  const { signedTxXdr } = await k.signTransaction(xdr, opts);
  return signedTxXdr;
};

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
  let signed: string;
  try {
    ({ signedAuthEntry: signed } = await k.signAuthEntry(preimageXdr, opts));
  } catch (e) {
    // -3: modül bu işlevi desteklemiyor. Kullanıcının reddi (-4) olduğu gibi yükselir.
    if ((e as { code?: number }).code === -3) throw Object.assign(new Error(AUTH_UNSUPPORTED), { code: AUTH_UNSUPPORTED });
    throw e;
  }
  const sig = Buffer.from(signed, "base64");
  if (sig.length !== 64) throw Object.assign(new Error(AUTH_UNSUPPORTED), { code: AUTH_UNSUPPORTED });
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
  if (!res.ok || !body.hash) throw new Error(body.error ?? `relay ${res.status}`);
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

/** Yazar, cüzdanında gönderilemeyen bir yetki işlemi imzalar; sonra dosya yüklenir. */
export async function uploadBlob(creator: string, ref: BlobRefInfo, data: Uint8Array): Promise<void> {
  const [{ upload }, { buildUploadChallenge }] = await Promise.all([
    import("@vercel/blob/client"),
    import("@itarel/sdk"),
  ]);
  const { networkPassphrase } = itarelConfig;
  const challenge = await signTx(buildUploadChallenge(creator, ref.policyId, networkPassphrase), {
    networkPassphrase,
    address: creator,
  });
  await upload(blobPath(ref.policyId), new Blob([data as BlobPart], { type: "application/octet-stream" }), {
    access: "public",
    handleUploadUrl: "/api/blob",
    clientPayload: challenge,
    contentType: "application/octet-stream",
    multipart: data.length > 8 * 1024 * 1024,
  });
}

export async function fetchBlob(ref: BlobRefInfo): Promise<Uint8Array> {
  const res = await fetch(`${blobBaseUrl}/${blobPath(ref.policyId)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`blob ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function cleanupBlob(policyId: string): Promise<void> {
  await fetch("/api/blob/cleanup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ policy: policyId }),
  }).catch(() => undefined);
}

// ---------- hata eşleme ----------

import type { ErrorKey } from "./i18n";

export function errorKey(e: unknown): ErrorKey {
  const code = (e as { code?: string })?.code;
  const msg = String((e as Error)?.message ?? e);
  const known: ErrorKey[] = [
    "no_account", "not_allowed", "removed", "not_found", "no_servers", "not_enough_shares", "blob_mismatch",
    "already_active", "rate_limited", "unsafe_auth",
  ];
  if (code && (known as string[]).includes(code)) return code as ErrorKey;
  const mapped: Record<string, ErrorKey> = {
    contract_1: "not_found", contract_2: "removed", contract_3: "not_allowed", contract_5: "too_big",
    servers_missing: "no_servers", timeout: "not_enough_shares",
  };
  if (code && mapped[code]) return mapped[code];
  if (/reject|denied|cancel|declin|closed the modal/i.test(msg)) return "rejected";
  return "unknown";
}
