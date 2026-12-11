import { Suspense } from "react";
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
  return (
    <Shell lang={lang}>
      <div className="grid gap-12 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:pt-14">
        <section className="lg:sticky lg:top-10 lg:self-start">
          <h1 className="rise max-w-[14ch] font-serif text-5xl leading-[1.02] tracking-tight text-balance sm:text-6xl">
            {t.heroTitle}
          </h1>
          <p className="rise mt-5 max-w-[46ch] text-lg leading-relaxed text-ink-2 [animation-delay:60ms]">
            {t.heroBody}
          </p>

          <h2 className="mt-12 text-sm font-medium text-ink-2">{t.howTitle}</h2>
          <ol className="mt-3 space-y-3 border-l border-rule pl-5">
            {[t.how1, t.how2, t.how3].map((s, i) => (
              <li key={i} className="relative max-w-[52ch] leading-relaxed text-ink-2">
                <span className="absolute top-0.5 -left-[1.95rem] grid size-5 place-items-center rounded-full border border-rule-strong bg-paper font-mono text-[0.6875rem] text-ink-3">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>

          <details className="group mt-10 max-w-[52ch] text-sm">
            <summary className="cursor-pointer list-none font-medium text-ink-2 hover:text-ink">
              <span className="mr-1.5 inline-block transition-transform duration-150 group-open:rotate-90">›</span>
              {t.knowTitle}
            </summary>
            <ul className="mt-3 space-y-2 pl-4 leading-relaxed text-ink-3">
              <li>{t.know1}</li>
              <li>{t.know2}</li>
              <li>{t.know3}</li>
              <li>{t.know4}</li>
              <li>{t.know5}</li>
              <li>{t.know6}</li>
            </ul>
          </details>
        </section>

        <section className="rise [animation-delay:120ms]">
          <CreateForm lang={lang} />
        </section>
      </div>
    </Shell>
  );
}
