"use client";

import Link from "next/link";
import { useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Lockup, LogoMark, MARK_PATH } from "./brand";
import { Guardian } from "./guardian";
import { FieldBook } from "./field-book";
import { SpearFlight } from "./spear-flight";
import s from "./vault-architecture.module.css";

const REPO = "https://github.com/sayweer/itarel";

function Thrower() {
  return (
    <div aria-hidden className={s.thrower} data-thrower>
      <svg viewBox="0 0 256 242" fillRule="evenodd">
        <defs>
          <linearGradient id="molten" x2=".48" y2="1">
            <stop stopColor="#ffdda3" />
            <stop offset=".19" stopColor="#ff772e" />
            <stop offset=".48" stopColor="#ff511a" />
            <stop offset=".8" stopColor="#f9390b" />
            <stop offset="1" stopColor="#ff853b" />
          </linearGradient>
        </defs>
        {[12, 9, 6, 3].map(y => (
          <path key={y} d={MARK_PATH} transform={`translate(${y * .45} ${y})`} fill={y > 6 ? "#8b2007" : "#c5340c"} />
        ))}
      </svg>
      <Guardian className={s.face}/>
    </div>
  );
}

function Console({ tr }: { tr: boolean }) {
  const [online, updateNodes] = useState([true, true, true]);
  const [interacted, setInteracted] = useState(false);
  function setOnline(next: boolean[]) {
    setInteracted(true);
    updateNodes(next);
  }
  const count = online.filter(Boolean).length;
  const unlocked = count >= 2;
  const lines = tr
    ? ["$ itarel open sezon-2", "✓ Cüzdan imzası doğrulandı", "✓ 120 FERN, kural en az 100", "› Anahtar parçaları isteniyor"]
    : ["$ itarel open season-2", "✓ Wallet signature verified", "✓ 120 FERN, rule asks for 100", "› Requesting key shares"];

  return (
    <div className={s.experiment}>
      <div className={s.terminal} data-console data-live={interacted}>
        <div className={s.bar}>
          <i/><i/><i/>
          <span>itarel  /  {tr ? "simülasyon" : "simulation"}</span>
          <LogoMark className={s.mini}/>
        </div>
        <div className={s.output}>
          {lines.map(line => <div key={line}><span data-type>{line}</span></div>)}
          <div data-result className={s.result} aria-live="polite" data-open={unlocked}>
            <span>{count}/3 {tr ? "aktif" : "online"} · {unlocked ? (tr ? "açıldı" : "unlocked") : (tr ? "kilitli" : "locked")}</span>
            <b>{unlocked ? (tr ? "CUMA / 18:00" : "FRIDAY / 18:00") : "•••••• / •••••"}</b>
          </div>
        </div>
      </div>

      <div className={s.panel}>
        <p className={s.script}>{tr ? "Şimdi sen dene" : "Try it yourself"}</p>
        <h3>{tr ? "İkisi yeter." : "Two will do."}</h3>
        <p>{tr
          ? "Stellar erişim kuralını kontrol eder. Şartı sağlayan cüzdan için üç düğümden ikisi yanıt verirse tarayıcı içeriği açar. Birini kapat, sonra birini daha."
          : "Stellar checks the access rule. If your wallet qualifies, replies from any two nodes let your browser open the link. Switch one off, then another."}</p>
        <div className={s.switches} role="group" aria-label={tr ? "Anahtar düğümleri" : "Key nodes"}>
          {online.map((on, i) => (
            <button key={i} type="button" aria-pressed={on} onClick={() => setOnline(online.map((v, j) => i === j ? !v : v))}>
              <span>{tr ? "Düğüm" : "Node"} {"ABC"[i]}</span>
              <i aria-hidden />
            </button>
          ))}
        </div>
        <div className={s.presets}>
          <button type="button" onClick={() => setOnline([true, true, false])}>{tr ? "Birini kapat" : "Drop one"}</button>
          <button type="button" onClick={() => setOnline([true, false, false])}>{tr ? "İkisini kapat" : "Drop two"}</button>
          <button type="button" onClick={() => setOnline([true, true, true])}>{tr ? "Tümünü aç" : "Restore all"} ↺</button>
        </div>
      </div>
    </div>
  );
}

export function VaultArchitecture({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const t = dicts[lang];
  return (
    <div className={s.vault} id="inside-itarel">
      <section aria-labelledby="inside-title" className={s.wrap}>
        <div className={s.intro}>
          <div>
            <p className={s.script}>{tr ? "Perde arkası" : "Under the hood"}</p>
            <h2 id="inside-title">{tr ? "Tek anahtar." : "One key."}<br/><em>{tr ? "Üç parça." : "Three pieces."}</em></h2>
            <p>{tr
              ? "Tarayıcın içeriği şifreler ve anahtarı üç düğüme paylaştırır. Tek bir parça açmaya yetmez."
              : "Your browser encrypts the content and splits the key across three nodes. One piece alone can’t open it."}</p>
            <Link href="/how">{tr ? "Teknik mimariyi incele" : "Explore the architecture"} <span aria-hidden>↗</span></Link>
          </div>
          <Thrower />
        </div>
        <Console tr={tr}/>
        <FieldBook tr={tr}/>
        <div className={s.outro}>
          <h3 data-underline><span>{tr ? "Topluluğun ne açacak?" : "What will your holders open?"}</span></h3>
          <Link href="/app#lock">{t.land.dockLock} <span aria-hidden>↗</span></Link>
        </div>
      </section>
      <footer className={s.footer}>
        <div className={s.footerGrid}>
          <div className={s.footerBrand}>
            <Lockup className={s.lockup}/>
            <p>{tr
              ? "Tek link. Yalnızca token sahiplerine."
              : "One link. Only for holders."}</p>
          </div>
          <nav aria-labelledby="footer-app">
            <h4 id="footer-app">{tr ? "Uygulama" : "App"}</h4>
            <Link href="/app#lock">{t.land.dockLock}</Link>
            <Link href="/links">{t.navLinks}</Link>
            <Link href="/stats">{t.navStats}</Link>
          </nav>
          <nav aria-labelledby="footer-learn">
            <h4 id="footer-learn">{tr ? "Kaynaklar" : "Resources"}</h4>
            <Link href="/how">{t.navHow}</Link>
            <a href={`${REPO}/blob/main/docs/protocol.md`} target="_blank" rel="noreferrer">{tr ? "Protokol" : "Protocol"} <span aria-hidden>↗</span></a>
            <a href={REPO} target="_blank" rel="noreferrer">GitHub <span aria-hidden>↗</span></a>
            <a href={`${REPO}/issues`} target="_blank" rel="noreferrer">{tr ? "Sorun bildir" : "Report a bug"} <span aria-hidden>↗</span></a>
          </nav>
          <div className={s.legal}>
            <p>{t.land.footNote}</p>
            <p>Stellar testnet</p>
          </div>
        </div>
      </footer>
      <SpearFlight/>
    </div>
  );
}
