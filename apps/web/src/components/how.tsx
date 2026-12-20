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

export function How({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  return (
    <div ref={root}>
      <section className={`${wrap} pt-6 pb-14 sm:pt-10 sm:pb-20`}>
        <h1 className="rise display">{t.navHow}</h1>
        <p className="rise mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2 [animation-delay:60ms]">{tl.howLede}</p>
      </section>

      <Journey lang={lang} />
      <Terminal lang={lang} />

      {/* ───── Parola ile karşılaştırma ───── */}
      <section className={`${wrap} py-20 sm:py-28`}>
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
        <Link href="/app#lock" className="mt-12 inline-flex h-14 items-center gap-2 rounded-full bg-seal px-7 text-[1.0625rem] font-bold text-seal-ink transition-[background-color,color,scale] duration-150 hover:bg-white hover:text-black active:scale-[0.97]">
          {tl.dockLock}
          <span aria-hidden>↗</span>
        </Link>
      </section>
    </div>
  );
}
