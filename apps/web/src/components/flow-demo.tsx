"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { LogoMark } from "./brand";

/*
  "Nasıl çalışır"ın canlı örneği: dört adım kendiliğinden döner, ortadaki link kartı ve sağdaki pay
  sayacı adıma göre değişir. Adıma tıklamak döngüyü o adıma alır. "Hareketi azalt" açıksa son,
  anlatan karede durur.
*/
const reducedQuery = "(prefers-reduced-motion: reduce)";
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(reducedQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(reducedQuery).matches,
    () => false,
  );
}

/** Şifreli metin: her harf yerine sabit bir onaltılık rakam. Uzunluk aynı kalır, satır kırılımı oynamaz. */
const toCipher = (s: string) =>
  Array.from(s, (c, i) => (c === " " ? " " : "0123456789abcdef"[(c.charCodeAt(0) * 31 + i * 17) % 16])).join("");

function Decipher({ text, open, instant }: { text: string; open: boolean; instant: boolean }) {
  const cipher = useMemo(() => toCipher(text), [text]);
  const [k, setK] = useState(open ? text.length : 0);
  useEffect(() => {
    const target = open ? text.length : 0;
    let raf = 0;
    const start = performance.now();
    const dur = open ? 900 : 350;
    const tick = (now: number) => {
      const p = instant ? 1 : Math.min(1, (now - start) / dur);
      setK(Math.round(open ? p * target : (1 - p) * text.length));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, instant, text.length]);
  return (
    <p className="font-mono text-[13.5px] leading-relaxed break-all">
      <span>{text.slice(0, k)}</span>
      <span className="text-ink-3">{cipher.slice(k)}</span>
    </p>
  );
}

const STEP_MS = 2600;

export function FlowDemo({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const reduced = useReducedMotion();
  const [at, setAt] = useState(0);
  const step = reduced ? 3 : at;
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => document.visibilityState === "visible" && setAt((n) => (n + 1) % 4), STEP_MS);
    return () => clearInterval(id);
    // `at` bağımlılığı: elle seçilen adım sayacı baştan başlatır.
  }, [reduced, at]);
  const open = step === 3;
  const shares = open ? 2 : 0;

  return (
    <div className="grid gap-6 rounded-[28px] border-2 border-rule-strong bg-stage p-5 sm:p-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_auto] lg:items-center lg:gap-10">
      <ol className="flex flex-col gap-1">
        {tl.flow.map(([title, body], i) => {
          const on = i === step;
          return (
            <li key={title} className={`relative overflow-hidden rounded-[18px] transition-colors duration-300 ${on ? "bg-seal-soft" : ""}`}>
              <button type="button" onClick={() => setAt(i)} aria-current={on ? "step" : undefined} className="flex w-full gap-3.5 px-4 py-3 text-left">
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-[13px] font-extrabold transition-colors duration-300 ${
                    on ? "border-seal bg-seal text-seal-ink" : i < step ? "border-seal-text text-seal-text" : "border-rule-strong text-ink-3"
                  }`}
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block font-extrabold transition-colors ${on ? "text-ink" : "text-ink-3"}`}>{title}</span>
                  <span className={`grid text-[14px] leading-snug text-ink-2 transition-[grid-template-rows,opacity] duration-300 ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                    <span className="overflow-hidden pt-1">{body}</span>
                  </span>
                </span>
              </button>
              {on && !reduced && <span key={at} aria-hidden className="flow-bar absolute bottom-0 left-0 h-[3px] w-full origin-left bg-seal" style={{ animationDuration: `${STEP_MS}ms` }} />}
            </li>
          );
        })}
      </ol>

      <div className="ground-cream rounded-[24px] bg-[var(--ground)] p-5 text-ink shadow-[0_0_80px_-30px_rgb(213_62_15/0.7)] sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <span className="rounded-full bg-orange px-3 py-1 text-[12px] font-bold text-white">{tl.flowRule}</span>
          <span className={`rounded-full px-3 py-1 text-[12px] font-bold transition-colors duration-300 ${open ? "bg-navy text-white" : "bg-black text-white"}`}>
            {open ? t.tour.opened : tl.flowLocked}
          </span>
        </div>
        <p className="mt-4 text-[1.375rem] font-extrabold tracking-[-0.02em]">{tl.flowNote}</p>
        <div className="mt-3 rounded-[16px] border-2 border-dashed border-rule-strong p-4">
          <Decipher text={t.tour.sample} open={open} instant={reduced} />
        </div>
        <div
          className={`mt-3 flex items-center gap-3 rounded-[16px] px-4 py-3 transition-[opacity,transform,background-color] duration-300 ${
            step >= 2 ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
          } ${open ? "bg-black text-white" : "bg-paper-3"}`}
        >
          <LogoMark className={`h-8 w-auto shrink-0 ${open ? "text-orange" : "text-ink"}`} />
          <div className="min-w-0">
            <p className={`text-[12px] ${open ? "text-white/70" : "text-ink-3"}`}>{tl.flowAt}</p>
            <p className="font-mono text-[13.5px] font-bold">GB7M…K2QX · 250 USDC</p>
          </div>
          <span className={`ml-auto text-[13px] font-bold transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}>✓</span>
        </div>
      </div>

      <div className="flex items-center justify-center gap-4 lg:flex-col" aria-label={`${t.tour.openShares}: ${shares}/3`}>
        <div className="flex gap-2 lg:flex-col">
          {[0, 1, 2].map((s) => (
            <span
              key={s}
              aria-hidden
              className={`grid size-12 place-items-center rounded-[14px] border-2 font-mono text-[13px] font-bold transition-[background-color,border-color,color,transform] duration-300 ${
                open && s < 2 ? "scale-105 border-seal bg-seal text-seal-ink" : step >= 1 ? "border-rule-strong text-ink-2" : "border-rule text-ink-3"
              }`}
              style={{ transitionDelay: open ? `${s * 180}ms` : "0ms" }}
            >
              k{s + 1}
            </span>
          ))}
        </div>
        <p className="text-center">
          <span className="block text-[1.75rem] font-extrabold leading-none tabular-nums">{shares}/3</span>
          <span className="text-[12px] text-ink-3">{t.tour.openShares}</span>
        </p>
      </div>
    </div>
  );
}
