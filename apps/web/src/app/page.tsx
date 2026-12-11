import { Fragment, Suspense } from "react";
import { CreateForm } from "@/components/create-form";
import { Shell, ShellSkeleton } from "@/components/shell";
import { dicts } from "@/lib/i18n";
import { currentLang } from "@/lib/server";

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const lang = await currentLang();
  const t = dicts[lang];
  const words = t.heroTitle.split(" ");
  return (
    <Shell lang={lang}>
      {/* Izgara ve kırmızı koşucular: hero'nun arkasında, ekran genişliğinde. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[680px] overflow-hidden">
        <div className="stage-grid absolute inset-0" />
        <span className="grid-run grid-run-h top-[216px]" />
        <span className="grid-run grid-run-h top-[504px] [animation-delay:-4s]" />
        <span className="grid-run grid-run-v left-[72%] [animation-delay:-7s]" />
      </div>

      <div className="grid gap-12 pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-0 lg:pt-20">
        <section>
          <p className="eyebrow rise flex items-center gap-2">
            <span className="h-px w-6 bg-seal" aria-hidden />
            Soroban · 2-of-3 · BLS12-381
          </p>
          <h1
            aria-label={t.heroTitle}
            className="mt-5 max-w-[13ch] font-serif text-[clamp(2.75rem,6.4vw,4.6rem)] leading-[0.95] text-balance"
          >
            {words.map((w, i) => (
              <Fragment key={`${w}-${i}`}>
                <span aria-hidden className="inline-block overflow-hidden pb-[0.08em] align-top">
                  <span className="word-rise inline-block" style={{ animationDelay: `${80 + i * 55}ms` }}>
                    {w}
                  </span>
                </span>
                {i < words.length - 1 && " "}
              </Fragment>
            ))}
          </h1>
          <p className="rise mt-6 max-w-[46ch] text-[1.0625rem] leading-relaxed text-ink-2 [animation-delay:380ms]">
            {t.heroBody}
          </p>
        </section>

        <section className="rise lg:col-start-2 lg:row-span-2 lg:row-start-1 [animation-delay:220ms]">
          <CreateForm lang={lang} />
        </section>

        <section className="lg:pt-14">
          <h2 className="eyebrow">{t.howTitle}</h2>
          <ol className="mt-4 divide-y divide-rule border-y border-rule">
            {[t.how1, t.how2, t.how3].map((s, i) => (
              <li key={i} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-2 py-3.5">
                <span className="pt-0.5 font-mono text-xs text-seal-text">0{i + 1}</span>
                <span className="max-w-[52ch] text-[0.9375rem] leading-relaxed text-ink-2">{s}</span>
              </li>
            ))}
          </ol>

          <details className="group mt-8 max-w-[52ch] text-sm">
            <summary className="eyebrow flex cursor-pointer list-none items-center gap-2 transition-colors hover:text-ink">
              <span className="inline-block transition-transform duration-200 ease-out-quart group-open:rotate-90">›</span>
              {t.knowTitle}
            </summary>
            <ul className="mt-4 space-y-2.5 border-l border-rule pl-4 leading-relaxed text-ink-3">
              <li>{t.know1}</li>
              <li>{t.know2}</li>
              <li>{t.know3}</li>
              <li>{t.know4}</li>
              <li>{t.know5}</li>
              <li>{t.know6}</li>
            </ul>
          </details>
        </section>
      </div>
    </Shell>
  );
}
