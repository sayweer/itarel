"use client";

import Link from "next/link";
import type { RefObject } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { ErrorLine } from "../ui";
import { copy, type Mark } from "./copy";
import {
  BEATS,
  CALLERS,
  BAL,
  MAX_BYTES,
  act,
  utf8Length,
  type Caller,
  type GuardMode,
  type Machine,
  type PrimaryAction,
  type StatusKind,
  type View,
} from "./machine";
import styles from "./exhibit.module.css";

const GUARD_MODES: readonly GuardMode[] = ["honest", "silent", "lying"];

function formatStatus(lang: Lang, s: StatusKind): string {
  const st = copy[lang].status;
  switch (s.k) {
    case "idle":
      return st.idle;
    case "loading":
      return st.loading;
    case "failed":
      return st.failed;
    case "locked":
      return st.locked(s.plain, s.sealed);
    case "refused":
      return st.refused(s.bal, s.min);
    case "granted":
      return st.granted(s.n);
    case "grantedAgain":
      return st.grantedAgain(s.n);
    case "grantedAuthor":
      return st.grantedAuthor;
    case "opened":
      return st.opened;
    case "noRule":
      return st.noRule(s.n);
    case "benchAll":
      return st.benchAll;
    case "benchDown":
      return st.benchDown;
    case "benchLiar":
      return st.benchLiar;
    case "benchOne":
      return st.benchOne;
    case "benchNone":
      return st.benchNone;
    case "benchTamper":
      return st.benchTamper;
  }
}

function primaryLabel(lang: Lang, p: PrimaryAction, busy: boolean): string {
  const nx = copy[lang].next;
  if (busy) return nx.busy;
  switch (p.kind) {
    case "lock":
      return nx.lock;
    case "knock12":
      return nx.knockWallet(BAL.w12);
    case "knockCaller":
      return p.isAuthor ? nx.knockAuthor : nx.knockWallet(p.walletBal ?? BAL.w12);
    case "open":
      return nx.open;
    case "noRule":
      return nx.noRule;
    case "toBreak":
      return nx.toBreak;
    case "make":
      return nx.make;
  }
}

interface ComposeProps {
  lang: Lang;
  machine: Machine;
  sample: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onTypingChange: (typing: boolean) => void;
}

function Compose({ lang, machine, sample, inputRef, onTypingChange }: ComposeProps) {
  const c = copy[lang];
  const value = machine.draft ?? sample;
  const bytes = utf8Length(value);
  const tooLong = bytes > MAX_BYTES;
  const empty = bytes === 0;

  return (
    <div className={styles.controls}>
      <label htmlFor="how-secret" className={styles.fieldLabel}>
        <span>{c.compose.label}</span>
        <span className={styles.byteMeta}>
          {machine.sealed ? c.compose.sealed(machine.sealed.sealed.length) : c.compose.bytes(bytes)}
        </span>
      </label>
      <textarea
        ref={inputRef}
        id="how-secret"
        className={styles.textarea}
        value={value}
        onChange={(e) => act.type(e.target.value)}
        onFocus={() => onTypingChange(true)}
        onBlur={() => onTypingChange(false)}
        rows={2}
      />
      {tooLong ? (
        <p className={styles.fieldError}>{c.compose.tooLong}</p>
      ) : empty ? (
        <p className={styles.fieldError}>{c.compose.empty}</p>
      ) : (
        <p className={styles.fieldHint}>{machine.sealed ? c.compose.relock : c.compose.hint}</p>
      )}
    </div>
  );
}

