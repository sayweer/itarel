"use client";

import Link from "next/link";
import { dicts, type Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { act, deriveBars, useMachine } from "./machine";
import styles from "./sections.module.css";

export function Outro({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang].outro;
  const { sealed } = useMachine();
  const appHref = `/app?tpl=holders&min=100&note=${encodeURIComponent(t.land.flowNote)}#lock`;

  const onAgain = () => {
    act.reset();
    const section = document.getElementById("exhibit");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: "start" });
  };

  return (
    <section className={`ground-cream ${styles.outro}`} aria-labelledby="how-outro-title">
      <div className={styles.invitation}>
        <div>
          <p className={styles.kicker}>★ {c.kicker} ★</p>
          <h2 id="how-outro-title">{c.title}</h2>
          <p>{c.body}</p>
        </div>
        <div className={styles.actions}>
          <Link href={appHref}>{t.land.card.cta} <span aria-hidden>↗</span></Link>
          <button type="button" onClick={onAgain}>{c.again}</button>
        </div>
      </div>
      <div className={styles.stub} aria-hidden>
        {deriveBars(sealed?.header ?? null).map((w, i) => <i key={i} style={{ flexGrow: w }} />)}
      </div>
    </section>
  );
}
