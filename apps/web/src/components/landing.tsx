"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { dicts, TOUR_COOKIE, type Lang } from "@/lib/i18n";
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
  Çalışma alanına geçen ziyaretçi bir daha `/`de karşılanmaz (src/proxy.ts); `/?tour=1` yeniden açar.

  Sayfanın arkasında üç boyutlu bir film oynar (film/provider.tsx). Filmin göründüğü üç bölüm `data-shot`
  taşır ve saydamdır: açılış, fikir, iki ekran; sahneler birbirine kesmeden geçer. Güven bloğu
  `bg-paper` ile filmi örter. Film yoksa (WebGL yok ya da "hareketi azalt") aynı bölümler iki boyutlu
  çizimlerine döner; seçimler orada da geçerlidir.
*/
const markSeen = () => {
  document.cookie = `${TOUR_COOKIE}=done; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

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
  const chip = "h-10 rounded-full px-3 font-mono text-[13px] font-bold whitespace-nowrap transition-[background-color,color,scale,opacity] duration-150 active:scale-95 disabled:opacity-45 sm:px-3.5";
  /** Panel darsa (telefon, dar sütun) etiket üstte durur, üç seçenek satırı eşit paylaşır. */
  const row = "flex items-center justify-between gap-3 @max-[27rem]:flex-col @max-[27rem]:items-stretch @max-[27rem]:gap-1";
  const group = "flex gap-1.5 @max-[27rem]:[&>*]:flex-1";
  const label = "text-[13px] font-bold whitespace-nowrap text-ink-3 @max-[27rem]:px-1 @max-[27rem]:text-[12px]";
  return (
    <div data-stage-foot className={`@container flex flex-col items-start gap-2 ${className}`}>
      <p className="sr-only">{(plaza ? tl.plaza.alt : tl.sceneAlt)(story.min)}</p>
      <div className="flex w-full max-w-[27rem] flex-col gap-2 rounded-[24px] border-2 border-rule-strong bg-paper-2/85 p-3 backdrop-blur @min-[27rem]:p-2.5 @min-[27rem]:pl-4">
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
                className={`${chip} ${min === story.min ? "bg-orange text-white" : "bg-paper-3 text-ink-2 hover:text-ink"}`}
              >
                {tl.ruleOpt(min)}
              </button>
            ))}
          </div>
        </div>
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
                className={`${chip} ${w === story.bal ? "bg-white text-black" : "bg-lilac text-black hover:bg-white"}`}
              >
                {w} XLM
              </button>
            ))}
          </div>
        </div>
      </div>
      <p aria-live="polite" className={`min-h-[2.8em] max-w-[27rem] px-1 text-[13.5px] leading-snug font-bold ${ok === false ? "text-pink" : ok ? "text-sun" : "text-ink-2"}`}>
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
      {/* ───── Açılış: başlık, hikâyenin sorusu, kuralı ve cüzdanı seçilen kapı ───── */}
      <div data-shot="hero" className={film ? "flex min-h-svh flex-col" : undefined}>
        <header className={`${wrap} flex h-[72px] items-center gap-3 sm:h-[84px] sm:gap-5`}>
          <Link href="/?tour=1" aria-label="itarel" className="rounded-md">
            <Lockup className="h-8 w-auto md:h-10" />
          </Link>
          <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-paper-2 p-1.5 whitespace-nowrap min-[880px]:flex">
            <Link href="/how" className="rounded-full px-4 py-2 text-[15px] font-bold text-ink-3 transition-colors hover:text-ink">
              {t.navHow}
            </Link>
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

        {/* Geniş ekranda metin ve seçimler solda, meydan sağda durur. Dar ekranda meydan üstte kalır,
            seçimler onun alt kenarına biner (film kadrajı onların üstüne sığdırır), metin altta. */}
        <section data-chapter className={`${wrap} grid flex-1 pb-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:gap-10 lg:pt-6 lg:pb-12 ${film ? "gap-6 pt-0 max-lg:grid-rows-[minmax(0,1fr)_auto]" : "items-center gap-x-14 pt-8"}`}>
          <div className="max-lg:contents">
            <div className={film ? "max-lg:row-start-2" : undefined}>
              <h1 className="font-serif text-[clamp(2.75rem,14vw,3.75rem)] leading-[0.9] tracking-[-0.06em] sm:text-[clamp(3.25rem,5.6vw,5.5rem)] sm:whitespace-nowrap">
                {tt.hookTitle.map((line, i) => (
                  <span key={line} className="block overflow-hidden pb-[0.1em]">
                    <span className="line-up block" style={{ animationDelay: `${i * 110}ms` }}>
                      {line}
                    </span>
                  </span>
                ))}
              </h1>
              <p className="rise mt-5 max-w-[34ch] text-[clamp(1.0625rem,1.5vw,1.375rem)] leading-[1.45] text-ink-2 [animation-delay:260ms] sm:mt-7">{tl.heroBody}</p>
            </div>
            <TryDoor lang={lang} className={`${mode === "pending" ? "invisible" : ""} ${film ? "z-10 max-lg:col-start-1 max-lg:row-start-1 max-lg:self-end lg:mt-9" : "mt-8 max-lg:mb-10"}`} />
          </div>
          {film ? (
            <div data-stage className="min-h-[40svh] max-lg:col-start-1 max-lg:row-start-1 lg:h-full lg:min-h-[460px]" />
          ) : (
            <div className="rise [animation-delay:200ms]">
              <DoorScene lang={lang} />
            </div>
          )}
        </section>
      </div>

      {/* ───── Fikir: üç cümle, parçacıklara dağılıp toplanan fedai ───── */}
      <Act lang={lang} />

      {/* ───── İki ekran: dizüstünde yazılır, link telefona uçar, ziyaretçi açmayı dener; sonra kart ───── */}
      <Devices lang={lang} onLeave={markSeen} />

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

      <ChapterDock lang={lang} onLeave={markSeen} />
    </div>
  );
}
