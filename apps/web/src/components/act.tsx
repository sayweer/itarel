"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { useFilm } from "./film/provider";
import { setWallet, storyBal, storyOk, useStory } from "./film/story";
import { Guardian } from "./guardian";

/*
  Kopkoyu siyah (#000000) Fedai Sahnesi (eski patlayan parçacık/nokta bulutu kaldırıldı):
  - Solda seçili cüzdan ve kurala göre güncellenen iki vuruşluk cesur anlatım + etkileşimli kobalt/siyah link hapı
  - Sağda tek parça, heykelimsi 3D turuncu itarel fedaisi; kaydırdıkça doğrudan aşağıdaki 3D dizüstü kapağına konar.
*/
export function Act({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const tl = dicts[lang].land;
  const mode = useFilm();
  const story = useStory();
  const bal = storyBal(story);
  const ok = storyOk(story);
  const lines = tl.manifesto(story.min, bal, ok);

  const root = useRef<HTMLElement>(null);
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height - vh)));
      setBeat(p < 0.48 ? 0 : 1);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const film = mode !== "2d";
  const shownLines = [lines[0], lines[1]];

  return (
    <section
      ref={root}
      id="guardian-stage"
      data-shot="noise"
      className={`relative h-[135svh] motion-reduce:h-auto ${film ? "bg-transparent" : "bg-black"}`}
    >
      <div className="sticky top-0 flex h-svh items-start overflow-hidden pt-[14svh] motion-reduce:static motion-reduce:h-auto motion-reduce:py-[14svh] lg:items-center lg:pt-0">
        <div className="relative mx-auto grid w-full max-w-[1440px] items-center gap-10 px-5 md:px-20 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
          <div className="lg:max-w-[38rem]">
            <p className="font-mono text-[12px] font-bold tracking-[0.1em] text-orange uppercase">
              {tr ? "02 · Kural Bekçisi" : "02 · The Guardian"}
            </p>

            <div className="relative mt-4 min-h-[2.9em] text-[clamp(2.35rem,5.4vw,4.9rem)] leading-[0.94] font-extrabold tracking-[-0.045em] text-white motion-reduce:min-h-0 motion-reduce:space-y-4">
              {shownLines.map((line, i) => (
                <p
                  key={i}
                  className={`font-serif text-balance transition-[opacity,transform] duration-500 ease-out motion-reduce:static motion-reduce:translate-y-0! motion-reduce:opacity-100! ${
                    i === beat
                      ? "translate-y-0 opacity-100"
                      : `pointer-events-none absolute inset-x-0 top-0 opacity-0 ${i < beat ? "-translate-y-5" : "translate-y-5"}`
                  }`}
                >
                  {line}
                </p>
              ))}
            </div>

            <ol aria-hidden className="mt-6 flex gap-2 motion-reduce:hidden">
              {shownLines.map((_, i) => (
                <li
                  key={i}
                  className={`h-1 rounded-full transition-[width,background-color] duration-500 ${
                    i === beat ? "w-12 bg-orange" : "w-4 bg-white/25"
                  }`}
                />
              ))}
            </ol>

            {/* Etkileşimli kobalt + siyah + altın dalga link hapı */}
            <button
              type="button"
              onClick={() => setWallet(ok ? 12 : 250)}
              className="group mt-9 inline-flex max-w-full flex-col items-start rounded-[24px] bg-[#3559e0] p-2.5 pr-4 text-left shadow-[0_18px_48px_-12px_rgba(53,89,224,0.45)] transition-[transform,box-shadow] duration-300 ease-out hover:-translate-y-1 hover:rotate-[-1deg] hover:shadow-[0_24px_60px_-10px_rgba(53,89,224,0.65)] active:scale-[0.98]"
            >
              <div className="rounded-[18px] bg-black px-5 py-3.5">
                <p className="font-mono text-[13.5px] font-bold tracking-[0.02em] text-white sm:text-[15px]">
                  itarel.xyz/l/kulis · ≥ {story.min} XLM
                </p>
                <svg aria-hidden viewBox="0 0 220 22" fill="none" className="mt-1.5 h-4 w-40 transition-transform duration-300 ease-out group-hover:translate-x-1.5">
                  <path
                    d="M 4 11 C 18 2, 28 20, 42 11 C 56 2, 66 20, 80 11 C 94 2, 104 20, 118 11 C 132 2, 146 16, 168 11 C 186 7, 202 13, 216 11"
                    stroke={ok ? "#ffc83d" : "#ff5c7a"}
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <span className="mt-2 ml-2 font-mono text-[11px] font-bold tracking-[0.04em] text-white/90">
                {ok
                  ? (tr ? `✓ ${bal} XLM onaylı · tıkla 12 XLM dene` : `✓ ${bal} XLM cleared · click to try 12 XLM`)
                  : (tr ? `✕ ${bal} XLM reddedildi · tıkla 250 XLM dene` : `✕ ${bal} XLM blocked · click to try 250 XLM`)}
              </span>
            </button>
          </div>

          {!film && (
            <div className="flex justify-center lg:justify-end">
              <Guardian className="h-auto w-56 text-[#d53e0f] sm:w-72" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
