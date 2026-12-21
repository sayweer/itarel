"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";

/*
  Sırrın yolculuğu: sahne ekrana sabitlenir, kaydırdıkça beş bölüm sırayla oynar ve zemin bölümle
  birlikte renk değiştirir. Not şifrelenir, anahtar üç sunucuya dağılır, kural eklenir, bir cüzdan
  kapıyı çalar, iki sunucu onaylayınca not açılır. Hareketler bölüme bağlı geçişlerdir; "hareketi
  azalt" açıkken aynı kareler geçişsiz gösterilir.
*/
const GROUNDS = [
  { bg: "var(--orange)", ink: "#ffffff" },
  { bg: "var(--lilac)", ink: "var(--black)" },
  { bg: "var(--sun)", ink: "var(--black)" },
  { bg: "var(--blue)", ink: "#ffffff" },
  { bg: "var(--cream)", ink: "var(--black)" },
] as const;
const LAST = GROUNDS.length - 1;

/** Şifreli metin: her harf yerine sabit bir onaltılık rakam. Uzunluk aynı kalır, satır kırılımı oynamaz. */
export const toCipher = (s: string) =>
  Array.from(s, (c, i) => (c === " " ? " " : "0123456789abcdef"[(c.charCodeAt(0) * 31 + i * 17) % 16])).join("");

