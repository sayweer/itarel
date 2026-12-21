"use client";

import Link from "next/link";
import { dicts, type Lang } from "@/lib/i18n";
import { copy } from "./copy";
import { act, deriveBars } from "./machine";
import { Ticket } from "./stage";
import styles from "./sections.module.css";

const STATIC_HEX: readonly [string, string, string] = [
  "9f4a8c12e7b043d162c9",
  "3b8e1f04a9c271d804e1",
  "d40c6a91b25f803a9a7e",
];

export function Outro({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const appHref = `/app?tpl=holders&min=100&note=${encodeURIComponent(t.land.flowNote)}#lock`;

  const onAgain = () => {
    act.reset();
    document.getElementById("exhibit")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className={styles.outro} aria-labelledby="how-outro-title">
      <div className={styles.outroTicket} aria-hidden>
        <Ticket
          lang={lang}
          note={t.land.flowNote}
          look="sealed"
          text={t.tour.sample}
          hex={STATIC_HEX}
          bars={deriveBars(null)}
          locksClosed
          staticTilt
        />
      </div>

      <div>
        <p className={`hand ${styles.outroKicker}`}>{c.outro.kicker}</p>
        <h2 id="how-outro-title" className="section-title mt-2 text-white">
          {c.outro.title}
        </h2>
        <p className={styles.outroBody}>{c.outro.body}</p>
        <div className={styles.outroActions}>
          <Link
            href={appHref}
            className="inline-flex h-14 items-center gap-2 rounded-full bg-seal px-7 text-[1.0625rem] font-bold text-seal-ink transition-[background-color,color,scale] duration-150 hover:bg-white hover:text-black active:scale-[0.97]"
          >
            {t.land.card.cta}
            <span aria-hidden>↗</span>
          </Link>
          <button type="button" onClick={onAgain} className={styles.againBtn}>
            {c.outro.again}
          </button>
        </div>
      </div>
    </section>
  );
}
