"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { dicts, TOUR_COOKIE, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Lockup } from "./brand";
import { DoorScene } from "./door-scene";
import { FlowDemo } from "./flow-demo";
import { Guardian } from "./guardian";
import { LangSwitch } from "./header";
import { SketchDefs, SketchEncrypt, SketchOpen, SketchRule, SketchSign, SketchSplit } from "./sketches";
import { Spinner } from "./ui";
import { useWallet } from "./wallet";

/*
  Ana sayfa: ürünü kaydırdıkça anlatan hikâye. Turuncu kapı sahnesi, siyah "nasıl çalışır" ve sırrın
  izini süren beş an, parola karşılaştırması, mimari, krem zeminde kullanım örnekleri ve kapı.
  Görünür olan her `[data-rv]` öğesi `.on` alır; giriş ve çizim hareketleri globals.css'te.
  Çalışma alanına geçen ziyaretçi bir daha `/`de karşılanmaz (src/proxy.ts); `/?tour=1` yeniden açar.
*/
const markSeen = () => {
  document.cookie = `${TOUR_COOKIE}=done; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

const pill = "inline-flex h-14 items-center justify-center gap-2 rounded-full px-7 text-[1.0625rem] font-bold transition-[background-color,color,transform] duration-150 active:scale-[0.97]";

export function Landing({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const tt = t.tour;
  const router = useRouter();
  const { address, connecting, connect } = useWallet();
  const root = useRef<HTMLDivElement>(null);
  const story = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    track("tour_view");
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("on");
          if ((e.target as HTMLElement).dataset.rv === "gate") track("tour_gate");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -18% 0px", threshold: 0.15 },
    );
    el.querySelectorAll("[data-rv]").forEach((n) => io.observe(n));

    // Hikâyenin omurgası kaydırdıkça dolar.
    const rail = story.current;
    let raf = 0;
    const fill = () => {
      raf = 0;
      if (!rail) return;
      const r = rail.getBoundingClientRect();
      const p = (window.innerHeight * 0.6 - r.top) / r.height;
      rail.style.setProperty("--p", String(Math.max(0, Math.min(1, p))));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(fill);
    };
    fill();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const enter = async () => {
    markSeen();
    if (address || (await connect())) router.push("/app");
  };

  const sketches: ReactNode[] = [
    <SketchEncrypt key="e" s={tl.sk} label={tl.story[0]!.t} />,
    <SketchSplit key="s" s={tl.sk} label={tl.story[1]!.t} />,
    <SketchRule key="r" s={tl.sk} label={tl.story[2]!.t} clauses={["USDC ≥ 100", "GANU…JQIL +2"]} />,
    <SketchSign key="g" s={tl.sk} label={tl.story[3]!.t} />,
    <SketchOpen key="o" s={tl.sk} label={tl.story[4]!.t} />,
  ];
  const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";

  return (
    <div ref={root} className="land">
      <SketchDefs />

      {/* ───── Kapı ───── */}
      <section className="ground ground-orange relative overflow-hidden">
        <header className={`${wrap} flex h-[84px] items-center gap-4`}>
          <Link href="/?tour=1" aria-label="itarel" className="rounded-md">
            <Lockup className="h-8 w-auto md:h-10" />
          </Link>
          <nav aria-label="itarel" className="ml-auto hidden items-center gap-7 text-[15px] font-bold md:flex">
            <a href="#how" className="link-u">{t.navHow}</a>
            <Link href="/app" onClick={markSeen} className="link-u">{t.navLock}</Link>
            <Link href="/stats" className="link-u">{t.navStats}</Link>
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-4">
            <LangSwitch lang={lang} className="border-2 border-white text-white hover:bg-white hover:text-orange-deep" />
            <button
              type="button"
              onClick={() => void enter()}
              disabled={connecting}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-black px-5 text-[15px] font-bold whitespace-nowrap text-white transition-[background-color,color,transform] duration-150 hover:bg-white hover:text-black active:scale-[0.97] disabled:opacity-70"
            >
              {connecting && <Spinner />}
              {address ? tt.gateContinue : tt.gateConnect}
            </button>
          </div>
        </header>

        <div className={`${wrap} pt-8 pb-6 text-center sm:pt-10`}>
          <p className="rise mx-auto flex w-fit items-center gap-2 rounded-full bg-black/20 px-4 py-1.5 text-[13px] font-bold">
            <span aria-hidden className="live-dot size-1.5 rounded-full bg-white" />
            Stellar testnet
          </p>
          <h1 className="rise mx-auto mt-6 max-w-[13ch] font-serif text-[clamp(3.25rem,9vw,7.25rem)] leading-[0.9] tracking-[-0.055em] text-balance [animation-delay:60ms]">
            {tt.hookTitle}
          </h1>
          <p className="rise mx-auto mt-6 max-w-[52ch] text-[clamp(1.0625rem,1.5vw,1.3125rem)] leading-[1.5] font-semibold text-pretty [animation-delay:140ms]">
            {tt.hookBody}
          </p>
          <div className="rise mt-8 flex flex-wrap justify-center gap-3 [animation-delay:220ms]">
            <Link href="/app" onClick={markSeen} className={`${pill} bg-black text-white hover:bg-white hover:text-black`}>
              {tl.heroCta}
            </Link>
            <a href="#how" className={`${pill} border-2 border-white text-white hover:bg-white hover:text-orange-deep`}>
              {tl.heroHow}
            </a>
          </div>
        </div>
        <DoorScene lang={lang} />
      </section>

      {/* ───── Akan şerit ───── */}
      <div className="ground-cream overflow-hidden border-y-2 border-black bg-cream py-3.5 text-black" aria-hidden>
        <div className="marquee flex w-max gap-10 text-[15px] font-bold whitespace-nowrap">
          {[0, 1].map((n) => (
            <span key={n} className="flex gap-10">
              {tl.ticker.map((f) => (
                <span key={f} className="flex items-center gap-10">
                  {f}
                  <span className="size-2 rounded-full bg-orange" />
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      {/* ───── Nasıl çalışır ───── */}
      <section id="how" className="ground ground-black scroll-mt-6 py-20 sm:py-28">
        <div className={wrap}>
          <h2 data-rv className="rv display">{tl.howTitle}</h2>
          <ol className="mt-12 grid gap-5 lg:grid-cols-3">
            {tl.steps.map(([title, body], i) => (
              <li key={title} data-rv className="rv rounded-[28px] border-2 border-cream p-7 sm:p-8" style={{ transitionDelay: `${i * 90}ms` }}>
                <p className="text-[3.25rem] leading-none font-extrabold tracking-[-0.04em] text-seal-text">{String(i + 1).padStart(2, "0")}</p>
                <h3 className="mt-6 text-[1.5rem] font-extrabold tracking-[-0.02em]">{title}</h3>
                <p className="mt-3 text-[1.0625rem] leading-relaxed text-ink-2">{body}</p>
              </li>
            ))}
          </ol>
          <div data-rv className="rv mt-6">
            <FlowDemo lang={lang} />
          </div>

          {/* ───── Sırrın izi ───── */}
          <h2 data-rv className="rv display mt-28 sm:mt-40">{tl.storyTitle}</h2>
          <p data-rv className="rv mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.storyLede}</p>
          <div ref={story} className="story relative mt-16 sm:mt-24">
            {tl.story.map((c, i) => (
              <article key={c.k} data-rv className="chapter grid items-center gap-8 py-12 pl-10 sm:py-20 lg:grid-cols-2 lg:gap-20 lg:pl-14">
                <div className={i % 2 ? "lg:order-2" : ""}>
                  <p className="hand text-[1.75rem] text-seal-text">{c.k}</p>
                  <h3 className="mt-1 max-w-[16ch] text-[clamp(1.875rem,3.6vw,2.875rem)] leading-[1.02] font-extrabold tracking-[-0.035em] text-balance">{c.t}</h3>
                  <p className="mt-5 max-w-[46ch] text-[1.0625rem] leading-relaxed text-ink-2">{c.b}</p>
                </div>
                <div className="art grid-paper rounded-[28px] border border-rule-strong p-4 sm:p-8">{sketches[i]}</div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ───── Parola ile karşılaştırma ───── */}
      <section className="ground ground-black pb-20 sm:pb-28">
        <div className={wrap}>
          <h2 data-rv className="rv display max-w-[16ch]">{tl.vsTitle}</h2>
          <div className="mt-12 hidden grid-cols-[1fr_1.4fr_1.6fr] gap-8 border-b border-rule-strong pb-3 md:grid">
            <span />
            <span className="hand text-[1.5rem] text-ink-3">{tl.vsOther}</span>
            <span className="hand text-[1.5rem] text-seal-text">{tl.vsUs}</span>
          </div>
          {tl.vs.map(([topic, other, us]) => (
            <div key={topic} data-rv className="vs-row grid gap-x-8 gap-y-2 border-b border-rule-strong py-6 md:grid-cols-[1fr_1.4fr_1.6fr]">
              <h3 className="text-[1.125rem] font-extrabold">{topic}</h3>
              <p className="text-ink-3">
                <span className="strike">{other}</span>
              </p>
              <p className="flex gap-3 font-semibold">
                <svg viewBox="0 0 24 24" aria-hidden className="tick mt-0.5 size-6 shrink-0">
                  <path d="M4 13l5 5L20 6" pathLength={1} fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {us}
              </p>
            </div>
          ))}

          {/* ───── Mimari ───── */}
          <h2 data-rv className="rv display mt-28 sm:mt-40">{tl.stackTitle}</h2>
          <p data-rv className="rv mt-5 max-w-[56ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.stackLede}</p>
          <div className="mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-3">
            {tl.stack.map((col, ci) => (
              <div key={col.where} data-rv className="rv relative" style={{ transitionDelay: `${ci * 110}ms` }}>
                <p className="hand text-[1.75rem] text-seal-text">{col.where}</p>
                <ul className="mt-3 flex flex-col gap-3">
                  {col.parts.map(([name, what], pi) => {
                    const home = ci === 2 && pi === 0;
                    return (
                      <li key={name} className={`relative rounded-[20px] border-2 bg-paper-2 px-5 py-4 ${home ? "border-seal" : "border-rule-strong"}`}>
                        {home && <span className="hand absolute -top-4 right-5 bg-paper px-2 text-[1.25rem] text-seal-text">{tl.stackTag}</span>}
                        <p className="text-[1.125rem] font-extrabold">{name}</p>
                        <p className="mt-0.5 text-[15px] text-ink-3">{what}</p>
                      </li>
                    );
                  })}
                </ul>
                {ci < 2 && (
                  <svg viewBox="0 0 48 24" aria-hidden className="absolute top-[4.5rem] -right-10 hidden w-8 text-ink-3 lg:block">
                    <path d="M2 12c8-7 14 7 22 0s12-4 20 0M36 5l8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── Ne kilitlerdin ───── */}
      <section className="ground ground-cream border-t-2 border-black py-20 sm:py-28">
        <div className={wrap}>
          <h2 data-rv className="rv display">{tt.usesTitle}</h2>
          <ul className="mt-12 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
            {tt.uses.map(([rule, what], i) => (
              <li key={rule} data-rv className="rv" style={{ transitionDelay: `${i * 80}ms` }}>
                <Link href="/app#lock" onClick={markSeen} className="brut flex h-full flex-col gap-5 p-6">
                  <span className="w-fit rounded-full border-2 border-black px-3 py-1 font-mono text-[12.5px] font-bold">{rule}</span>
                  <span className="text-[1.5rem] leading-[1.15] font-extrabold tracking-[-0.025em] text-balance">{what}</span>
                  <span className="mt-auto flex items-center justify-between border-t-2 border-dashed border-black pt-4 text-[14px] font-bold">
                    {tl.usesCta}
                    <span aria-hidden>↗</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {/* ───── Kapı ───── */}
          <div data-rv="gate" className="rv ground-black relative mt-20 overflow-hidden rounded-[32px] bg-black p-7 text-ink sm:p-12 lg:mt-28">
            <div className="grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
              <div>
                <h2 className="display max-w-[14ch]">{tt.gateTitle}</h2>
                <p className="mt-6 max-w-[44ch] text-[1.125rem] leading-relaxed text-ink-2">{tt.gateBody}</p>
                <div className="mt-9 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => void enter()} disabled={connecting} className={`${pill} bg-orange text-white hover:bg-white hover:text-black disabled:opacity-70`}>
                    {connecting && <Spinner />}
                    {address ? tt.gateContinue : tt.gateConnect}
                  </button>
                  <Link href="/app" onClick={markSeen} className={`${pill} border-2 border-rule-strong text-ink hover:border-white`}>
                    {tt.gateBrowse}
                  </Link>
                </div>
                <p className="mt-5 text-sm text-ink-3">{tt.gateWallets}</p>
              </div>
              <div className="relative">
                <h3 className="hand text-[1.75rem] text-seal-text">{tt.honestTitle}</h3>
                <ul className="mt-3 space-y-3 text-[1rem] leading-relaxed text-ink-2">
                  {tt.honest.map((h) => (
                    <li key={h} className="flex gap-3">
                      <span aria-hidden className="mt-[0.62em] size-1.5 shrink-0 rounded-full bg-seal" />
                      {h}
                    </li>
                  ))}
                </ul>
                <Guardian className="mt-8 ml-auto h-auto w-32 text-white sm:w-40" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="ground ground-cream border-t-2 border-black">
        <div className={`${wrap} flex flex-wrap items-center gap-x-8 gap-y-4 py-8 text-[14px] font-bold`}>
          <Lockup className="h-8 w-auto text-orange" />
          <span className="ml-auto">Stellar testnet</span>
          <Link href="/stats" className="link-u">{t.navStats}</Link>
          <p className="w-full text-[13px] font-medium text-ink-3">{tl.footNote}</p>
        </div>
      </footer>
    </div>
  );
}
