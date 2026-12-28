import type { Metadata } from "next";
import { Suspense } from "react";
import { Landing } from "@/components/landing";
import { WalletProvider } from "@/components/wallet";
import { currentLang } from "@/lib/server";

/** Token toplulukları: kilitli linkleri anlatan akış ve oynanabilir kapı sahnesi. */
export const metadata: Metadata = {
  title: "Links only your token holders can open",
  description: "Share news, files and event details with your Stellar token community in one link. Everyone can see it; only wallets that hold your token can open it.",
};

export default function Page() {
  return (
    <Suspense fallback={<div aria-hidden className="min-h-dvh bg-[#24161b]" />}>
      <Communities />
    </Suspense>
  );
}

async function Communities() {
  const lang = await currentLang();
  return (
    <WalletProvider lang={lang}>
      <Landing lang={lang} />
    </WalletProvider>
  );
}
