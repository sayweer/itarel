import { Suspense } from "react";
import { Landing } from "@/components/landing";
import { WalletProvider } from "@/components/wallet";
import { currentLang } from "@/lib/server";

/** İlk ziyaret: ürünü anlatan ana sayfa. Çalışma alanına geçmiş ziyaretçi `/app`e yönlenir (src/proxy.ts). */
export default function Page() {
  return (
    <Suspense fallback={<div aria-hidden className="ground ground-orange min-h-dvh" />}>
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
