import type { Metadata } from "next";
import { Suspense } from "react";
import { MyLinks } from "@/components/my-links";
import { Shell, ShellSkeleton } from "@/components/shell";
import { dicts } from "@/lib/i18n";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "My links", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Links />
    </Suspense>
  );
}

async function Links() {
  const lang = await currentLang();
  const t = dicts[lang];
  return (
    <Shell lang={lang}>
      <section className="pt-6 sm:pt-10">
        <h1 className="rise font-serif text-[clamp(2.75rem,6vw,4.75rem)] leading-[0.95]">{t.linksTitle}</h1>
        <p className="rise mt-4 max-w-[52ch] text-[1.125rem] leading-relaxed text-ink-3 [animation-delay:60ms]">{t.linksLede}</p>
      </section>
      <MyLinks lang={lang} />
    </Shell>
  );
}
