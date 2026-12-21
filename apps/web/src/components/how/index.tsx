"use client";

import { useEffect } from "react";
import type { Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { Exhibit } from "./exhibit";
import { Hood } from "./hood";
import { act } from "./machine";
import { Outro } from "./outro";
import { Slip } from "./slip";
import styles from "./how.module.css";

export function How({ lang }: { lang: Lang }) {
  const c = copy[lang];

  useEffect(() => {
    return () => {
      act.reset();
    };
  }, []);

  return (
    <div className={styles.wrap}>
      <section className={styles.head}>
        <div className={styles.headGrid}>
          <div>
            <p className={`hand ${styles.kicker}`}>{c.head.kicker}</p>
            <h1 className={`rise ${styles.title}`}>
              <span className={styles.titleLine}>{c.head.title[0]}</span>
              <span className={styles.titleLine}>{c.head.title[1]}</span>
            </h1>
          </div>
          <div className={styles.ledeWrap}>
            <p className={styles.lede}>
              {c.head.lede[0]} {c.head.lede[1]}{" "}
              <span className="max-sm:hidden">{c.head.lede[2]}</span>
            </p>
            <p className={`hand ${styles.realNote}`} aria-hidden>
              <span>{c.head.real}</span>
              <svg width="24" height="22" viewBox="0 0 24 22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 3C11 5 15 10 16 19" />
                <path d="M11 15L16 19L20 14" />
              </svg>
            </p>
          </div>
        </div>
      </section>

      <Exhibit lang={lang} />
      <Slip lang={lang} />
      <Hood lang={lang} />
      <Outro lang={lang} />
    </div>
  );
}
