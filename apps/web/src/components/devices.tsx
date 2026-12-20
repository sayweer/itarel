"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Lockup, LogoMark } from "./brand";
import { clamp01, DEV, devPhase, devTyped } from "./film/beats";
import { useFilm } from "./film/provider";
import { Guardian } from "./guardian";
import { toCipher } from "./journey";

/*
  İki ekran: sahne ekrana sabitlenir ve kaydırma bir filmi sürer. Kapalı bir dizüstünün kapağı açılır,
  ekranında sır yazılır ve kilitlenir, dışarı bir link çıkar; ardından telefon yerden kalkar ve aynı link
  okuyanın cebinde açılır. Film oynuyorsa cihazlar gerçek üç boyutlu modellerdir (film/desk.ts); sahne
  ekranın ortasındadır ve bu bileşen üstüne kısa bir altyazı koyar. Film yoksa cihazlar CSS'le kurulmuş
  kutulardır (globals.css `.lap`, `.dev-phone`), metin solda durur; kapak açısı ve telefonun yeri `--o`
  ve `--ph` değişkenleriyle sürülür. İki hâl de aynı eşiklere bakar (film/beats.ts). "Hareketi azalt"
  açıksa sahne sabitlenmez: üç adım alt alta yazılır, cihazlar son hâlinde durur.
*/
const ease = (v: number) => 1 - (1 - v) ** 3;
const KEYS = Array.from({ length: 56 }, (_, i) => i);

