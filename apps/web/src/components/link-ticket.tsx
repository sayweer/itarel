"use client";

import { useState } from "react";
import { isTestnet, itarelConfig } from "@/lib/config";
import { dicts, type Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";
import { Lockup } from "./brand";
import styles from "./link-ticket.module.css";

interface TicketProps {
  lang: Lang;
  kind: "text" | "file";
  note: string;
  rules: string[][];
  hasContent: boolean;
  tone: "wallets" | "holders" | "capsule" | "expiring" | "custom";
}

// Gizli mesaj, dosya ve dosya adı bu bileşene hiç gelmez.
export function LinkTicket({ lang, kind, note, rules, hasContent, tone }: TicketProps) {
  const [back, setBack] = useState(false);
  const t = dicts[lang];
  const tr = lang === "tr";
  const label = kind === "file" ? t.tabFile : t.tabText;
  const title = note.trim() || (tr ? "Kilitli " : "Locked ") + label.toLocaleLowerCase(lang);
  const extended = title.length > 40 || rules.length > 1 || rules.some((clause) => clause.length > 1);
  const servers = itarelConfig.committee?.length || 3;

  return (
    <aside className={styles.ticket} data-tone={tone} data-extended={extended} aria-label={t.previewLabel}>
      <div className={styles.toolbar}>
        <h2>{tr ? "Canlı önizleme" : "Live preview"}</h2>
        <button type="button" aria-pressed={back} onClick={() => setBack(!back)}>
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden>
            <path d="M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 4l-2-3m0 6v-6h6" />
          </svg>
          {tr ? "Kartı çevir" : "Flip card"}
        </button>
      </div>
      <div className={styles.hanger}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const box = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - box.left) / box.width - .5;
          const y = (event.clientY - box.top) / box.height - .5;
          event.currentTarget.style.setProperty("--yaw", `${x * 15}deg`);
          event.currentTarget.style.setProperty("--pitch", `${y * -11}deg`);
          event.currentTarget.style.setProperty("--glint", `${50 + x * 95}%`);
        }}
        onPointerLeave={(e) => {
          for (const key of ["--yaw", "--pitch", "--glint"]) e.currentTarget.style.removeProperty(key);
        }}
      >
        <div className={styles.turn} data-back={back} onClick={() => setBack(!back)}>
          <span aria-hidden className={styles.clip}><span /></span>
          <div className={styles.front} aria-hidden={back}>
            <div className={styles.cover}>
              <Lockup className="h-7 w-auto" />
              <div className={styles.sticker} aria-hidden>
                <svg viewBox="0 0 256 242" className="absolute inset-0" fill="var(--cream)">
                  <path stroke="var(--cream)" strokeWidth="18" strokeLinejoin="round"
                    d="M41 95Q69 0 128 0T215 95C301 217 229 242 128 236C20 245 -41 214 41 95Z" />
                </svg>
                <Guardian className="relative w-full" />
                <svg className="absolute -inset-1/4 w-[150%]" viewBox="0 0 150 140" fill="currentColor">
                  <path d="M29 20q1 12 12 14-11 1-12 14-2-13-12-14 10-2 12-14M117 10q2 16 15 17-13 2-15 17-2-15-15-17 13-1 15-17" />
                  <path fill="var(--cream)" d="M131 39q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M17 80q1 12 12 13-11 2-12 13-2-11-12-13 10-1 12-13" />
                </svg>
              </div>
              <h3 className={styles.title} data-long={title.length > 30}>{title}</h3>
              <div className={styles.type}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <rect x="3" y="8" width="14" height="10" rx="3" />
                  <path className={styles.shackle} data-closed={hasContent} d="M6 8V6a4 4 0 0 1 8 0v2" />
                </svg>
                {label}
              </div>
            </div>
            <div className={styles.stub}>
              <p className={styles.small}>{t.formWho}?</p>
              <div key={tone} className={styles.rules}>
                {rules.map((clause, i) => (
                  <div key={i}>
                    {i > 0 && <span className={styles.small}>{t.clauseOr}</span>}
                    <p>{clause.join(` ${t.condAnd} `)}</p>
                  </div>
                ))}
              </div>
              <div className={styles.code}>
                <div className={styles.barcode} aria-hidden />
                <span className={styles.small}>{isTestnet ? "Stellar testnet" : "Stellar"}</span>
              </div>
            </div>
          </div>
          <div className={styles.back} aria-hidden={!back}>
            <div className="flex items-center justify-between gap-2">
              <Lockup className="h-7 w-auto" />
              <span className={styles.small}>{tr ? "Gizlilik" : "Privacy"}</span>
            </div>
            <div>
              <h3>{tr ? "Herkese açık" : "Public"}</h3>
              <p>{tr
                ? "Notun, erişim kuralları ve linki oluşturan ya da açan cüzdanların adresleri."
                : "Your note, access rules and the wallet addresses used to create or open the link."}{" "}
                {kind === "file"
                  ? (tr ? "Şifreli dosyanın boyutu da görünür." : "The encrypted file size is also visible.")
                  : (tr ? "Mesaj uzunluğu ancak tahmin edilebilir." : "Message length can only be estimated.")}</p>
            </div>
            <div>
              <h3>{tr ? "Şifrelenen" : "Encrypted"}</h3>
              <p>{kind === "file" ? (tr ? "Dosyanın içeriği ve adı." : "File contents and name.") : (tr ? "Mesajının tamamı." : "Your entire message.")} {t.creatorAlways}</p>
            </div>
            <p className="border-t border-dashed border-current pt-4 text-sm">{t.trust(Math.floor(servers / 2) + 1, servers)}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
