"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Act } from "./act";
import { Lockup } from "./brand";
import { ChapterDock } from "./chapter-dock";
import { Devices } from "./devices";
import { DoorScene } from "./door-scene";
import { FilmProvider, knock, useFilm, useGuest } from "./film/provider";
import { RULES, setRule, setWallet, storyOk, useStory, WALLETS } from "./film/story";
import { Guardian } from "./guardian";
import { LangSwitch } from "./header";
import { useReveal } from "./use-reveal";

/*
  Ana sayfa, aynı zamanda ilk gelenin gördüğü tur ve ürünün oynanabilir bir provası. Baştan sona tek bir
  olay anlatılır: cumartesi akşamı bir konser var, kulis davetinin linki herkesin elinde; kapının
  şifresini kim görecek? Sonucu ziyaretçi belirler: açılışta kapının kuralını ve kendi cüzdanını seçer,
  bu seçim (film/story.ts) sonraki her perdeyi değiştirir. Dört bölüm `data-chapter` taşır: kapı, üç
  cümlelik fikir (act.tsx), iki ekran ve onun son perdesi olan "sıra sende" kartı (devices.tsx,
  invite-card.tsx). Kartın düğmesi oluşturma ekranını aynı başlık ve kuralla açar. Altta kısa bir güven
  bloğu kalır; ayrıntılı anlatım (sırrın yolculuğu, terminal, karşılaştırma, mimari) `/how` sayfasındadır.
  Gezinti chapter-dock.tsx'tedir. Görünür olan her `[data-rv]` öğesi `.on` alır (globals.css `.rv`).
  `/` her zaman bu açılış sayfasını gösterir; link oluşturma çalışma alanı `/app` altındadır.

  Sayfanın arkasında üç boyutlu bir film oynar (film/provider.tsx). Filmin göründüğü üç bölüm `data-shot`
  taşır ve saydamdır: açılış, fikir, iki ekran; sahneler birbirine kesmeden geçer. Güven bloğu
  `bg-paper` ile filmi örter. Film yoksa (WebGL yok ya da "hareketi azalt") aynı bölümler iki boyutlu
  çizimlerine döner; seçimler orada da geçerlidir.
*/

const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";
const FACT_GROUND = ["bg-orange text-white", "bg-lilac text-black", "bg-sun text-black"] as const;

export function Landing({ lang }: { lang: Lang }) {
  return (
    <div className="ground-black relative isolate bg-paper text-ink">
      <FilmProvider lang={lang}>
        <Tour lang={lang} />
      </FilmProvider>
    </div>
  );
}

