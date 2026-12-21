"use client";

import Link from "next/link";
import { useState } from "react";
import type { Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";

/*
  Landing page alt bölümü (saf #000000):
  - Durağan 3 / 2 / 0 kutuları yerine canlı, etkileşimli 2-of-3 Eşik Anahtarı Simülatörü
  - Tutarlı, net "Açık konuşalım" beta şeffaflık bandı (üzerine gelince Guardian tepki verir)
  - Güçlü kapanış çağrısı (CTA)
*/

const NODES = [
  { id: 0, labelTr: "DÜĞÜM A", labelEn: "NODE A", shard: "k1: 9f4a…2c", color: "#d53e0f", y: 52 },
  { id: 1, labelTr: "DÜĞÜM B", labelEn: "NODE B", shard: "k2: 3b8e…71", color: "#b8a4ff", y: 150 },
  { id: 2, labelTr: "DÜĞÜM C", labelEn: "NODE C", shard: "k3: d40c…a9", color: "#ffc83d", y: 248 },
] as const;

export function VaultArchitecture({ lang }: { lang: Lang }) {
  const tr = lang === "tr";
  const [online, setOnline] = useState<[boolean, boolean, boolean]>([true, true, true]);
  const [honestHover, setHonestHover] = useState<number | null>(null);

  const toggle = (idx: number) =>
    setOnline((prev) => {
      const next: [boolean, boolean, boolean] = [...prev];
      next[idx] = !next[idx];
      return next;
    });

  const activeCount = online.filter(Boolean).length;
  const unlocked = activeCount >= 2;

  const statusText =
    activeCount === 3
      ? tr
        ? "2/3 eşik sağlandı · sır açık"
        : "2/3 threshold met · unlocked"
      : activeCount === 2
        ? tr
          ? "1 düğüm düşse de çalışır · 2/3 açık"
          : "1 node offline · still unlocked"
        : activeCount === 1
          ? tr
            ? "Tek parça yetmez · sır kilitli"
            : "One shard isn't enough · locked"
          : tr
            ? "Aktif düğüm yok · sır kilitli"
            : "No active nodes · locked";

  const honestItems = tr
    ? [
        {
          n: "01 · Testnet beta",
          body: "Şu an Stellar testnet'teyiz — tüm denemeler ücretsiz, gerçek fon harcanmaz.",
        },
        {
          n: "02 · Düğüm operatörleri",
          body: "Beta süresince 3 düğümü itarel çalıştırır; mainnet'te bağımsız operatörlere devredilecek.",
        },
        {
          n: "03 · Denetim ve paylaşım",
          body: "Bağımsız güvenlik denetimi öncesi kritik sırlar yükleme; erişim kazanan kişi gördüğünü kopyalayabilir.",
        },
      ]
    : [
        {
          n: "01 · Testnet beta",
          body: "We run on Stellar testnet today — every test is free and no real funds are spent.",
        },
        {
          n: "02 · Node operators",
          body: "During beta, itarel runs all 3 nodes; on mainnet they hand over to independent operators.",
        },
        {
          n: "03 · Audits and copying",
          body: "Don't lock critical secrets before an independent audit; anyone who unlocks a secret can copy it.",
        },
      ];

  const guardianTilt =
    honestHover === 0 ? "-rotate-6 scale-105" : honestHover === 1 ? "rotate-6 scale-105" : honestHover === 2 ? "-rotate-3 scale-110" : "";

  return (
    <section className="mx-auto w-full max-w-[1440px] px-5 pb-20 md:px-20">
      {/* Üst başlık: tutarlı, net açıklama */}
      <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <div>
          <p className="hand text-[2.1rem] leading-none text-sun sm:text-[2.45rem]">
            {tr ? "Kaputun altı" : "Under the hood"}
          </p>
          <h2 className="display mt-3 text-white">
            {tr ? "Anahtar bölünür. Tek parça hiçbir şey açmaz." : "Split the key. One piece unlocks nothing."}
          </h2>
        </div>
        <div className="lg:pb-2">
          <p className="max-w-[52ch] text-[1.0625rem] leading-relaxed font-medium text-[#b9b3a9]">
            {tr
              ? "Sır tarayıcında şifrelenir, anahtarı 3 parçaya ayrılır (2-of-3). Okuyan kişi cüzdanını imzaladığında Stellar sözleşmesi şartı doğrular — ağ ücreti ödemeden, en az 2 düğüm onay verirse sır tarayıcıda çözülür."
              : "Secrets encrypt right in your browser and split their key across 3 shards (2-of-3). Readers sign once off-chain; the Stellar contract checks the rule, and with at least 2 active nodes the browser decrypts it with zero gas fee."}
          </p>
          <Link href="/how" className="link-u mt-4 inline-block text-[1rem] font-bold text-[#ff7847]">
            {tr ? "Teknik mimariyi incele →" : "Explore the technical architecture →"}
          </Link>
        </div>
      </div>

      {/* Canlı 2-of-3 Eşik Anahtarı Simülatörü */}
      <div className="mt-12 rounded-[32px] border border-[#242429] bg-[#08080a] p-5 sm:p-8 lg:p-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#1c1c21] pb-5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden
              className={`size-2.5 rounded-full transition-colors duration-300 ${
                unlocked ? "bg-[#34d399]" : "bg-[#ff5c7a]"
              }`}
            />
            <span className="font-mono text-[12px] font-bold tracking-[0.06em] text-white uppercase">
              {statusText}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOnline([true, true, false])}
              className="h-8 rounded-full border border-[#2a2a31] bg-[#121216] px-3 font-mono text-[11.5px] font-bold text-[#d4cfc7] transition-colors hover:border-[#b8a4ff]/60 hover:text-white"
            >
              {tr ? "1 düğümü düşür" : "Drop 1 node"}
            </button>
            <button
              type="button"
              onClick={() => setOnline([true, false, false])}
              className="h-8 rounded-full border border-[#2a2a31] bg-[#121216] px-3 font-mono text-[11.5px] font-bold text-[#d4cfc7] transition-colors hover:border-[#ff5c7a]/60 hover:text-white"
            >
              {tr ? "2 düğümü kapat" : "Drop 2 nodes"}
            </button>
            <button
              type="button"
              onClick={() => setOnline([true, true, true])}
              className="h-8 rounded-full border border-[#2a2a31] bg-[#121216] px-3 font-mono text-[11.5px] font-bold text-[#d4cfc7] transition-colors hover:border-[#ffc83d]/60 hover:text-white"
            >
              {tr ? "Hepsini aç" : "Restore all"}
            </button>
          </div>
        </div>

        <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,0.92fr)_110px_minmax(0,1.08fr)] lg:gap-0">
          {/* Sol: 3 tıklanabilir anahtar düğümü */}
          <div className="flex flex-col gap-3.5">
            {NODES.map((node, idx) => {
              const up = online[idx];
              return (
                <button
                  key={node.id}
                  type="button"
                  aria-pressed={up}
                  onClick={() => toggle(idx)}
                  className={`group flex items-center justify-between gap-4 rounded-[20px] border p-4 text-left transition-[border-color,background-color,transform] duration-200 active:scale-[0.99] ${
                    up
                      ? "border-[#2e2e36] bg-[#111115] hover:border-white/35"
                      : "border-[#222227] bg-[#070709] opacity-55 hover:opacity-85"
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <span
                      aria-hidden
                      style={{ backgroundColor: up ? node.color : "#32323a" }}
                      className="grid size-10 shrink-0 place-items-center rounded-[12px] font-mono text-[13px] font-black text-black transition-colors duration-200"
                    >
                      k{idx + 1}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-bold tracking-[0.06em] text-white">
                          {tr ? node.labelTr : node.labelEn}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                            up ? "bg-white/10 text-[#e8e4dc]" : "bg-[#2a1217] text-[#ff738f]"
                          }`}
                        >
                          {up ? (tr ? "Aktif" : "Online") : tr ? "Çevrimdışı" : "Offline"}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[12.5px] font-semibold text-[#9d978d]">
                        {up ? node.shard : tr ? "Bağlantı kesildi" : "Disconnected"}
                      </p>
                    </div>
                  </div>
                  <span className="hidden font-mono text-[11px] font-semibold text-[#7d7870] transition-colors group-hover:text-white sm:inline">
                    {up ? (tr ? "Kapat" : "Toggle off") : tr ? "Aç" : "Toggle on"}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Orta: Canlı animasyonlu SVG sinyal hattı */}
          <div aria-hidden className="hidden h-[300px] w-full items-center justify-center lg:flex">
            <svg viewBox="0 0 110 300" fill="none" className="h-full w-full overflow-visible">
              {NODES.map((node, idx) => {
                const up = online[idx];
                const d = `M 0 ${node.y} C 55 ${node.y}, 55 150, 110 150`;
                return (
                  <g key={node.id}>
                    <path d={d} stroke="#232329" strokeWidth="2.5" strokeLinecap="round" />
                    <path
                      d={d}
                      stroke={up ? node.color : "#3b3b44"}
                      strokeWidth={up ? "3" : "2"}
                      strokeDasharray={up ? "7 7" : "3 8"}
                      strokeLinecap="round"
                      className={up ? "signal-flow" : undefined}
                      style={{ opacity: up ? 1 : 0.45 }}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Sağ: Tarayıcı şifre çözme çekirdeği */}
          <div
            className={`flex flex-col justify-between rounded-[24px] border p-6 transition-[border-color,background-color] duration-300 sm:p-7 ${
              unlocked
                ? "border-[#3a321a] bg-[#0f0e08]"
                : "border-[#3b1820] bg-[#12080b]"
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-[#9d978d] uppercase">
                  {tr ? "Tarayıcı Çözme Çekirdeği" : "Browser Decrypt Core"}
                </p>
                <p
                  className={`font-serif mt-2 text-[clamp(1.6rem,2.7vw,2.25rem)] leading-[0.98] ${
                    unlocked ? "text-sun" : "text-[#ff6b86]"
                  }`}
                >
                  {unlocked
                    ? tr
                      ? "Sır çözüldü."
                      : "Secret unlocked."
                    : activeCount === 1
                      ? tr
                        ? "Tek parça yetmez."
                        : "1 shard isn't enough."
                      : tr
                        ? "Anahtar eksik."
                        : "No shards online."}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-3 py-1 font-mono text-[12px] font-bold ${
                  unlocked ? "bg-sun text-black" : "bg-[#2e1017] text-[#ff738f]"
                }`}
              >
                {activeCount}/3
              </span>
            </div>

            {/* Yeniden birleştirilen sır önizlemesi */}
            <div className="mt-6 rounded-[18px] border border-white/10 bg-black p-4 font-mono">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#8c867e] uppercase">
                <span>{unlocked ? (tr ? "AES-256 Anahtar Hazır" : "AES-256 Key Ready") : tr ? "Çözme Engellendi" : "Decrypt Blocked"}</span>
                <span className={unlocked ? "text-[#34d399]" : "text-[#ff5c7a]"}>
                  {unlocked ? "2/3 OK" : `${activeCount}/2`}
                </span>
              </div>
              <p
                className={`mt-2.5 text-[15px] font-bold tracking-[0.02em] sm:text-[16px] ${
                  unlocked ? "text-white" : "text-[#ff738f]"
                }`}
              >
                {unlocked
                  ? tr
                    ? "KULİS · KAPIB-2100"
                    : "STAGE · GATEB-2100"
                  : "•••• · •••••-••••"}
              </p>
            </div>

            {/* Canlı özet metrik şeridi (eski durağan 3 / 2 / 0 kutularının yerine) */}
            <dl className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-5">
              <div>
                <dd className="font-serif text-[2rem] leading-none text-white">3</dd>
                <dt className="mt-1 font-mono text-[11px] font-semibold text-[#9d978d]">
                  {tr ? `${activeCount}/3 aktif` : `${activeCount}/3 online`}
                </dt>
              </div>
              <div>
                <dd className="font-serif text-[2rem] leading-none text-[#b8a4ff]">2</dd>
                <dt className="mt-1 font-mono text-[11px] font-semibold text-[#9d978d]">
                  {tr ? "gerekli onay" : "needed"}
                </dt>
              </div>
              <div>
                <dd className="font-serif text-[2rem] leading-none text-sun">0</dd>
                <dt className="mt-1 font-mono text-[11px] font-semibold text-[#9d978d]">
                  {tr ? "XLM ücret" : "XLM read fee"}
                </dt>
              </div>
            </dl>
          </div>
        </div>
      </div>

      {/* Şeffaf & tutarlı "Açık konuşalım" şeridi (Guardian etkileşimli) */}
      <div className="mt-6 rounded-[30px] border border-[#242429] bg-[#0a0a0d] p-6 sm:p-8">
        <div className="flex items-end justify-between gap-6">
          <div>
            <h3 className="hand text-[2.25rem] leading-none text-sun">
              {tr ? "Açık konuşalım" : "Let's be honest"}
            </h3>
            <p className="mt-1.5 text-[0.95rem] font-medium text-[#9d978d]">
              {tr
                ? "Bugün ne çalışıyor, henüz ne aşamadayız — hepsi net."
                : "What works today and what is still on the roadmap — no fluff."}
            </p>
          </div>
          <Guardian
            className={`-mb-1 h-auto w-14 shrink-0 text-[#f5f0e8] transition-transform duration-300 ease-out sm:w-18 ${guardianTilt}`}
          />
        </div>
        <div className="mt-6 grid gap-4 border-t border-[#1e1e24] pt-6 lg:grid-cols-3">
          {honestItems.map((item, idx) => (
            <div
              key={item.n}
              onMouseEnter={() => setHonestHover(idx)}
              onMouseLeave={() => setHonestHover(null)}
              className="rounded-[18px] border border-transparent bg-[#101014] p-4 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[#ffc83d]/35"
            >
              <p className="font-mono text-[11.5px] font-bold tracking-[0.06em] text-sun uppercase">
                {item.n}
              </p>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-[#cfc9bf]">{item.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Kapanış Çağrısı (CTA) */}
      <div className="mt-16 flex flex-col items-center text-center sm:mt-20">
        <p className="hand text-[2.1rem] leading-none text-[#ff7847] sm:text-[2.4rem]">
          {tr ? "Sıra sende" : "Your turn"}
        </p>
        <h3 className="display mt-3 max-w-[18ch] text-white">
          {tr ? "İlk kilitli linkini 15 saniyede oluştur." : "Lock your first link in 15 seconds."}
        </h3>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/app#lock"
            className="inline-flex h-12 items-center gap-2 rounded-full bg-orange px-7 text-[15.5px] font-bold text-white transition-[background-color,scale] duration-150 hover:bg-orange-deep active:scale-[0.97]"
          >
            {tr ? "Link oluştur" : "Create a link"}
            <span aria-hidden>↗</span>
          </Link>
          <Link
            href="/how"
            className="inline-flex h-12 items-center gap-2 rounded-full border border-[#2c2c34] bg-[#111115] px-6 text-[15.5px] font-bold text-[#f5f0e8] transition-[border-color,background-color,scale] duration-150 hover:border-white/35 hover:bg-[#18181d] active:scale-[0.97]"
          >
            {tr ? "Nasıl çalışır" : "How it works"}
          </Link>
        </div>
      </div>
    </section>
  );
}
