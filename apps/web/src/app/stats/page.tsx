import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import { Shell, ShellSkeleton } from "@/components/shell";
import { stats, syncEvents, type Stats } from "@/lib/indexer";
import { dicts, type Lang } from "@/lib/i18n";
import { currentLang } from "@/lib/server";
import { store } from "@/lib/store";
import type { Step } from "@/lib/track";

export const metadata: Metadata = { title: "In numbers" };

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <StatsPage />
    </Suspense>
  );
}

/** Dakikalık önbellek: her görüntüleme Redis'e ve RPC'ye gitmesin. */
async function load(): Promise<Stats | null> {
  "use cache";
  cacheLife("minutes");
  if (!store) return null;
  await syncEvents().catch((e) => console.error("indexer", e));
  return stats();
}

async function StatsPage() {
  const lang = await currentLang();
  const t = dicts[lang];
  const data = await load();
  const num = new Intl.NumberFormat(lang);
  return (
    <Shell lang={lang}>
      <section className="pt-6 sm:pt-10">
        <h1 className="rise font-serif text-[clamp(2.75rem,6vw,4.75rem)] leading-[0.95]">{t.statsTitle}</h1>
        <p className="rise mt-4 max-w-[56ch] text-[1.125rem] leading-relaxed text-ink-3 [animation-delay:60ms]">
          {t.statsLede}
          {data?.since && ` ${t.statsSince(new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(data.since))}`}
        </p>
      </section>

      {!data ? (
        <p className="card mt-8 p-6 text-ink-2">{t.statsOff}</p>
      ) : (
        <>
          <section className="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="ground ground-orange flex flex-col justify-between rounded-[28px] p-7 sm:p-8">
              <p className="font-semibold">{t.statsWallets}</p>
              <p className="mt-10 text-[clamp(3.5rem,8vw,6rem)] font-extrabold leading-none tracking-[-0.04em]">
                {num.format(data.wallets)}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-4">
              {(
                [
                  [t.statsCreated, data.created],
                  [t.statsOpened, data.opened],
                  [t.statsCreators, data.creators],
                  [t.statsOpeners, data.openers],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="card flex flex-col-reverse justify-end gap-3 p-6">
                  <dt className="text-sm text-ink-3">{label}</dt>
                  <dd className="text-[2.5rem] font-extrabold leading-none tracking-[-0.03em]">{num.format(value)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="mt-16">
            <h2 className="section-title">{t.statsDailyTitle}</h2>
            <div className="mt-6 grid gap-4 lg:grid-cols-2">
              <Columns lang={lang} title={t.statsDailyCreated} days={data.days.map((d) => [d.day, d.created])} />
              <Columns lang={lang} title={t.statsDailyOpened} days={data.days.map((d) => [d.day, d.opened])} />
            </div>
            <details className="mt-4 rounded-[20px] border border-rule px-5 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-ink-2">{t.statsTable}</summary>
              <table className="mt-3 w-full text-sm tabular-nums">
                <thead className="text-left text-ink-3">
                  <tr>
                    <th className="py-1.5 font-normal">{t.statsDay}</th>
                    <th className="py-1.5 text-right font-normal">{t.statsCreated}</th>
                    <th className="py-1.5 text-right font-normal">{t.statsOpened}</th>
                    <th className="py-1.5 text-right font-normal">{t.statsActive}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.day} className="border-t border-rule">
                      <td className="py-1.5">{dayLabel(d.day, lang)}</td>
                      <td className="py-1.5 text-right">{d.created}</td>
                      <td className="py-1.5 text-right">{d.opened}</td>
                      <td className="py-1.5 text-right">{d.active}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <section className="mt-16">
            <h2 className="section-title">{t.statsSiteTitle}</h2>
            <p className="mt-4 max-w-[60ch] text-[1.0625rem] leading-relaxed text-ink-3">{t.statsSiteLede}</p>
            <div className="mt-8 grid gap-4 lg:grid-cols-2">
              <Funnel lang={lang} title={t.statsDemoPath} steps={["home_view", "demo_start", "demo_done"]} counts={data.funnel} />
              <Funnel
                lang={lang}
                title={t.statsCreatorPath}
                steps={["tour_view", "tour_gate", "wallet_connect", "lock_done"]}
                counts={data.funnel}
                note={t.statsSkipped(num.format(data.funnel.tour_skip ?? 0))}
              />
              <Funnel lang={lang} title={t.statsReaderPath} steps={["open_done", "open_denied", "turn_click"]} counts={data.funnel} />
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}

const dayLabel = (day: string, lang: Lang) =>
  new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(Date.parse(day));

/** Günlük sütunlar: tek seri, tek renk. Değer üzerine gelince ve odakta görünür; tablo da var. */
function Columns({ lang, title, days }: { lang: Lang; title: string; days: (readonly [string, number])[] }) {
  const max = Math.max(1, ...days.map(([, v]) => v));
  const top = niceCeil(max);
  return (
    <figure className="card p-6">
      <figcaption className="font-semibold">{title}</figcaption>
      <div className="mt-6 grid grid-cols-[auto_1fr] gap-x-3">
        <div className="flex h-40 flex-col justify-between text-right font-mono text-[11px] text-ink-3 tabular-nums" aria-hidden>
          <span className="-translate-y-1/2">{top}</span>
          <span className="translate-y-1/2">0</span>
        </div>
        <div className="relative h-40 border-t border-b border-rule">
          <div className="absolute inset-0 flex items-end">
            {days.map(([day, v]) => (
              <div
                key={day}
                tabIndex={0}
                aria-label={`${dayLabel(day, lang)}: ${v}`}
                className="group relative flex h-full flex-1 items-end justify-center outline-none"
              >
                <div
                  className="w-full max-w-6 rounded-t-[4px] bg-orange transition-[filter] group-hover:brightness-125 group-focus-visible:brightness-125"
                  style={{ height: `${(v / top) * 100}%` }}
                />
                <div className="pointer-events-none absolute bottom-[calc(100%+6px)] left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  <strong className="text-sm">{v}</strong> <span className="opacity-70">{dayLabel(day, lang)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <span />
        <div className="mt-2 flex justify-between font-mono text-[11px] text-ink-3" aria-hidden>
          <span>{dayLabel(days[0]![0], lang)}</span>
          <span>{dayLabel(days[days.length - 1]![0], lang)}</span>
        </div>
      </div>
    </figure>
  );
}

/** 1, 2, 5 × 10ⁿ: eksen tepesi için yuvarlak bir sayı. */
function niceCeil(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].map((m) => m * p).find((x) => x >= v) ?? 10 * p);
}

/** Huni adımları: her satırda ad, çubuk ve sayı; çubuklar grubun en büyüğüne göre. */
function Funnel({
  lang,
  title,
  steps,
  counts,
  note,
}: {
  lang: Lang;
  title: string;
  steps: Step[];
  counts: Record<string, number>;
  note?: string;
}) {
  const t = dicts[lang];
  const num = new Intl.NumberFormat(lang);
  const max = Math.max(1, ...steps.map((s) => counts[s] ?? 0));
  return (
    <figure className="card p-6">
      <figcaption className="font-semibold">{title}</figcaption>
      <ol className="mt-5 space-y-3.5">
        {steps.map((s) => {
          const v = counts[s] ?? 0;
          return (
            <li key={s} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 max-sm:grid-cols-[1fr_auto]">
              <span className="text-sm text-ink-2 max-sm:col-span-2">{t.steps[s]}</span>
              <span className="h-3" aria-hidden>
                <span className="block h-full rounded-r-[4px] bg-orange" style={{ width: `${(v / max) * 100}%` }} />
              </span>
              <span className="text-sm font-semibold tabular-nums">{num.format(v)}</span>
            </li>
          );
        })}
      </ol>
      {note && <p className="mt-5 text-sm text-ink-3">{note}</p>}
    </figure>
  );
}
