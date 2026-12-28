"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Lockup } from "./brand";
import { ChapterDock } from "./chapter-dock";
import { Devices } from "./devices";
import { DoorScene } from "./door-scene";
import { StoryFlow } from "./story-flow";
import { VaultArchitecture } from "./vault-architecture";
import { FilmProvider, knock, useFilm, useGuest } from "./film/provider";
import { RULES, setRule, setWallet, storyOk, useStory, WALLETS } from "./film/story";
import { HoldersFeed } from "./holders-feed";
import { LangSwitch } from "./header";
import { useReveal } from "./use-reveal";

/*
  Token toplulukları sayfası (`/communities`): bu kitlenin turu ve linklerin oynanabilir bir provası. Baştan sona tek bir
  olay anlatılır: hayali FERN topluluğu 2. sezon planını sahiplerine gönderir; link herkesin elinde,
  içini kim görecek? Sonucu ziyaretçi belirler: açılışta kapının kuralını ve kendi cüzdanını seçer,
  bu seçim (film/story.ts) sonraki her perdeyi değiştirir. Dört bölüm `data-chapter` taşır: kapı,
  cüzdan ve davet (story-flow.tsx), iki ekran ve onun son perdesi olan "sıra sende" kartı (devices.tsx,
  invite-card.tsx). Kartın düğmesi oluşturma ekranını aynı başlık ve kuralla açar. Ardından bir topluluk
  kanalı (holders-feed.tsx) neler gönderilebileceğini gösterir, altta kısa bir güven bloğu kalır; ayrıntılı anlatım (sırrın yolculuğu, terminal, karşılaştırma, mimari) `/how` sayfasındadır.
  Gezinti chapter-dock.tsx'tedir. Görünür olan her `[data-rv]` öğesi `.on` alır (globals.css `.rv`).
  Ana sayfa components/home altındadır; link oluşturma çalışma alanı `/app` adresindedir.

  Sayfanın arkasında üç boyutlu bir film oynar (film/provider.tsx). Filmin göründüğü üç bölüm `data-shot`
  taşır ve saydamdır: açılış, fikir, iki ekran; sahneler birbirine kesmeden geçer. Teknik bölüm
  siyah zeminle filmi örter. Film yoksa (WebGL yok ya da "hareketi azalt") aynı bölümler iki boyutlu
  çizimlerine döner; seçimler orada da geçerlidir.
*/

const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";

export function Landing({ lang }: { lang: Lang }) {
  return (
    // Kendi katmanını kurmaz: filmin sabit tuvali (-z-10) kök düzendeki imzanın da arkasında kalmalı.
    <div className="ground-black text-ink">
      <FilmProvider lang={lang}>
        <Tour lang={lang} />
      </FilmProvider>
    </div>
  );
}

