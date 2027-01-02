import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { LOCKUP, MARK_PATH, WORDMARK_PATH } from "@/components/brand";
import { isPolicyId } from "@/lib/config";
import { ruleAudience, ruleSummary } from "@/lib/format";
import { audienceLabel } from "@/lib/i18n";
import { reader, tokenMeta } from "@/lib/server";

export const alt = "itarel locked link";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const font = (file: string) => readFile(join(process.cwd(), "assets", file));
const semibold = font("SchibstedGrotesk-SemiBold.ttf");
const extrabold = font("SchibstedGrotesk-ExtraBold.ttf");

const ORANGE = "#d53e0f";
const DOT = "#bc360c";
const CREAM = "#f5f0e8";

// next/og SVG'yi <img> olarak çizer.
const svg = (body: string) => `data:image/svg+xml;base64,${Buffer.from(body).toString("base64")}`;
const LOGO = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOCKUP.width} ${LOCKUP.height}"><g fill="#fff" fill-rule="evenodd"><path d="${MARK_PATH}"/><path transform="${LOCKUP.word}" d="${WORDMARK_PATH}"/></g></svg>`,
);
const GUARDIAN = svg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 242"><path fill="${CREAM}" fill-rule="evenodd" d="${MARK_PATH}"/></svg>`);

/** Topluluk kanalında görünen kart: önce kimin için olduğu, sonra başlık, altta kural. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  // undefined: ağa ulaşılamadı. Link sağlam olabilir; kart öyle demez ve önbelleğe alınmaz.
  const policy = isPolicyId(id) ? await reader().getPolicy(id).catch(() => undefined) : null;
  const live = policy && !policy.removed ? policy : null;
  const tokens = live ? await tokenMeta(live) : {};
  const audience = audienceLabel(live ? ruleAudience(live.rule, tokens) : null, "en");
  const title = live?.note || (live || policy === undefined ? "Something is locked here." : "This link is not available.");
  const rule = live ? ruleSummary(live.rule, "en", tokens) : "";
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundColor: ORANGE,
          backgroundImage: `radial-gradient(circle at 12px 12px, ${DOT} 9%, transparent 9%)`,
          backgroundSize: "26px 26px",
          color: "#fff",
          padding: "60px 68px",
          fontFamily: "Schibsted",
        }}
      >
        <img src={GUARDIAN} width={330} height={312} alt="" style={{ position: "absolute", right: 48, bottom: -128 }} />
        <img src={LOGO} width={Math.round((46 * LOCKUP.width) / LOCKUP.height)} height={46} alt="itarel" />
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", maxWidth: 940 }}>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 600 }}>{clip(audience, 40)}</div>
          <div
            style={{
              display: "flex",
              marginTop: 14,
              fontSize: title.length > 60 ? 60 : title.length > 28 ? 80 : 104,
              fontWeight: 800,
              lineHeight: 1.16,
              letterSpacing: "-0.045em",
              wordBreak: "break-word",
            }}
          >
            {clip(title, 96)}
          </div>
        </div>
        <div style={{ display: "flex", maxWidth: 680, fontSize: 27, fontWeight: 600, lineHeight: 1.25 }}>{clip(rule, 110)}</div>
      </div>
    ),
    {
      ...size,
      // Her istek bir zincir okuması ve PNG çizimi; paylaşım botları kısa süre önbellekten alsın.
      headers: { "cache-control": policy === undefined ? "no-store" : "public, max-age=300, s-maxage=300" },
      fonts: [
        { name: "Schibsted", data: await semibold, style: "normal", weight: 600 },
        { name: "Schibsted", data: await extrabold, style: "normal", weight: 800 },
      ],
    },
  );
}
