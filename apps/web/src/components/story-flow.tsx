"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Lang } from "@/lib/i18n";
import { RULES, setRule, setScenario, setWallet, storyBal, storyOk, useStory } from "./film/story";

/*
  Gün batımı ormanı sahnesinden sonra keskin, üç boyutlu bir obsidyen eşik ile
  kopkoyu siyah (#000000) bir hikâye akışı açılır:
  - Üstte scroll ile eğilip düzleşen keskin 3D eşik levhası (bulanık gradyan yok)
  - Ortada kobalt/turuncu/leylak yüksek kontrastlı, siyah iç haplı ve altın dalga çizgili
    3 etkileşimli Neo-Pop kart: cüzdan değiştir, şifreyi hover'da çöz, zincir kuralını anlık güncelle.
*/

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const CIPHER_POOL = "0123456789abcdef";

function scramble(target: string, progress: number) {
  const reveal = Math.floor(target.length * progress);
  let out = "";
  for (let i = 0; i < target.length; i++) {
    const ch = target[i]!;
    if (ch === " " || ch === "·" || ch === "-") out += ch;
    else if (i < reveal) out += ch;
    else out += CIPHER_POOL[(i * 7 + Math.floor(progress * 17)) % CIPHER_POOL.length]!;
  }
  return out;
}

/** İmlece göre 3D manyetik eğim + yumuşak ışık parıltısı + kaydırma paralaksı veren kart kabuğu. */
function ReactiveCard({
  className,
  parallaxY,
  glowColor,
  onClick,
  ariaLabel,
  children,
}: {
  className: string;
  parallaxY: number;
  glowColor: string;
  onClick?: () => void;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, hot: false });

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({
      rx: (0.5 - py) * 11,
      ry: (px - 0.5) * 13,
      gx: px * 100,
      gy: py * 100,
      hot: true,
    });
  };

  const onLeave = () => setTilt((prev) => ({ ...prev, rx: 0, ry: 0, hot: false }));

  return (
    <div
      style={{
        transform: `translate3d(0, ${parallaxY.toFixed(1)}px, 0)`,
      }}
      className="will-change-transform"
    >
      <div
        ref={cardRef}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        onClick={onClick}
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        aria-label={ariaLabel}
        onKeyDown={
          onClick
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
        style={{
          transform: `perspective(980px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale(${tilt.hot ? 1.02 : 1})`,
          transition: tilt.hot ? "transform 110ms ease-out" : "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`group relative flex h-full flex-col overflow-hidden rounded-[30px] p-6 will-change-transform sm:p-7 ${onClick ? "cursor-pointer" : ""} ${className}`}
      >
        {/* İmleci izleyen yumuşak yansıma */}
        <span
          aria-hidden
          style={{
            background: `radial-gradient(320px circle at ${tilt.gx}% ${tilt.gy}%, ${glowColor}, transparent 70%)`,
            opacity: tilt.hot ? 0.9 : 0,
            transition: "opacity 240ms ease",
          }}
          className="pointer-events-none absolute inset-0"
        />
        {children}
      </div>
    </div>
  );
}

/** Referans tasarımdaki el çizimi dalga altı çizgisi (scroll / hover tepkili). */
function Squiggle({
  className,
  color,
  length = 220,
  draw = 1,
}: {
  className?: string;
  color: string;
  length?: number;
  draw?: number;
}) {
  const path = "M 4 12 C 18 2, 28 22, 42 12 C 56 2, 66 22, 80 12 C 94 2, 104 22, 118 12 C 132 2, 146 18, 168 12 C 186 8, 202 14, 216 12";
  return (
    <svg aria-hidden viewBox="0 0 220 24" fill="none" className={className}>
      <path
        d={path}
        stroke={color}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - clamp01(draw))}
        style={{ transition: "stroke 240ms ease" }}
      />
    </svg>
  );
}

