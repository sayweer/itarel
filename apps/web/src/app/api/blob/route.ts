// Vercel Blob istemci yüklemesi için jeton verir. Yalnızca politikanın yazarı, imzalı bir
// yetki işlemiyle (asla gönderilemeyen, kısa ömürlü) ve yalnızca zincirde kaydı olan blob
// politikası için, en fazla zincirdeki boyutta yükleyebilir. Yol: b/<politika kimliği>.
// Doğru dosya bir kez yüklendikten sonra kimse üstüne yazamaz: yazar, parasını aldıktan sonra
// teslim ettiği dosyayı bozamaz.

import { BlobNotFoundError, del, head } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { sha256, verifyUploadChallenge } from "@itarel/sdk";
import { blobBaseUrl, itarelConfig, MAX_BLOB_BYTES } from "@/lib/config";
import { clientIp, envInt, jsonBody, limiter, sharedLimiter } from "@/lib/limit";
import { reader } from "@/lib/server";

export const maxDuration = 60;

const perIp = limiter(30, 60_000);
// Depolama kotası: her jeton en çok MAX_BLOB_BYTES yer açar. Yazar başına ve toplamda
// günlük jeton sayısı sınırlanır; yoksa tek bir cüzdan depoyu doldurabilir.
const DAY = 24 * 60 * 60_000;
const perCreator = sharedLimiter("upload", envInt("ITAREL_UPLOADS_PER_CREATOR_DAILY", 20), DAY);
const uploadsDaily = sharedLimiter("upload-day", envInt("ITAREL_UPLOADS_DAILY", 500), DAY);
/** Bir dosya tek yükleme ister; birkaç hak yarıda kalan denemeler içindir. */
const perPolicy = sharedLimiter("upload-policy", 5, DAY);
/**
 * Depodaki dosyanın, etiketi verilen sürümünün özeti. CDN silinen dosyayı bir süre daha verebilir
 * ve benzersiz sorgu bunu atlamaz; okunan kopya o sürüm değilse hakkında karar verilmez.
 */
async function storedDigest(pathname: string, etag: string): Promise<string> {
  const res = await fetch(`${blobBaseUrl}/${pathname}?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok || res.headers.get("etag") !== etag) throw new Error("storage_unavailable");
  return hex(await sha256(new Uint8Array(await res.arrayBuffer())));
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: "blob_disabled" }, { status: 503 });
  }
  const body = await jsonBody<HandleUploadBody>(request);
  if (!body) return Response.json({ error: "bad_json" }, { status: 400 });
  // Yükleme bitti bildirimi Vercel'den gelir (imzası handleUpload'da doğrulanır); istemci sınırına takılmasın.
  if (body.type !== "blob.upload-completed" && perIp(clientIp(request))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const m = /^b\/([0-9a-f]{64})$/.exec(pathname);
        if (!m) throw new Error("bad_path");
        const policyId = m[1]!;
        const policy = await reader().getPolicy(policyId);
        if (!policy || policy.removed || policy.content.type !== "blob") throw new Error("no_blob_policy");
        if (policy.content.size > MAX_BLOB_BYTES) throw new Error("too_big");
        verifyUploadChallenge(clientPayload ?? "", {
          policyId,
          creator: policy.creator,
          networkPassphrase: itarelConfig.networkPassphrase,
        });
        // İmza doğrulandıktan sonra düşülür: başkası bir yazarın hakkını tüketemez.
        if (await perCreator(policy.creator)) throw new Error("upload_quota");
        const want = hex(policy.content.sha256);
        const stored = await head(pathname).catch((e) => {
          if (e instanceof BlobNotFoundError) return null;
          throw e;
        });
        if (stored) {
          if ((await storedDigest(pathname, stored.etag)) === want) throw new Error("already_uploaded");
          // Yanlış bir yükleme yolu tıkamasın. Yalnızca o sürüm silinir: bu arada doğru dosya
          // geldiyse etiketi başkadır ve silme reddedilir.
          await del(pathname, { ifMatch: stored.etag });
        }
        // Ortak kota yalnızca gerçekten verilecek jetonda düşülür: reddedilen istekleri
        // tekrarlayan biri herkesin günlük hakkını bitiremesin.
        if ((await perPolicy(policyId)) || (await uploadsDaily("all"))) throw new Error("upload_quota");
        return {
          allowedContentTypes: ["application/octet-stream"],
          maximumSizeInBytes: policy.content.size,
          addRandomSuffix: false,
          // Denetimden önce alınmış ikinci bir jeton da var olan dosyanın üstüne yazamaz.
          allowOverwrite: false,
          validUntil: Date.now() + 5 * 60_000,
          cacheControlMaxAge: 60 * 60 * 24 * 365,
          tokenPayload: JSON.stringify({ policyId, sha256: want }),
        };
      },
      // Vercel yükleme bitince çağırır (yerelde çağrılmaz): özet tutmuyorsa sil.
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const { sha256: want } = JSON.parse(tokenPayload ?? "{}") as { sha256?: string };
        // Yalnızca bu sürüm okunabildiyse ve özet tutmuyorsa sil: geçici bir hata doğru dosyayı silmesin.
        const got = await storedDigest(blob.pathname, blob.etag).catch(() => null);
        if (got !== null && got !== want) await del(blob.pathname, { ifMatch: blob.etag });
      },
    });
    return Response.json(result);
  } catch (e) {
    const msg = (e as Error).message;
    const known = /^(bad_path|no_blob_policy|too_big|upload_quota|already_uploaded|storage_unavailable|challenge_[a-z_]+)$/.test(msg);
    return Response.json({ error: known ? msg : "upload_refused" }, { status: 400 });
  }
}
