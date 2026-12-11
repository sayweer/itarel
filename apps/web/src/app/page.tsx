import Link from "next/link";
import { Fragment, Suspense, type ReactNode } from "react";
import { CreateForm } from "@/components/create-form";
import { Horizon, Starfield } from "@/components/horizon";
import { Shell, ShellSkeleton } from "@/components/shell";
import { dicts, type Dict } from "@/lib/i18n";
import { currentLang } from "@/lib/server";

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Home />
    </Suspense>
  );
}

const STACK = ["Stellar", "Soroban", "BLS12-381", "Threshold IBE", "AES-256-GCM", "Freighter", "xBull", "Albedo", "Vercel Blob"];

async function Home() {
  const lang = await currentLang();
  const t = dicts[lang];
  return (
    <Shell lang={lang}>
      <Hero t={t} />

      <section id="lock" className="rise scroll-mt-24 rounded-[24px] bg-stage p-4 sm:p-8 lg:p-14 [animation-delay:420ms]">
        <CreateForm lang={lang} />
      </section>

      <Section id="how" title={t.howTitle}>
        <div className="grid gap-4 md:grid-cols-3">
          {(
            [
              [t.how1t, t.how1, ["IBE", "2-of-3", "AES-GCM"]],
              [t.how2t, t.how2, ["Soroban", "grant · 10 min"]],
              [t.how3t, t.how3, ["share 1", "share 2", "share 3"]],
            ] as const
          ).map(([title, body, chips], i) => (
            <article key={title} className="card flex flex-col p-[26px_28px]">
              <span className="font-mono text-[13px] text-seal-text">{i + 1}</span>
              <h3 className="mt-2 text-[22px] font-extrabold tracking-[-0.025em]">{title}</h3>
              <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-3">{body}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-7">
                {chips.map((c, j) => (
                  <Chip key={c} tone={i === 2 && j === 2 ? "dim" : "plain"}>
                    {c}
                  </Chip>
                ))}
              </div>
            </article>
          ))}
        </div>
      </Section>

      <Section title={t.rulesTitle} lede={t.rulesLede}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              [t.condTypes.anyOf, ["GANU…JQIL", "+2"]],
              [t.condTypes.balance, ["USDC", "≥ 100"]],
              [t.condTypes.role, ["DAO", "member"]],
              [t.condTypes.timeAfter, ["2027-01-01"]],
            ] as const
          ).map(([title, chips]) => (
            <article key={title} className="card p-[26px_28px]">
              <h3 className="text-[19px] font-extrabold tracking-[-0.02em]">{title}</h3>
              <div className="mt-6 flex flex-wrap items-center gap-2">
                {chips.map((c) => (
                  <Chip key={c}>{c}</Chip>
                ))}
                <span className="text-ink-3" aria-hidden>
                  →
                </span>
                <span className="rounded-full bg-seal px-3 py-1 text-[13px] font-bold text-seal-ink">{t.ruleOpens}</span>
              </div>
            </article>
          ))}
        </div>
      </Section>

      <Section id="trust" title={t.trustTitle} lede={t.trustLede}>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[t.know1, t.know2, t.know3, t.know4, t.know5, t.know6].map((k, i) => (
            <div key={i} className="card flex gap-4 rounded-[24px] p-6">
              <span className="font-mono text-[13px] text-seal-text">0{i + 1}</span>
              <p className="text-[0.9375rem] leading-relaxed text-ink-2">{k}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title={t.stackTitle}>
        <div className="marquee-fade -mx-5 overflow-hidden md:-mx-20">
          <div className="marquee-track flex w-max gap-14 pr-14">
            {[...STACK, ...STACK].map((s, i) => (
              <span key={i} aria-hidden={i >= STACK.length} className="text-[clamp(1.75rem,3vw,2.5rem)] font-extrabold tracking-[-0.03em] text-ink-2">
                {s}
              </span>
            ))}
          </div>
        </div>
      </Section>

      <section className="sealed-paper mt-32 overflow-hidden rounded-[24px] px-6 py-16 sm:px-12 sm:py-20">
        <h2 className="max-w-[14ch] font-serif text-[clamp(2.75rem,7vw,5.5rem)] leading-[0.95]">{t.ctaTitle}</h2>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <Link
            href="#lock"
            className="inline-flex h-14 items-center rounded-full bg-seal px-7 text-[17px] font-bold text-seal-ink transition-colors hover:bg-seal-hover"
          >
            {t.heroCta}
          </Link>
          <span className="eyebrow">Stellar testnet</span>
        </div>
      </section>
    </Shell>
  );
}

