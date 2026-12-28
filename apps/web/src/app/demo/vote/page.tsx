import type { Metadata } from "next";
import { Suspense } from "react";
import { VoteDemo } from "@/components/demo/vote";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "Sealed vote demo" };

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Demo />
    </Suspense>
  );
}

async function Demo() {
  const lang = await currentLang();
  return (
    <Shell lang={lang}>
      <VoteDemo lang={lang} />
    </Shell>
  );
}
