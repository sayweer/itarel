"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { dicts, TOUR_COOKIE, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Act } from "./act";
import { Lockup, LogoMark } from "./brand";
import { ChapterDock } from "./chapter-dock";
import { CipherField } from "./cipher-field";
import { Devices } from "./devices";
import { DoorScene } from "./door-scene";
import { Guardian } from "./guardian";
import { LangSwitch } from "./header";
import { Journey } from "./journey";
import { Terminal } from "./terminal";
import { Spinner } from "./ui";
import { useWallet } from "./wallet";

/*
  Ana sayfa, aynı zamanda ilk gelenin gördüğü tur. Koyu zemin, üstünde markanın turuncusu ve canlı
  ikincil renkler (leylak, güneş, mavi, pembe). Sekiz bölüm, her biri `data-chapter` taşır: kapı sahneli
  kahraman, aydınlanan metin (act.tsx), sırrın yolculuğu (journey.tsx), deneme terminali (terminal.tsx),
  iki ekran (devices.tsx), şifre alanı ve kullanım kartları, karşılaştırma ve mimari, kapı. Alttaki
  çubuk (chapter-dock.tsx) tur boyunca durur; ziyaretçi istediği an çalışma alanına geçer. Görünür olan her `[data-rv]` öğesi `.on`
  alır (globals.css `.rv`). Çalışma alanına geçen ziyaretçi bir daha `/`de karşılanmaz (src/proxy.ts);
  `/?tour=1` yeniden açar.
*/
const markSeen = () => {
  document.cookie = `${TOUR_COOKIE}=done; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

const pill = "inline-flex h-14 items-center justify-center gap-2 rounded-full px-7 text-[1.0625rem] font-bold transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97]";
const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";

/** Kullanım kartlarının renkleri ve resimleri; sıra `tour.uses` ile aynı. */
const USE_ART: { bg: string; ink: string; art: ReactNode }[] = [
  {
    bg: "bg-orange",
    ink: "text-white",
    art: (
      <>
        <span className="absolute top-6 left-7 size-20 rounded-full border-[6px] border-white" />
        <span className="absolute top-12 left-20 size-20 rounded-full border-[6px] border-white bg-orange" />
        <LogoMark className="absolute right-6 -bottom-5 h-28 w-auto" />
      </>
    ),
  },
  {
    bg: "bg-lilac",
    ink: "text-black",
    art: (
      <>
        {[0, 1, 2].map((i) => (
          <span key={i} className="absolute left-6 h-7 rounded-full bg-black" style={{ top: 22 + i * 38, width: 150 - i * 26 }} />
        ))}
        <LogoMark className="absolute right-6 -bottom-5 h-28 w-auto" />
      </>
    ),
  },
  {
    bg: "bg-sun",
    ink: "text-black",
    art: (
      <>
        <span className="absolute top-6 left-7 grid h-24 w-24 place-items-end rounded-2xl border-[5px] border-black bg-white pb-2 text-center">
          <span className="absolute inset-x-0 top-0 h-6 bg-black" />
          <span className="w-full text-[2rem] leading-none font-extrabold">1</span>
        </span>
        <LogoMark className="absolute right-6 -bottom-5 h-28 w-auto" />
      </>
    ),
  },
  {
    bg: "bg-blue",
    ink: "text-white",
    art: (
      <>
        <span className="absolute top-7 left-8 grid size-24 rotate-12 place-items-center rounded-[28px] bg-white text-[2.25rem] font-extrabold text-blue">✓</span>
        <LogoMark className="absolute right-6 -bottom-5 h-28 w-auto" />
      </>
    ),
  },
];

const STACK_GROUND = ["bg-lilac text-black", "bg-sun text-black", "bg-pink text-black"] as const;

export function Landing({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const tt = t.tour;
  const router = useRouter();
  const { address, connecting, connect } = useWallet();
  const root = useRef<HTMLDivElement>(null);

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
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    el.querySelectorAll("[data-rv]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  const enter = async () => {
    markSeen();
    if (address || (await connect())) router.push("/app");
  };

  return (
    <div ref={root} className="ground-black bg-paper text-ink">
      {/* ───── Kahraman ───── */}
      <header className={`${wrap} flex h-[84px] items-center gap-5`}>
        <Link href="/?tour=1" aria-label="itarel" className="rounded-md">
          <Lockup className="h-8 w-auto md:h-10" />
        </Link>
        <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-paper-2 p-1.5 md:flex">
          {(
            [
              ["#how", t.navHow],
              ["/app", t.navLock],
              ["/stats", t.navStats],
            ] as const
          ).map(([href, label]) => (
            <Link key={href} href={href} onClick={href === "/app" ? markSeen : undefined} className="rounded-full px-4 py-2 text-[15px] font-bold text-ink-3 transition-colors hover:text-ink">
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LangSwitch lang={lang} />
          <button
            type="button"
            onClick={() => void enter()}
            disabled={connecting}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-seal px-5 text-[15px] font-bold whitespace-nowrap text-seal-ink transition-[background-color,transform] duration-150 hover:bg-seal-hover active:scale-[0.97] disabled:opacity-70"
          >
            {connecting && <Spinner />}
            {address ? tt.gateContinue : tt.gateConnect}
          </button>
        </div>
      </header>

      <section data-chapter className={`${wrap} grid items-center gap-14 pt-8 pb-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16 lg:pt-14 lg:pb-28`}>
        <div>
          <h1 className="rise max-w-[9ch] font-serif text-[clamp(3.25rem,7vw,6.25rem)] sm:max-w-[13ch] leading-[0.9] tracking-[-0.055em] text-balance">{tt.hookTitle}</h1>
          <p className="rise mt-7 max-w-[46ch] text-[clamp(1.0625rem,1.4vw,1.25rem)] leading-[1.55] text-ink-2 [animation-delay:80ms]">{tt.hookBody}</p>
          <dl className="rise mt-8 grid max-w-xl grid-cols-3 divide-x-2 divide-rule-strong rounded-[22px] border-2 border-rule-strong bg-paper-2 [animation-delay:160ms]">
            {tl.facts.map(([n, what], i) => (
              <div key={what} className="flex flex-col-reverse justify-end gap-1 px-4 py-4 sm:px-5">
                <dt className="text-[13px] leading-snug text-ink-3">{what}</dt>
                <dd className={`text-[2rem] leading-none font-extrabold tracking-[-0.04em] ${["text-seal-text", "text-lilac", "text-sun"][i]}`}>{n}</dd>
              </div>
            ))}
          </dl>
          <div className="rise mt-8 flex flex-wrap gap-3 [animation-delay:240ms]">
            <Link href="/app" onClick={markSeen} className={`${pill} bg-seal text-seal-ink hover:bg-white hover:text-black`}>
              {tl.heroCta}
            </Link>
            <a href="#how" className={`${pill} border-2 border-rule-strong text-ink hover:border-ink`}>
              {tl.heroHow}
            </a>
          </div>
        </div>
        <div className="rise [animation-delay:200ms]">
          <DoorScene lang={lang} />
        </div>
      </section>

      {/* ───── Açılış perdesi: aydınlanan metin ve parçacıklar ───── */}
      <Act lang={lang} />

      {/* ───── Yolculuk ───── */}
      <Journey lang={lang} />

      {/* ───── Deneme terminali ───── */}
      <Terminal lang={lang} />

      {/* ───── İki ekran: dizüstü açılır, telefon yükselir ───── */}
      <Devices lang={lang} />

      {/* ───── Ne kilitlerdin: şifre alanı, akan satırlar, kartlar ───── */}
      <div data-chapter>
      <CipherField message={tt.sample} className="flex min-h-[78svh] items-center border-t-2 border-rule-strong">
        <div className={`${wrap} pointer-events-none relative py-16`}>
          <h2 className="display max-w-[12ch]">
            <span className="bg-black box-decoration-clone px-[0.18em] py-[0.04em]">{tt.usesTitle}</span>
          </h2>
          <p className="mt-6 w-fit rounded-full bg-sun px-4 py-2 font-mono text-[13px] font-bold text-black">{tl.fieldHint}</p>
        </div>
      </CipherField>
      <div className="border-y-2 border-rule-strong" aria-hidden>
        {tl.lines.map(([what, who], i) => (
          <div key={what} className="line-row overflow-hidden border-b-2 border-rule-strong py-3 last:border-b-0 sm:py-5" style={{ "--dur": `${34 + ((i * 7) % 19)}s`, "--dir": i % 2 ? "reverse" : "normal" } as CSSProperties}>
            <div className="flex w-max items-center whitespace-nowrap">
              {[0, 1, 2, 3].map((n) => (
                <span key={n} className="flex items-center text-[clamp(2.25rem,6vw,5.25rem)] leading-none tracking-[-0.045em]">
                  <span className="font-extrabold">{what}</span>
                  <span className={`mx-5 h-[3px] w-14 ${["bg-orange", "bg-lilac", "bg-sun", "bg-blue", "bg-pink", "bg-cream"][i % 6]}`} />
                  <span className="mr-14 font-light text-ink-2">{who}</span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <section className={`${wrap} py-16 sm:py-24`}>
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {tt.uses.map(([rule, what], i) => {
            const a = USE_ART[i % USE_ART.length]!;
            return (
              <li key={rule} data-rv className="rv" style={{ transitionDelay: `${i * 80}ms` }}>
                <Link href="/app#lock" onClick={markSeen} className="pop flex h-full flex-col overflow-hidden rounded-[28px] border-2 border-rule-strong bg-paper-2">
                  <span aria-hidden className={`pop-art relative block h-44 overflow-hidden ${a.bg} ${a.ink}`}>
                    {a.art}
                  </span>
                  <span className="flex flex-1 flex-col gap-3 p-6">
                    <span className="w-fit rounded-full bg-paper-3 px-3 py-1 font-mono text-[12.5px] font-bold text-ink-2">{rule}</span>
                    <span className="text-[1.5rem] leading-[1.15] font-extrabold tracking-[-0.025em] text-balance">{what}</span>
                    <span className="mt-auto flex items-center justify-between border-t-2 border-rule pt-4 text-[14px] font-bold text-seal-text">
                      {tl.usesCta}
                      <span aria-hidden>↗</span>
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      </div>

      {/* ───── Parola ile karşılaştırma ───── */}
      <section data-chapter className={`${wrap} pb-20 sm:pb-28`}>
        <h2 data-rv className="rv display max-w-[15ch]">{tl.vsTitle}</h2>
        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <div data-rv className="rv rounded-[28px] border-2 border-dashed border-rule-strong p-7 sm:p-9">
            <p className="hand text-[1.75rem] text-ink-3">{tl.vsOther}</p>
            <dl className="mt-4 divide-y-2 divide-rule">
              {tl.vs.map(([topic, other]) => (
                <div key={topic} className="py-4">
                  <dt className="text-[13px] font-bold text-ink-3">{topic}</dt>
                  <dd className="mt-1 text-[1.0625rem] text-ink-2">{other}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div data-rv className="rv ground ground-orange rounded-[28px] p-7 sm:p-9" style={{ transitionDelay: "120ms" }}>
            <p className="hand text-[1.75rem]">{tl.vsUs}</p>
            <dl className="mt-4 divide-y-2 divide-white/25">
              {tl.vs.map(([topic, , us]) => (
                <div key={topic} className="py-4">
                  <dt className="text-[13px] font-bold">{topic}</dt>
                  <dd className="mt-1 text-[1.0625rem] font-bold">{us}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ───── Mimari ───── */}
      <section className={`${wrap} pb-20 sm:pb-28`}>
        <h2 data-rv className="rv display">{tl.stackTitle}</h2>
        <p data-rv className="rv mt-5 max-w-[56ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.stackLede}</p>
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {tl.stack.map((col, ci) => (
            <div key={col.where} data-rv className={`rv rounded-[28px] p-7 ${STACK_GROUND[ci]}`} style={{ transitionDelay: `${ci * 110}ms` }}>
              <p className="hand text-[2rem]">{col.where}</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {col.parts.map(([name, what]) => (
                  <li key={name} className="rounded-[18px] bg-black px-5 py-4 text-white">
                    <p className="text-[1.0625rem] font-extrabold">{name}</p>
                    <p className="mt-0.5 text-[14.5px] text-white/70">{what}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* ───── Kapı ───── */}
      <section data-chapter className={`${wrap} pb-20`}>
        <div data-rv="gate" className="rv ground ground-orange relative overflow-hidden rounded-[36px] p-7 sm:p-12">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
            <div>
              <h2 className="display max-w-[14ch]">{tt.gateTitle}</h2>
              <p className="mt-6 max-w-[44ch] text-[1.125rem] leading-relaxed font-semibold">{tt.gateBody}</p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void enter()} disabled={connecting} className={`${pill} bg-black text-white hover:bg-white hover:text-black disabled:opacity-70`}>
                  {connecting && <Spinner />}
                  {address ? tt.gateContinue : tt.gateConnect}
                </button>
                <Link href="/app" onClick={markSeen} className={`${pill} border-2 border-white text-white hover:bg-white hover:text-orange-deep`}>
                  {tt.gateBrowse}
                </Link>
              </div>
              <p className="mt-5 text-sm font-semibold">{tt.gateWallets}</p>
            </div>
            <div className="rounded-[24px] bg-black p-6 text-cream sm:p-7">
              <h3 className="hand text-[1.75rem] text-sun">{tt.honestTitle}</h3>
              <ul className="mt-3 space-y-3 text-[1rem] leading-relaxed">
                {tt.honest.map((h) => (
                  <li key={h} className="flex gap-3">
                    <span aria-hidden className="mt-[0.62em] size-1.5 shrink-0 rounded-full bg-sun" />
                    {h}
                  </li>
                ))}
              </ul>
              <Guardian className="mt-6 ml-auto h-auto w-24 text-white sm:w-28" />
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t-2 border-rule">
        <div className={`${wrap} flex flex-wrap items-center gap-x-8 gap-y-4 pt-8 pb-28 text-[14px] font-bold`}>
          <Lockup className="h-8 w-auto" />
          <span className="ml-auto text-ink-3">Stellar testnet</span>
          <Link href="/stats" className="link-u">{t.navStats}</Link>
          <p className="w-full text-[13px] font-medium text-ink-3">{tl.footNote}</p>
        </div>
      </footer>

      <ChapterDock lang={lang} address={address} connecting={connecting} onEnter={() => void enter()} onLeave={markSeen} />
    </div>
  );
}