function Callers({ lang, selected }: { lang: Lang; selected: Caller }) {
  const c = copy[lang];
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{c.callers.legend}</legend>
      <div className={styles.radioGrid}>
        {CALLERS.map((caller) => (
          <label key={caller} className={styles.radioPill}>
            <input
              type="radio"
              name="how-caller"
              checked={selected === caller}
              onChange={() => act.pick(caller)}
            />
            <span>{caller === "author" ? c.callers.author : c.callers.wallet(BAL[caller])}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Bench({ lang, machine, sample }: { lang: Lang; machine: Machine; sample: string }) {
  const c = copy[lang];
  const guards = machine.bench?.guards ?? ["honest", "honest", "honest"];
  const tamper = machine.bench?.tamper ?? false;
  const dirty = guards.some((g) => g !== "honest") || tamper;

  return (
    <div className={styles.controls}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{c.bench.legend}</legend>
        <div className={styles.benchList}>
          {([0, 1, 2] as const).map((idx) => (
            <div key={idx} className={styles.benchRow}>
              <span className={styles.benchName}>{c.bench.server(idx + 1)}</span>
              <div className={styles.benchModes}>
                {GUARD_MODES.map((mode) => (
                  <label key={mode} className={styles.modePill}>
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

function ProofMarks({ lang, proof }: { lang: Lang; proof: readonly [Mark, string][] }) {
  const c = copy[lang];
  return (
    <div className={styles.marksRow}>
      {proof.map(([mark, text], idx) => (
        <span key={idx} className={styles.markItem}>
          <span className={styles.glyph} data-mark={mark} aria-hidden />
          <span>
            {c.marks[mark]}: {text}
          </span>
        </span>
      ))}
    </div>
  );
}

interface PrimaryControlProps {
  lang: Lang;
  view: View;
  disabled: boolean;
  busy: boolean;
  nudge: boolean;
  appHref: string;
  onNext: () => void;
}

function PrimaryControl({ lang, view, disabled, busy, nudge, appHref, onNext }: PrimaryControlProps) {
  const label = primaryLabel(lang, view.primary, busy);
  if (view.primary.kind === "make") {
    return (
      <Link href={appHref} className={styles.primaryBtn}>
        <span>{label}</span>
        <span aria-hidden>↗</span>
      </Link>
    );
  }
  return (
    <button type="button" disabled={disabled || busy} onClick={onNext} className={styles.primaryBtn}>
      <span>{label}</span>
      <span aria-hidden className={nudge ? styles.arrowNudge : undefined}>
        →
      </span>
    </button>
  );
}

interface PanelProps {
  lang: Lang;
  machine: Machine;
  view: View;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onTypingChange: (typing: boolean) => void;
  nudgeArrow: boolean;
}

export function TabsBar({ lang, machine }: { lang: Lang; machine: Machine }) {
  const t = dicts[lang];
  const c = copy[lang];
  const sample = t.tour.sample;

  return (
    <div className={styles.tabsCol}>
      <div className={styles.tabs}>
        {BEATS.map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={machine.beat === b}
            className={styles.tab}
            onClick={() => void act.go(b, sample)}
          >
            {c.beats[b].tab}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={machine.paused}
          aria-label={machine.paused ? c.exhibit.play : c.exhibit.pause}
          className="ml-auto grid size-9 shrink-0 place-items-center rounded-full border border-rule-strong bg-[#0a0a0d] text-cream transition-colors hover:border-cream sm:size-10"
          onClick={() => act.pause(!machine.paused)}
        >
          {machine.paused ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <path d="M4 2.5L13 8L4 13.5V2.5Z" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
              <rect x="3" y="2.5" width="3.5" height="11" rx="1" />
              <rect x="9.5" y="2.5" width="3.5" height="11" rx="1" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

export function Panel({ lang, machine, view, inputRef, onTypingChange, nudgeArrow }: PanelProps) {
  const t = dicts[lang];
  const c = copy[lang];
  const sample = t.tour.sample;
  const beatCopy = c.beats[machine.beat];
  const statusText = formatStatus(lang, view.status);
  const draftBytes = utf8Length(machine.draft ?? sample);
  const lockBlocked =
    machine.beat === "lock" && !machine.sealed && (draftBytes === 0 || draftBytes > MAX_BYTES);
  const disabled = machine.engine === "failed" || lockBlocked;
  const appHref = `/app?tpl=holders&min=100&note=${encodeURIComponent(t.land.flowNote)}#lock`;

  const onNext = () => {
    void act.next(sample);
  };

  return (
    <div className={styles.panel}>
      <div className="flex flex-col gap-3">
        <h3 className={styles.panelTitle}>{beatCopy.title}</h3>
        <p className={styles.panelBody}>{beatCopy.body}</p>

        {machine.engine === "failed" ? (
          <ErrorLine>{c.status.failed}</ErrorLine>
        ) : machine.beat === "lock" ? (
          <Compose
            lang={lang}
            machine={machine}
            sample={sample}
            inputRef={inputRef}
            onTypingChange={onTypingChange}
          />
        ) : machine.beat === "knock" ? (
          <Callers lang={lang} selected={machine.caller} />
        ) : machine.beat === "break" ? (
          <Bench lang={lang} machine={machine} sample={sample} />
        ) : null}

        <ProofMarks lang={lang} proof={beatCopy.proof} />
      </div>

      <div className="flex flex-col gap-3">
        <div role="status" aria-live="polite" className={styles.statusBox} data-tone={view.statusTone}>
          <span key={view.status.k} className={styles.statusRise}>
            {statusText}
          </span>
        </div>

        <div className={`${styles.navRow} ${styles.desktopNav}`}>
          <div className={styles.progressWrap}>
            <span className={styles.stepLabel}>{c.next.step(view.stepIndex, BEATS.length)}</span>
            <span className={styles.progressTrack} aria-hidden>
              {BEATS.map((b, i) => (
                <span
                  key={b}
                  className={`${styles.progressSeg} ${i < view.stepIndex ? styles.progressSegOn : ""}`}
                />
              ))}
            </span>
          </div>

          <PrimaryControl
            lang={lang}
            view={view}
            disabled={disabled}
            busy={machine.busy}
            nudge={nudgeArrow}
            appHref={appHref}
            onNext={onNext}
          />
        </div>
      </div>
    </div>
  );
}

export function MobileBar({
  lang,
  machine,
  view,
  typing,
}: {
  lang: Lang;
  machine: Machine;
  view: View;
  typing: boolean;
}) {
  const t = dicts[lang];
  const c = copy[lang];
  const sample = t.tour.sample;
  const draftBytes = utf8Length(machine.draft ?? sample);
  const lockBlocked =
    machine.beat === "lock" && !machine.sealed && (draftBytes === 0 || draftBytes > MAX_BYTES);
  const disabled = machine.engine === "failed" || lockBlocked;
  const appHref = `/app?tpl=holders&min=100&note=${encodeURIComponent(t.land.flowNote)}#lock`;

  return (
    <div className={styles.stickyBar} data-typing={typing ? "true" : undefined} data-tone={view.statusTone}>
      <p className={styles.stickyStatus} data-tone={view.statusTone}>
        {formatStatus(lang, view.status)}
      </p>
      <div className={styles.stickyActions}>
        <div className={styles.progressWrap}>
          <span className={styles.stepLabel}>{c.next.step(view.stepIndex, BEATS.length)}</span>
          <span className={styles.progressTrack} aria-hidden>
            {BEATS.map((b, i) => (
              <span
                key={b}
                className={`${styles.progressSeg} ${i < view.stepIndex ? styles.progressSegOn : ""}`}
              />
            ))}
          </span>
        </div>
        <PrimaryControl
          lang={lang}
          view={view}
          disabled={disabled}
          busy={machine.busy}
          nudge={false}
          appHref={appHref}
          onNext={() => void act.next(sample)}
        />
      </div>
    </div>
  );
}
