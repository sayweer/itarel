"use client";

import { useEffect, useRef } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { BAL, CALLERS, MAX_BYTES, act, utf8Length, type GuardMode, type Machine } from "./machine";
import styles from "./exhibit.module.css";

const GUARD_MODES: readonly GuardMode[] = ["honest", "silent", "lying"];
const STEPS = ["lock", "knock", "open"] as const;

function Bench({ lang, machine, sample }: { lang: Lang; machine: Machine; sample: string }) {
  const c = copy[lang];
  const guards = machine.bench?.guards ?? ["honest", "honest", "honest"];
  const tamper = machine.bench?.tamper ?? false;
  const dirty = guards.some((g) => g !== "honest") || tamper;

  return (
    <div>
      <fieldset>
        <legend className="sr-only">{c.bench.legend}</legend>
        <div className={styles.benchList}>
          {([0, 1, 2] as const).map((idx) => (
            <div key={idx} className={styles.benchRow}>
              <span className={styles.benchName}>{c.bench.server(idx + 1)}</span>
              <div className={styles.options} role="group" aria-label={c.bench.server(idx + 1)}>
                {GUARD_MODES.map((mode) => (
                  <label key={mode}>
                    <input
                      type="radio"
                      name={`how-guard-${idx}`}
                      checked={guards[idx] === mode}
                      onChange={() => act.setGuard(idx, mode, sample)}
                    />
                    <span>{c.bench[mode]}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      <div className={styles.switchRow}>
        <button
          type="button"
          role="switch"
          aria-checked={tamper}
          className={styles.switchBtn}
          onClick={() => act.setTamper(!tamper, sample)}
        >
          <span className={styles.switchTrack}>
            <span className={styles.switchKnob} />
          </span>
          <span>{c.bench.tamper}</span>
        </button>

        {dirty && (
          <button type="button" className={styles.fixLink} onClick={() => act.fixBench(sample)}>
            {c.bench.fix}
          </button>
        )}
      </div>
    </div>
  );
}

function Check() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

export function Panel({ lang, machine: m }: { lang: Lang; machine: Machine }) {
  const sample = dicts[lang].tour.sample;
  const c = copy[lang];
  const value = m.draft ?? sample;
  const bytes = utf8Length(value);
  const error = !bytes ? c.compose.empty : bytes > MAX_BYTES ? c.compose.tooLong : null;
  const current = STEPS.findIndex((step) => step === m.beat);
  const title = useRef<HTMLHeadingElement>(null);
  const phase = m.beat === "open" && m.read ? "revealed" : m.beat;
  const previous = useRef(phase);

  useEffect(() => {
    if (previous.current === phase) return;
    previous.current = phase;
    const heading = title.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    // Keep the ticket in view with the active controls, even on short screens.
    const section = heading.closest("section");
    const active = heading.closest("li") ?? heading.parentElement;
    if (!section || !active) return;
    const top = section.getBoundingClientRect().top;
    const bounds = active.getBoundingClientRect();
    if (bounds.top < 90 || bounds.bottom > window.innerHeight || top < 84) {
      const offset = Math.min(bounds.top - 100, Math.max(top - 100, bounds.bottom - window.innerHeight + 16));
      window.scrollBy({ top: offset, behavior: "instant" });
    }
  }, [phase]);

  if (m.engine === "failed") {
    return (
      <div role="alert">
        <p className={styles.error}>{c.status.failed}</p>
        <button className={styles.secondary} onClick={() => window.location.reload()}>{c.exhibit.retry}</button>
      </div>
    );
  }

  if (m.beat === "norule" || m.beat === "break") {
    const result = m.bench?.result;
    const messages = {
      all: c.status.benchAll, down: c.status.benchDown, liar: c.status.benchLiar,
      one: c.status.benchOne, none: c.status.benchNone, tamper: c.status.benchTamper,
    };
    return (
      <div className={styles.experiment}>
        <h2 ref={title} tabIndex={-1}>{c.beats[m.beat].title}</h2>
        <p>{c.beats[m.beat].body}</p>
        <div className={styles.feedback} role="status">
          {m.beat === "norule" ? c.status.noRule(m.opens) : result && messages[result]}
          {m.beat === "norule" && <blockquote dir="auto">{m.team?.text}</blockquote>}
        </div>
        {m.beat === "break" && <Bench lang={lang} machine={m} sample={sample} />}
        <button className={styles.secondary} onClick={act.chooseWallet}>← {c.next.back}</button>
      </div>
    );
  }

  const revealed = m.beat === "open" && m.read;
  return (
    <ol className={styles.steps}>
      {STEPS.map((step, index) => {
        const active = index === current;
        const done = index < current || (active && revealed);
        return (
          <li key={step} aria-current={active ? "step" : undefined} className={styles.step} data-done={done ? "" : undefined}>
            <div className={styles.stepHead}>
              <span className={styles.number} aria-hidden>{done ? <Check /> : index + 1}</span>
              <h2 tabIndex={-1} ref={active ? title : undefined}>
                {done ? c.beats[step].done : c.beats[step].title}
              </h2>
              {index < current && (
                <button type="button" className={styles.secondary} onClick={step === "lock" ? act.edit : act.chooseWallet}>
                  {step === "lock" ? c.next.edit : c.next.change}
                </button>
              )}
            </div>
            {active && (
              <div className={styles.body}>
                {step === "lock" ? (
                  <>
                    <p>{c.beats.lock.body}</p>
                    <div className={styles.field}>
                      <label htmlFor="how-secret">
                        {c.compose.label}
                        <span>{bytes} / {MAX_BYTES} B</span>
                      </label>
                      <textarea
                        id="how-secret"
                        rows={2}
                        autoComplete="off"
                        spellCheck={false}
                        value={value}
                        disabled={m.engine === "cold"}
                        readOnly={m.busy}
                        aria-invalid={!!error}
                        aria-describedby={error ? "how-error" : undefined}
                        onChange={(event) => act.type(event.target.value)}
                      />
                    </div>
                    {error && <p id="how-error" role="alert" className={styles.error}>{error}</p>}
                    <button type="button" className={styles.primary} disabled={!!error || m.busy || m.engine === "cold"} onClick={() => void act.lock(sample)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                        <rect x="4" y="10" width="16" height="12" rx="3" />
                        <path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4" />
                      </svg>
                      {m.busy ? c.next.busy : c.next.lock}
                    </button>
                  </>
                ) : step === "knock" ? (
                  <>
                    <p>{c.beats.knock.body}</p>
                    <fieldset>
                      <legend className="sr-only">{c.callers.legend}</legend>
                      <div className={styles.options}>
                        {CALLERS.map((caller) => (
                          <label key={caller}>
                            <input type="radio" name="how-caller" checked={m.caller === caller} onChange={() => act.pick(caller)} />
                            <span>{caller === "author" ? c.callers.author : `${BAL[caller]} FERN`}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div role="status" className={styles.error}>{m.verdict && !m.verdict.ok && c.status.refused}</div>
                    <button type="button" className={styles.primary} onClick={act.knock}>
                      {c.next.check} <span aria-hidden>→</span>
                    </button>
                  </>
                ) : (
                  <>
                    <div role="status" className={styles.feedback}>
                      {m.read ? <blockquote dir="auto">{m.read.text}</blockquote>
                        : m.caller === "author" ? c.status.grantedAuthor : c.status.granted(BAL[m.caller])}
                    </div>
                    <p>{m.read ? c.status.opened : c.beats.open.body}</p>
                    {m.read ? (
                      <div className={styles.actions}>
                        <button type="button" className={styles.primary} onClick={act.chooseWallet}>{c.next.another}</button>
                        <button type="button" className={styles.secondary} onClick={act.reset}>{c.next.restart}</button>
                      </div>
                    ) : (
                      <button type="button" className={styles.primary} onClick={act.open}>
                        {c.next.open} <span aria-hidden>→</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
