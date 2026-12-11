import Link from "next/link";
import type { ReactNode } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Header } from "./header";
import { WalletProvider } from "./wallet";

export function Shell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const t = dicts[lang];
  return (
    <WalletProvider>
      <Header lang={lang} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-20 sm:px-8">{children}</main>
      <footer className="border-t border-rule">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-6 text-sm text-ink-3 sm:px-8">
          <span className="font-serif text-lg text-ink-2">itarel</span>
          <span>Stellar · Soroban · BLS12-381</span>
          <Link href="/" className="ml-auto hover:text-ink">
            {t.makeYourOwn}
          </Link>
        </div>
      </footer>
    </WalletProvider>
  );
}

/** Dil çözülürken gösterilen sade iskelet. */
export function ShellSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-5 sm:px-8" aria-hidden>
      <div className="h-7 w-28 rounded-md bg-paper-2" />
    </div>
  );
}
