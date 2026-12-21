"use client";

import Link from "next/link";
import { useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Lockup, LogoMark, MARK_PATH } from "./brand";
import { Guardian } from "./guardian";
import { FieldBook } from "./field-book";
import { SpearFlight } from "./spear-flight";
import s from "./vault-architecture.module.css";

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
    ? ["$ itarel open kulis", "✓ Cüzdan imzası doğrulandı", "✓ Stellar kuralı sağlandı", "› Anahtar parçaları isteniyor"]
    : ["$ itarel open backstage", "✓ Wallet signature verified", "✓ Stellar rule matched", "› Requesting key shares"];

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
            <b>{unlocked ? (tr ? "B KAPISI / 4471" : "GATE B / 4471") : "•••••• / ••••"}</b>
          </div>
        </div>
      </div>

      <div className={s.panel}>
        <p className={s.script}>{tr ? "Şimdi sen dene" : "Try it yourself"}</p>
        <h3>{tr ? "İkisi yeter." : "Two will do."}</h3>
        <p>{tr
          ? "Stellar erişim kuralını kontrol eder. Şartı sağlayan cüzdan için üç düğümden ikisi yanıt verirse tarayıcı daveti açar. Birini kapat, sonra birini daha."
          : "Stellar checks the access rule. If your wallet qualifies, replies from any two nodes let your browser open the pass. Switch one off, then another."}</p>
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
              ? "Tarayıcın sırrını şifreler ve anahtarı üç düğüme paylaştırır. Tek bir parça sırrı açmaya yetmez."
              : "Your browser encrypts the secret and splits the key across three nodes. One piece alone can’t open it."}</p>
            <Link href="/how">{tr ? "Teknik mimariyi incele" : "Explore the architecture"} <span aria-hidden>↗</span></Link>
          </div>
          <Thrower />
        </div>
        <Console tr={tr}/>
        <FieldBook tr={tr}/>
        <div className={s.outro}>
          <h3 data-underline><span>{tr ? "Sıra sende." : "Your turn."}</span></h3>
          <Link href="/app#lock">{t.land.dockLock} <span aria-hidden>↗</span></Link>
        </div>
      </section>
      <footer className={s.footer}>
        <div className={s.footerGrid}>
          <div className={s.footerBrand}>
            <Lockup className={s.lockup}/>
            <p>{tr
              ? "Stellar üzerinde kurallı erişimle kilitli bağlantılar."
              : "Locked links with rule based access on Stellar."}</p>
            <a href="mailto:hello@itarel.xyz">{tr ? "Bize ulaş" : "Reach us"} <b>hello@itarel.xyz</b></a>
          </div>
          <nav aria-label={tr ? "Itarel bağlantıları" : "Itarel links"}>
            <h4>{tr ? "ITAREL" : "ITAREL"}</h4>
            <Link href="/app">{tr ? "Bağlantı oluştur" : "Create a link"}</Link>
            <Link href="/how">{tr ? "Nasıl çalışır?" : "How it works"}</Link>
            <Link href="/stats">{tr ? "İstatistikler" : "In numbers"}</Link>
          </nav>
          <nav aria-label={tr ? "Belgeler" : "Documentation"}>
            <h4>{tr ? "BELGELER" : "DOCS"}</h4>
            <Link href="/how">{tr ? "Teknik mimari" : "Architecture"}</Link>
            <a href="https://github.com/itarel" target="_blank" rel="noreferrer">GitHub ↗</a>
            <Link href="/how">{tr ? "Protokol rehberi" : "Protocol guide"}</Link>
            <Link href="/stats">{tr ? "Ağ istatistikleri" : "Network stats"}</Link>
          </nav>
          <nav aria-label={tr ? "Topluluk" : "Socials"}>
            <h4>{tr ? "TOPLULUK" : "SOCIALS"}</h4>
            <a href="mailto:hello@itarel.xyz">{tr ? "İletişim" : "Contact us"}</a>
            <a href="https://github.com/itarel" target="_blank" rel="noreferrer">GitHub</a>
          </nav>
          <p className={s.legal}>{t.land.footNote}<span>© {new Date().getFullYear()} itarel</span></p>
        </div>
        <div className={s.wordmark} aria-hidden="true">itarel</div>
      </footer>
      <SpearFlight/>
    </div>
  );
}
