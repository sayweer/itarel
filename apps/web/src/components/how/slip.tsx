"use client";

import { dicts, type Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { Hood } from "./hood";
import { act, useMachine, type SlipTarget } from "./machine";
import styles from "./sections.module.css";

type RowKey = keyof (typeof copy)["tr"]["slip"]["rows"];

const GROUPS: readonly {
  readonly id: "math" | "promise" | "never";
  readonly rows: readonly { readonly key: RowKey; readonly target?: SlipTarget }[];
}[] = [
  {
    id: "math",
    rows: [
      { key: "onePiece", target: "onePiece" },
      { key: "down", target: "down" },
      { key: "liar", target: "liar" },
      { key: "tamper", target: "tamper" },
    ],
  },
  {
    id: "promise",
    rows: [{ key: "team", target: "team" }, { key: "rpc" }, { key: "audit" }],
  },
  {
    id: "never",
    rows: [
      { key: "copy", target: "copy" },
      { key: "once" },
      { key: "public" },
      { key: "history" },
      { key: "life" },
      { key: "fee" },
    ],
  },
];

export function Slip({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const machine = useMachine();
  const onTry = async (target: SlipTarget) => {
    await act.show(target, t.tour.sample);
    const section = document.getElementById("exhibit");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  };

  return (
    <section className={styles.band} aria-labelledby="how-slip-title">
      <div className={styles.lede}>
        <h2 id="how-slip-title">{c.slip.title}</h2>
        <p>{c.slip.lede}</p>
        <svg width="115" height="57" viewBox="0 0 115 57" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 22c17 31 63 27 60 2C60 2 30 19 50 38c16 15 44 0 59-25m-24 6 26-10-6 26" />
        </svg>
      </div>
      <div>
        <details className={styles.topic}>
          <summary>{c.slip.access}</summary>
          <dl className={styles.facts}>
            {c.slip.roster.map(([who, verdict], index) => (
              <div className={styles.factRow} key={who}>
                <dt>{who}</dt>
                <dd>{index === 2 && machine.read && machine.read.by !== "author" ? c.slip.read : verdict}</dd>
              </div>
            ))}
          </dl>
        </details>
        {GROUPS.map(({ id, rows }) => (
          <details key={id} className={styles.topic}>
            <summary>{c.slip.groups[id]}</summary>
            <ul className={styles.list}>
              {rows.map(({ key, target }) => {
                const [claim, detail] = c.slip.rows[key];
                const tried = target && machine.done[target];
                return (
                  <li key={key}>
                    <h3 id={`how-${key}`}>{claim}</h3>
                    <p>{detail}</p>
                    {target && (
                      <button type="button" className={styles.rowTry} onClick={() => void onTry(target)} aria-describedby={`how-${key}`}>
                        <span aria-hidden>{tried ? "✓" : "↑"}</span>
                        {tried ? c.slip.tried : c.slip.show}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
        <Hood lang={lang} />
      </div>
    </section>
  );
}