function Decipher({ text, open }: { text: string; open: boolean }) {
  const cipher = useMemo(() => toCipher(text), [text]);
  const [k, setK] = useState(open ? text.length : 0);
  useEffect(() => {
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const start = performance.now();
    const dur = open ? 900 : 500;
    const tick = (now: number) => {
      const p = instant ? 1 : Math.min(1, (now - start) / dur);
      setK(Math.round((open ? p : 1 - p) * text.length));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, text.length]);
  return (
    <p className="font-mono text-[13px] leading-relaxed break-words sm:text-[14px]">
      <span>{text.slice(0, k)}</span>
      <span className="opacity-55">{cipher.slice(k)}</span>
    </p>
  );
}

const HEADER = 84;

export function Journey({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const root = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  /** Bölümün içine biraz girilince not şifrelenir: ilk bakışta okunur halde durur. */
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const view = Math.max(1, window.innerHeight - HEADER);
      const span = Math.max(1, r.height - view);
      const p = Math.max(0, Math.min(1, (HEADER - r.top) / span));
      setStep(Math.min(LAST, Math.floor(p * GROUNDS.length)));
      setLocked(p > 0.05);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const jump = (i: number) => {
    const el = root.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - HEADER;
    const span = Math.max(1, el.offsetHeight - (window.innerHeight - HEADER));
    window.scrollTo({ top: top + (span * (i + 0.35)) / GROUNDS.length, behavior: "smooth" });
  };

  const g = GROUNDS[step]!;
  const open = step === LAST;
  const tile = "rounded-2xl border-2 border-black bg-black text-white";
  const show = (on: boolean) => (on ? "translate-y-0 scale-100 opacity-100" : "translate-y-4 scale-90 opacity-0");
  const move = "transition-[opacity,transform,background-color,color] duration-500 ease-out-expo";

  return (
    <section ref={root} id="journey" className="relative h-[460svh] scroll-mt-[84px]" aria-label={tl.storyTitle}>
      <div className="journey-stage sticky top-[84px] flex h-[calc(100svh-84px)] flex-col overflow-hidden" style={{ backgroundColor: g.bg, color: g.ink }}>
        <div className="mx-auto my-auto grid w-full max-w-[1440px] items-center gap-4 px-5 py-4 sm:gap-6 sm:py-8 md:px-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
          {/* Anlatım: beş metin üst üste durur, etkin olan görünür. */}
          <div>
            <p className="hidden text-[15px] font-extrabold sm:block">{tl.storyTitle}</p>
            <div className="relative mt-1 min-h-[14.75rem] sm:mt-3 sm:min-h-[24rem]">
              {tl.story.map((c, i) => (
                <div
                  key={c.k}
                  className={`absolute inset-0 transition-[opacity,transform] duration-500 ease-out-expo ${
                    i === step ? "translate-y-0 opacity-100" : `pointer-events-none opacity-0 ${i < step ? "-translate-y-6" : "translate-y-6"}`
                  }`}
                >
                  <p className="hand text-[1.5rem] sm:text-[2.25rem]">
                    {tl.stepOf(i + 1, GROUNDS.length)} · {c.k}
                  </p>
                  <h2 className="font-serif mt-1 max-w-[14ch] text-[clamp(1.75rem,5vw,4.25rem)] leading-[0.95] font-black tracking-[-0.045em] text-balance">{c.t}</h2>
                  <p className="mt-3 max-w-[44ch] text-[0.9375rem] leading-snug font-semibold sm:mt-6 sm:text-[1.125rem] sm:leading-relaxed">{c.b}</p>
                </div>
              ))}
            </div>
            <ol className="mt-3 flex gap-1.5 sm:mt-4">
              {tl.story.map((c, i) => (
                <li key={c.k}>
                  <button type="button" onClick={() => jump(i)} aria-label={`${tl.stepOf(i + 1, GROUNDS.length)}: ${c.k}`} aria-current={i === step ? "step" : undefined} className="grid h-8 place-items-center">
                    <span className={`block h-2 rounded-full bg-current transition-[width,opacity] duration-300 ${i === step ? "w-10" : "w-2 opacity-40"}`} />
                  </button>
                </li>
              ))}
            </ol>
          </div>

          {/* Sahne */}
          <div className="relative mx-auto w-full max-w-[540px]" aria-hidden>
            {/* Kural rozetleri */}
            <div className="flex min-h-9 flex-wrap items-center gap-2 sm:min-h-10">
              {["XLM ≥ 100", `${t.clauseOr} GANU…JQIL +2`].map((r, i) => (
                <span key={r} className={`rounded-full border-2 border-black bg-white px-3 py-1 font-mono text-[11.5px] font-bold text-black sm:px-3.5 sm:py-1.5 sm:text-[12.5px] ${move} ${show(step >= 2)}`} style={{ transitionDelay: `${i * 120}ms` }}>
                  {r}
                </span>
              ))}
              <span className={`hand text-[1.35rem] sm:text-[1.5rem] ${move} ${show(step >= 2)}`} style={{ transitionDelay: "260ms" }}>
                Soroban
              </span>
            </div>

            {/* Not */}
            <div className={`relative mt-2.5 sm:mt-3 ${tile} p-4 sm:p-7`}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[1.2rem] font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">{tl.flowNote}</p>
                <span className={`rounded-full bg-orange px-3 py-1 text-[11.5px] font-bold text-white sm:text-[12px] ${move} ${locked && !open ? "" : "opacity-0"}`}>{t.tour.sealed}</span>
              </div>
              <div className="mt-3 rounded-xl border-2 border-dashed border-white/30 p-3 sm:mt-4 sm:p-4">
                <Decipher text={t.tour.sample} open={!locked || open} />
              </div>
              {open && (
                <span className="stamp-slam absolute -top-3 -right-2 grid size-16 place-items-center rounded-full border-4 border-black bg-orange text-[12px] font-extrabold text-white sm:-top-5 sm:-right-3 sm:size-24 sm:text-[15px]">
                  {t.tour.opened}
                </span>
              )}
            </div>

            {/* Kapıdaki cüzdan */}
            <div className={`mt-2.5 flex items-center gap-3 sm:mt-3 ${move} ${step >= 3 ? "translate-x-0 opacity-100" : "-translate-x-16 opacity-0"}`}>
              <Guardian className="h-14 w-auto shrink-0 sm:h-20" />
              <div className={`${tile} min-w-0 flex-1 px-3.5 py-2 sm:px-4 sm:py-2.5`}>
                <p className="font-mono text-[12px] font-bold sm:text-[14px]">GB7M…K2QX · 250 XLM</p>
                <svg viewBox="0 0 200 26" className="mt-1 h-4 w-36 sm:h-5 sm:w-40" fill="none">
                  <path pathLength={1} className={`sign-line ${step >= 3 ? "on" : ""}`} d="M4 18c14-22 22 14 34-4s18 16 30-2 20 12 34-6 16 8 30 0 22-6 62 4" stroke="var(--sun)" strokeWidth="3" strokeLinecap="round" />
                </svg>
              </div>
            </div>

            {/* Anahtar sunucuları */}
            <div className="mt-2.5 grid grid-cols-3 gap-2 sm:mt-3 sm:gap-3">
              {[0, 1, 2].map((s) => {
                const gave = open && s < 2;
                return (
                  <div
                    key={s}
                    className={`rounded-2xl border-2 border-black px-2.5 py-2 text-center sm:px-3 sm:py-3 ${move} ${show(step >= 1)} ${gave ? "bg-white text-black" : "bg-black text-white"} ${open && s === 2 ? "opacity-40!" : ""}`}
                    style={{ transitionDelay: `${s * 130}ms` }}
                  >
                    <p className="font-mono text-[11px] font-bold opacity-70 sm:text-[12px]">{tl.keyServer(s + 1)}</p>
                    <p className="mt-0.5 flex items-center justify-center gap-1.5 text-[14px] font-extrabold sm:mt-1 sm:text-[15px]">
                      <span className={`size-2.5 rounded-full ${gave ? "bg-orange" : "bg-sun"}`} />
                      {gave ? "✓" : `k${s + 1}`}
                    </p>
                  </div>
                );
              })}
            </div>
            <p className={`hand mt-1.5 text-center text-[1.2rem] sm:mt-2 sm:text-[1.375rem] ${move} ${show(step >= 1)}`}>
              {t.tour.openShares}: {open ? "2/3" : "0/3"}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
