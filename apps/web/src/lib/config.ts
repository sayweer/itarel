import type { ItarelConfig } from "@itarel/sdk";

const TESTNET = "Test SDF Network ; September 2015";

// NEXT_PUBLIC_* değerleri derlemede gömülür; bu yüzden tek tek ve açıkça okunur.
export const itarelConfig: ItarelConfig = {
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL || "https://soroban-testnet.stellar.org",
  networkPassphrase: process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE || TESTNET,
  engineId: process.env.NEXT_PUBLIC_ENGINE_ID || "",
  registryId: process.env.NEXT_PUBLIC_REGISTRY_ID || "",
  // Registry'ye herkes kayıt olabilir; yeni sırlar yalnızca bu anahtar kimliklerine kilitlenir.
  committee: (process.env.NEXT_PUBLIC_COMMITTEE || "").split(",").map((s) => s.trim()).filter(Boolean),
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
