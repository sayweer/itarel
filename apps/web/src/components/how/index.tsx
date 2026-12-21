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
  const { title, lede } = copy[lang].head;
  useEffect(() => () => act.reset(), []);

  return (
    <div className={styles.wrap}>
      <div className={styles.intro}>
        <h1 className={styles.title}>
          {title[0]}{" "}
          <span>
            {title[1]}
            <svg viewBox="0 0 360 22" preserveAspectRatio="none" aria-hidden>
              <path d="M2 17Q98 -3 244 5T355 15Q188 6 4 21Z" fill="currentColor" />
            </svg>
          </span>
        </h1>
        <p>{lede}</p>
      </div>
      <Exhibit lang={lang} />
      <Slip lang={lang} />
      <Hood lang={lang} />
      <Outro lang={lang} />
    </div>
  );
}
