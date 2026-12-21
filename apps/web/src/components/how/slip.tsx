"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { act, deriveBars, useMachine, type SlipTarget } from "./machine";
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
  const rootRef = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const bars = deriveBars(machine.sealed?.header ?? null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting || e.boundingClientRect.top < window.innerHeight) {
            setShown(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: "0px 0px -4% 0px", threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const onTry = (target: SlipTarget) => {
    void act.show(target, t.tour.sample);
    document.getElementById("exhibit")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section ref={rootRef} className={styles.band} aria-labelledby="how-slip-title">
      <div className={styles.slipWrap}>
        <div data-on={shown ? "true" : undefined} className={`ground-cream ${styles.slip} ${styles.slipReveal}`}>
        <p className={styles.slipKicker}>{c.slip.kicker}</p>
        <h2 id="how-slip-title" className={`section-title ${styles.slipTitle}`}>
          {t.tour.honestTitle}
        </h2>
        <p className={styles.slipLede}>{c.slip.lede}</p>

        {GROUPS.map((group) => {
          const [gTitle, gNote] = c.slip.groups[group.id];
          return (
            <div key={group.id} className={styles.slipGroup}>
              <div className={styles.groupHead}>
                <h3 className={styles.groupTitle}>{gTitle}</h3>
                <p className={styles.groupNote}>{gNote}</p>
              </div>
              <ul className={styles.slipList}>
                {group.rows.map(({ key, target }) => {
                  const [claim, detail] = c.slip.rows[key];
                  const done = target ? machine.done[target] : false;
                  const boxState = target === "team" ? (done ? "team" : "idle") : done ? "done" : "idle";
                  return (
                    <li key={key} className={styles.slipRow}>
                      <span
                        className={styles.tickBox}
                        data-state={boxState}
                        aria-label={target ? (done ? c.slip.tried : c.slip.notTried) : undefined}
                      >
                        {done ? "✓" : ""}
                      </span>
                      <div className={styles.rowMain}>
                        <div className={styles.rowTop}>
                          <p className={`${styles.rowClaim} ${styles.detailDesktop}`}>{claim}</p>
                          <details className={styles.detailMobile}>
                            <summary>{claim}</summary>
                            <p className={`${styles.rowDetail} mt-1`}>{detail}</p>
                          </details>
                          {target && (
                            <button type="button" className={styles.rowTry} onClick={() => onTry(target)}>
                              {c.slip.show}
                            </button>
                          )}
                        </div>
                        <p className={`${styles.rowDetail} ${styles.detailDesktop}`}>{detail}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        <div className={styles.slipFoot}>
          <span>{c.slip.foot}</span>
          <div className={styles.slipBarcode} aria-hidden>
            {bars.map((w, idx) => (
              <span key={idx} className={styles.slipBar} style={{ width: `${Math.max(1.5, w * 1.3)}px` }} />
            ))}
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
