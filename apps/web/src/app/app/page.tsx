import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateForm } from "@/components/create-form";
import { Shell, ShellSkeleton } from "@/components/shell";
import { ConnectStrip } from "@/components/connect-strip";
import { dicts } from "@/lib/i18n";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "Lock a secret" };

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Workspace />
    </Suspense>
  );
}

async function Workspace() {
  const lang = await currentLang();
  const t = dicts[lang];
  return (
    <Shell lang={lang}>
      <section className="pt-6 sm:pt-10">
        <h1 className="rise display">{t.appTitle}</h1>
        <p className="rise mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2 [animation-delay:60ms]">{t.appLede}</p>
      </section>

      <ConnectStrip lang={lang} />

      <section id="lock" className="rise mt-8 scroll-mt-24 rounded-[28px] bg-stage p-4 sm:p-8 lg:p-12 [animation-delay:120ms]">
        <CreateForm lang={lang} />
      </section>

      <section id="trust" className="mt-28 scroll-mt-28">
        <h2 className="display">{t.trustTitle}</h2>
        <p className="mt-4 max-w-[60ch] text-[1.0625rem] leading-relaxed text-ink-3">{t.trustLede}</p>
        <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[t.know1, t.know2, t.know3, t.know4, t.know5, t.know6].map((k, i) => (
            <li key={k} className="card p-6 text-[1rem] leading-relaxed text-ink-2">
              <span aria-hidden className="hand mb-2 block text-[1.75rem] text-seal-text">{i + 1}</span>
              {k}
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
