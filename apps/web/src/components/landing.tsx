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
import { FilmProvider, knock, useFilm, useGuest } from "./film/provider";
import { Guardian } from "./guardian";
import { LangSwitch } from "./header";
import { Spinner } from "./ui";
import { useReveal } from "./use-reveal";
import { useWallet } from "./wallet";

/*
  Ana sayfa, aynı zamanda ilk gelenin gördüğü tur. Koyu zemin, üstünde markanın turuncusu ve canlı
  ikincil renkler (leylak, güneş, mavi, pembe). Altı bölüm, her biri `data-chapter` taşır: kapı sahneli
  açılış, üç cümlelik fikir (act.tsx), iki ekran (devices.tsx), ne kilitlenir (şifre alanı ve kullanım
  kartları), güven (üç sayı ve açık konuşma), kapı. Baştan sona tek bir örnek anlatılır: destekçilere
  özel bir not, 100 XLM kuralı. Ayrıntılı anlatım (sırrın yolculuğu, terminal, karşılaştırma, mimari)
  `/how` sayfasındadır. Gezinti chapter-dock.tsx'tedir. Görünür olan her `[data-rv]` öğesi `.on` alır
  (globals.css `.rv`). Çalışma alanına geçen ziyaretçi bir daha `/`de karşılanmaz (src/proxy.ts);
  `/?tour=1` yeniden açar.

  Sayfanın arkasında üç boyutlu bir film oynar (film/provider.tsx). Filmin göründüğü dört bölüm
  `data-shot` taşır ve saydamdır: açılış, fikir, iki ekran, kapı. Aradaki bölümler `bg-paper` ile filmi
  örter. Film yoksa (WebGL yok ya da "hareketi azalt") aynı bölümler iki boyutlu çizimlerine döner.
*/
const markSeen = () => {
  document.cookie = `${TOUR_COOKIE}=done; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

const pill = "inline-flex h-14 items-center justify-center gap-2 rounded-full px-7 text-[1.0625rem] font-bold transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97]";
const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";
/** Kahramandaki iki düğme telefonda tek satıra sığsın diye küçülür. */
const heroPill = "max-sm:h-12 max-sm:px-5 max-sm:text-[15px]";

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

const FACT_GROUND = ["bg-orange text-white", "bg-lilac text-black", "bg-sun text-black"] as const;
/** Ziyaretçinin kapıya gönderebildiği bakiyeler: biri kuralın altında, biri tam sınırda, biri üstünde. */
const TRY = [12, 100, 250] as const;

export function Landing({ lang }: { lang: Lang }) {
  return (
    <div className="ground-black relative isolate bg-paper text-ink">
      <FilmProvider lang={lang}>
        <Tour lang={lang} />
      </FilmProvider>
    </div>
  );
}

/** Kapıyı dene: kural ve üç bakiye. Seçilen bakiyeyle leylak bir cüzdan kapıya düşer, fedai kararını verir. */
function TryDoor({ lang }: { lang: Lang }) {
  const tl = dicts[lang].land;
  const guest = useGuest();
  const said = !guest ? "" : guest.ok === null ? tl.tryWait : guest.ok ? tl.tryYes(guest.bal) : tl.tryNo(guest.bal);
  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 lg:bottom-[3%] lg:items-end">
      <p className="sr-only">{tl.sceneAlt}</p>
      <div className="flex max-w-full flex-col gap-2 rounded-[22px] border-2 border-rule-strong bg-paper-2/85 p-2.5 pl-4 backdrop-blur">
        <p className="flex items-center gap-2 pr-2 text-[13.5px] font-bold">
          <span aria-hidden className="live-dot size-2 shrink-0 rounded-full bg-orange" />
          {tl.sceneRule}
        </p>
        <div role="group" aria-label={tl.tryLabel} className="flex items-center gap-1.5">
          <span aria-hidden className="mr-1 text-[13px] font-bold text-ink-3 max-sm:hidden">{tl.tryLabel}</span>
          {TRY.map((bal) => (
            <button key={bal} type="button" disabled={guest?.busy} onClick={() => knock(bal)} className="h-9 rounded-full bg-lilac px-3 font-mono text-[13px] font-bold whitespace-nowrap text-black transition-[background-color,scale,opacity] duration-150 hover:bg-white active:scale-95 disabled:opacity-45">
              {bal} XLM
            </button>
          ))}
        </div>
      </div>
      <p aria-live="polite" className={`min-h-[1.4em] px-1 text-[13.5px] font-bold ${guest?.ok === false ? "text-pink" : guest?.ok ? "text-sun" : "text-ink-2"}`}>
        {said}
      </p>
    </div>
  );
}

function Tour({ lang }: { lang: Lang }) {
  const mode = useFilm();
  /** Yerleşim filme göre kurulur; film olmayacağı anlaşılınca iki boyutlu düzene dönülür. */
  const film = mode !== "2d";
  const t = dicts[lang];
  const tl = t.land;
  const tt = t.tour;
  const router = useRouter();
  const { address, connecting, connect } = useWallet();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => track("tour_view"), []);
  useReveal(root, (el) => {
    if (el.dataset.rv === "gate") track("tour_gate");
  });

  const enter = async () => {
    markSeen();
    if (address || (await connect())) router.push("/app");
  };

  return (
    <div ref={root}>
      {/* ───── Açılış: kısa başlık, iki düğme, denenebilir kapı ───── */}
      <div data-shot="hero" className={film ? "flex min-h-svh flex-col" : undefined}>
        <header className={`${wrap} flex h-[72px] items-center gap-3 sm:h-[84px] sm:gap-5`}>
          <Link href="/?tour=1" aria-label="itarel" className="rounded-md">
            <Lockup className="h-8 w-auto md:h-10" />
          </Link>
          <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-paper-2 p-1.5 whitespace-nowrap min-[880px]:flex">
            <Link href="/how" className="rounded-full px-4 py-2 text-[15px] font-bold text-ink-3 transition-colors hover:text-ink">
              {t.navHow}
            </Link>
            <a href="#uses" className="rounded-full px-4 py-2 text-[15px] font-bold text-ink-3 transition-colors hover:text-ink">
              {t.navUses}
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LangSwitch lang={lang} />
            <Link href="/app" onClick={markSeen} className="inline-flex h-11 items-center gap-1.5 rounded-full border-2 border-rule-strong px-4 text-[15px] font-bold whitespace-nowrap text-ink transition-[border-color,scale] duration-150 hover:border-ink active:scale-[0.97] sm:px-5">
              <span className="sm:hidden">{t.navOpenShort}</span>
              <span className="max-sm:hidden">{t.navOpen}</span>
              <span aria-hidden className="max-sm:hidden">↗</span>
            </Link>
          </div>
        </header>

        <section data-chapter className={`${wrap} grid flex-1 pb-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-16 lg:pt-6 lg:pb-16 ${film ? "gap-6 pt-0 max-lg:grid-rows-[minmax(0,1fr)_auto]" : "items-center gap-14 pt-8"}`}>
          <div>
            <h1 className="font-serif text-[clamp(2.75rem,14vw,3.75rem)] leading-[0.9] tracking-[-0.06em] sm:text-[clamp(4rem,7.4vw,7.25rem)]">
              {tt.hookTitle.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-[0.1em]">
                  <span className="line-up block" style={{ animationDelay: `${i * 110}ms` }}>
                    {line}
                  </span>
                </span>
              ))}
            </h1>
            <p className="rise mt-5 max-w-[32ch] text-[clamp(1.0625rem,1.5vw,1.375rem)] leading-[1.45] text-ink-2 [animation-delay:260ms] sm:mt-7">{tt.hookBody}</p>
            <div className="rise mt-7 flex flex-wrap gap-3 [animation-delay:340ms] sm:mt-9">
              <Link href="/app#lock" onClick={markSeen} className={`${pill} ${heroPill} bg-seal text-seal-ink hover:bg-white hover:text-black`}>
                {tl.heroCta}
              </Link>
              <a href="#story" className={`${pill} ${heroPill} border-2 border-rule-strong text-ink hover:border-ink`}>
                {tl.heroHow}
              </a>
            </div>
          </div>
          {film ? (
            <div data-stage className="relative order-first min-h-[36svh] lg:order-none lg:h-full lg:min-h-[460px]">{mode === "3d" && <TryDoor lang={lang} />}</div>
          ) : (
            <div className="rise [animation-delay:200ms]">
              <DoorScene lang={lang} />
            </div>
          )}
        </section>
      </div>

      {/* ───── Fikir: üç cümle, parçacıklara dağılıp toplanan fedai ───── */}
      <Act lang={lang} />

      {/* ───── İki ekran: dizüstünde yazılır, link telefona uçar, telefonda açılır ───── */}
      <Devices lang={lang} />

      <div className="bg-paper">
        {/* ───── Ne kilitlerdin: şifre alanı, akan satırlar, kartlar ───── */}
        <div id="uses" data-chapter>
          <CipherField message={tt.sample} className="flex min-h-[44svh] items-center border-t-2 border-rule-strong">
            <div className={`${wrap} pointer-events-none relative py-14`}>
              <h2 className="display max-w-[12ch]">
                <span className="bg-black box-decoration-clone px-[0.18em] py-[0.04em]">{tt.usesTitle}</span>
              </h2>
              <p className="mt-6 w-fit rounded-full bg-sun px-4 py-2 font-mono text-[13px] font-bold text-black">{tl.fieldHint}</p>
            </div>
          </CipherField>
          <div className="border-y-2 border-rule-strong" aria-hidden>
            {[tl.lines.slice(0, 3), tl.lines.slice(3)].map((row, r) => (
              <div key={r} className="line-row overflow-hidden border-b-2 border-rule-strong py-3 last:border-b-0 sm:py-4" style={{ "--dur": `${r ? 46 : 38}s`, "--dir": r ? "reverse" : "normal" } as CSSProperties}>
                <div className="flex w-max items-center whitespace-nowrap">
                  {[...row, ...row].map(([what, who], n) => (
                    <span key={n} className="flex items-center text-[clamp(2rem,5vw,4.25rem)] leading-none tracking-[-0.045em]">
                      <span className="font-extrabold">{what}</span>
                      <span className={`mx-5 h-[3px] w-14 ${["bg-orange", "bg-lilac", "bg-sun", "bg-blue", "bg-pink", "bg-cream"][(r * 3 + n) % 6]}`} />
                      <span className="mr-14 font-light text-ink-2">{who}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <section className={`${wrap} py-14 sm:py-20`}>
            <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {tt.uses.map(([rule, what], i) => {
                const a = USE_ART[i % USE_ART.length]!;
                return (
                  <li key={rule} data-rv className="rv" style={{ transitionDelay: `${i * 80}ms` }}>
                    <Link href="/app#lock" onClick={markSeen} className="pop flex h-full flex-col overflow-hidden rounded-[28px] border-2 border-rule-strong bg-paper-2">
                      <span aria-hidden className={`pop-art relative block h-40 overflow-hidden ${a.bg} ${a.ink}`}>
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

        {/* ───── Güven: üç sayı ve açık konuşma; ayrıntısı /how sayfasında ───── */}
        <section data-chapter className={`${wrap} pb-16 sm:pb-24`}>
          <div className="grid items-end gap-x-16 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <h2 data-rv className="rv display max-w-[12ch]">
              {tl.trustTitle}
            </h2>
            <div data-rv className="rv">
              <p className="max-w-[52ch] text-[1.125rem] leading-relaxed text-ink-2">{tl.trustLede}</p>
              <Link href="/how" className="link-u mt-4 inline-block text-[1.0625rem] font-bold text-seal-text">
                {tl.trustMore}
              </Link>
            </div>
          </div>
          <dl className="mt-10 grid gap-4 sm:grid-cols-3">
            {tl.facts.map(([n, what], i) => (
              <div key={what} data-rv className={`rv flex flex-col-reverse justify-end rounded-[28px] p-6 sm:p-7 ${FACT_GROUND[i]}`} style={{ transitionDelay: `${i * 90}ms` }}>
                <dt className="mt-2 text-[1.0625rem] leading-snug font-bold">{what}</dt>
                <dd className="text-[clamp(3.5rem,7vw,6rem)] leading-none font-extrabold tracking-[-0.05em]">{n}</dd>
              </div>
            ))}
          </dl>
          <div data-rv className="rv mt-4 rounded-[28px] border-2 border-rule-strong bg-paper-2 p-6 sm:p-8">
            <div className="flex items-end justify-between gap-6">
              <h3 className="hand text-[2.25rem] leading-none text-sun">{tt.honestTitle}</h3>
              <Guardian className="-mb-2 h-auto w-16 shrink-0 text-ink sm:w-20" />
            </div>
            <ul className="mt-5 grid gap-x-10 gap-y-3 border-t-2 border-rule pt-5 text-[1rem] leading-relaxed text-ink-2 lg:grid-cols-3">
              {tt.honest.map((h) => (
                <li key={h} className="flex gap-3">
                  <span aria-hidden className="mt-[0.62em] size-1.5 shrink-0 rounded-full bg-sun" />
                  {h}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* ───── Kapı: film oynarken ardına kadar açık kapının önünde, yoksa turuncu blokta ───── */}
      <section data-chapter data-shot="finale" className={film ? "relative flex min-h-svh items-start pt-16 pb-20 lg:items-center lg:pt-0" : `${wrap} pb-20`}>
        <div data-rv="gate" className={film ? `${wrap} rv` : "rv ground ground-orange relative overflow-hidden rounded-[36px] p-7 sm:p-12"}>
          <div className={film ? undefined : "grid items-end gap-12 lg:grid-cols-[minmax(0,1.4fr)_auto]"}>
            <div>
              <h2 className={`display ${film ? "max-w-[11ch]" : "max-w-[14ch]"}`}>{tt.gateTitle}</h2>
              <p className={`mt-6 max-w-[40ch] text-[1.125rem] leading-relaxed ${film ? "text-ink-2" : "font-semibold"}`}>{tt.gateBody}</p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void enter()} disabled={connecting} className={`${pill} disabled:opacity-70 ${film ? `${heroPill} bg-seal text-seal-ink hover:bg-white hover:text-black` : "bg-black text-white hover:bg-white hover:text-black"}`}>
                  {connecting && <Spinner />}
                  {address ? tt.gateContinue : tt.gateConnect}
                </button>
                <Link href="/app" onClick={markSeen} className={`${pill} border-2 ${film ? `${heroPill} border-rule-strong bg-paper/60 text-ink backdrop-blur hover:border-ink` : "border-white text-white hover:bg-white hover:text-orange-deep"}`}>
                  {tt.gateBrowse}
                </Link>
              </div>
              <p className={`mt-5 text-sm font-semibold ${film ? "text-ink-3" : ""}`}>{tt.gateWallets}</p>
            </div>
            {!film && <Guardian className="hidden h-auto w-44 text-white lg:block" />}
          </div>
        </div>
      </section>

      <footer className="relative border-t-2 border-rule bg-paper">
        <div className={`${wrap} flex flex-wrap items-center gap-x-8 gap-y-4 py-8 text-[14px] font-bold`}>
          <Lockup className="h-8 w-auto" />
          <span className="ml-auto text-ink-3">Stellar testnet</span>
          <Link href="/how" className="link-u">{t.navHow}</Link>
          <Link href="/stats" className="link-u">{t.navStats}</Link>
          <p className="w-full text-[13px] font-medium text-ink-3">{tl.footNote}</p>
        </div>
      </footer>

      <ChapterDock lang={lang} onLeave={markSeen} />
    </div>
  );
}
