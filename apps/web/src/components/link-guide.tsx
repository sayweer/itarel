"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { PassPrinter, type PrintState } from "./pass-printer";
import styles from "./link-guide.module.css";

const copy = {
  tr: {
    title: "Kilitlemeden", end: "önce", demo: "Kulis demosu", reset: "Sıfırla",
    tabs: ["Erişim", "Bakiye", "Kopya", "Süre"],
    questions: ["Kodu kim görebilir?", "Tokenlar el değiştirirse?", "Kopya da silinir mi?", "Link ne kadar yaşar?"],
    prompt: "En az 100 XLM gerekiyor. Bir cüzdanla dene.",
    low: (name: string, gap: number) => `${name} cüzdanında ${gap} XLM eksik. Kod gizli kaldı.`,
    open: (name: string) => `${name} bileti açtı. Kapı kodu 4471.`,
    pull: "Kopya için bileti çek.",
    copied: "Kopyan hazır. Linki kaldırmayı dene.",
    removed: "Link kaldırıldı. Yeni açılışlar durdu.",
    expired: "Süre doldu. Yeni açılışlar durdu.",
    kept: "Kopyan sende.",
    transfer: "200 XLM’i iki cüzdana dağıt",
    save: "Bileti kopyala", remove: "Demo linkini kaldır", restore: "Kaldırmayı geri al",
    needsOpen: "Kopya almak için önce bileti aç.",
    time: "Zamanı değiştir", month: (n: number) => n ? `${n}. ay` : "Bugün",
    try: "ile dene", next: "Sonraki", restart: "Tekrar dene",
    live: "Demo linki aktif.", link: "Linke dön", rewind: "Geri al ve süreyi dene",
  },
  en: {
    title: "Before you", end: "lock", demo: "Backstage demo", reset: "Reset",
    tabs: ["Access", "Balance", "Copy", "Time"],
    questions: ["Who can see the code?", "What if the tokens move?", "Does the copy vanish too?", "How long does a link last?"],
    prompt: "It takes 100 XLM to open. Try a wallet.",
    low: (name: string, gap: number) => `Wallet ${name} is ${gap} XLM short. The code stays hidden.`,
    open: (name: string) => `${name} opened the pass. Door code 4471.`,
    pull: "Pull the ticket to keep a copy.",
    copied: "Copy saved. Try removing the link.",
    removed: "Link removed. No new opens.",
    expired: "Link expired. No new opens.",
    kept: "You still have the copy.",
    transfer: "Split 200 XLM between wallets",
    save: "Copy ticket", remove: "Remove demo link", restore: "Undo removal",
    needsOpen: "Open the ticket first to make a copy.",
    time: "Move through time", month: (n: number) => n ? `Month ${n}` : "Today",
    try: "Try", next: "Next", restart: "Try again",
    live: "The demo link is active.", link: "Back to editor", rewind: "Undo and try expiry",
  },
};

// Kullanıcının cüzdanı ve formundan bağımsız, tek bir örnek davet.
const initial = { a: 120, visitor: null as "A" | "B" | null, month: 0, removed: false, saved: false, print: 0 };

