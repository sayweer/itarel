"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { useFilm } from "./film/provider";
import { setScenario, setWallet, storyBal, storyOk, useStory, WALLETS } from "./film/story";
import { Guardian } from "./guardian";

/*
  Saf siyah (#000000) Fedai Sahnesi:
  - Kopyalanmış mavi hap veya neon parlama yok
  - Sol sütunda sarı el yazısı (.hand) giriş, cesur Bricolage Grotesque anlatım ve sade monokrom cüzdan seçici
  - Sağ sütunda tek parça 3D turuncu fedai -> kaydırdıkça doğrudan kapalı dizüstü kapağına konar.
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
            <p className="hand text-[2.1rem] leading-none text-sun sm:text-[2.45rem]">
              {tr ? "Aracı yok. Sadece kural." : "No middleman. Just the rule."}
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

            {/* Sade, sıfır parlamalı monokrom cüzdan seçici */}
            <div className="mt-9 flex flex-col items-start gap-3">
              <div
                role="group"
                aria-label={tr ? "Test cüzdanı" : "Test wallet"}
                className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#242429] bg-[#0a0a0c] p-1"
              >
                {WALLETS.map((w) => {
                  const active = bal === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setScenario("holders");
                        setWallet(w);
                      }}
                      className={`h-9 rounded-full px-4 font-mono text-[12.5px] font-bold whitespace-nowrap transition-colors duration-150 ${
                        active ? "bg-sun text-black" : "text-[#b5b0a8] hover:text-white"
                      }`}
                    >
                      {w} XLM
                    </button>
                  );
                })}
              </div>
              <p className="font-mono text-[12px] font-semibold tracking-[0.02em] text-[#9d978d]">
                {ok
                  ? tr
                    ? `✓ ${bal} XLM geçti · şart: ≥ ${story.min} XLM`
                    : `✓ ${bal} XLM cleared · rule: ≥ ${story.min} XLM`
                  : tr
                    ? `✕ ${bal} XLM durduruldu · şart: ≥ ${story.min} XLM`
                    : `✕ ${bal} XLM blocked · rule: ≥ ${story.min} XLM`}
              </p>
            </div>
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
