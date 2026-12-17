"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";

/*
  Turun iki canlı örneği. Kendiliğinden döner ama turun kendisi ilerlemez: kullanıcı ileri basar.
  "Hareketi azalt" açıksa her örnek son, anlatan karesinde durur.
*/

const reducedQuery = "(prefers-reduced-motion: reduce)";
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(reducedQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(reducedQuery).matches,
    () => false,
  );
}

/** 0..count-1 arasında `ms` aralıkla dönen sayaç. Sekme gizliyken durur; hareket azaltılmışsa `still`. */
function useBeat(count: number, ms: number, still: number): number {
  const reduced = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => document.visibilityState === "visible" && setI((n) => (n + 1) % count), ms);
    return () => clearInterval(id);
  }, [reduced, count, ms]);
  return reduced ? still : i;
}

/* ───────────────────────── Fedai: kapıdaki liste ───────────────────────── */

const VISITORS = [
  { addr: "GB7M…K2QX", holds: "250 USDC", match: 0 },
  { addr: "GCQ3…9LZE", holds: "12 USDC", match: -1 },
  { addr: "GANU…JQIL", holds: "0 USDC", match: 1 },
] as const;

/** Kural kartı ve kapıya sırayla gelen üç cüzdan: biri tokenla, biri listeyle girer, biri kapıda kalır. */
export function BouncerDemo({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const beat = useBeat(VISITORS.length * 2, 1500, 1);
  const v = VISITORS[Math.floor(beat / 2)]!;
  const judged = beat % 2 === 1;
  const clauses = [
    [t.condTypes.balance, "USDC ≥ 100"],
    [t.condTypes.anyOf, "GANU…JQIL  +2"],
  ] as const;

  return (
    <div className="w-full max-w-[520px]">
      <div className="rounded-[24px] border border-rule bg-paper-2 p-4 shadow-[0_30px_60px_-40px_rgb(14_14_16/0.35)] sm:p-5">
        <p className="eyebrow px-1">{t.tour.ruleList}</p>
        <div className="mt-3">
          {clauses.map(([label, value], i) => {
            const hit = judged && v.match === i;
            return (
              <div key={label}>
                {i > 0 && (
                  <p className="eyebrow my-2 flex items-center gap-3 text-[11px]">
                    <span className="h-px flex-1 bg-rule" />
                    {t.clauseOr}
                    <span className="h-px flex-1 bg-rule" />
                  </p>
                )}
                <div
                  className={`flex items-center justify-between gap-3 rounded-[16px] border px-4 py-3 transition-[border-color,background-color] duration-300 ${
                    hit ? "border-seal bg-seal-soft" : "border-rule bg-paper-3/50"
                  }`}
                >
                  <span className="font-semibold">{label}</span>
                  <span className="font-mono text-[13px] whitespace-pre text-ink-2">{value}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex items-center gap-4">
        <Guardian className="h-14 w-auto shrink-0 text-seal" />
        <div
          key={beat >> 1}
          className="rise flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[18px] border border-rule bg-paper-2 px-4 py-3"
        >
          <div className="min-w-0">
            <p className="text-[12px] text-ink-3">{t.tour.ruleVisitor}</p>
            <p className="font-mono text-[14px]">
              {v.addr} <span className="text-ink-3">· {v.holds}</span>
            </p>
          </div>
          <span
            aria-hidden={!judged}
            className={`rounded-full px-3 py-1 text-[13px] font-bold transition-opacity duration-300 ${judged ? "opacity-100" : "opacity-0"} ${
              v.match >= 0 ? "bg-ok text-paper-2" : "border border-rule-strong text-seal-text"
            }`}
          >
            {v.match >= 0 ? `✓ ${t.tour.ruleLetIn}` : `✕ ${t.tour.ruleTurnedAway}`}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Üç halka: sır, kural, cüzdan ───────────────────────── */

/*
  Borromean halkalar: üçü birlikteyken kilitli bir bütün, ama hiçbir ikisi birbirine geçmez.
  Örüntü: 0 üstte 1'in, 1 üstte 2'nin, 2 üstte 0'ın. Çizim sırası 2, 1, 0; sonra 2'nin 0'ı kestiği iki
  küçük yay en üste yeniden çizilir. Her halkanın altında zemin renginde kalın bir "boşluk" çizgisi var.
*/
const R = 50;
const W = 11;
const KO = W + 10;
const CENTERS = [
  [120, 72],
  [90.5, 123],
  [149.5, 123],
] as const;

function crossings(a: readonly [number, number], b: readonly [number, number]): [number, number][] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const d = Math.hypot(dx, dy);
  const h = Math.sqrt(R * R - (d / 2) ** 2);
  const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const [ux, uy] = [-dy / d, dx / d];
  return [
    [mx + ux * h, my + uy * h],
    [mx - ux * h, my - uy * h],
  ];
}

const f = (n: number) => n.toFixed(2);
const OVER_ARCS = crossings(CENTERS[0], CENTERS[2]).map(([px, py]) => {
  const [cx, cy] = CENTERS[2];
  const a = Math.atan2(py - cy, px - cx);
  const [a1, a2] = [a - 0.4, a + 0.4];
  return `M ${f(cx + R * Math.cos(a1))} ${f(cy + R * Math.sin(a1))} A ${R} ${R} 0 0 1 ${f(cx + R * Math.cos(a2))} ${f(cy + R * Math.sin(a2))}`;
});

/** Şifreli metin: her harf yerine sabit bir onaltılık rakam. Uzunluk aynı kalır, satır kırılımı oynamaz. */
const toCipher = (s: string) =>
  Array.from(s, (c, i) => (c === " " ? " " : "0123456789abcdef"[(c.charCodeAt(0) * 31 + i * 17) % 16])).join("");

function Decipher({ text, open, instant }: { text: string; open: boolean; instant: boolean }) {
  const cipher = useMemo(() => toCipher(text), [text]);
  const [k, setK] = useState(open ? text.length : 0);
  useEffect(() => {
    const target = open ? text.length : 0;
    let raf = 0;
    const start = performance.now();
    const dur = open ? 900 : 350;
    const tick = (now: number) => {
      const p = instant ? 1 : Math.min(1, (now - start) / dur);
      setK(Math.round(open ? p * target : (1 - p) * text.length));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, instant, text.length]);
  return (
    <p className="font-mono text-[13.5px] leading-relaxed break-all">
      <span>{text.slice(0, k)}</span>
      <span className="text-ink-3">{cipher.slice(k)}</span>
    </p>
  );
}

export function RingsDemo({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const reduced = useReducedMotion();
  // 0: hiçbiri · 1: sır · 2: + kural · 3-5: + cüzdan, açıldı.
  const beat = useBeat(7, 1100, 4);
  const lit = [beat >= 1, beat >= 2, beat >= 3];
  const open = beat >= 3;
  const labels = [t.tour.ringSecret, t.tour.ringRule, t.tour.ringWallet];
  const stroke = (on: boolean) => (on ? "var(--ink)" : "color-mix(in oklab, var(--ink) 22%, transparent)");
  const ring = (i: number) => {
    const [cx, cy] = CENTERS[i]!;
    return (
      <g key={i}>
        <circle cx={cx} cy={cy} r={R} fill="none" style={{ stroke: "var(--ground)" }} strokeWidth={KO} />
        <circle cx={cx} cy={cy} r={R} fill="none" style={{ stroke: stroke(lit[i]!), transition: "stroke 400ms" }} strokeWidth={W} />
      </g>
    );
  };

  return (
    <div className="w-full max-w-[480px]">
      <svg
        viewBox="0 0 240 205"
        className={`mx-auto w-full max-w-[340px] transition-[filter] duration-500 ${open ? "drop-shadow-[0_0_24px_rgb(255_255_255/0.25)]" : ""}`}
        role="img"
        aria-label={labels.join(" + ")}
      >
        {[2, 1, 0].map(ring)}
        {OVER_ARCS.map((d) => (
          <g key={d}>
            <path d={d} fill="none" style={{ stroke: "var(--ground)" }} strokeWidth={KO} />
            <path d={d} fill="none" style={{ stroke: stroke(lit[2]!), transition: "stroke 400ms" }} strokeWidth={W} />
          </g>
        ))}
        {(
          [
            [120, 12, "middle"],
            [44, 200, "middle"],
            [196, 200, "middle"],
          ] as const
        ).map(([x, y, anchor], i) => (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor={anchor}
            fontSize="11.5"
            fontWeight="700"
            style={{ fill: lit[i] ? "var(--ink)" : "var(--ink-3)", transition: "fill 400ms", fontFamily: "var(--font-sans)" }}
          >
            {labels[i]}
          </text>
        ))}
      </svg>

      <div className="mt-6 rounded-[20px] border border-rule bg-field p-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="eyebrow text-[11px]">{open ? t.tour.opened : t.tour.sealed}</span>
          <span className="flex items-center gap-1.5 text-[12px] text-ink-3" aria-label={`${t.tour.openShares}: 2/3`}>
            {t.tour.openShares}
            {[0, 1, 2].map((s) => (
              <span
                key={s}
                aria-hidden
                className={`size-2 rounded-full transition-colors duration-300 ${open && s < 2 ? "bg-ok" : "bg-rule-strong"}`}
                style={{ transitionDelay: open ? `${s * 160}ms` : "0ms" }}
              />
            ))}
          </span>
        </div>
        <Decipher text={t.tour.sample} open={open} instant={reduced} />
      </div>
    </div>
  );
}
