import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CreateForm } from "@/components/create-form";
import { Shell, ShellSkeleton } from "@/components/shell";
import { dicts } from "@/lib/i18n";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "Create a link" };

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
      <div id="lock" className="mx-auto max-w-6xl scroll-mt-24 pt-4 sm:pt-9">
        <CreateForm lang={lang} />
        <section id="trust" className="mt-16 scroll-mt-28 border-t border-rule-strong pt-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="font-serif text-2xl">{t.trustTitle}</h2>
            <Link href="/?tour=1" className="text-sm font-bold text-seal-text hover:underline">{t.tour.gateReplay} ↗</Link>
          </div>
          <p className="mt-2 text-ink-2">{t.trustLede}</p>
          <ul className="mt-6 grid gap-x-12 gap-y-4 text-sm leading-relaxed text-ink-3 md:grid-cols-2">
            {[t.know1, t.know2, t.know3, t.know4, t.know5, t.know6].map((k, i) => (
              <li key={k} className="flex gap-3">
                <span aria-hidden className="font-mono text-seal-text">0{i + 1}</span>
                {k}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Shell>
  );
}