/**
  Kapıyı kur ve dene. Ziyaretçi kuralı ve kendi cüzdanını seçer; film oynuyorsa leylak bir silüet meydana
  düşer ve kararı korumalar verir, oynamıyorsa sonuç doğrudan yazılır. Kural değişince seçili cüzdan
  kapıya yeniden gider. Seçim sayfanın geri kalanında hatırlanır.
*/
function TryDoor({ lang, className }: { lang: Lang; className: string }) {
  const tl = dicts[lang].land;
  const guest = useGuest();
  const story = useStory();
  const busy = !!guest?.busy;
  /** Fedainin verdiği karar; fedai yoksa (film oynamıyor ya da henüz hazır değil) kararı seçimin kendisi söyler. */
  const ok = guest ? guest.ok : story.bal === null ? undefined : storyOk(story);
  const bal = guest ? guest.bal : story.bal;
  /** Film oynuyorsa sahne bir meydandır: tutup sürükleme, korumalar ve kapak ancak orada anlatılır. */
  const plaza = useFilm() === "3d";
  const said = ok === undefined || bal == null ? (plaza ? tl.plaza.hint : tl.tryHint) : ok === null ? (plaza ? tl.plaza.wait : tl.tryWait) : ok ? tl.tryYes(bal) : (plaza ? tl.plaza.no : tl.tryNo)(bal, story.min);
  const chip = "h-9 rounded-full px-3 font-mono text-[12.5px] font-bold whitespace-nowrap transition-[background-color,color,scale,opacity] duration-150 active:scale-95 disabled:opacity-65 sm:px-3.5";
  const row = "flex items-center justify-center gap-2 max-md:justify-between max-md:w-full max-sm:flex-col max-sm:items-stretch max-sm:gap-1";
  const group = "flex gap-1.5 max-sm:[&>*]:flex-1";
  const label = "text-[12.5px] font-bold whitespace-nowrap text-ink-2 max-sm:px-1 max-sm:text-left";
  return (
    <div data-stage-foot className={`flex flex-col items-center gap-2.5 ${className}`}>
      <p className="sr-only">{(plaza ? tl.plaza.alt : tl.sceneAlt)(story.min)}</p>
      <div className="flex flex-col items-center gap-2 rounded-[22px] border border-black/12 bg-white/75 p-2.5 shadow-[0_10px_30px_-14px_rgb(14_14_16/0.14)] backdrop-blur-md md:flex-row md:gap-4 md:rounded-full md:px-4 md:py-2 max-md:w-full max-md:max-w-[26rem]">
        <div className={row}>
          <span className={label}>{tl.ruleLabel}</span>
          <div role="group" aria-label={tl.ruleLabel} className={group}>
            {RULES.map((min) => (
              <button
                key={min}
                type="button"
                aria-pressed={min === story.min}
                aria-label={tl.ruleAria(min)}
                disabled={busy}
                onClick={() => {
                  setRule(min);
                  if (story.bal !== null) knock(story.bal);
                }}
                className={`${chip} ${min === story.min ? "bg-orange text-white" : "bg-black/[0.06] text-ink-2 hover:bg-black/10 hover:text-ink"}`}
              >
                {tl.ruleOpt(min)}
              </button>
            ))}
          </div>
        </div>
        <span aria-hidden className="hidden h-5 w-px bg-black/12 md:block" />
        <div className={row}>
          <span className={label}>{tl.walletLabel}</span>
          <div role="group" aria-label={tl.walletLabel} className={group}>
            {WALLETS.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={w === story.bal}
                disabled={busy}
                onClick={() => {
                  setWallet(w);
                  knock(w);
                }}
                className={`${chip} ${w === story.bal ? "bg-ink text-white" : "bg-lilac/45 text-ink hover:bg-lilac/70"}`}
              >
                {w} XLM
              </button>
            ))}
          </div>
        </div>
      </div>
      <p aria-live="polite" className={`min-h-[1.6em] max-w-[36rem] px-2 text-center text-[13.5px] leading-snug font-bold ${ok === false ? "text-[#b4233c]" : ok ? "text-[#156d42]" : "text-ink-2"}`}>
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
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => track("tour_view"), []);
  useReveal(root);

  return (
    <div ref={root}>
      {/* ───── Açılış: ortalı üst başlık ve kontroller, altta boydan boya yatay avlu sahnesi ───── */}
      <div data-shot="hero" className={`ground-cream flex min-h-svh flex-col text-ink ${film ? "bg-transparent" : "bg-[#efe7da]"}`}>
        <header className={`${wrap} flex h-[68px] items-center gap-3 sm:h-[76px] sm:gap-5`}>
          <Link href="/" aria-label="itarel" className="rounded-md text-ink">
            <Lockup className="h-7 w-auto md:h-9" />
          </Link>
          <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-black/[0.06] p-1 whitespace-nowrap min-[880px]:flex">
            <Link href="/how" className="rounded-full px-4 py-1.5 text-[14.5px] font-bold text-ink-2 transition-colors hover:text-ink">
              {t.navHow}
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LangSwitch lang={lang} className="bg-black/[0.06] text-ink-2 hover:bg-black/10 hover:text-ink" />
            <Link href="/app" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[14.5px] font-bold whitespace-nowrap text-cream transition-[opacity,scale] duration-150 hover:opacity-90 active:scale-[0.97] sm:h-11 sm:px-5 sm:text-[15px]">
              <span className="sm:hidden">{t.navOpenShort}</span>
              <span className="max-sm:hidden">{t.navOpen}</span>
              <span aria-hidden className="max-sm:hidden">↗</span>
            </Link>
          </div>
        </header>

        <section data-chapter className="flex flex-1 flex-col">
          <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center px-5 pt-1 text-center sm:pt-2 md:px-10">
            <span className="rise inline-flex items-center gap-2 rounded-full border border-black/10 bg-black/[0.05] px-3.5 py-1 font-mono text-[12px] font-semibold tracking-[0.04em] text-ink-2">
              <span aria-hidden className="live-dot size-1.5 rounded-full bg-orange" />
              Stellar testnet
            </span>
            <h1 className="font-serif mt-2.5 text-[clamp(2.35rem,11vw,3.5rem)] leading-[0.94] tracking-[-0.045em] text-ink sm:text-[clamp(2.75rem,5.2vw,4.35rem)]">
              {tt.hookTitle.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-[0.08em]">
                  <span className="line-up block" style={{ animationDelay: `${i * 110}ms` }}>
                    {line}
                  </span>
                </span>
              ))}
            </h1>
            <p className="rise mt-2.5 max-w-[54ch] text-balance text-[clamp(0.95rem,1.2vw,1.125rem)] leading-[1.42] text-ink-2 [animation-delay:240ms]">{tl.heroBody}</p>
            <div className="rise mt-3.5 flex flex-wrap items-center justify-center gap-2.5 [animation-delay:300ms]">
              <Link href="/app#lock" className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-bold text-cream shadow-[0_10px_24px_-12px_rgb(14_14_16/0.45)] transition-[opacity,scale] duration-150 hover:opacity-90 active:scale-[0.97]">
                {tl.dockLock}
                <span aria-hidden>↗</span>
              </Link>
              <a href="#story" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-black/15 bg-white/65 px-5 text-[15px] font-bold text-ink transition-[background-color,scale] duration-150 hover:bg-white active:scale-[0.97]">
                {t.navHow}
              </a>
            </div>
            <TryDoor lang={lang} className={`z-10 mt-3.5 w-full ${mode === "pending" ? "invisible" : ""}`} />
          </div>
          {film ? (
            <div data-stage className="mx-auto min-h-[42svh] w-full max-w-[1600px] flex-1 sm:min-h-[48svh]" />
          ) : (
            <div className="rise mx-auto w-full max-w-[920px] px-5 pb-10 pt-4 [animation-delay:200ms]">
              <DoorScene lang={lang} />
            </div>
          )}
        </section>
      </div>

      {/* ───── Fikir: üç cümle, parçacıklara dağılıp toplanan fedai ───── */}
      <Act lang={lang} />

      {/* ───── İki ekran: dizüstünde yazılır, link telefona uçar, ziyaretçi açmayı dener; sonra kart ───── */}
      <Devices lang={lang} />

      <div className="bg-paper pt-16 sm:pt-24">
        {/* ───── Güven: üç sayı ve açık konuşma; ayrıntısı /how sayfasında ───── */}
        <section className={`${wrap} pb-16 sm:pb-24`}>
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

      <footer className="relative border-t-2 border-rule bg-paper">
        <div className={`${wrap} flex flex-wrap items-center gap-x-8 gap-y-4 py-8 text-[14px] font-bold`}>
          <Lockup className="h-8 w-auto" />
          <span className="ml-auto text-ink-3">Stellar testnet</span>
          <Link href="/how" className="link-u">{t.navHow}</Link>
          <Link href="/stats" className="link-u">{t.navStats}</Link>
          <p className="w-full text-[13px] font-medium text-ink-3">{tl.footNote}</p>
        </div>
      </footer>

      <ChapterDock lang={lang} />
    </div>
  );
}
