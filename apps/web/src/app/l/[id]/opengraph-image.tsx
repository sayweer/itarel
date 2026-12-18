import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { LOCKUP, MARK_PATH, WORDMARK_PATH } from "@/components/brand";
import { isPolicyId } from "@/lib/config";
import { ruleSummary } from "@/lib/format";
import { reader, tokenMeta } from "@/lib/server";

export const alt = "itarel locked link";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const serif = readFile(join(process.cwd(), "assets/InstrumentSerif-Regular.ttf"));
const mono = readFile(join(process.cwd(), "assets/IBMPlexMono-Regular.ttf"));

const PAPER = "#f5f0e8";
const INK = "#0e0e10";
const INK3 = "#8a837b";
const RULE = "#e3ddd2";
const SEAL = "#d53e0f";

// Krem zeminde turuncu yatay kilit (marka kartı). next/og SVG'yi <img> olarak çizer.
const LOGO = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOCKUP.width} ${LOCKUP.height}"><g fill="${SEAL}" fill-rule="evenodd"><path d="${MARK_PATH}"/><path transform="${LOCKUP.word}" d="${WORDMARK_PATH}"/></g></svg>`,
).toString("base64")}`;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const policy = isPolicyId(id) ? await reader().getPolicy(id).catch(() => null) : null;
  const live = policy && !policy.removed ? policy : null;
  const tokens = live ? await tokenMeta(live) : {};
  const title = live ? live.note || "Someone locked something here." : "Locked link";
  const rule = live ? `Opens for wallets that ${ruleSummary(live.rule, "en", tokens)}.` : "";
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: PAPER,
          color: INK,
          padding: "64px 72px",
          fontFamily: "Mono",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src={LOGO} width={Math.round((44 * LOCKUP.width) / LOCKUP.height)} height={44} alt="itarel" />
          <div style={{ marginLeft: "auto", fontSize: 22, color: INK3, textTransform: "uppercase", letterSpacing: 2 }}>
            Locked secret
          </div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center" }}>
          <div
            style={{
              fontFamily: "Serif",
              fontSize: title.length > 60 ? 64 : 84,
              lineHeight: 1.05,
              letterSpacing: -1,
              maxWidth: "100%",
              wordBreak: "break-word",
            }}
          >
            {clip(title, 110)}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            borderTop: `2px solid ${RULE}`,
            paddingTop: 28,
            gap: 40,
            fontSize: 24,
            color: INK3,
          }}
        >
          <div style={{ display: "flex", maxWidth: 820 }}>{clip(rule, 120)}</div>
          {live && <div style={{ display: "flex", color: INK }}>{live.opens === 1 ? "1 open" : `${live.opens} opens`}</div>}
        </div>
      </div>
    ),
    {
      ...size,
      // Her istek bir zincir okuması ve PNG çizimi; paylaşım botları kısa süre önbellekten alsın.
      headers: { "cache-control": "public, max-age=300, s-maxage=300" },
      fonts: [
        { name: "Serif", data: await serif, style: "normal", weight: 400 },
        { name: "Mono", data: await mono, style: "normal", weight: 400 },
      ],
    },
  );
}
