"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { copy, type Mark } from "./copy";
import { BAL, CALLERS, FX_MS, act, useMachine, view, type LogEntry } from "./machine";
import { MobileBar, Panel, TabsBar } from "./panel";
import { Stage } from "./stage";
import styles from "./exhibit.module.css";

function formatLog(lang: Lang, entry: LogEntry): string {
  const c = copy[lang];
  const a = entry.args;
  switch (entry.key) {
    case "seal":
      return c.log.seal(Number(a[0]), Number(a[1]), Number(a[2]), String(a[3]));
    case "create":
      return c.log.create;
    case "checkNo":
      return c.log.checkNo(Number(a[0]), Number(a[1]));
    case "request":
      return c.log.request(Number(a[0]));
    case "requestAgain":
      return c.log.requestAgain;
    case "requestAuthor":
      return c.log.requestAuthor;
    case "reply":
      return c.log.reply(Number(a[0]));
    case "share":
      return c.log.share(Number(a[0]), Boolean(a[1]));
    case "decrypt":
      return c.log.decrypt(Number(a[0]), Number(a[1]), String(a[2]));
    case "fail": {
      const f = String(a[0]) as keyof typeof c.faults;
      return c.log.fail(c.faults[f] ?? c.faults.other);
    }
    case "noRule":
      return c.log.noRule(Number(a[0]));
  }
}