export function StoryFlow({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const story = useStory();
  const bal = storyBal(story);
  const ok = storyOk(story);

  const sectionRef = useRef<HTMLElement>(null);
  const slabRef = useRef<HTMLDivElement>(null);
  const [scrollP, setScrollP] = useState(0);
  const [slabTilt, setSlabTilt] = useState(1); // 1 = eğik 3D, 0 = düz oturmuş
  const [reduced, setReduced] = useState(false);

  // Kart 2 şifre çözme animasyonu
  const [cipherHover, setCipherHover] = useState(false);
  const [decodeVal, setDecodeVal] = useState(0);
  const [ruleBump, setRuleBump] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    const read = () => {
      raf = 0;
      if (mq.matches) {
        setReduced(true);
        setSlabTilt(0);
        setScrollP(1);
        return;
      }
      setReduced(false);
      const el = sectionRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 3D eşik levhası alt kenardan yukarı yükselirken eğilir ve düzleşir.
      const enter = clamp01((vh - r.top) / (vh * 0.62));
      setSlabTilt(1 - enter);
      // Kartların paralaks ve altın çizgi çizilme ilerlemesi.
      const deckP = clamp01((vh * 0.92 - r.top) / (vh * 0.85));
      setScrollP(deckP);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    raf = requestAnimationFrame(read);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    mq.addEventListener("change", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      mq.removeEventListener("change", onScroll);
    };
  }, []);

  useEffect(() => {
    if (!cipherHover) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = clamp01((now - start) / 420);
      setDecodeVal(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cipherHover, ok, story.min]);

  const addrLabel = ok ? "GB7M...K2QX" : "G2X9...8P4L";
  const secretPlain = tr ? "KULİS · KAPIB-2100" : "STAGE · GATEB-2100";
  const cipherText = "a8f1·c90e·44b2·9d7a";
  const shownCipher = cipherHover
    ? ok
      ? scramble(secretPlain, decodeVal)
      : `🔒 ${tr ? `KİLİTLİ · ${story.min}+ XLM` : `LOCKED · ${story.min}+ XLM`}`
    : cipherText;

  const p1 = reduced ? 0 : lerp(42, 0, scrollP);
  const p2 = reduced ? 0 : lerp(78, -14, scrollP);
  const p3 = reduced ? 0 : lerp(108, 4, scrollP);

  const slabAngle = reduced ? 0 : slabTilt * 32;
  const slabScaleX = reduced ? 1 : lerp(1, 0.94, slabTilt);

  return (
    <section
      ref={sectionRef}
      id="story"
      data-chapter
      className="relative z-10 bg-black text-[#f5f0e8]"
    >
      {/* ── Keskin 3D Obsidyen Eşik: bulanık fade yok, gerçek 3D eğimli bakır-kenarlı levha ── */}
      <div className="pointer-events-none relative flex h-[56px] items-end justify-center overflow-visible">
        <div
          ref={slabRef}
          style={{
            transform: `perspective(1100px) rotateX(${slabAngle.toFixed(2)}deg) scaleX(${slabScaleX.toFixed(3)})`,
            transformOrigin: "bottom center",
          }}
          className="relative flex h-[54px] w-full items-center justify-center bg-black border-t-2 border-[#df6b2c] shadow-[0_-1px_0_0_rgba(255,196,138,0.45),0_-18px_48px_-14px_rgba(0,0,0,0.95)] will-change-transform"
        >
          {/* İşlenmiş metal kenar çentikleri */}
          <div aria-hidden className="absolute top-0 inset-x-0 flex justify-between px-6 sm:px-14">
            <span className="h-1.5 w-px bg-[#ffd4aa]/55" />
            <span className="h-1.5 w-px bg-[#ffd4aa]/35" />
            <span className="h-1.5 w-px bg-[#ffd4aa]/35" />
            <span className="h-1.5 w-px bg-[#ffd4aa]/55" />
          </div>
          <a
            href="#flow-deck"
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#df6b2c]/45 bg-[#09090b] px-4 py-1.5 font-mono text-[11px] font-bold tracking-[0.08em] text-[#ffd7b0] uppercase transition-[border-color,color,scale] duration-150 hover:border-[#ffd4aa] hover:text-white active:scale-95"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-orange" />
            {tr ? "01 · Nasıl çalışır ↓" : "01 · How it works ↓"}
          </a>
        </div>
      </div>

      {/* ── Kopkoyu Siyah (#000000) Etkileşimli Neo-Pop Hikâye Güvertesi ── */}
      <div
        id="flow-deck"
        className="relative mx-auto flex min-h-svh w-full max-w-[1440px] flex-col justify-center bg-black px-5 pt-20 pb-24 sm:pt-24 sm:pb-28 md:px-16 lg:px-20"
      >
        <div className="mx-auto max-w-[54rem] text-center">
          <p className="font-mono text-[12px] font-bold tracking-[0.1em] text-[#ffc83d] uppercase">
            {tr ? "İnteraktif Akış · Üç Adım" : "Interactive Flow · Three Beats"}
          </p>
          <h2 className="font-serif mt-4 text-[clamp(2.35rem,6vw,4.75rem)] leading-[0.94] tracking-[-0.045em] text-white text-balance">
            {tr ? (
              <>
                Linki herkes tutar.{" "}
                <span className="relative inline-block">
                  Sırrı sadece kuralı geçen açar.
                  <Squiggle
                    color="#ffc83d"
                    draw={scrollP * 1.15}
                    className="pointer-events-none absolute -bottom-3 left-0 h-5 w-full"
                  />
                </span>
              </>
            ) : (
              <>
                Anyone can hold the link.{" "}
                <span className="relative inline-block">
                  Only the rule unlocks it.
                  <Squiggle
                    color="#ffc83d"
                    draw={scrollP * 1.15}
                    className="pointer-events-none absolute -bottom-3 left-0 h-5 w-full"
                  />
                </span>
              </>
            )}
          </h2>
          <p className="mx-auto mt-7 max-w-[48ch] text-[1rem] leading-relaxed font-medium text-[#b5b0a8] sm:text-[1.125rem]">
            {tr
              ? "Aşağıdaki kartlarla oyna — cüzdanı değiştir, şifrenin üstüne gel, zincir şartını anlık güncelle."
              : "Play with the cards below — switch wallets, hover the cipher, and tweak the live on-chain rule."}
          </p>
        </div>

        {/* 3 yüksek kontrastlı, siyah iç haplı, imleç ve scroll tepkili Neo-Pop kart */}
        <div className="mt-14 grid gap-5 lg:mt-16 lg:grid-cols-3 lg:gap-6">
          {/* Kart 1: Elektrik Kobalt Mavi — Cüzdan & Altın Dalga */}
          <ReactiveCard
            parallaxY={p1}
            glowColor="rgba(255, 255, 255, 0.22)"
            onClick={() => {
              const next = bal >= story.min ? 12 : 250;
              setWallet(next);
            }}
            ariaLabel={tr ? "Cüzdanı değiştir" : "Switch wallet"}
            className="bg-[#3559e0] text-white"
          >
            {/* Referanstaki gibi sol kenardan taşan beyaz eğri doodle */}
            <svg
              aria-hidden
              viewBox="0 0 80 120"
              fill="none"
              className="pointer-events-none absolute -left-5 bottom-8 h-28 w-20 text-white/85 transition-transform duration-500 ease-out group-hover:-translate-y-2 group-hover:rotate-6"
            >
              <path
                d="M 10 10 C 62 18, 66 96, 12 108"
                stroke="currentColor"
                strokeWidth="5"
                strokeLinecap="round"
              />
            </svg>

            <div className="relative z-10 flex items-center justify-between">
              <span className="font-mono text-[12px] font-bold tracking-[0.08em] text-white/85 uppercase">
                01 · {tr ? "Cüzdan" : "Wallet"}
              </span>
              <span
                className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold uppercase ${
                  ok ? "bg-[#ffc83d] text-black" : "bg-black text-[#ff738f]"
                }`}
              >
                {ok ? (tr ? "Geçti ✓" : "Passed ✓") : (tr ? "Durduruldu ✕" : "Blocked ✕")}
              </span>
            </div>

            <h3 className="font-serif relative z-10 mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-white">
              {tr ? "Sen kimsin?" : "Who are you?"}
            </h3>
            <p className="relative z-10 mt-2 text-[0.95rem] leading-snug font-medium text-white/85">
              {tr
                ? "Linke tıklayan herkesin cüzdanı kapıda tek bir imzayla doğrulanır."
                : "Every visitor proves their wallet with a single signature at the door."}
            </p>

            {/* İkonik siyah iç hap + JetBrains Mono + altın dalga */}
            <div className="relative z-10 mt-auto pt-8">
              <div className="rounded-[20px] bg-black px-5 py-4 shadow-[0_14px_30px_rgba(0,0,0,0.4)] transition-transform duration-300 ease-out group-hover:-translate-y-0.5">
                <p className="font-mono text-[15px] font-bold tracking-[0.02em] text-white sm:text-[16px]">
                  {addrLabel} · {bal} XLM
                </p>
                <Squiggle
                  color={ok ? "#ffc83d" : "#ff5c7a"}
                  draw={1}
                  className="mt-2 h-5 w-44 transition-transform duration-500 ease-out group-hover:translate-x-1.5"
                />
              </div>
              <p className="mt-3 font-mono text-[11.5px] font-semibold text-white/80">
                {tr ? "Tıkla · cüzdanı değiştir →" : "Click · switch wallet →"}
              </p>
            </div>
          </ReactiveCard>

          {/* Kart 2: Vermilion Turuncu — Sıfır Güven Şifre Mührü */}
          <ReactiveCard
            parallaxY={p2}
            glowColor="rgba(255, 226, 178, 0.25)"
            className="bg-[#d53e0f] text-white"
          >
            {/* Dönen yıldız/parıltı doodle */}
            <svg
              aria-hidden
              viewBox="0 0 64 64"
              fill="none"
              style={{ transform: `rotate(${(scrollP * 140).toFixed(1)}deg)` }}
              className="pointer-events-none absolute top-5 right-5 size-12 text-[#f5f0e8]/90 transition-transform duration-700 ease-out group-hover:scale-115"
            >
              <path
                d="M32 6 L37 27 L58 32 L37 37 L32 58 L27 37 L6 32 L27 27 Z"
                stroke="currentColor"
                strokeWidth="3.2"
                strokeLinejoin="round"
              />
            </svg>

            <div className="relative z-10 flex items-center justify-between">
              <span className="font-mono text-[12px] font-bold tracking-[0.08em] text-white/90 uppercase">
                02 · {tr ? "Mühür" : "Seal"}
              </span>
            </div>

            <h3 className="font-serif relative z-10 mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-white">
              {tr ? "Sır şifreli gezer." : "Sealed in transit."}
            </h3>
            <p className="relative z-10 mt-2 text-[0.95rem] leading-snug font-medium text-white/90">
              {tr
                ? "Şifreli metin linkte saklanır; üstüne gelip açmayı dene."
                : "The secret travels as ciphertext. Hover or tap below to test it."}
            </p>

            <div
              className="relative z-10 mt-auto pt-8"
              onMouseEnter={() => {
                setDecodeVal(0);
                setCipherHover(true);
              }}
              onMouseLeave={() => {
                setCipherHover(false);
                setDecodeVal(0);
              }}
              onClick={() => {
                setCipherHover((v) => {
                  if (!v) setDecodeVal(0);
                  return !v;
                });
              }}
            >
              <div
                className={`cursor-pointer rounded-[20px] bg-black px-5 py-4 shadow-[0_14px_30px_rgba(0,0,0,0.42)] transition-transform duration-200 ${
                  cipherHover && !ok ? "translate-x-1" : "group-hover:-translate-y-0.5"
                }`}
              >
                <p
                  className={`font-mono text-[15px] font-bold tracking-[0.02em] sm:text-[16px] ${
                    cipherHover ? (ok ? "text-[#ffc83d]" : "text-[#ff738f]") : "text-[#f5f0e8]"
                  }`}
                >
                  {shownCipher}
                </p>
                <Squiggle
                  color={cipherHover && ok ? "#6ee7b7" : "#f5f0e8"}
                  draw={cipherHover ? 1 : 0.62}
                  className="mt-2 h-5 w-44"
                />
              </div>
              <p className="mt-3 font-mono text-[11.5px] font-semibold text-white/85">
                {tr ? "Üstüne gel · çözmeyi dene →" : "Hover · attempt decrypt →"}
              </p>
            </div>
          </ReactiveCard>

          {/* Kart 3: Tactile Leylak — Zincir Üstü Kural Anahtarı */}
          <ReactiveCard
            parallaxY={p3}
            glowColor="rgba(255, 255, 255, 0.35)"
            className="bg-[#b8a4ff] text-black"
          >
            {/* Dönen altın mühür rozeti */}
            <div
              style={{
                transform: `rotate(${(-10 + ruleBump * 18).toFixed(1)}deg) scale(${ruleBump % 2 ? 1.08 : 1})`,
              }}
              className="pointer-events-none absolute top-5 right-5 rounded-full border-2 border-black bg-[#ffc83d] px-3 py-1 font-mono text-[10.5px] font-extrabold tracking-[0.06em] text-black uppercase transition-transform duration-300 ease-out"
            >
              {tr ? "Zincirde" : "On-chain"}
            </div>

            <div className="relative z-10 flex items-center justify-between">
              <span className="font-mono text-[12px] font-bold tracking-[0.08em] text-black/80 uppercase">
                03 · {tr ? "Kural" : "Rule"}
              </span>
            </div>

            <h3 className="font-serif relative z-10 mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-black">
              {tr ? "Kararı kural verir." : "The rule decides."}
            </h3>
            <p className="relative z-10 mt-2 text-[0.95rem] leading-snug font-semibold text-black/80">
              {tr
                ? "Eşiği değiştir — yukarıdaki cüzdan, mühür ve aşağıdaki fedai anında güncellenir."
                : "Flip the threshold — the wallet, seal, and guardian below react live."}
            </p>

            <div className="relative z-10 mt-auto pt-8">
              <div className="rounded-[20px] bg-black p-3 shadow-[0_14px_30px_rgba(0,0,0,0.35)]">
                <div role="group" aria-label={tr ? "Kural eşiği" : "Rule threshold"} className="grid grid-cols-3 gap-1.5">
                  {RULES.map((min) => {
                    const active = story.min === min;
                    return (
                      <button
                        key={min}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setScenario("holders");
                          setRule(min);
                          setRuleBump((n) => n + 1);
                        }}
                        className={`h-10 rounded-[13px] font-mono text-[12.5px] font-bold whitespace-nowrap transition-[background-color,color,scale] duration-150 active:scale-95 ${
                          active ? "bg-[#ffc83d] text-black" : "bg-white/[0.1] text-white hover:bg-white/[0.2]"
                        }`}
                      >
                        {min}+ XLM
                      </button>
                    );
                  })}
                </div>
                <Squiggle color="#b8a4ff" draw={1} className="mt-2.5 ml-1 h-4 w-36" />
              </div>
              <p className="mt-3 font-mono text-[11.5px] font-bold text-black/75">
                {tr ? `Aktif şart: ${story.min}+ XLM` : `Active rule: ${story.min}+ XLM`}
              </p>
            </div>
          </ReactiveCard>
        </div>

        {/* Sağlam 3D Fedai sahnesine geçiş bağlantısı */}
        <div className="mt-16 flex flex-col items-center">
          <div aria-hidden className="h-12 w-px border-l border-dashed border-[#df6b2c]/55" />
          <a
            href="#guardian-stage"
            className="mt-3 inline-flex items-center gap-2 rounded-full border border-[#d53e0f]/55 bg-[#d53e0f]/14 px-5 py-2 font-mono text-[12px] font-bold tracking-[0.06em] text-[#ffab8a] uppercase transition-[background-color,color,scale] duration-150 hover:bg-[#d53e0f] hover:text-white active:scale-95"
          >
            {tr ? "Şimdi bekçi sahneye çıkıyor ↓" : "Now meet the guardian ↓"}
          </a>
        </div>
      </div>
    </section>
  );
}
