import type { Metadata } from "next";
import { Suspense } from "react";
import { EscrowDemo } from "@/components/demo/escrow";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "Escrow delivery demo" };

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
      <EscrowDemo lang={lang} />
    </Shell>
  );
}
