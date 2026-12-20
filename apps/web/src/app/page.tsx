import { Suspense } from "react";
import { Landing } from "@/components/landing";
import { WalletProvider } from "@/components/wallet";
import { currentLang } from "@/lib/server";

/** Ana sayfa (Landing Page): ürünü anlatan akış ve oynanabilir kapı sahnesi. Link oluşturma çalışma alanı `/app` altındadır. */
export default function Page() {
  return (
    <Suspense fallback={<div aria-hidden className="min-h-dvh bg-[#131d33]" />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const lang = await currentLang();
  return (
    <WalletProvider lang={lang}>
      <Landing lang={lang} />
    </WalletProvider>
  );
}