function Hero({ t }: { t: Dict }) {
  const lines = [t.heroA, t.heroB];
  let n = 0;
  return (
    <section className="relative pt-10 pb-16 sm:pt-14 lg:pb-24">
      <Starfield className="absolute top-[-84px] left-1/2 -z-10 h-[820px] w-screen -translate-x-1/2 [mask-image:linear-gradient(180deg,black_60%,transparent)]" />
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative z-10">
          <h1
            aria-label={lines.join(" ")}
            className="font-serif text-[clamp(3rem,7.6vw,6rem)] leading-[0.95] text-balance"
          >
            {lines.map((line, li) => (
              <span key={li} className="block">
                {line.split(" ").map((w, i, all) => (
                  <Fragment key={i}>
                    <span aria-hidden className="inline-block overflow-hidden pb-[0.08em] align-top">
                      <span className="word-rise inline-block" style={{ animationDelay: `${60 + n++ * 55}ms` }}>
                        {w}
                      </span>
                    </span>
                    {i < all.length - 1 && " "}
                  </Fragment>
                ))}
              </span>
            ))}
          </h1>
          <p className="rise mt-7 max-w-[44ch] text-[clamp(1.125rem,1.6vw,1.375rem)] leading-[1.5] text-ink-3 [animation-delay:380ms]">
            {t.heroLede}
          </p>
          <div className="rise mt-9 flex flex-wrap items-center gap-6 [animation-delay:460ms]">
            <Link
              href="#lock"
              className="inline-flex h-14 items-center rounded-full bg-seal px-7 text-[17px] font-bold text-seal-ink transition-[background-color,transform] duration-150 hover:bg-seal-hover active:scale-[0.97]"
            >
              {t.heroCta}
            </Link>
            <span className="eyebrow">Stellar testnet</span>
          </div>
        </div>
        <Horizon className="rise relative mx-auto hidden lg:block [animation-delay:200ms]">
          {/* Logonun içi saydam: diskin arka yarısı oval çerçevenin içinden görünmesin. */}
          <span aria-hidden className="absolute inset-[3%_4%] rounded-[50%] bg-paper" />
          {/* eslint-disable-next-line @next/next/no-img-element -- vektör logo: optimize edilecek bir şey yok */}
          <img
            src="/logo.svg"
            alt="itarel"
            width={880}
            height={1104}
            fetchPriority="high"
            className="relative block h-[clamp(300px,34vw,460px)] w-auto"
          />
        </Horizon>
      </div>
    </section>
  );
}

function Section({ id, title, lede, children }: { id?: string; title: string; lede?: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-32 scroll-mt-24">
      <h2 className="section-title">{title}</h2>
      {lede && <p className="mt-4 max-w-[60ch] text-[1.0625rem] leading-relaxed text-ink-3">{lede}</p>}
      <div className="mt-10">{children}</div>
    </section>
  );
}

function Chip({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "dim" }) {
  return (
    <span
      className={`rounded-full border px-3 py-1 font-mono text-[12.5px] ${
        tone === "dim" ? "border-rule border-dashed text-ink-3/70" : "border-rule-strong bg-paper-3 text-ink-2"
      }`}
    >
      {children}
    </span>
  );
}