export function LinkGuide({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const answers = [t.know5, t.know4, t.know3, t.know6];
  const [step, setStep] = useState(0);
  const [demo, setDemo] = useState(initial);
  const id = useId();
  const { a, visitor, month, removed, saved } = demo;
  const balance = { A: a, B: 200 - a };
  const state: PrintState = removed ? "removed" : month >= 6 ? "expired"
    : !visitor ? "ready" : balance[visitor] >= 100 ? "open" : "denied";
  const blocked = removed || month >= 6;
  const showWallets = step < 2 || (step === 2 && !saved && !blocked && state !== "open");

  function reset() {
    setStep(0);
    setDemo({ ...initial, print: demo.print + 1 });
  }
  function next() {
    if (step === 3) return reset();
    if (step === 2 && removed) setDemo({ ...demo, removed: false });
    setStep(step + 1);
  }
  function save() {
    if (state === "open" && !saved) {
      setDemo({ ...demo, saved: true });
      setStep(2);
    }
  }
  function feedback() {
    if (blocked) return [removed ? c.removed : c.expired, saved && c.kept].filter(Boolean).join(" ");
    if (step === 3) return c.live;
    if (step === 2 && saved) return c.copied;
    if (state === "denied" && visitor) return c.low(visitor, 100 - balance[visitor]);
    if (state === "open" && visitor) return saved ? c.open(visitor) : `${c.open(visitor)} ${c.pull}`;
    return step === 2 ? c.needsOpen : c.prompt;
  }

  return (
    <section id="trust" className={styles.guide} data-step={step} aria-labelledby={id}>
      <div className={styles.intro}>
        <h2 id={id}>
          {c.title} <span>{c.end}
            <svg viewBox="0 0 160 16" preserveAspectRatio="none" aria-hidden>
              <path d="M3 11Q49 0 157 5Q92 6 45 14" />
            </svg>
          </span>
        </h2>
        <Link href="/?tour=1">{t.tour.gateReplay} ↗</Link>
      </div>
      <div className={styles.exhibit}>
        <div className={styles.stage}>
          <PassPrinter lang={lang} state={state} copy={saved} print={demo.print} onCopy={save}
            onPrint={() => setDemo({ ...demo, print: demo.print + 1 })} />
          <span className={styles.demo}>{c.demo}</span>
          <button type="button" className={styles.reset} onClick={reset} aria-label={c.reset} title={c.reset}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7" /></svg>
          </button>
        </div>
        <div className={styles.panel}>
          <div role="group" aria-label={c.demo} className={styles.tabs}>
            {c.tabs.map((label, i) => (
              <button type="button" key={i} aria-pressed={step === i} onClick={() => setStep(i)}>
                {label}
              </button>
            ))}
          </div>
          <div key={step} className={styles.text}>
            <h3>{c.questions[step]}</h3>
            <p>{answers[step]}</p>
          </div>
          <div className={styles.controls}>
            {step === 1 && (
              <label className={styles.range}>
                {c.transfer}
                <input type="range" min="0" max="200" step="5" value={a} disabled={blocked}
                  aria-valuetext={`A: ${a} XLM, B: ${200 - a} XLM`}
                  onChange={(e) => setDemo({ ...demo, a: e.target.valueAsNumber, visitor: visitor ?? "A" })} />
              </label>
            )}
            {step === 3 && !removed && (
              <label className={styles.range}>
                <span>{c.time}<strong>{c.month(month)}</strong></span>
                <input type="range" min="0" max="7" value={month} aria-valuetext={c.month(month)}
                  onChange={(e) => setDemo({ ...demo, month: e.target.valueAsNumber })} />
              </label>
            )}
            {showWallets && (
              <div className={styles.wallets}>
                {(["A", "B"] as const).map((name) => (
                  <button key={name} type="button" disabled={blocked}
                    aria-pressed={visitor === name}
                    onClick={() => setDemo({ ...demo, visitor: name, print: demo.print + 1 })}>
                    <span>{name}</span>
                    <span>{balance[name]} XLM<small>{lang === "tr" ? `${name} ${c.try}` : `${c.try} ${name}`} ↗</small></span>
                  </button>
                ))}
              </div>
            )}
            {step === 2 && !removed && state === "open" && !saved && (
              <button type="button" className={styles.save} onClick={save}>{c.save} ⧉</button>
            )}
            {removed ? (
              <button type="button" className={styles.undo} onClick={() => setDemo({ ...demo, removed: false })}>{c.restore} ↶</button>
            ) : month >= 6 && step !== 3 ? (
              <button type="button" className={styles.undo} onClick={() => setStep(3)}>{c.time} →</button>
            ) : step === 2 && (
              <button type="button" className={styles.undo} onClick={() => setDemo({ ...demo, removed: true })}>{c.remove}</button>
            )}
            <p role="status" className={styles.status}>{feedback()}</p>
          </div>
          <div className={styles.navigation}>
            <span aria-hidden>0{step + 1} / 04</span>
            <button type="button" onClick={next}>
              {step === 3 ? c.restart : step === 2 && removed ? c.rewind : c.next}
              <svg viewBox="0 0 24 24" aria-hidden><path d="M3 12h17m-7-7 7 7-7 7" /></svg>
            </button>
          </div>
        </div>
      </div>
      <div className={styles.notice}>
        <strong><span aria-hidden>!</span> Testnet beta</strong>
        <p>{t.know1} {t.know2}</p>
        <a href="#lock">{c.link} ↑</a>
      </div>
    </section>
  );
}