export function Exhibit({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const machine = useMachine();
  const v = view(machine, t.tour.sample);
  const rootRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [typing, setTyping] = useState(false);
  const [attract, setAttract] = useState<"none" | "glance" | "led">("none");
  const [inView, setInView] = useState(true);

  // Lazy-load wasm on idle (or immediately on first interaction)
  useEffect(() => {
    const ric = window.requestIdleCallback;
    if (ric) {
      const id = ric(() => void act.boot(), { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(() => void act.boot(), 500);
    return () => window.clearTimeout(timer);
  }, []);

  // End active FX cleanly after its CSS duration
  useEffect(() => {
    const fx = machine.fx;
    if (!fx) return;
    const timer = window.setTimeout(() => act.fxEnd(fx.n), FX_MS[fx.name]);
    return () => window.clearTimeout(timer);
  }, [machine.fx]);

  // Observe visibility for attract bursts
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(Boolean(e?.isIntersecting)), {
      threshold: 0.25,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Occasional subtle attract cue while untouched
  useEffect(() => {
    if (machine.touched || machine.paused || !inView) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let step = 0;
    const cues: readonly ("glance" | "led")[] = ["glance", "led"];
    let clearTimer = 0;
    const id = window.setInterval(() => {
      const cue = cues[step % cues.length]!;
      step += 1;
      setAttract(cue);
      clearTimer = window.setTimeout(() => setAttract("none"), 1400);
    }, 6500);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(clearTimer);
    };
  }, [machine.touched, machine.paused, inView]);

  const effectiveAttract = machine.touched || machine.paused || !inView ? "none" : attract;

  const rosterLabel = (id: "author" | "low" | "high" | "one" | "team") => {
    if (!machine.sealed && id !== "author") {
      const pair = c.roster[id];
      return { who: pair[0], verdict: c.roster.none };
    }
    if (id === "high") {
      return { who: c.roster.high[0], verdict: machine.read ? c.roster.high[2] : c.roster.high[1] };
    }
    const pair = c.roster[id];
    return { who: pair[0], verdict: pair[1] };
  };

  const cycleGuard = (idx: 0 | 1 | 2) => {
    const current = machine.bench?.guards[idx] ?? "honest";
    const next = current === "honest" ? "silent" : current === "silent" ? "lying" : "honest";
    act.setGuard(idx, next, t.tour.sample);
  };

  const marksList: readonly Mark[] = ["real", "recorded", "staged"];

  return (
    <section
      ref={rootRef}
      id="exhibit"
      aria-labelledby="how-exhibit-heading"
      className={styles.section}
      onPointerDown={() => act.touch()}
      onKeyDown={() => act.touch()}
      onFocusCapture={() => act.touch()}
    >
      <h2 id="how-exhibit-heading" className="sr-only">
        {c.exhibit.heading}
      </h2>

      <div className={styles.card}>
        <div className={styles.grid}>
          <TabsBar lang={lang} machine={machine} />
          <div className={styles.stageCol}>
            <p className="sr-only">{c.exhibit.art}</p>
            <Stage
              lang={lang}
              machine={machine}
              view={v}
              attract={effectiveAttract}
              onTicket={() => inputRef.current?.focus()}
              onGate={() => void act.knock(t.tour.sample)}
              onGuard={cycleGuard}
            />
            {machine.beat === "knock" && (
              <div className={styles.stageQuickBar} role="group" aria-label={c.callers.legend}>
                {CALLERS.map((caller) => (
                  <button
                    key={caller}
                    type="button"
                    aria-pressed={machine.caller === caller}
                    className={styles.quickPill}
                    onClick={() => act.pick(caller)}
                  >
                    {caller === "author" ? (lang === "tr" ? "Yazan" : "Author") : `${BAL[caller]} XLM`}
                  </button>
                ))}
              </div>
            )}
            {machine.beat === "break" && (
              <div className={styles.stageQuickBar} role="group" aria-label={c.bench.legend}>
                <button
                  type="button"
                  aria-pressed={Boolean(machine.bench?.tamper)}
                  className={`${styles.quickPill} ${styles.quickPillAlert}`}
                  onClick={() => act.setTamper(!(machine.bench?.tamper ?? false), t.tour.sample)}
                >
                  {lang === "tr" ? "Şifreli metni boz" : "Tamper ciphertext"}
                </button>
                {(machine.bench?.tamper || machine.bench?.guards.some((g) => g !== "honest")) && (
                  <button
                    type="button"
                    className={styles.quickReset}
                    onClick={() => act.fixBench(t.tour.sample)}
                  >
                    {c.bench.fix}
                  </button>
                )}
              </div>
            )}
          </div>

          <Panel
            lang={lang}
            machine={machine}
            view={v}
            inputRef={inputRef}
            onTypingChange={setTyping}
            nudgeArrow={effectiveAttract === "led"}
          />
        </div>

        <MobileBar lang={lang} machine={machine} view={v} typing={typing} />

        <div className={styles.roster}>
          <h3 className={styles.rosterTitle}>{c.roster.title}</h3>
          <ul className={styles.rosterList}>
            {v.roster.map((item) => {
              const info = rosterLabel(item.id);
              const pulse = item.id === "team" && Boolean(machine.team);
              return (
                <li
                  key={item.id}
                  data-tone={item.tone}
                  className={`${styles.rosterChip} ${pulse ? styles.rosterPulse : ""}`}
                >
                  <span className={styles.rosterLeft}>
                    <span className={styles.rosterDot} aria-hidden />
                    <span className={styles.rosterWho}>{info.who}</span>
                  </span>
                  <span className={styles.rosterVerdict}>{info.verdict}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className={styles.metaRow}>
        <p className={styles.notice}>{c.exhibit.notice}</p>

        <details className={styles.logDetails}>
          <summary className={styles.logSummary}>
            <span>{c.log.summary}</span>
            <span className="font-mono text-[12px] text-ink-3">{machine.log.length}</span>
          </summary>
          <div className={styles.logBody}>
            <div className={styles.logLegend}>
              {marksList.map((m) => (
                <span key={m} className={styles.markItem}>
                  <span className={styles.glyph} data-mark={m} aria-hidden />
                  <span>
                    <strong className="text-ink">{c.marks[m]}</strong> — {c.marksHelp[m]}
                  </span>
                </span>
              ))}
            </div>
            {machine.log.length === 0 ? (
              <p className="font-mono text-[0.78rem] text-ink-3">{c.log.empty}</p>
            ) : (
              <ol className={styles.logList}>
                {machine.log.map((entry, idx) => (
                  <li key={idx} className={styles.logRow}>
                    <span className={`${styles.glyph} mt-1.5`} data-mark={entry.mark} aria-hidden />
                    <span>{formatLog(lang, entry)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