export function Devices({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const sample = t.tour.sample;
  const cipher = useMemo(() => toCipher(sample), [sample]);
  const mode = useFilm();
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(0);
  /** 0 yazılıyor · 1 kilitlendi, link çıktı · 2 telefon geldi · 3 telefonda açıldı */
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const el = root.current;
    const st = stage.current;
    if (!el || !st) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const read = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const p = still ? 1 : clamp01(-r.top / (r.height - window.innerHeight));
      st.style.setProperty("--o", ease(clamp01((p - DEV.open[0]) / (DEV.open[1] - DEV.open[0]))).toFixed(3));
      st.style.setProperty("--ph", ease(clamp01((p - DEV.phone[0]) / (DEV.phone[1] - DEV.phone[0]))).toFixed(3));
      setTyped(devTyped(p, sample.length));
      setPhase(devPhase(p));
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
  }, [sample.length]);

  const step = Math.min(2, phase);
  const linked = phase >= 1;
  const pop = "transition-[opacity,transform] duration-500 ease-out-expo";
  /** Film oynarken (ya da oynayıp oynamayacağı belli olmadan) metin üstte, ortalı bir altyazıdır. */
  const film = mode !== "2d";
  const captions = (
    <div className={film ? "mx-auto max-w-[52rem] text-center" : undefined}>
      <ol aria-hidden className={`flex gap-2 motion-reduce:hidden ${film ? "justify-center" : ""}`}>
        {tl.dev.map((c, i) => (
          <li key={c.t} className={`h-1 rounded-full transition-[width,background-color] duration-500 ${i === step ? "w-12 bg-orange" : "w-4 bg-rule-strong"}`} />
        ))}
      </ol>
      <div className={`relative mt-4 motion-reduce:min-h-0! motion-reduce:space-y-8 ${film ? "min-h-[8.5rem] sm:min-h-[11rem]" : "min-h-[10.5rem] sm:min-h-[19rem]"}`}>
        {tl.dev.map((c, i) => (
          <div key={c.t} className={`absolute inset-0 motion-reduce:static motion-reduce:translate-y-0! motion-reduce:opacity-100! ${pop} ${i === step ? "translate-y-0 opacity-100" : `pointer-events-none opacity-0 ${i < step ? "-translate-y-6" : "translate-y-6"}`}`}>
            <h2 className={`leading-[0.95] font-extrabold tracking-[-0.045em] text-balance ${film ? "text-[clamp(1.875rem,4.4vw,3.75rem)]" : "max-w-[12ch] text-[clamp(1.875rem,4.6vw,4rem)]"}`}>{c.t}</h2>
            <p className={`text-ink-2 ${film ? "mx-auto mt-3 max-w-[44ch] text-[clamp(0.9375rem,1.25vw,1.125rem)] leading-snug [@media(max-height:520px)]:hidden" : "mt-3 max-w-[40ch] text-[0.9375rem] leading-snug sm:mt-6 sm:text-[1.125rem] sm:leading-relaxed"}`}>{c.b}</p>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section ref={root} data-chapter data-shot="devices" className="relative h-[320svh] motion-reduce:h-auto" aria-label={tl.devTitle}>
      <div ref={stage} className={`sticky top-0 flex h-svh flex-col overflow-hidden motion-reduce:static motion-reduce:h-auto motion-reduce:py-12 ${mode === "3d" ? "" : "bg-stage"}`} style={{ "--o": 0, "--ph": 0 } as CSSProperties}>
        {/* Altyazının arkası: sahne ne gösterirse göstersin metin okunur kalsın. */}
        {mode === "3d" && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[46%] bg-gradient-to-b from-paper from-25% to-transparent" />}
        <div className={`relative mx-auto w-full max-w-[1440px] flex-1 px-5 md:px-20 ${film ? "pt-[clamp(1rem,6svh,4rem)]" : "grid grid-rows-[auto_minmax(0,1fr)] gap-4 pt-6 pb-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-rows-1 lg:items-center lg:gap-10"}`}>
          {captions}

          {mode === "2d" && (
          <div className="dev-scene relative h-full min-h-0 motion-reduce:max-lg:h-[min(72svh,560px)] lg:h-[min(82svh,780px)]" aria-hidden>
            {/* Masa */}
            <div className="absolute inset-x-0 bottom-0 h-[56%] rounded-[40px] bg-navy" />

            <div className="dev-lap-wrap absolute top-1/2 left-1/2">
              <div className="lap">
                <div className="lap-lid">
                  {/* Ekran */}
                  <div className="lap-face border-[0.5em] border-[#0a0a0c] bg-[#17171a] text-cream">
                    <div className="lap-glow flex h-full flex-col p-[1.1em]">
                      <div className="flex items-center justify-between">
                        <Lockup className="h-[2em] w-auto" />
                        <span className="rounded-full bg-white/10 px-[0.8em] py-[0.2em] font-mono text-[0.75em] font-bold">Stellar testnet</span>
                      </div>
                      <div className="mt-[0.9em] grid flex-1 grid-cols-[1fr_0.8fr] gap-[0.8em]">
                        <div className="flex min-h-0 flex-col rounded-[1em] border-[0.12em] border-white/15 p-[0.8em]">
                          <p className="text-[0.75em] font-bold text-white/50">{tl.devForm.title}</p>
                          <p className="text-[1.5em] leading-tight font-extrabold tracking-[-0.02em]">{tl.flowNote}</p>
                          <p className="mt-[0.5em] text-[0.75em] font-bold text-white/50">{tl.devForm.secret}</p>
                          <p className="mt-[0.2em] flex-1 overflow-hidden rounded-[0.7em] border-[0.12em] border-dashed border-white/25 p-[0.6em] font-mono text-[0.86em] leading-[1.45] break-all">
                            {linked ? <span className="text-white/50">{cipher}</span> : sample.slice(0, typed)}
                            {!linked && <span className="blink ml-[0.1em] inline-block h-[1em] w-[0.45em] translate-y-[0.15em] bg-orange" />}
                          </p>
                        </div>
                        <div className="flex min-h-0 flex-col gap-[0.5em]">
                          <p className="text-[0.75em] font-bold text-white/50">{tl.devForm.rule}</p>
                          <span className={`w-fit rounded-full bg-lilac px-[0.9em] py-[0.3em] font-mono text-[0.8em] font-bold text-black ${pop} ${typed > sample.length * 0.5 ? "" : "translate-y-[0.6em] opacity-0"}`}>XLM ≥ 100</span>
                          <span className={`text-[0.8em] leading-tight font-bold ${pop} ${typed > sample.length * 0.75 ? "" : "translate-y-[0.6em] opacity-0"}`}>{tl.devRule}</span>
                          <span className={`mt-auto grid min-h-[2.8em] place-items-center rounded-full px-[0.6em] text-center font-bold transition-colors duration-300 ${linked ? "bg-sun font-mono text-[0.78em] text-black" : "bg-orange text-[1em] text-white"}`}>
                            {linked ? "itarel.xyz/l/7Qk2… ✓" : tl.devForm.lock}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Kapağın sırtı */}
                  <div className="lap-face lap-back grid place-items-center bg-[#1b1b1f]">
                    <LogoMark className="h-[5em] w-auto text-orange" />
                  </div>
                </div>
                <div className="lap-base bg-[#1b1b1f] p-[1.2em]">
                  <div className="grid grid-cols-[repeat(14,1fr)] gap-[0.3em]">
                    {KEYS.map((k) => (
                      <span key={k} className="aspect-square rounded-[0.3em] bg-[#0a0a0c]" />
                    ))}
                  </div>
                  <div className="mx-auto mt-[0.3em] h-[1.9em] w-[52%] rounded-[0.3em] bg-[#0a0a0c]" />
                  <div className="mx-auto mt-[1em] h-[7.2em] w-[38%] rounded-[0.8em] bg-[#232328]" />
                </div>
              </div>
            </div>

            {/* Telefon */}
            <div className="dev-phone absolute bottom-[4%] flex aspect-[9/17] flex-col rounded-[2.4em] border-[0.5em] border-[#0a0a0c] bg-cream text-black shadow-[0_30px_60px_rgb(0_0_0/0.5)]">
              <div className="mx-auto mt-[0.6em] h-[1.1em] w-[34%] rounded-full bg-[#0a0a0c]" />
              <div className="flex flex-1 flex-col p-[1em]">
                <Guardian className="h-[4.2em] w-auto self-start" />
                <p className="mt-[0.5em] text-[1.25em] leading-none font-extrabold tracking-[-0.03em]">{tl.flowNote}</p>
                <p className="mt-[0.6em] w-fit rounded-full bg-black px-[0.8em] py-[0.25em] font-mono text-[0.62em] font-bold text-white">✓ {tl.devCheck}</p>
                <p className="relative mt-[0.7em] min-h-0 flex-1 overflow-hidden rounded-[0.9em] border-[0.13em] border-dashed border-black/40 p-[0.6em] font-mono text-[0.66em] leading-[1.5] break-all">
                  {phase === 3 ? sample : <span className="opacity-50">{cipher}</span>}
                </p>
                <span className={`mt-[0.7em] grid h-[2.6em] place-items-center rounded-full text-[0.85em] font-extrabold transition-colors duration-300 ${phase === 3 ? "bg-black text-sun" : "bg-orange text-white"}`}>
                  {phase === 3 ? t.tour.opened : tl.devOpen}
                </span>
              </div>
            </div>
          </div>
          )}
        </div>
      </div>
    </section>
  );
}
