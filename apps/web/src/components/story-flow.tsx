"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Lang } from "@/lib/i18n";
import { RULES, setRule, setScenario, setWallet, storyBal, storyOk, useStory, WALLETS } from "./film/story";

/*
  Gün batımı ormanı sahnesinden sonra yazısız, çizgisiz, keskin bir 3D obsidyen levha
  doğrudan saf siyah (#000000) bölüme açılır. Üç kartın her biri kendi özgün etkileşim
  dilini taşır — aynı dalga grafiği hiçbir yerde tekrar edilmez:
    1) Kobalt cüzdan kartı: siyah iç hap + altın dalga (tek kullanım)
    2) Obsidyen şifre kasası: imleci izleyen optik X-Ray merceği (clip-path)
    3) Sıcak krem kural rayı: kayan mekanik eşik anahtarı ve seçicilik göstergesi
*/

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const CIPHER_ROWS = [
  "a8f1 9c0e 44b2 7d1a 3e8c",
  "f210 6b7a 9e3d 01c4 b8a2",
  "7c44 d912 e50b 2fa9 61ce",
  "3b9a 0e77 8f21 c4d5 a06f",
  "d5e2 1a4c 69f0 7b83 4e11",
  "94c7 3f8e 2d5a 06b1 e73d",
];

const SELECTIVITY: Record<number, number> = {
  10: 28,
  100: 62,
  200: 91,
};

