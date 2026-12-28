"use client";

import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { PassPrinter, type PrintState } from "./pass-printer";
import styles from "./link-guide.module.css";

const copy = {
  tr: {
    title: "Paylaşmadan", end: "önce", demo: "FERN demosu", reset: "Sıfırla",
    tabs: ["Erişim", "Bakiye", "Kopya", "Süre"],
    questions: ["İçindekini kim görür?", "Token'lar el değiştirirse?", "Kopya da silinir mi?", "Link ne kadar yaşar?"],
    prompt: "En az 100 FERN gerekiyor. Bir cüzdanla dene.",
    low: (name: string, gap: number) => `${name} cüzdanında ${gap} FERN eksik. İçindeki gizli kaldı.`,
    open: (name: string) => `${name} linki açtı. 2. sezon cuma 18:00'de.`,
    pull: "Kopya için bileti çek.",
    copied: "Kopyan hazır. Linki kaldırmayı dene.",
    removed: "Link kaldırıldı. Yeni açılışlar durdu.",
    expired: "Süre doldu. Yeni açılışlar durdu.",
    kept: "Kopyan sende.",
    transfer: "200 FERN’i iki cüzdana dağıt",
    transferTo: (to: "A" | "B") => `60 FERN → ${to}’ye gönder`,
    passShort: "≥ 100",
    failShort: "< 100",
    save: "Bileti kopyala", remove: "Demo linkini kaldır", restore: "Kaldırmayı geri al",
    needsOpen: "Kopya almak için önce bileti aç.",
    time: "Zamanı değiştir", month: (n: number) => n ? `${n}. ay` : "Bugün",
    monthShort: (n: number) => n ? `${n}. ay` : "Bugün",
    try: "ile dene", next: "Sonraki", restart: "Tekrar dene",
    live: "Demo linki aktif.", link: "Linke dön", rewind: "Geri al ve süreyi dene",
  },
  en: {
    title: "Before you", end: "share", demo: "FERN demo", reset: "Reset",
    tabs: ["Access", "Balance", "Copy", "Time"],
    questions: ["Who sees what's inside?", "What if the tokens move?", "Does the copy vanish too?", "How long does a link last?"],
    prompt: "It takes 100 FERN to open. Try a wallet.",
    low: (name: string, gap: number) => `Wallet ${name} is ${gap} FERN short. The message stays hidden.`,
    open: (name: string) => `${name} opened it. Season 2 starts Friday, 18:00.`,
    pull: "Pull the ticket to keep a copy.",
    copied: "Copy saved. Try removing the link.",
    removed: "Link removed. No new opens.",
    expired: "Link expired. No new opens.",
    kept: "You still have the copy.",
    transfer: "Split 200 FERN between wallets",
    transferTo: (to: "A" | "B") => `Send 60 FERN → ${to}`,
    passShort: "≥ 100",
    failShort: "< 100",
    save: "Copy ticket", remove: "Remove demo link", restore: "Undo removal",
    needsOpen: "Open the ticket first to make a copy.",
    time: "Move through time", month: (n: number) => n ? `Month ${n}` : "Today",
    monthShort: (n: number) => n ? `Mo ${n}` : "Today",
    try: "Try", next: "Next", restart: "Try again",
    live: "The demo link is active.", link: "Back to editor", rewind: "Undo and try expiry",
  },
};

// Kullanıcının cüzdanı ve formundan bağımsız, tek bir örnek link.
const initial = { a: 120, visitor: null as "A" | "B" | null, month: 0, removed: false, saved: false, print: 0 };

