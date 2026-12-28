import type { ItarelConfig } from "@itarel/sdk";

const TESTNET = "Test SDF Network ; September 2015";

const list = (s: string | undefined) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);

// NEXT_PUBLIC_* değerleri derlemede gömülür; bu yüzden tek tek ve açıkça okunur.
export const itarelConfig: ItarelConfig = {
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL || "https://soroban-testnet.stellar.org",
  networkPassphrase: process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE || TESTNET,
  engineId: process.env.NEXT_PUBLIC_ENGINE_ID || "",
  // Sözleşme yükseltilemez: yeni sürüm yeni adrestir. Eski adreslerdeki linkler açılmaya devam eder.
  legacyEngineIds: list(process.env.NEXT_PUBLIC_LEGACY_ENGINE_IDS),
  registryId: process.env.NEXT_PUBLIC_REGISTRY_ID || "",
  // Registry'ye herkes kayıt olabilir; yeni sırlar yalnızca bu anahtar kimliklerine kilitlenir.
  // Boşsa SDK kilitlemeyi reddeder.
  committee: list(process.env.NEXT_PUBLIC_COMMITTEE),
};

/** Hizmet verilen bütün Engine adresleri: güncel olan ve hâlâ açılabilen eskiler. */
export const engineIds = [itarelConfig.engineId, ...(itarelConfig.legacyEngineIds ?? [])].filter(Boolean);

/**
 * `/demo` denemeleri. Geçici hesaplarla çalıştıkları için ayrı bir Engine kopyası kullanırlar:
 * o adres `engineIds` içinde yoktur, bu yüzden istatistiklere ve listelere karışmazlar.
 */
export const demo = {
  engineId: process.env.NEXT_PUBLIC_DEMO_ENGINE_ID || "",
  escrowId: process.env.NEXT_PUBLIC_SAMPLE_ESCROW_ID || "",
};

export const isTestnet = itarelConfig.networkPassphrase === TESTNET;
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
export const blobBaseUrl = (process.env.NEXT_PUBLIC_BLOB_BASE_URL || "").replace(/\/$/, "");
export const blobEnabled = blobBaseUrl !== "";

/** Zincir dışı içerik için üst sınır (Vercel Hobby'de toplam 1 GB). */
export const MAX_BLOB_BYTES = 25 * 1024 * 1024;

/** Blob yolu: politika kimliği. Özet zincirde, okuyucu indirdikten sonra denetler. */
export const blobPath = (policyId: string) => `b/${policyId}`;

export const isPolicyId = (s: string) => /^[0-9a-f]{64}$/.test(s);
