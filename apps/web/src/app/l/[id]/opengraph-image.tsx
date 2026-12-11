import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { isPolicyId } from "@/lib/config";
import { ruleSummary } from "@/lib/format";
import { reader, tokenMeta } from "@/lib/server";

export const alt = "itarel locked link";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const serif = readFile(join(process.cwd(), "assets/InstrumentSerif-Regular.ttf"));
const mono = readFile(join(process.cwd(), "assets/IBMPlexMono-Regular.ttf"));

const PAPER = "#f8f5ef";
const INK = "#2b2621";
const INK3 = "#8a837b";
const RULE = "#e3ddd2";
const SEAL = "#a8322a";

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
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              background: SEAL,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 2 }}>
              <div
                style={{
                  width: 13,
                  height: 9,
                  border: `3px solid ${PAPER}`,
                  borderBottom: "none",
                  borderRadius: "7px 7px 0 0",
                  display: "flex",
                }}
              />
              <div style={{ width: 20, height: 14, borderRadius: 3, background: PAPER, display: "flex" }} />
            </div>
          </div>
          <div style={{ fontFamily: "Serif", fontSize: 40 }}>itarel</div>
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
      fonts: [
        { name: "Serif", data: await serif, style: "normal", weight: 400 },
        { name: "Mono", data: await mono, style: "normal", weight: 400 },
      ],
    },
  );
}
