import Link from "next/link";
import type { ReactNode } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { Header } from "./header";
import { SealMark } from "./ui";
import { WalletProvider } from "./wallet";

export function Shell({ lang, children }: { lang: Lang; children: ReactNode }) {
  const t = dicts[lang];
  return (
    <WalletProvider>
      <Header lang={lang} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-24 sm:px-8">{children}</main>
      <footer className="border-t border-rule bg-paper-2">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-8 sm:px-8">
          <span className="flex items-center gap-2">
            <SealMark className="size-5" />
            <span className="text-[13px] font-extrabold uppercase tracking-[0.08em]">itarel</span>
          </span>
          <span className="eyebrow">Stellar · Soroban · BLS12-381</span>
          <Link href="/" className="ml-auto text-sm text-ink-3 transition-colors hover:text-ink">
            {t.makeYourOwn} →
          </Link>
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
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 border-b border-rule px-5 sm:px-8">
        <div className="size-7 rounded-full bg-paper-2" />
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
