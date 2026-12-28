"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { demoReady } from "@/lib/demo";
import type { Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { REPO } from "../demo/parts";
import { posterSvg, svgUrl } from "../poster";
import { Sealed, sampleBytes } from "../sealed";
import { copy } from "./copy";

/*
  Ana sayfa, tek bir fikri gösterir: aynı dosya, üç ekran; kimin göreceğini sözleşmenin durumu
  belirler. Ziyaretçi durumu değiştirir, kilitli desen yalnızca hakkı olanın ekranında açılır.
  Buradaki sahneler çizimdir; gerçek zincirde çalışan hâlleri `/demo` altındadır.
*/

const wrap = "mx-auto w-full max-w-[1440px] px-5 md:px-20";
const ROLES = ["buyer", "seller", "arbiter"] as const;
const STATES = ["funded", "paid", "disputed"] as const;
type State = (typeof STATES)[number];
const OPENS: Record<State, (typeof ROLES)[number] | null> = { funded: null, paid: "buyer", disputed: "arbiter" };
const FILE = sampleBytes(4);
const VOTES = ["yes", "no", "yes", "yes", "no", "yes", "no", "yes"] as const;
const BALLOTS = VOTES.map((_, i) => sampleBytes(90 + i * 7, 24));

const CONTRACT = `pub fn can_open(
    env: Env,
    caller: Address,
    _policy: BytesN<32>,
    item: Bytes, // which job
) -> bool {
    let job = load(&env, &item);
    match job.status {
        Status::Paid => caller == job.buyer,
        Status::Disputed => caller == job.arbiter,
        _ => false,
    }
}`;
const APP = `await itarel.lock({
  creator: designer,
  sign,
  strict: true, // no taking it back
  rule: [[{
    type: "allows",
    contract: ESCROW,
    item: jobId,
  }]],
  content: file,
});`;

/** Poppins Black sıkı dizilince kelimeler birbirine yapışıyor; ara biraz açılır. */
const head = "font-serif [word-spacing:0.08em]";
const pill = "inline-flex min-h-12 items-center rounded-full px-6 text-[1.0625rem] font-extrabold transition-[background-color,scale] duration-150 active:scale-[0.97]";

export function Home({ lang }: { lang: Lang }) {
  const c = copy[lang];
  useEffect(() => track("home_view"), []);
  return (
    <>
      <Hero lang={lang} />
      <Votes lang={lang} />

      <section className={`${wrap} py-20 md:py-28`}>
        <h2 className={`${head} max-w-[16ch] text-[clamp(2.25rem,4.6vw,4rem)] leading-none`}>{c.code.title}</h2>
        <p className="mt-5 max-w-[56ch] text-[1.125rem] leading-relaxed text-ink-2">{c.code.body}</p>
        <div className="mt-10 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
          {[[c.code.contract, CONTRACT], [c.code.app, APP]].map(([name, code]) => (
            <figure key={name} className="min-w-0 rounded-[20px] bg-paper-2 p-6 sm:p-8">
              <figcaption className="font-bold text-ink-3">{name}</figcaption>
              <pre tabIndex={0} className="mt-4 overflow-x-auto font-mono text-[0.875rem] leading-[1.7] text-ink sm:text-[0.9375rem]">{code}</pre>
            </figure>
          ))}
        </div>
        <a href={`${REPO}/blob/main/docs/integrate.md`} target="_blank" rel="noreferrer" className={`${pill} mt-8 bg-seal text-seal-ink hover:bg-seal-hover`}>{c.guide}</a>
      </section>

      <section className="ground-cream ground">
        <div className={`${wrap} grid gap-16 py-20 md:py-28 lg:grid-cols-2 lg:gap-24`}>
          <div>
            <h2 className={`${head} text-[clamp(2rem,3.6vw,3rem)] leading-none`}>{c.fits.title}</h2>
            <dl className="mt-10 grid gap-8">
              {c.fits.rows.map(([name, body]) => (
                <div key={name}>
                  <dt className="text-xl font-extrabold">{name}</dt>
                  <dd className="mt-1.5 max-w-[52ch] leading-relaxed text-ink-2">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className={`${head} text-[clamp(2rem,3.6vw,3rem)] leading-none`}>{c.limits.title}</h2>
            <ul className="mt-10 grid gap-6">
              {c.limits.rows.map((row) => (
                <li key={row} className="max-w-[52ch] border-l-4 border-seal pl-5 leading-relaxed text-ink-2">{row}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className={`${wrap} flex flex-wrap items-center justify-between gap-x-12 gap-y-6 py-16`}>
        <h2 className="max-w-[24ch] text-[clamp(1.5rem,2.6vw,2.125rem)] leading-tight font-extrabold text-balance">{c.communities.title}</h2>
        <Link href="/communities" className={`${pill} bg-paper-3 text-ink hover:bg-rule`}>{c.communities.cta}</Link>
        <p className="w-full text-sm text-ink-3">{c.notes}</p>
      </section>
    </>
  );
}

function Hero({ lang }: { lang: Lang }) {
  const c = copy[lang];
  const [state, setState] = useState<State>("funded");
  const touched = useRef(false);
  // Sayfa bir kez kendisi gösterir: para ödenir, dosya alıcıda açılır. Sonrası ziyaretçinin.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => {
      if (!touched.current) setState("paid");
    }, 1800);
    return () => clearTimeout(timer);
  }, []);
  const poster = svgUrl(posterSvg(c.sampleName));
  return (
    <section className="ground-orange ground">
      <div className={`${wrap} pt-8 pb-14 sm:pt-10 md:pb-16`}>
        <h1 className={`${head} text-[clamp(2.5rem,6.5vw,6rem)] leading-[0.95]`}>
          {c.title.map((line) => <span key={line} className="block">{line}</span>)}
        </h1>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-16 gap-y-6">
          <p className="max-w-[58ch] text-[clamp(1.0625rem,1.3vw,1.1875rem)] leading-relaxed font-semibold">{c.lede}</p>
          <div className="flex flex-wrap gap-3">
            {demoReady && <Link href="/demo/escrow" className={`${pill} bg-white text-[#0e0e10] hover:bg-cream`}>{c.live}</Link>}
            <a href={`${REPO}/blob/main/docs/integrate.md`} target="_blank" rel="noreferrer" className={`${pill} bg-[#0e0e10] text-white hover:bg-[#2a2a2f]`}>{c.guide}</a>
          </div>
        </div>

        <div className="mt-9 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="mr-auto text-lg font-extrabold">{c.stage}</p>
          <p id="state" className="font-semibold">{c.says}</p>
          <div role="group" aria-labelledby="state" className="flex gap-1 rounded-full bg-[#0e0e10] p-1">
            {STATES.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={k === state}
                onClick={() => {
                  touched.current = true;
                  setState(k);
                }}
                className={`min-h-11 rounded-full px-3.5 text-[0.9375rem] font-extrabold whitespace-nowrap sm:px-5 sm:text-base transition-colors focus-visible:outline-white ${k === state ? "bg-sun text-[#0e0e10]" : "text-white hover:bg-white/15"}`}
              >
                {c.states[k]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-x-5 gap-y-8 md:grid-cols-3">
          {ROLES.map((role) => {
            const open = OPENS[state] === role;
            return (
              <div key={role}>
                <div className="rounded-[28px] bg-[#0e0e10] p-2">
                  <Sealed bytes={FILE} open={open} label={c.locked} className="rounded-[20px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={poster} alt="logo.svg" className="size-full" />
                  </Sealed>
                </div>
                <p className="mt-3 leading-snug">
                  <strong className="block text-xl font-extrabold">{c.people[role]}</strong>
                  {c.why[state][role]}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Votes({ lang }: { lang: Lang }) {
  const c = copy[lang].vote;
  const [ended, setEnded] = useState(false);
  const yes = VOTES.filter((v) => v === "yes").length;
  return (
    <section className="ground-navy ground">
      <div className={`${wrap} grid items-center gap-12 py-20 md:py-28 lg:grid-cols-[1fr_1.15fr] lg:gap-20`}>
        <div>
          <h2 className={`${head} text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.96]`}>{c.title}</h2>
          <p className="mt-6 max-w-[48ch] text-[1.125rem] leading-relaxed text-ink-2">{c.body}</p>
          {demoReady && <Link href="/demo/vote" className={`${pill} mt-8 bg-seal text-seal-ink hover:bg-seal-hover`}>{c.try}</Link>}
        </div>
        <div>
          <ul className="grid grid-cols-4 gap-2.5 sm:gap-4">
            {VOTES.map((v, i) => (
              <li key={i}>
                <Sealed bytes={BALLOTS[i]!} open={ended} label={c.sealed} cols={4} rows={5} className="rounded-[14px]">
                  <span className={`grid size-full place-items-center text-[clamp(1rem,1.9vw,1.75rem)] font-black ${v === "yes" ? "bg-sun text-[#0e0e10]" : "bg-blue text-white"}`}>{c.choices[v]}</span>
                </Sealed>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <button type="button" onClick={() => setEnded(!ended)} className={`${pill} bg-paper-3 text-ink hover:bg-white/20`}>{ended ? c.back : c.end}</button>
            <p aria-live="polite" className="text-xl font-extrabold">{ended ? c.tally(yes, VOTES.length - yes) : c.running}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
