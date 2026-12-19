"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { dicts, TOUR_COOKIE, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { Lockup } from "./brand";
import { Guardian } from "./guardian";
import { LangSwitch } from "./header";
import { BouncerDemo, RingsDemo } from "./tour-demos";
import { Button } from "./ui";
import { useWallet } from "./wallet";

/*
  İlk ziyaret turu: dört bölüm, her biri marka kartındaki bir zeminde (turuncu, krem, lacivert, siyah).
  Kendiliğinden ilerlemez; ileri/geri, klavye okları, kaydırma ve her an "Atla". Son bölüm kapıdır:
  cüzdan bağlanınca çalışma alanına geçilir. Turu gören ziyaretçi bir daha `/`de karşılanmaz (src/proxy.ts).
*/
const GROUNDS = ["orange", "cream", "navy", "black"] as const;
const LAST = GROUNDS.length - 1;

const markSeen = () => {
  document.cookie = `${TOUR_COOKIE}=done; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

export function Tour({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tt = t.tour;
  const router = useRouter();
  const { address, connecting, connect } = useWallet();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  const go = useCallback(
    (n: number) => {
      const next = Math.max(0, Math.min(LAST, n));
      if (next === step) return;
      setDir(next > step ? 1 : -1);
      setStep(next);
    },
    [step],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => track("tour_view"), []);

  // Bölüm değişince odaktaki düğme sayfadan kalkmış olabilir (son bölümde "İleri", ilkinde "Geri",
  // "Atla"). Odak boşta kaldıysa yeni bölümün başlığına taşınır; duran düğmedeki odak yerinde kalır.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    if (document.activeElement === document.body) stage.current?.querySelector<HTMLElement>("h1, h2")?.focus();
  }, [step]);

  // Kapıya varan turu görmüş sayılır.
  useEffect(() => {
    if (step !== LAST) return;
    markSeen();
    track("tour_gate");
  }, [step]);

  const skip = useCallback(() => {
    track("tour_skip");
    go(LAST);
  }, [go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest("input, textarea, select, [role=dialog]")) return;
      if (e.key === "ArrowRight") go(step + 1);
      else if (e.key === "ArrowLeft") go(step - 1);
      else if (e.key === "Escape" && step < LAST) skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, skip, step]);

  const enter = async () => {
    markSeen();
    if (address || (await connect())) router.push("/app");
  };

  const chapter: ReactNode = [
    <Hook key="hook" lang={lang} />,
    <Split key="rule" title={tt.ruleTitle} body={tt.ruleBody} demo={<BouncerDemo lang={lang} />} />,
    <Split key="open" title={tt.openTitle} body={tt.openBody} demo={<RingsDemo lang={lang} />} />,
    <Gate key="gate" lang={lang} onEnter={enter} connecting={connecting} connected={!!address} />,
  ][step];

  return (
    <div
      className={`ground ground-${GROUNDS[step]} tour flex min-h-dvh flex-col`}
      onTouchStart={(e) => {
        const p = e.touches[0];
        swipe.current = p ? { x: p.clientX, y: p.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const s = swipe.current;
        const p = e.changedTouches[0];
        swipe.current = null;
        if (!s || !p) return;
        const dx = p.clientX - s.x;
        // Yalnızca belirgin yatay kaydırma; dikey kaydırma sayfayı kaydırmaya devam eder.
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(p.clientY - s.y) * 1.5) go(step + (dx < 0 ? 1 : -1));
      }}
    >
      <header className="mx-auto flex h-[84px] w-full max-w-[1440px] items-center gap-4 px-5 md:px-20">
        <Link href="/?tour=1" aria-label="itarel" className="rounded-md" onClick={() => go(0)}>
          <Lockup className="h-8 w-auto md:h-10" />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <LangSwitch lang={lang} className="bg-paper-3 text-ink hover:bg-rule" />
          {step < LAST && (
            <button
              type="button"
              onClick={skip}
              className="inline-flex h-11 items-center rounded-full px-4 font-mono text-[13px] uppercase tracking-[0.06em] text-ink transition-colors hover:bg-paper-3"
            >
              {tt.skip}
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1440px] flex-1 items-center px-5 pt-4 pb-10 md:px-20">
        <div ref={stage} key={step} className="tour-in w-full" style={{ "--dir": dir } as CSSProperties}>
          {chapter}
        </div>
      </main>

      <footer className="tour-foot sticky bottom-0 z-10">
        <div className="mx-auto flex w-full max-w-[1440px] items-center gap-4 px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-20">
          <ol className="flex items-center gap-1.5" aria-label={tt.progress(step + 1, GROUNDS.length)}>
            {GROUNDS.map((_, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-label={tt.chapters[i]}
                  aria-current={i === step ? "step" : undefined}
                  className="group grid h-8 place-items-center px-0.5"
                >
                  <span
                    className={`block h-1.5 rounded-full bg-ink transition-[width,opacity] duration-300 ease-out-quart ${
                      i === step ? "w-9 opacity-100" : i < step ? "w-4 opacity-60" : "w-4 opacity-25 group-hover:opacity-45"
                    }`}
                  />
                </button>
              </li>
            ))}
          </ol>
          <p className="hidden text-[14px] font-semibold sm:block">
            <span className="tabular-nums text-ink-3">{step + 1}/{GROUNDS.length}</span> {tt.chapters[step]}
          </p>
          <p className="sr-only" aria-live="polite">
            {tt.progress(step + 1, GROUNDS.length)}: {tt.chapters[step]}
          </p>
          <div className="ml-auto flex items-center gap-2">
            {step > 0 && (
              <Button variant="quiet" onClick={() => go(step - 1)} className="h-12 px-5 text-ink">
                {tt.back}
              </Button>
            )}
            {step < LAST && (
              <Button variant="primary" onClick={() => go(step + 1)} className="h-12 px-7 text-[1rem]">
                {step === 0 ? tt.begin : tt.next}
              </Button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

function Hook({ lang }: { lang: Lang }) {
  const tt = dicts[lang].tour;
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-16">
      <div className="order-2 lg:order-1">
        <h1 tabIndex={-1} className="font-serif text-[clamp(3rem,7.4vw,6.75rem)] leading-[0.92] text-balance">{tt.hookTitle}</h1>
        <p className="mt-7 max-w-[44ch] text-[clamp(1.0625rem,1.5vw,1.3125rem)] leading-[1.55]">{tt.hookBody}</p>
      </div>
      <div className="order-1 flex justify-center lg:order-2">
        <Guardian className="h-auto w-[min(56vw,230px)] lg:w-[min(32vw,420px)]" />
      </div>
    </div>
  );
}

function Split({ title, body, demo }: { title: string; body: string; demo: ReactNode }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
      <div>
        <h2 tabIndex={-1} className="font-serif text-[clamp(2.5rem,5.4vw,4.75rem)] leading-[0.95] text-balance">{title}</h2>
        <p className="mt-6 max-w-[46ch] text-[clamp(1.0625rem,1.4vw,1.25rem)] leading-[1.55] text-ink-2">{body}</p>
      </div>
      <div className="tour-in-late flex justify-center lg:justify-end">{demo}</div>
    </div>
  );
}

function Gate({ lang, onEnter, connecting, connected }: { lang: Lang; onEnter: () => void; connecting: boolean; connected: boolean }) {
  const tt = dicts[lang].tour;
  return (
    <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-20">
      <div>
        <Guardian className="h-auto w-24 sm:w-28" />
        <h2 tabIndex={-1} className="mt-8 font-serif text-[clamp(2.5rem,5.4vw,4.75rem)] leading-[0.95] text-balance">{tt.gateTitle}</h2>
        <p className="mt-6 max-w-[44ch] text-[clamp(1.0625rem,1.4vw,1.25rem)] leading-[1.55] text-ink-2">{tt.gateBody}</p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={onEnter} busy={connecting} className="h-14 px-8 text-[1.0625rem]">
            {connected ? tt.gateContinue : tt.gateConnect}
          </Button>
          <Link
            href="/app"
            onClick={markSeen}
            className="inline-flex h-14 items-center rounded-full px-6 text-[1rem] font-bold text-ink-2 transition-colors hover:bg-paper-3 hover:text-ink"
          >
            {tt.gateBrowse}
          </Link>
        </div>
        <p className="mt-5 text-sm text-ink-3">{tt.gateWallets}</p>
      </div>

      <div className="tour-in-late">
        <h3 className="text-[1.375rem] font-extrabold tracking-[-0.02em]">{tt.usesTitle}</h3>
        <ul className="mt-4 border-t border-rule">
          {tt.uses.map(([rule, what]) => (
            <li key={rule} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-rule py-3.5">
              <span className="font-semibold">{what}</span>
              <span className="font-mono text-[13px] text-seal-text">{rule}</span>
            </li>
          ))}
        </ul>
        <div className="mt-8 rounded-[24px] border border-rule bg-paper-2 p-6">
          <h3 className="font-extrabold">{tt.honestTitle}</h3>
          <ul className="mt-3 space-y-2.5 text-[0.9375rem] leading-relaxed text-ink-2">
            {tt.honest.map((h) => (
              <li key={h} className="flex gap-3">
                <span aria-hidden className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-seal" />
                {h}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
