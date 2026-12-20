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
import {
  ROLES,
  RULES,
  SCENARIO_ACCENT,
  SCENARIOS,
  setReqRole,
  setRule,
  setScenario,
  setUnlocked,
  setWallet,
  storyOk,
  useStory,
  WALLETS,
  type Scenario,
} from "./film/story";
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
  const tr = lang === "tr";
  const guest = useGuest();
  const story = useStory();
  const busy = !!guest?.busy;
  const ok = guest ? guest.ok : story.bal === null ? undefined : storyOk(story);
  const bal = guest ? guest.bal : story.bal;
  const plaza = useFilm() === "3d";
  const accent = SCENARIO_ACCENT[story.scenario];

  const tabLabels: Record<Scenario, string> = tr
    ? { holders: "Bakiye", wallets: "VIP Liste", capsule: "Zaman", role: "Rol" }
    : { holders: "Balance", wallets: "Wallet list", capsule: "Time lock", role: "Role" };

  let said: string;
  if (guest?.event === "smuggle_caught") {
    said = tr
      ? `Kaçak yakalandı (${guest.label ?? ""})! Fedai mızrağıyla durdurdu.`
      : `Trespasser caught (${guest.label ?? ""})! The guardian struck them down with its spear.`;
  } else if (guest?.event === "smuggle_ok") {
    said = tr
      ? `Geçiş onaylandı (${guest.label ?? ""})! İç avluda yoluna devam ediyor.`
      : `Cleared (${guest.label ?? ""})! Walking freely across the inner courtyard.`;
  } else if (ok === undefined || bal == null) {
    said = plaza ? tl.plaza.hint : tl.tryHint;
  } else if (ok === null) {
    said = plaza ? tl.plaza.wait : tl.tryWait;
  } else if (story.scenario === "holders") {
    said = ok ? tl.tryYes(bal) : (plaza ? tl.plaza.no : tl.tryNo)(bal, story.min);
  } else if (story.scenario === "wallets") {
    said = ok
      ? (tr ? "Adres VIP listesinde. İç avluya alındı." : "Address is on the VIP list. Welcome inside.")
      : (tr ? "Adres listede yok. Kapıda durduruldu." : "Address isn't on the list. Stopped at the gate.");
  } else if (story.scenario === "capsule") {
    said = ok
      ? (tr ? "Zaman doldu (20:00). Kapı herkese açık." : "It's past 20:00. The gate is open to everyone.")
      : (tr ? "Henüz 19:00. Zaman kilidi açılmadan kimse geçemez." : "Still 19:00. Nobody enters before the unlock time.");
  } else {
    const rName = tr
      ? (story.reqRole === "backstage" ? "Kulis" : "Ekip")
      : (story.reqRole === "backstage" ? "Stage" : "Crew");
    said = ok
      ? (tr ? `${rName} rolü doğrulandı. İç avluya geçti.` : `${rName} role verified. Allowed inside.`)
      : (tr ? `Gerekli rol: ${rName}. Misafir durduruldu.` : `Requires ${rName} role. Guest stopped at the gate.`);
  }

  const tabBtn = "h-8 rounded-full px-3 text-[12px] font-bold whitespace-nowrap transition-[background-color,color,scale] duration-150 active:scale-95";
  const chip = "h-8 rounded-full px-2.5 font-mono text-[12px] font-bold whitespace-nowrap transition-[background-color,color,scale,opacity] duration-150 active:scale-95 disabled:opacity-60 sm:px-3";
  const label = "text-[12px] font-bold whitespace-nowrap text-[#b7c2d9]";

  return (
    <div data-stage-foot className={`flex flex-col items-center gap-2 ${className}`}>
      <p className="sr-only">{(plaza ? tl.plaza.alt : tl.sceneAlt)(story.min)}</p>
      <div className="flex w-full max-w-[46rem] flex-col items-center gap-2 rounded-[22px] border border-white/14 bg-[#0f182a]/76 p-2.5 shadow-[0_18px_42px_-16px_rgb(0_0_0/0.55)] backdrop-blur-md">
        <div role="tablist" aria-label={tr ? "Kural senaryosu" : "Rule scenario"} className="flex flex-wrap justify-center gap-1 rounded-full bg-white/[0.06] p-1">
          {SCENARIOS.map((sc) => {
            const active = story.scenario === sc;
            return (
              <button
                key={sc}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScenario(sc)}
                className={`${tabBtn} ${active ? "text-white shadow-sm" : "text-[#c8d1e3] hover:text-white"}`}
                style={active ? { backgroundColor: SCENARIO_ACCENT[sc] } : undefined}
              >
                {tabLabels[sc]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-1">
          {story.scenario === "holders" && (
            <>
              <div className="flex items-center gap-2 max-sm:flex-col max-sm:gap-1">
                <span className={label}>{tl.ruleLabel}</span>
                <div role="group" aria-label={tl.ruleLabel} className="flex flex-nowrap gap-1.5">
                  {RULES.map((min) => (
                    <button
                      key={min}
                      type="button"
                      aria-pressed={min === story.min}
                      disabled={busy}
                      onClick={() => {
                        setRule(min);
                        if (story.bal !== null) knock(story.bal);
                      }}
                      className={`${chip} ${min === story.min ? "text-white" : "bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14] hover:text-white"}`}
                      style={min === story.min ? { backgroundColor: accent } : undefined}
                    >
                      {tl.ruleOpt(min)}
                    </button>
                  ))}
                </div>
              </div>
              <span aria-hidden className="hidden h-4 w-px bg-white/14 md:block" />
              <div className="flex items-center gap-2 max-sm:flex-col max-sm:gap-1">
                <span className={label}>{tl.walletLabel}</span>
                <div role="group" aria-label={tl.walletLabel} className="flex flex-nowrap gap-1.5">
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
                      className={`${chip} ${w === story.bal ? "bg-lilac text-[#0e0e10]" : "bg-lilac/25 text-[#ebe5ff] hover:bg-lilac/40"}`}
                    >
                      {w} XLM
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {story.scenario === "wallets" && (
            <>
              <span className="rounded-full bg-lilac/20 px-3 py-1 font-mono text-[12px] font-bold text-[#ebe5ff]">
                {tr ? "Yalnızca VIP adresler" : "Allowlisted addresses only"}
              </span>
              <span aria-hidden className="hidden h-4 w-px bg-white/14 sm:block" />
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={busy} onClick={() => { setWallet(250); knock("vip"); }} className={`${chip} bg-[#f5f0e8] text-[#131d33] hover:opacity-90`}>
                  {tr ? "VIP dene (G7K…2A)" : "Try VIP (G7K…2A)"}
                </button>
                <button type="button" disabled={busy} onClick={() => { setWallet(12); knock("fail"); }} className={`${chip} bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14] hover:text-white`}>
                  {tr ? "Liste dışı (G2X…8P)" : "Unlisted (G2X…8P)"}
                </button>
              </div>
            </>
          )}

          {story.scenario === "capsule" && (
            <>
              <div role="group" aria-label={tr ? "Saat" : "Time"} className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={!story.unlocked}
                  onClick={() => setUnlocked(false)}
                  className={`${chip} ${!story.unlocked ? "bg-[#f5f0e8] text-[#131d33]" : "bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14]"}`}
                >
                  {tr ? "19:00 🔒 Kilitli" : "19:00 🔒 Locked"}
                </button>
                <button
                  type="button"
                  aria-pressed={story.unlocked}
                  onClick={() => setUnlocked(true)}
                  className={`${chip} ${story.unlocked ? "text-[#0e0e10]" : "bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14]"}`}
                  style={story.unlocked ? { backgroundColor: "#ffc83d" } : undefined}
                >
                  {tr ? "20:00 🔓 Açık" : "20:00 🔓 Open"}
                </button>
              </div>
              <span aria-hidden className="hidden h-4 w-px bg-white/14 sm:block" />
              <button type="button" disabled={busy} onClick={() => { setWallet(story.unlocked ? 250 : 12); knock(story.unlocked ? "pass" : "fail"); }} className={`${chip} bg-lilac/25 text-[#ebe5ff] hover:bg-lilac/40`}>
                {tr ? "Cüzdan gönder ↗" : "Send wallet ↗"}
              </button>
            </>
          )}

          {story.scenario === "role" && (
            <>
              <div role="group" aria-label={tr ? "Gerekli rol" : "Required role"} className="flex items-center gap-1.5">
                <span className={label}>{tr ? "Şart" : "Rule"}</span>
                {ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={story.reqRole === r}
                    onClick={() => setReqRole(r)}
                    className={`${chip} ${story.reqRole === r ? "text-white" : "bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14]"}`}
                    style={story.reqRole === r ? { backgroundColor: accent } : undefined}
                  >
                    {tr ? (r === "backstage" ? "Kulis" : "Ekip") : (r === "backstage" ? "Stage" : "Crew")}
                  </button>
                ))}
              </div>
              <span aria-hidden className="hidden h-4 w-px bg-white/14 sm:block" />
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={busy} onClick={() => { setWallet(250); knock("pass"); }} className={`${chip} bg-[#f5f0e8] text-[#131d33] hover:opacity-90`}>
                  {tr ? (story.reqRole === "backstage" ? "Kulis dene" : "Ekip dene") : (story.reqRole === "backstage" ? "Try Stage" : "Try Crew")}
                </button>
                <button type="button" disabled={busy} onClick={() => { setWallet(12); knock("fail"); }} className={`${chip} bg-white/[0.08] text-[#e2e8f5] hover:bg-white/[0.14] hover:text-white`}>
                  {tr ? "Misafir dene" : "Try Guest"}
                </button>
              </div>
            </>
          )}
        </div>
        <p aria-live="polite" className={`mt-0.5 w-full border-t border-white/10 pt-1.5 text-center text-[12.5px] leading-snug font-bold ${ok === false ? "text-[#fda4af]" : ok ? "text-[#6ee7b7]" : "text-[#c8d1e3]"}`}>
          {said}
        </p>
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
    <div ref={root}>
      {/* ───── Açılış: Ege Alacakaranlığı — ortalı üst başlık, usturlap filigranı ve altta yatay sınır sahnesi ───── */}
      <div data-shot="hero" className={`relative flex min-h-svh flex-col overflow-hidden text-[#f5f0e8] ${film ? "bg-transparent" : "bg-[#131d33]"}`}>
        {/* İnce mimari usturlap / pusula filigranı */}
        <svg aria-hidden viewBox="0 0 800 520" fill="none" className="pointer-events-none absolute top-[-120px] left-1/2 h-[540px] w-[840px] -translate-x-1/2 text-[#d8c49a] opacity-[0.09]">
          <circle cx="400" cy="260" r="140" stroke="currentColor" strokeWidth="1" />
          <circle cx="400" cy="260" r="215" stroke="currentColor" strokeWidth="0.9" strokeDasharray="4 6" />
          <circle cx="400" cy="260" r="295" stroke="currentColor" strokeWidth="0.8" />
          <line x1="65" y1="260" x2="735" y2="260" stroke="currentColor" strokeWidth="0.7" />
          <line x1="400" y1="12" x2="400" y2="508" stroke="currentColor" strokeWidth="0.7" />
          <line x1="190" y1="50" x2="610" y2="470" stroke="currentColor" strokeWidth="0.55" />
          <line x1="610" y1="50" x2="190" y2="470" stroke="currentColor" strokeWidth="0.55" />
        </svg>
        <header className={`${wrap} relative z-10 flex h-[68px] items-center gap-3 sm:h-[76px] sm:gap-5`}>
          <Link href="/" aria-label="itarel" className="rounded-md text-[#f5f0e8]">
            <Lockup className="h-7 w-auto md:h-9" />
          </Link>
          <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-white/[0.08] p-1 whitespace-nowrap backdrop-blur-sm min-[880px]:flex">
            <Link href="/how" className="rounded-full px-4 py-1.5 text-[14.5px] font-bold text-[#dce4f5] transition-colors hover:bg-white/[0.08] hover:text-white">
              {t.navHow}
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LangSwitch lang={lang} className="bg-white/[0.08] text-[#dce4f5] backdrop-blur-sm hover:bg-white/[0.15] hover:text-white" />
            <Link href="/app" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#f5f0e8] px-4 text-[14.5px] font-bold whitespace-nowrap text-[#131d33] transition-[opacity,scale] duration-150 hover:bg-white active:scale-[0.97] sm:h-11 sm:px-5 sm:text-[15px]">
              <span className="sm:hidden">{t.navOpenShort}</span>
              <span className="max-sm:hidden">{t.navOpen}</span>
              <span aria-hidden className="max-sm:hidden">↗</span>
            </Link>
          </div>
        </header>

        <section data-chapter className="relative z-10 flex flex-1 flex-col">
          <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center px-5 pt-0.5 text-center sm:pt-1 md:px-10">
            <span className="rise inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.07] px-3 py-0.5 font-mono text-[11.5px] font-semibold tracking-[0.04em] text-[#dce4f5] backdrop-blur-sm">
              <span aria-hidden className="live-dot size-1.5 rounded-full bg-orange" />
              Stellar testnet
            </span>
            <h1 className="font-serif mt-2 text-[clamp(2.25rem,10vw,3.3rem)] leading-[0.93] tracking-[-0.045em] text-[#f5f0e8] sm:text-[clamp(2.6rem,4.7vw,4rem)]">
              {tt.hookTitle.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-[0.06em]">
                  <span className="line-up block" style={{ animationDelay: `${i * 110}ms` }}>
                    {line}
                  </span>
                </span>
              ))}
            </h1>
            <p className="rise mt-2 max-w-[56ch] text-balance text-[clamp(0.9rem,1.15vw,1.0625rem)] leading-[1.4] text-[#c8d1e3] [animation-delay:240ms]">{tl.heroBody}</p>
            <div className="rise mt-2.5 flex flex-wrap items-center justify-center gap-2 [animation-delay:300ms]">
              <Link href="/app#lock" className="inline-flex h-10 items-center gap-2 rounded-full bg-orange px-5 text-[14.5px] font-bold text-white shadow-[0_12px_28px_-10px_rgb(213_62_15/0.55)] transition-[background-color,scale] duration-150 hover:bg-orange-deep active:scale-[0.97]">
                {tl.dockLock}
                <span aria-hidden>↗</span>
              </Link>
              <a href="#story" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 text-[14.5px] font-bold text-[#f5f0e8] backdrop-blur-sm transition-[background-color,scale] duration-150 hover:bg-white/[0.15] active:scale-[0.97]">
                {t.navHow}
              </a>
            </div>
            <TryDoor lang={lang} className={`z-10 mt-2.5 w-full ${mode === "pending" ? "invisible" : ""}`} />
          </div>
          {film ? (
            <div data-stage className="mx-auto min-h-[44svh] w-full max-w-[1600px] flex-1 sm:min-h-[50svh]" />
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
