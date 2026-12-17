import { Suspense } from "react";
import { Tour } from "@/components/tour";
import { WalletProvider } from "@/components/wallet";
import { currentLang } from "@/lib/server";

/** İlk ziyaret: tur. Turu görmüş ziyaretçi buraya gelmez, `/app`e yönlenir (src/proxy.ts). */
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
      <Tour lang={lang} />
    </WalletProvider>
  );
}
