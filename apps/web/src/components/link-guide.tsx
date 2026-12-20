"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { GuideSketch } from "./guide-sketch";
import styles from "./link-guide.module.css";

const copy = {
  tr: {
    title: "Kilitlemeden", end: "önce",
    example: "Örnek", reset: "Başa dön",
    steps: [
      {
        question: "Linki alan ne görür?",
        action: "Yetkili cüzdanla aç",
        before: "Not açık. Kapı kodu gizli.",
        after: "Kuralı karşılayan cüzdan kodu okudu.",
      },
      {
        question: "Token el değiştirirse?",
        action: "100 XLM’i diğer cüzdana taşı",
        before: "A cüzdanı açabilir. B’de yeterli XLM yok.",
        after: "Artık B açabilir. A tekrar açamaz.",
      },
      {
        question: "Linki kaldırınca kopyalar silinir mi?",
        action: "Örnek linki kaldır",
        before: "Alıcı mesajı açtı ve bir kopyasını aldı.",
        after: "Link kapandı. Alıcıdaki kopya duruyor.",
      },
      {
        question: "Link ne kadar yaşar?",
        action: "Sürenin sonuna git",
        before: "Link aktif. Kuralı karşılayanlar açabilir.",
        after: "Süre doldu. Yeniden açmak için süreyi uzat.",
      },
    ],
  },
  en: {
    title: "Before you", end: "lock",
    example: "Example", reset: "Reset",
    steps: [
      {
        question: "What can a visitor see?",
        action: "Open with an eligible wallet",
        before: "The note is public. The door code is hidden.",
        after: "The eligible wallet revealed the code.",
      },
      {
        question: "What if the tokens move?",
        action: "Move 100 XLM to the other wallet",
        before: "A can open it. B has too little XLM.",
        after: "Now B can open it. A cannot reopen it.",
      },
      {
        question: "Does removing a link erase copies?",
        action: "Remove the sample link",
        before: "The reader opened the message and saved a copy.",
        after: "The link is gone. The reader still has a copy.",
      },
      {
        question: "How long does a link last?",
        action: "Jump to expiry",
        before: "The link is active for eligible wallets.",
        after: "The link expired. Extend it to allow new opens.",
      },
    ],
  },
};

// Bu örnekler gerçek dosya, cüzdan veya form verisine erişmez.
export function LinkGuide({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const c = copy[lang];
  const answers = [t.know5, t.know4, t.know3, t.know6];
  const [current, setCurrent] = useState(0);
  const [changed, setChanged] = useState(false);
  const id = useId();
  const example = useRef<HTMLDivElement>(null);

  return (
    <section id="trust" className={styles.guide} aria-labelledby={id}>
      <div className={styles.intro}>
        <h2 id={id}>
          {c.title} <span>{c.end}
            <svg viewBox="0 0 160 16" preserveAspectRatio="none" aria-hidden>
              <path d="M3 11Q49 0 157 5Q92 6 45 14" />
            </svg>
          </span>
        </h2>
        <Link href="/?tour=1">{t.tour.gateReplay} ↗</Link>
      </div>
      <div className={styles.steps}>
        {c.steps.map((step, index) => {
          const selected = current === index;
          const key = `${id}-q${index}`;
          return (
            <div key={key} className={styles.step} data-step={index}>
              <div className={styles.entry} data-active={selected}>
                <h3>
                  <button type="button" id={key} aria-pressed={selected} aria-describedby={`${key}-answer`}
                    onClick={(event) => {
                      if (selected) return;
                      setChanged(false);
                      setCurrent(index);
                      // Dar ekranda çizim satır değiştirir. Soruyla örneği birlikte görünür tut.
                      const button = event.currentTarget;
                      requestAnimationFrame(() => {
                        const board = example.current;
                        if (!board || !window.matchMedia("(max-width: 1023px)").matches) return;
                        if (button.getBoundingClientRect().top < 88 || board.getBoundingClientRect().bottom > window.innerHeight) {
                          button.scrollIntoView({ block: "start" });
                        }
                      });
                    }}
                  >
                    <span aria-hidden>0{index + 1}</span>
                    {step.question}
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M3 12h17m-7-7 7 7-7 7" /></svg>
                  </button>
                </h3>
                <p id={`${key}-answer`}>{answers[index]}</p>
              </div>
              {selected && (
                <div ref={example} className={styles.board} role="group" aria-labelledby={key} data-changed={changed}>
                  <div className={styles.counter}>
                    {c.example} 0{index + 1} / 04
                    <span aria-hidden>{c.steps.map((_, i) => <i key={i} data-on={i === index} />)}</span>
                  </div>
                  <GuideSketch step={index} lang={lang} changed={changed} />
                  <p role="status">{changed ? step.after : step.before}</p>
                  <button type="button" onClick={() => setChanged(!changed)}>
                    {changed ? c.reset : step.action}
                    <svg viewBox="0 0 24 24" aria-hidden>
                      <path d={changed ? "M3 11a9 9 0 1 1 2 7M3 4v7h7" : "M3 12h17m-7-7 7 7-7 7"} />
                    </svg>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className={styles.notice}>
        <strong><span aria-hidden>!</span> Testnet beta</strong>
        <p>{t.know1} {t.know2}</p>
      </div>
    </section>
  );
}
