// Vercel Blob istemci yüklemesi için jeton verir. Yükleme yalnızca zincirde kaydı olan,
// içeriği blob olan bir politika için ve tam o boyutta yapılabilir. Yol: b/<politika kimliği>.

import { head } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { sha256 } from "@itarel/sdk";
import { blobBaseUrl, MAX_BLOB_BYTES } from "@/lib/config";
import { reader } from "@/lib/server";

export const maxDuration = 30;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

async function existingMatches(path: string, want: string): Promise<boolean | null> {
  const meta = await head(path).catch(() => null);
  if (!meta) return null; // yok
  const res = await fetch(`${blobBaseUrl}/${path}`, { cache: "no-store" });
  if (!res.ok) return false;
  return hex(await sha256(new Uint8Array(await res.arrayBuffer()))) === want;
}

export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ error: "blob_disabled" }, { status: 503 });
  }
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const m = /^b\/([0-9a-f]{64})$/.exec(pathname);
        if (!m) throw new Error("bad_path");
        const policy = await reader().getPolicy(m[1]!);
        if (!policy || policy.removed || policy.content.type !== "blob") throw new Error("no_blob_policy");
        if (policy.content.size > MAX_BLOB_BYTES) throw new Error("too_big");
        // Doğru içerik zaten varsa yeniden yükleme yok; yanlış içerik (ör. araya giren
        // biri) varsa üzerine yazılabilir, okuyucu zaten özeti denetler.
        const existing = await existingMatches(pathname, hex(policy.content.sha256));
        if (existing === true) throw new Error("already_uploaded");
        return {
          allowedContentTypes: ["application/octet-stream"],
          maximumSizeInBytes: policy.content.size,
          addRandomSuffix: false,
          allowOverwrite: existing === false,
          cacheControlMaxAge: 60 * 60 * 24 * 365,
        };
      },
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