/** İmlece göre hafif 3D eğim ve kaydırma paralaksı veren kart kabuğu. */
function ReactiveCard({
  className,
  parallaxY,
  onClick,
  ariaLabel,
  children,
}: {
  className: string;
  parallaxY: number;
  onClick?: () => void;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, hot: false });

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 11,
      hot: true,
    });
  };

  const onLeave = () => setTilt((prev) => ({ ...prev, rx: 0, ry: 0, hot: false }));

  return (
    <div style={{ transform: `translate3d(0, ${parallaxY.toFixed(1)}px, 0)` }} className="will-change-transform">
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
          transform: `perspective(980px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
          transition: tilt.hot ? "transform 110ms ease-out" : "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`group relative flex h-full flex-col overflow-hidden rounded-[28px] p-6 will-change-transform sm:p-7 ${onClick ? "cursor-pointer" : ""} ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/** Kart 2: İmleci izleyen optik X-Ray merceğiyle şifreli kasa. */
function XRayVault({ ok, min, tr }: { ok: boolean; min: number; tr: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [lens, setLens] = useState({ x: 150, y: 84, active: false });

  const updateLens = (clientX: number, clientY: number) => {
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setLens({
      x: Math.max(0, Math.min(r.width, clientX - r.left)),
      y: Math.max(0, Math.min(r.height, clientY - r.top)),
      active: true,
    });
  };

  const decoded = ok
    ? tr
      ? "KULİS · KAPIB-2100"
      : "STAGE · GATEB-2100"
    : tr
      ? `KİLİTLİ · ≥ ${min} XLM`
      : `LOCKED · ≥ ${min} XLM`;

  return (
    <div
      ref={boxRef}
      onMouseMove={(e) => updateLens(e.clientX, e.clientY)}
      onMouseLeave={() => setLens((prev) => ({ ...prev, active: false }))}
      onTouchMove={(e) => {
        const t = e.touches[0];
        if (t) updateLens(t.clientX, t.clientY);
      }}
      className="relative mt-auto h-[168px] cursor-crosshair overflow-hidden rounded-[20px] border border-[#222226] bg-[#050506] select-none"
    >
      {/* Alt katman: sessiz hex şifre dokusu */}
      <div aria-hidden className="flex h-full flex-col justify-between p-4 font-mono text-[12px] leading-none tracking-[0.06em] text-white/22">
        {CIPHER_ROWS.map((row) => (
          <span key={row} className="truncate whitespace-nowrap">
            {row}
          </span>
        ))}
      </div>

      {/* Üst katman: dairesel optik X-Ray merceği içinde çözülen sır */}
      <div
        style={{
          clipPath: `circle(${lens.active ? 108 : 98}px at ${lens.x.toFixed(1)}px ${lens.y.toFixed(1)}px)`,
          transition: lens.active ? "clip-path 60ms ease-out" : "clip-path 420ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center ${
          ok ? "bg-[#1a1506]" : "bg-[#1d0b10]"
        }`}
      >
        <span
          className={`font-mono text-[10px] font-bold tracking-[0.14em] uppercase ${
            ok ? "text-sun/80" : "text-[#ff5c7a]/85"
          }`}
        >
          {ok ? (tr ? "ÇÖZÜLDÜ" : "DECRYPTED") : tr ? "ERİŞİM YOK" : "DENIED"}
        </span>
        <span
          className={`mt-1.5 font-mono text-[13.5px] font-bold tracking-[0.01em] whitespace-nowrap sm:text-[14.5px] ${
            ok ? "text-sun" : "text-[#ff5c7a]"
          }`}
        >
          {decoded}
        </span>
      </div>

      {/* İnce nişangâh çemberi */}
      <div
        aria-hidden
        style={{
          transform: `translate(${(lens.x - (lens.active ? 108 : 98)).toFixed(1)}px, ${(lens.y - (lens.active ? 108 : 98)).toFixed(1)}px)`,
          width: `${(lens.active ? 108 : 98) * 2}px`,
          height: `${(lens.active ? 108 : 98) * 2}px`,
          transition: lens.active ? "transform 60ms ease-out" : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`pointer-events-none absolute top-0 left-0 rounded-full border ${
          ok ? "border-sun/65" : "border-[#ff5c7a]/65"
        }`}
      />
    </div>
  );
}

export function StoryFlow({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const story = useStory();
  const bal = storyBal(story);
  const ok = storyOk(story);

  const sectionRef = useRef<HTMLElement>(null);
  const [scrollP, setScrollP] = useState(0);
  const [slabTilt, setSlabTilt] = useState(1);
  const [reduced, setReduced] = useState(false);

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
      const enter = clamp01((vh - r.top) / (vh * 0.6));
      setSlabTilt(1 - enter);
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

  const addrLabel = ok ? "GB7M...K2QX" : "G2X9...8P4L";
  const ruleIdx = Math.max(0, RULES.indexOf(story.min as (typeof RULES)[number]));
  const selectivity = SELECTIVITY[story.min] ?? 62;

  const p1 = reduced ? 0 : lerp(34, 0, scrollP);
  const p2 = reduced ? 0 : lerp(64, -10, scrollP);
  const p3 = reduced ? 0 : lerp(92, 4, scrollP);

  const slabAngle = reduced ? 0 : slabTilt * 32;
  const slabScaleX = reduced ? 1 : lerp(1, 0.95, slabTilt);

  return (
    <section ref={sectionRef} id="story" data-chapter className="relative z-10 bg-black text-[#f5f0e8]">
      {/* Yazısız, çizgisiz, saf #000000 keskin 3D eşik levhası */}
      <div className="pointer-events-none relative h-[48px] overflow-visible bg-transparent">
        <div
          style={{
            transform: `perspective(1100px) rotateX(${slabAngle.toFixed(2)}deg) scaleX(${slabScaleX.toFixed(3)})`,
            transformOrigin: "bottom center",
          }}
          className="h-full w-full bg-black shadow-[0_-24px_48px_-12px_rgba(0,0,0,0.92)] will-change-transform"
        />
      </div>

      {/* Saf siyah (#000000) editöryel üçlü */}
      <div
        id="flow-deck"
        className="relative mx-auto flex min-h-svh w-full max-w-[1440px] flex-col justify-center bg-black px-5 pt-14 pb-24 sm:pt-20 sm:pb-28 md:px-16 lg:px-20"
      >
        <div className="mx-auto max-w-[52rem] text-center">
          <p className="hand text-[2.1rem] leading-none text-sun sm:text-[2.45rem]">
            {tr ? "Nasıl işler?" : "How it works"}
          </p>
          <h2 className="font-serif mt-3 text-[clamp(2.35rem,6vw,4.75rem)] leading-[0.94] tracking-[-0.045em] text-white text-balance">
            {tr
              ? "Linki herkes tutar. Sırrı yalnızca şartı sağlayan açar."
              : "Anyone can hold the link. Only the qualifying wallet opens it."}
          </h2>
        </div>

        <div className="mt-14 grid gap-5 lg:mt-16 lg:grid-cols-3 lg:gap-6">
          {/* 1) Elektrik Kobalt — siyah iç hap + altın dalga (sadece burada) */}
          <ReactiveCard
            parallaxY={p1}
            onClick={() => setWallet(bal >= story.min ? WALLETS[0] : WALLETS[2])}
            ariaLabel={tr ? "Cüzdanı değiştir" : "Switch wallet"}
            className="bg-[#3559e0] text-white"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11.5px] font-bold tracking-[0.08em] text-white/80 uppercase">
                01 · {tr ? "Cüzdan" : "Wallet"}
              </span>
              <span
                className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold uppercase ${
                  ok ? "bg-[#ffc83d] text-black" : "bg-black text-[#ff738f]"
                }`}
              >
                {ok ? (tr ? "Geçti" : "Passed") : tr ? "Durdu" : "Blocked"}
              </span>
            </div>

            <h3 className="font-serif mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-white">
              {tr ? "Sen kimsin?" : "Who are you?"}
            </h3>
            <p className="mt-2 text-[0.95rem] leading-snug font-medium text-white/85">
              {tr
                ? "Linke giren her cüzdan tek bir imzayla doğrulanır."
                : "Every visitor verifies their wallet with a single signature."}
            </p>

            <div className="mt-auto pt-8">
              <div className="rounded-[20px] bg-black px-5 py-4 transition-transform duration-300 ease-out group-hover:-translate-y-0.5">
                <p className="font-mono text-[15px] font-bold tracking-[0.02em] text-white sm:text-[16px]">
                  {addrLabel} · {bal} XLM
                </p>
                <svg
                  aria-hidden
                  viewBox="0 0 220 24"
                  fill="none"
                  className="mt-2 h-5 w-44 transition-transform duration-500 ease-out group-hover:translate-x-1"
                >
                  <path
                    d="M 4 12 C 18 2, 28 22, 42 12 C 56 2, 66 22, 80 12 C 94 2, 104 22, 118 12 C 132 2, 146 18, 168 12 C 186 8, 202 14, 216 12"
                    stroke={ok ? "#ffc83d" : "#ff5c7a"}
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <p className="mt-3 font-mono text-[11.5px] font-semibold text-white/80">
                {tr ? "Tıkla · cüzdanı değiştir" : "Click to switch wallet"}
              </p>
            </div>
          </ReactiveCard>

          {/* 2) Saf Obsidyen Kasa — imleci izleyen optik X-Ray merceği */}
          <ReactiveCard
            parallaxY={p2}
            className="border border-[#222226] bg-[#0a0a0c] text-white"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11.5px] font-bold tracking-[0.08em] text-[#9d978d] uppercase">
                02 · {tr ? "Mühür" : "Seal"}
              </span>
              <span className="hand text-[1.45rem] leading-none text-[#ff7847]">
                {tr ? "imleci üstünde gezdir" : "sweep over the vault"}
              </span>
            </div>

            <h3 className="font-serif mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-white">
              {tr ? "Sır şifreli gezer." : "Sealed in transit."}
            </h3>
            <p className="mt-2 text-[0.95rem] leading-snug font-medium text-[#b5b0a8]">
              {tr
                ? "Şifre çözme anahtarı yalnızca şartı geçen tarayıcıya verilir."
                : "Decryption keys release only to qualifying wallets."}
            </p>

            <div className="pt-7 mt-auto">
              <XRayVault ok={ok} min={story.min} tr={tr} />
            </div>
          </ReactiveCard>

          {/* 3) Sıcak Krem — mekanik kayan eşik anahtarı & seçicilik çubuğu */}
          <ReactiveCard
            parallaxY={p3}
            className="bg-[#f5f0e8] text-black"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11.5px] font-bold tracking-[0.08em] text-black/60 uppercase">
                03 · {tr ? "Kural" : "Rule"}
              </span>
              <span className="hand text-[1.45rem] leading-none text-[#d53e0f]">
                {tr ? "eşiği canlı değiştir" : "shift the rule live"}
              </span>
            </div>

            <h3 className="font-serif mt-5 text-[1.9rem] leading-[0.98] tracking-[-0.035em] text-black">
              {tr ? "Kararı kural verir." : "The rule decides."}
            </h3>
            <p className="mt-2 text-[0.95rem] leading-snug font-semibold text-black/72">
              {tr
                ? "Eşiği kaydır; cüzdan, kasa ve aşağıdaki bekçi anında güncellenir."
                : "Slide the threshold; wallet, vault, and guardian update live."}
            </p>

            <div className="mt-auto pt-8">
              {/* Kayan mekanik siyah anahtar */}
              <div
                role="group"
                aria-label={tr ? "Kural eşiği" : "Rule threshold"}
                className="relative grid grid-cols-3 rounded-[18px] bg-[#e2d9c9] p-1.5"
              >
                <span
                  aria-hidden
                  style={{
                    transform: `translateX(${ruleIdx * 100}%)`,
                    transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                  className="pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/3)] rounded-[13px] bg-black"
                />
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
                      }}
                      className={`relative z-10 h-11 rounded-[13px] font-mono text-[12.5px] font-bold whitespace-nowrap transition-colors duration-200 ${
                        active ? "text-[#ffc83d]" : "text-black/70 hover:text-black"
                      }`}
                    >
                      {min}+ XLM
                    </button>
                  );
                })}
              </div>

              {/* Seçicilik göstergesi */}
              <div className="mt-5">
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-black/65 uppercase">
                  <span>{tr ? "Kısıtlama seviyesi" : "Strictness"}</span>
                  <span className="text-black">{selectivity}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e2d9c9]">
                  <div
                    style={{
                      width: `${selectivity}%`,
                      transition: "width 340ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                    className="h-full rounded-full bg-[#d53e0f]"
                  />
                </div>
              </div>
            </div>
          </ReactiveCard>
        </div>
      </div>
    </section>
  );
}
