import type { Metadata } from "next";
import { Suspense } from "react";
import { How } from "@/components/how";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "How it works" };

/** Ana sayfadaki kısa turun ayrıntısı: sırrın yolculuğu, deneme terminali, karşılaştırma, mimari. */
export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <HowPage />
    </Suspense>
  );
}

async function HowPage() {
  const lang = await currentLang();
  return (
    <Shell lang={lang} bleed>
      <How lang={lang} />
    </Shell>
  );
}
