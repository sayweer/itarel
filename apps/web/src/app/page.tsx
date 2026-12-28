import { Suspense } from "react";
import { Home } from "@/components/home";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

/** Ana sayfa: uygulama geliştiren ekiplere anlatılır. Token toplulukları `/communities` altındadır. */
export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <HomePage />
    </Suspense>
  );
}

async function HomePage() {
  const lang = await currentLang();
  return (
    <Shell lang={lang} bleed>
      <Home lang={lang} />
    </Shell>
  );
}