/**
  Kapıyı dene: kural ve cüzdan aynı çubukta seçilir. Film oynuyorsa seçilen cüzdan meydana düşer ve
  kararı bekçi verir, oynamıyorsa sonuç doğrudan yazılır. Kural değişince seçili cüzdan kapıya yeniden
  gider. Seçim sayfanın geri kalanında hatırlanır.
*/
function TryDoor({ lang, className }: { lang: Lang; className: string }) {
  const tl = dicts[lang].land;
  const guest = useGuest();
  const story = useStory();
  const busy = !!guest?.busy;
  const ok = guest ? guest.ok : story.bal === null ? undefined : storyOk(story);
  const bal = guest ? guest.bal : story.bal;
  const plaza = useFilm() === "3d";

  let said: string;
  if (guest?.event && guest.label) said = (guest.event === "smuggle_caught" ? tl.plaza.caught : tl.plaza.cleared)(guest.label);
  else if (ok === undefined || bal === null) said = plaza ? tl.plaza.hint : tl.tryHint;
  else if (ok === null) said = plaza ? tl.plaza.wait : tl.tryWait;
  else said = ok ? tl.tryYes(bal) : (plaza ? tl.plaza.no : tl.tryNo)(bal, story.min);

  const chip = "h-10 rounded-full px-3 text-[13px] font-bold whitespace-nowrap tabular-nums transition-[background-color,color,scale,opacity] duration-150 active:scale-95 disabled:opacity-60 sm:px-3.5";
  const group = "flex items-center gap-1.5";
  const label = "mr-1 text-[13px] font-bold whitespace-nowrap text-[#fff1e4]";
  const unit = "ml-0.5 text-[13px] font-bold text-[#e5cbb3]/80";
  return (
    <div data-stage-foot className={`relative flex flex-col items-center gap-2 ${className}`}>
      <p className="sr-only">{(plaza ? tl.plaza.alt : tl.sceneAlt)(story.min)}</p>
      <p
        aria-live="polite"
        className={`max-w-[42rem] rounded-full border px-4 py-1.5 text-center text-[13px] leading-snug font-bold text-balance shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)] backdrop-blur-md max-sm:rounded-2xl ${
          ok === false
            ? "border-[#fda4af]/30 bg-[#2a1015]/85 text-[#fecdd3]"
            : ok
              ? "border-[#6ee7b7]/30 bg-[#0d2219]/85 text-[#a7f3d0]"
              : "border-[#ffd3a8]/18 bg-[#150e11]/80 text-[#ffe9d6]"
        }`}
      >
        {said}
      </p>
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-7 gap-y-1.5 rounded-[26px] border border-[#ffd3a8]/20 bg-[#150e11]/85 px-4 py-2 shadow-[0_20px_48px_-14px_rgb(0_0_0/0.72)] backdrop-blur-xl">
        <div role="group" aria-label={tl.ruleLabel} className={group}>
          <span aria-hidden className={label}>{tl.ruleLabel}</span>
          {RULES.map((min) => (
            <button
              key={min}
              type="button"
              aria-label={tl.ruleOpt(min)}
              aria-pressed={min === story.min}
              disabled={busy}
              onClick={() => {
                setRule(min);
                if (story.bal !== null) knock(story.bal);
              }}
              className={`${chip} ${min === story.min ? "bg-orange text-white" : "bg-white/[0.09] text-[#fff1e4] hover:bg-white/[0.18]"}`}
            >
              {min}+
            </button>
          ))}
          <span aria-hidden className={unit}>FERN</span>
        </div>
        <div role="group" aria-label={tl.walletLabel} className={group}>
          <span aria-hidden className={label}>{tl.walletLabel}</span>
          {WALLETS.map((w) => (
            <button
              key={w}
              type="button"
              aria-label={`${w} FERN`}
              aria-pressed={w === story.bal}
              disabled={busy}
              onClick={() => {
                setWallet(w);
                knock(w);
              }}
              className={`${chip} ${w === story.bal ? "bg-lilac text-[#0e0e10]" : "bg-lilac/25 text-[#f0eaff] hover:bg-lilac/40"}`}
            >
              {w}
            </button>
          ))}
          <span aria-hidden className={unit}>FERN</span>
        </div>
      </div>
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
    <div ref={root} className={film ? undefined : "bg-black"}>
      {/* ───── Açılış: Gün Batımı Ormanı — sade, güçlü başlık, açık orta sahne, altta kompakt komut çubuğu + bitiş perdesi ───── */}
      <div data-shot="hero" className={`relative flex flex-col text-[#fff7ee] ${film ? "bg-transparent" : "bg-[#24161b]"}`}>
        <div className="relative flex h-svh min-h-[640px] flex-col">
          <header className={`${wrap} relative z-20 flex h-[68px] items-center gap-3 sm:h-[76px] sm:gap-5`}>
            <Link href="/" aria-label="itarel" className="rounded-md text-[#fff8f0]">
              <Lockup className="h-7 w-auto md:h-9" />
            </Link>
            <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full border border-[#ffd4aa]/16 bg-[#160e12]/55 p-1 whitespace-nowrap backdrop-blur-md min-[880px]:flex">
              <Link href="/how" className="rounded-full px-4 py-1.5 text-[14.5px] font-bold text-[#ffe9d6] transition-colors hover:bg-white/[0.1] hover:text-white">
                {t.navHow}
              </Link>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <LangSwitch lang={lang} className="border border-[#ffd4aa]/16 bg-[#160e12]/55 text-[#ffe9d6] backdrop-blur-md hover:bg-white/[0.14] hover:text-white" />
              <Link href="/app" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#fff6eb] px-4 text-[14.5px] font-extrabold whitespace-nowrap text-[#1a110f] shadow-[0_10px_28px_-10px_rgb(0_0_0/0.55)] transition-[opacity,scale] duration-150 hover:bg-white active:scale-[0.97] sm:h-11 sm:px-5 sm:text-[15px]">
                <span className="sm:hidden">{t.navOpenShort}</span>
                <span className="max-sm:hidden">{t.navOpen}</span>
                <span aria-hidden className="max-sm:hidden">↗</span>
              </Link>
            </div>
          </header>

          <section data-chapter className="relative z-10 flex flex-1 flex-col">
            <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center px-5 pt-1 text-center sm:pt-2 md:px-10">
              <span className="rise inline-flex items-center gap-2 rounded-full border border-[#ffd4aa]/20 bg-[#160e12]/55 px-3 py-0.5 font-mono text-[11.5px] font-semibold tracking-[0.04em] text-[#ffe9d6] backdrop-blur-md">
                <span aria-hidden className="live-dot size-1.5 rounded-full bg-orange" />
                Stellar testnet
              </span>
              <h1 className="font-serif mt-2.5 text-[clamp(2.85rem,11vw,3.8rem)] leading-[0.9] tracking-[-0.045em] text-[#fff8f0] drop-shadow-[0_6px_28px_rgba(24,10,8,0.5)] sm:text-[clamp(3.6rem,6.1vw,5.25rem)]">
                {tt.hookTitle.map((line, i) => (
                  <span key={line} className="block overflow-hidden pb-[0.06em]">
                    <span className="line-up block" style={{ animationDelay: `${i * 110}ms` }}>
                      {line}
                    </span>
                  </span>
                ))}
              </h1>
              <p className="rise mt-2.5 max-w-[64ch] text-balance text-[clamp(0.95rem,1.25vw,1.15rem)] leading-[1.38] font-semibold text-[#ffe9d6]/92 drop-shadow-[0_2px_14px_rgba(24,10,8,0.55)] [animation-delay:220ms]">{tl.heroBody}</p>
              <div className="rise mt-3.5 flex flex-wrap items-center justify-center gap-2.5 [animation-delay:280ms]">
                <Link href="/app#lock" className="inline-flex h-11 items-center gap-2 rounded-full bg-[#fff6eb] px-6 text-[15px] font-extrabold text-[#1a110f] shadow-[0_14px_34px_-10px_rgb(0_0_0/0.55)] transition-[opacity,scale] duration-150 hover:bg-white active:scale-[0.97]">
                  {tl.dockLock}
                  <span aria-hidden>↗</span>
                </Link>
                <a href="#story" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/22 bg-[#160f12]/55 px-5 text-[15px] font-bold text-[#fff6eb] backdrop-blur-md transition-[background-color,scale] duration-150 hover:bg-[#160f12]/78 active:scale-[0.97]">
                  {t.navHow}
                </a>
              </div>
            </div>

            {film ? (
              <>
                <div data-stage className="mx-auto min-h-0 w-full max-w-[1600px] flex-1" />
                <TryDoor lang={lang} className={`z-20 mx-auto w-full max-w-[46rem] px-3 pb-3 sm:px-4 sm:pb-4 ${mode === "pending" ? "invisible" : ""}`} />
              </>
            ) : (
              <div className="rise mx-auto w-full max-w-[920px] px-5 pb-10 pt-4 [animation-delay:200ms]">
                <DoorScene lang={lang} />
                <TryDoor lang={lang} className="z-20 mx-auto mt-6 w-full max-w-[46rem]" />
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Turuncu şeridin içinden çıkan bekçi dizüstünün kapağına iner. */}
      <StoryFlow lang={lang} />

      {/* ───── İki ekran: dizüstünde yazılır, link telefona uçar, ziyaretçi açmayı dener; sonra kart ───── */}
      <Devices lang={lang} />

      <HoldersFeed lang={lang} />

      <VaultArchitecture lang={lang} />

      <ChapterDock lang={lang} />
    </div>
  );
}
