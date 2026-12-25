import { dicts, type Lang } from "@/lib/i18n";
import { Lockup } from "../brand";
import { toHex } from "./crypto";
import { copy } from "./copy";
import { deriveBars, MIN, type Machine } from "./machine";
import styles from "./stage.module.css";

function Ticket({ lang, text, bars, sealed = false }: {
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

/** Hayali token FERN'in simgesi: bir eğrelti yaprağı (200 × 200 kutuda, ortada). */
const FROND =
  "M100 142C89.8 125 74.5 121.6 66 127.7C72.8 140.3 88.1 144.7 100 142ZM100 142C110.2 125 125.5 121.6 134 127.7C127.2 140.3 111.9 144.7 100 142ZM100 128.8C91 113.8 77.5 110.8 70 116.2C76 127.3 89.5 131.2 100 128.8ZM100 128.8C109 113.8 122.5 110.8 130 116.2C124 127.3 110.5 131.2 100 128.8ZM100 115.6C92.2 102.6 80.4 99.9 73.9 104.6C79.1 114.3 90.9 117.7 100 115.6ZM100 115.6C107.8 102.6 119.6 99.9 126.1 104.6C120.9 114.3 109.1 117.7 100 115.6ZM100 102.4C93.4 91.3 83.4 89.1 77.9 93.1C82.3 101.3 92.3 104.2 100 102.4ZM100 102.4C106.6 91.3 116.6 89.1 122.1 93.1C117.7 101.3 107.7 104.2 100 102.4ZM100 89.2C94.5 80.1 86.4 78.3 81.8 81.6C85.5 88.3 93.6 90.7 100 89.2ZM100 89.2C105.5 80.1 113.6 78.3 118.2 81.6C114.5 88.3 106.4 90.7 100 89.2ZM100 76C95.7 68.9 89.3 67.5 85.8 70C88.6 75.3 95 77.1 100 76ZM100 76C104.3 68.9 110.7 67.5 114.2 70C111.4 75.3 105 77.1 100 76ZM100 62.8C96.9 57.7 92.3 56.6 89.7 58.5C91.8 62.3 96.4 63.6 100 62.8ZM100 62.8C103.1 57.7 107.7 56.6 110.3 58.5C108.2 62.3 103.6 63.6 100 62.8ZM97.6 160 99 52Q100 40 101 52L102.4 160Z";

function Coin() {
  return (
    <svg className={styles.coin} viewBox="0 0 200 200" fill="none" stroke="var(--black)">
      <circle cx="100" cy="100" r="97" fill="var(--lilac)" strokeWidth="5" />
      <circle cx="100" cy="100" r="89" strokeWidth="7" strokeDasharray="2.4 4.59" />
      <circle cx="100" cy="100" r="81" strokeWidth="2.5" />
      <path id="how-coin-rim" d="M100 164a64 64 0 1 1 .01 0" stroke="none" />
      <text className={styles.rim} fill="var(--black)" stroke="none">
        <textPath href="#how-coin-rim" textLength="396">FERN ★ FERN ★ FERN ★ FERN ★ </textPath>
      </text>
      <path d={FROND} fill="var(--black)" stroke="none" transform="translate(16 16) scale(.84)" />
    </svg>
  );
}

function Doodles() {
  return (
    <svg className={styles.doodles} viewBox="0 0 620 460" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M76 122l-24-13m42-3L75 73m43 24 2-22M537 323l30 6m-38 11 23 24m-43-11 6 26" />
      <path d="M199 41c2 24 6 28 26 31-20 2-25 8-29 30-1-20-7-27-25-30 20-4 24-11 28-31Z
        M561 58q0 15 18 20-17 2-20 20-2-16-17-20 16-3 19-20Z
        M54 334q0 20 20 24-20 4-23 26-1-21-19-26 18-5 22-24Z" strokeWidth="3.5" />
      <path d={FROND} fill="currentColor" stroke="none" transform="translate(96 338) rotate(12) scale(.72)" />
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
        <Coin />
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
