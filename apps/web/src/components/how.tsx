"use client";

import Link from "next/link";
import { useRef } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Journey } from "./journey";
import { Terminal } from "./terminal";
import { useReveal } from "./use-reveal";

/*
  Nasıl çalışır: ana sayfanın kısa turunun ayrıntısı. Sırrın beş adımlık yolculuğu (journey.tsx),
  yazılabilir deneme terminali (terminal.tsx), parolayla karşılaştırma ve mimari. Ana sayfa bunları
  taşımaz; merak eden buraya gelir.
*/
const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";
const STACK_GROUND = ["bg-lilac text-black", "bg-sun text-black", "bg-pink text-black"] as const;
const SECTION_IDS = ["#journey", "#sandbox", "#compare", "#stack"] as const;

export function How({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  return (
    <div ref={root}>
      <section className={`${wrap} pt-6 pb-12 sm:pt-10 sm:pb-16`}>
        <h1 className="rise display">{t.navHow}</h1>
        <p className="rise mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2 [animation-delay:60ms]">{tl.howLede}</p>
        <nav aria-label={t.navHow} className="rise mt-8 flex flex-wrap gap-2.5 [animation-delay:120ms]">
          {tl.howNav.map((label, i) => (
            <a
              key={SECTION_IDS[i]}
              href={SECTION_IDS[i]}
              className="inline-flex items-center gap-2 rounded-full border border-rule-strong bg-paper-2 px-4 py-2 text-[14px] font-bold text-ink-2 transition-colors hover:border-ink hover:text-ink"
            >
              <span className="font-mono text-[12px] text-ink-3">0{i + 1}</span>
              {label}
            </a>
          ))}
        </nav>
      </section>

      <Journey lang={lang} />
      <Terminal key={lang} lang={lang} />

      {/* ───── Parola ile karşılaştırma ───── */}
      <section id="compare" className={`${wrap} scroll-mt-[84px] py-20 sm:py-28`}>
        <h2 data-rv className="rv display max-w-[15ch]">{tl.vsTitle}</h2>
        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <div data-rv className="rv rounded-[28px] border-2 border-dashed border-rule-strong p-7 sm:p-9">
            <p className="hand text-[1.75rem] text-ink-3">{tl.vsOther}</p>
            <dl className="mt-4 divide-y-2 divide-rule">
              {tl.vs.map(([topic, other], vi) => (
                <div key={vi} className="py-4">
                  <dt className="text-[13px] font-bold text-ink-3">{topic}</dt>
                  <dd className="mt-1 text-[1.0625rem] text-ink-2">{other}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div data-rv className="rv rounded-[28px] bg-orange p-7 text-white sm:p-9" style={{ transitionDelay: "120ms" }}>
            <p className="hand text-[1.75rem]">{tl.vsUs}</p>
            <dl className="mt-4 divide-y-2 divide-white/25">
              {tl.vs.map(([topic, , us], vi) => (
                <div key={vi} className="py-4">
                  <dt className="text-[13px] font-bold">{topic}</dt>
                  <dd className="mt-1 text-[1.0625rem] font-bold">{us}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ───── Mimari ───── */}
      <section id="stack" className={`${wrap} scroll-mt-[84px] pb-20 sm:pb-28`}>
        <h2 data-rv className="rv display">{tl.stackTitle}</h2>
        <p data-rv className="rv mt-5 max-w-[56ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.stackLede}</p>
        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {tl.stack.map((col, ci) => (
            <div key={ci} data-rv className={`rv rounded-[28px] p-7 ${STACK_GROUND[ci]}`} style={{ transitionDelay: `${ci * 110}ms` }}>
              <p className="hand text-[2rem]">{col.where}</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {col.parts.map(([name, what], pi) => (
                  <li key={pi} className="rounded-[18px] bg-black px-5 py-4 text-white">
                    <p className="text-[1.0625rem] font-extrabold">{name}</p>
                    <p className="mt-0.5 text-[14.5px] text-white/70">{what}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div data-rv className="rv mt-14 flex flex-wrap items-center justify-between gap-6 rounded-[28px] border border-rule-strong bg-[#08080a] p-7 sm:p-10">
          <div>
            <p className="hand text-[1.9rem] text-sun sm:text-[2.15rem]">{tl.howCtaEyebrow}</p>
            <h3 className="font-serif mt-1 max-w-[20ch] text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[0.98] font-black tracking-[-0.04em] text-white text-balance">
              {tl.howCtaTitle}
            </h3>
          </div>
          <Link href="/app#lock" className="inline-flex h-14 shrink-0 items-center gap-2 rounded-full bg-seal px-7 text-[1.0625rem] font-bold text-seal-ink transition-[background-color,color,scale] duration-150 hover:bg-white hover:text-black active:scale-[0.97]">
            {tl.dockLock}
            <span aria-hidden>↗</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