export function LinkGuide({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const answers = [t.know5, t.know4, t.know3, t.know6];
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState<number[]>([0]);
  const [demo, setDemo] = useState(initial);
  const id = useId();
  const { a, visitor, month, removed, saved } = demo;
  const balance = { A: a, B: 200 - a };
  const state: PrintState = removed ? "removed" : month >= 6 ? "expired"
    : !visitor ? "ready" : balance[visitor] >= 100 ? "open" : "denied";
  const blocked = removed || month >= 6;
  const showWallets = step < 2 || (step === 2 && !saved && !blocked && state !== "open");
  const statusTone = blocked ? "blocked" : state === "open" ? "open" : state === "denied" ? "denied" : "ready";
  const nextReceiver: "A" | "B" = a >= 100 ? "B" : "A";

  function goTo(target: number) {
    setStep(target);
    setVisited((v) => (v.includes(target) ? v : [...v, target]));
  }
  function reset() {
    setStep(0);
    setVisited([0]);
    setDemo({ ...initial, print: demo.print + 1 });
  }
  function next() {
    if (step === 3) return reset();
    if (step === 2 && removed) setDemo({ ...demo, removed: false });
    goTo(step + 1);
  }
  function save() {
    if (state === "open" && !saved) {
      setDemo({ ...demo, saved: true });
      goTo(2);
    }
  }
  function quickTransfer() {
    if (blocked) return;
    const nextA = a >= 100 ? 40 : 120;
    const receiver: "A" | "B" = nextA >= 100 ? "A" : "B";
    setDemo({ ...demo, a: nextA, visitor: receiver, print: demo.print + 1 });
  }
  function feedback() {
    if (blocked) return [removed ? c.removed : c.expired, saved && c.kept].filter(Boolean).join(" ");
    if (step === 3) return c.live;
    if (step === 2 && saved) return c.copied;
    if (state === "denied" && visitor) return c.low(visitor, 100 - balance[visitor]);
    if (state === "open" && visitor) return saved ? c.open(visitor) : `${c.open(visitor)} ${c.pull}`;
    return step === 2 ? c.needsOpen : c.prompt;
  }

  const statusText = feedback();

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
        <Link href="/communities">{t.tour.gateReplay} ↗</Link>
      </div>
      <div className={styles.exhibit}>
        <div className={styles.stage}>
          <PassPrinter
            lang={lang}
            state={state}
            copy={saved}
            print={demo.print}
            visitor={visitor}
            visitorBalance={visitor ? balance[visitor] : null}
            month={month}
            step={step}
            onCopy={save}
            onPrint={() => setDemo({ ...demo, print: demo.print + 1 })}
          />
          <span className={styles.demo}>{c.demo}</span>
          <button type="button" className={styles.reset} onClick={reset} aria-label={c.reset} title={c.reset}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7" /></svg>
          </button>
        </div>
        <div className={styles.panel}>
          <div role="group" aria-label={c.demo} className={styles.tabs}>
            {c.tabs.map((label, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={step === i}
                data-visited={visited.includes(i) && step !== i ? "true" : undefined}
                onClick={() => goTo(i)}
              >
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
              <div className={styles.rangeBlock}>
                <label className={styles.range} style={{ "--pct": `${(a / 200) * 100}%` } as CSSProperties}>
                  <span>
                    {c.transfer}
                    <strong>A: {a} · B: {200 - a}</strong>
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="200"
                    step="5"
                    value={a}
                    disabled={blocked}
                    aria-valuetext={`A: ${a} FERN, B: ${200 - a} FERN`}
                    onChange={(e) => setDemo({ ...demo, a: e.target.valueAsNumber, visitor: visitor ?? "A" })}
                  />
                </label>
                <button type="button" className={styles.quickBtn} disabled={blocked} onClick={quickTransfer}>
                  {c.transferTo(nextReceiver)} ⇄
                </button>
              </div>
            )}
            {step === 3 && !removed && (
              <div className={styles.rangeBlock}>
                <label className={styles.range} style={{ "--pct": `${(month / 7) * 100}%` } as CSSProperties}>
                  <span>{c.time}<strong>{c.month(month)}</strong></span>
                  <input
                    type="range"
                    min="0"
                    max="7"
                    value={month}
                    aria-valuetext={c.month(month)}
                    onChange={(e) => setDemo({ ...demo, month: e.target.valueAsNumber })}
                  />
                </label>
                <div className={styles.ticks} role="group" aria-label={c.time}>
                  {[0, 3, 6].map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-cliff={m === 6 ? "true" : undefined}
                      aria-pressed={month === m || (m === 6 && month >= 6)}
                      onClick={() => setDemo({ ...demo, month: m })}
                    >
                      {c.monthShort(m)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showWallets && (
              <div className={styles.wallets}>
                {(["A", "B"] as const).map((name) => {
                  const ok = balance[name] >= 100;
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={blocked}
                      aria-pressed={visitor === name}
                      data-ok={ok ? "true" : "false"}
                      onClick={() => setDemo({ ...demo, visitor: name, print: demo.print + 1 })}
                    >
                      <span className={styles.avatar}>{name}</span>
                      <span className={styles.walletInfo}>
                        <span className={styles.walletTop}>
                          <strong>{balance[name]} FERN</strong>
                          <em className={styles.badge}>{ok ? `✓ ${c.passShort}` : c.failShort}</em>
                        </span>
                        <span className={styles.meter} aria-hidden>
                          <i style={{ width: `${Math.min(100, (balance[name] / 200) * 100)}%` }} />
                        </span>
                        <small>{lang === "tr" ? `${name} ${c.try}` : `${c.try} ${name}`} ↗</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {step === 2 && !removed && state === "open" && !saved && (
              <button type="button" className={styles.save} onClick={save}>{c.save} ⧉</button>
            )}
            {removed ? (
              <button type="button" className={styles.undo} onClick={() => setDemo({ ...demo, removed: false })}>{c.restore} ↶</button>
            ) : month >= 6 && step !== 3 ? (
              <button type="button" className={styles.undo} onClick={() => goTo(3)}>{c.time} →</button>
            ) : step === 2 && (
              <button type="button" className={styles.undo} onClick={() => setDemo({ ...demo, removed: true })}>{c.remove}</button>
            )}
            <p key={statusText} role="status" className={styles.status} data-tone={statusTone}>
              <span aria-hidden className={styles.statusDot} />
              {statusText}
            </p>
          </div>
          <div className={styles.navigation}>
            <div className={styles.progress}>
              <span aria-hidden>0{step + 1} / 04</span>
              <span aria-hidden className={styles.progressTrack}>
                <i style={{ width: `${((step + 1) / 4) * 100}%` }} />
              </span>
            </div>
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
