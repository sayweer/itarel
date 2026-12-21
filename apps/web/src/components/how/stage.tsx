import { dicts, type Lang } from "@/lib/i18n";
import { Lockup, LogoMark } from "../brand";
import { toHex } from "./crypto";
import { copy } from "./copy";
import { deriveBars, MIN, type Machine } from "./machine";
import styles from "./stage.module.css";

export function Ticket({ lang, text, bars, sealed = false }: {
  lang: Lang;
  text: string;
  bars: readonly number[];
  sealed?: boolean;
}) {
  const c = copy[lang].stage;
  return (
    <div className={styles.paper}>
      <div className={styles.print}>
        <div className={styles.mast}>
          <Lockup className={styles.brand} />
          <span>★ ★ ★</span>
          <span>{c.day}</span>
        </div>
        <strong className={styles.headline}>{c.ticket}</strong>
        <div className={styles.secret} data-sealed={sealed} dir="auto">{text}</div>
        <div className={styles.condition}>
          <span>{c.rule(MIN)}</span>
          <span>★</span>
          <span>{c.pass}</span>
        </div>
      </div>
      <div className={styles.stub}>
        <span>№ 001</span>
        <div className={styles.barcode}>
          {bars.concat(bars.slice(0, 11)).map((w, i) => (
            <i key={i} style={{ flexGrow: w }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Doodles() {
  return (
    <svg className={styles.doodles} viewBox="0 0 620 460" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M76 122l-24-13m42-3L75 73m43 24 2-22M537 323l30 6m-38 11 23 24m-43-11 6 26" />
      <path d="M199 41c2 24 6 28 26 31-20 2-25 8-29 30-1-20-7-27-25-30 20-4 24-11 28-31Z
        M561 58q0 15 18 20-17 2-20 20-2-16-17-20 16-3 19-20Z
        M54 334q0 20 20 24-20 4-23 26-1-21-19-26 18-5 22-24Z" strokeWidth="3.5" />
      <g transform="translate(171 391) rotate(12)">
        <path d="M0 24V-9l39-16v34M0 1l39-15" />
        <g fill="currentColor">
          <ellipse cx="-8" cy="24" rx="9" ry="5" transform="rotate(-26 -8 24)" />
          <ellipse cx="31" cy="9" rx="9" ry="5" transform="rotate(-26 31 9)" />
        </g>
      </g>
      <path d="M294 395c-21 8-24 26 12 23 47-4 81-43 57-46-28-3-37 68 65 53l24-5m-22-8 24 8-17 15" strokeWidth="3.5"/>
    </svg>
  );
}

export function Stage({ lang, machine }: { lang: Lang; machine: Machine }) {
  const editing = machine.beat === "lock" || !machine.sealed;
  const opened = machine.beat === "norule" ? machine.team?.text
    : machine.beat === "break" ? machine.bench?.text : machine.read?.text;
  const held = machine.beat === "break" && !opened;
  const refused = machine.beat === "knock" && machine.verdict?.caller === machine.caller && !machine.verdict.ok;
  const state = editing ? "draft" : opened != null ? "open" : refused || held ? "denied" : "sealed";
  const sealed = state === "sealed" || state === "denied";
  const text = editing ? machine.draft ?? dicts[lang].tour.sample : opened ?? toHex(machine.sealed!.sealed.slice(0, 32));

  return (
    <div className={styles.poster} data-state={state} aria-hidden>
      <div className={styles.art}>
        <div className={styles.record}>
          <div className={styles.label}><LogoMark className={styles.mark} /></div>
        </div>
        <Doodles />
        <div className={styles.ticket}>
          <Ticket lang={lang} text={text} bars={deriveBars(machine.sealed?.header ?? null)} sealed={sealed} />
        </div>
        <div className={styles.seal} key={state}>
          <svg viewBox="0 0 100 100" fill="currentColor">
            <path d="M50 0 57 9 67 3 71 14 82 12 82 24 94 25 90 36 100 42 93 51 99 60 88 65 91 76 79 77 78 89 67 86 63 98 53 91 45 100 38 90 28 95 25 84 13 85 14 73 3 70 8 59 0 52 9 44 2 34 14 31 11 19 24 20 26 8 37 12Z" />
            <g transform="rotate(14 50 50)" fill="var(--black)">
              {state === "denied" ? (
                <path d="M34 35l32 32m0-32L34 67" stroke="var(--black)" strokeWidth="9" strokeLinecap="round" />
              ) : (
                <>
                  <path d={sealed ? "M37 47V36a13 13 0 0 1 26 0v11" : "M37 47V35a13 13 0 0 1 26 0"} fill="none" stroke="var(--black)" strokeWidth="6" strokeLinecap="round" />
                  <rect x="29" y="43" width="42" height="33" rx="6" />
                  <path fill="currentColor" d="M47 59a5 5 0 1 1 6 0l1 9h-8Z" />
                </>
              )}
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
