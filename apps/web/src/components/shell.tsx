import Link from "next/link";
import type { ReactNode } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Header } from "./header";
import { Lockup } from "./brand";
import { WalletProvider } from "./wallet";

/** `bleed`: içerik kendi genişliğini kurar (ekranı kaplayan bölümleri olan sayfalar). */
export function Shell({ lang, children, bleed = false }: { lang: Lang; children: ReactNode; bleed?: boolean }) {
  const t = dicts[lang];
  return (
    <WalletProvider lang={lang}>
      <Header lang={lang} />
      <main className={bleed ? "flex-1" : "mx-auto w-full max-w-[1440px] flex-1 px-5 pb-24 md:px-20"}>{children}</main>
      <footer className="w-full bg-black px-5 md:px-20">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-4 border-t border-rule py-10">
          <Link href="/" className="flex items-center" aria-label="itarel">
            <Lockup className="h-8 w-auto" />
          </Link>
          <div className="eyebrow ml-auto flex flex-wrap items-center gap-x-8 gap-y-2">
            <span>Stellar testnet</span>
            <span>Soroban · BLS12-381</span>
            <Link href="/communities" className="transition-colors hover:text-ink">
              {t.navCommunities}
            </Link>
            <Link href="/stats" className="transition-colors hover:text-ink">
              {t.navStats}
            </Link>
            <Link href="/app#lock" className="transition-colors hover:text-ink">
              {t.makeYourOwn} ↗
            </Link>
          </div>
        </div>
      </footer>
    </WalletProvider>
  );
}

/** Dil ve zincir verisi gelirken gösterilen iskelet. */
export function ShellSkeleton({ variant = "page" }: { variant?: "page" | "link" }) {
  const bar = "rounded-md bg-paper-2 animate-pulse";
  return (
    <div aria-hidden className="flex-1">
      <div className="mx-auto flex h-[84px] w-full max-w-[1440px] items-center gap-3 px-5 md:px-20">
        <div className="h-10 w-8 rounded-full bg-paper-2" />
        <div className={`h-6 w-16 ${bar}`} />
      </div>
      {variant === "link" && (
        <div className="mx-auto max-w-2xl px-5 pt-8 sm:px-0 sm:pt-14">
          <div className={`h-4 w-28 ${bar}`} />
          <div className={`mt-4 h-12 w-4/5 ${bar}`} />
          <div className={`mt-6 h-4 w-2/3 ${bar}`} />
          <div className="mt-8 h-64 rounded-2xl border border-rule bg-paper-2/60" />
        </div>
      )}
    </div>
  );
}
