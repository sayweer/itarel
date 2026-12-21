"use client";

import { useEffect } from "react";
import type { Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { act, useMachine, type LogEntry } from "./machine";
import { Panel } from "./panel";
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
  const c = copy[lang];
  const machine = useMachine();

  useEffect(() => {
    void act.boot();
  }, []);

  return (
    <section id="exhibit" tabIndex={-1} className={styles.section} aria-label={c.exhibit.heading}>
      <div className={styles.grid}>
        <Stage lang={lang} machine={machine} />
        <Panel lang={lang} machine={machine} />
      </div>
      <p className={styles.notice}>{c.exhibit.notice} {c.exhibit.warning}</p>
      <details className={styles.logDetails}>
        <summary>{c.log.summary} <span>({machine.log.length})</span></summary>
        <div className={styles.logBody}>
          <ul>
            {(["real", "recorded", "staged"] as const).map((m) => (
              <li key={m}><strong>{c.marks[m]}</strong> {c.marksHelp[m]}</li>
            ))}
          </ul>
          {machine.log.length === 0 ? (
            <p>{c.log.empty}</p>
          ) : (
            <ol>
              {machine.log.map((entry, i) => (
                <li key={i}><strong>{c.marks[entry.mark]}</strong> {formatLog(lang, entry)}</li>
              ))}
            </ol>
          )}
        </div>
      </details>
    </section>
  );
}
