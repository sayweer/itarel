"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isTestnet } from "@/lib/config";
import { shortAddr } from "@/lib/format";
import { dicts, LANG_COOKIE, type Lang } from "@/lib/i18n";
import { Button, SealMark } from "./ui";
import { useWallet } from "./wallet";

export function Header({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const router = useRouter();
  const { address, connecting, connect, disconnect } = useWallet();

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const switchLang = () => {
    const next = lang === "tr" ? "en" : "tr";
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-20 border-b border-rule bg-paper/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-md" aria-label="itarel">
          <SealMark className="size-7" />
          <span className="text-[15px] font-extrabold uppercase tracking-[0.08em]">{t.brand}</span>
        </Link>
        {isTestnet && (
          <span className="eyebrow hidden items-center gap-2 sm:inline-flex">
            <span className="live-dot size-1.5 rounded-full bg-ok" aria-hidden />
            Stellar {t.testnet}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={switchLang}
            lang={lang === "tr" ? "en" : "tr"}
            aria-label={t.switchLang}
            className="rounded-full px-3 py-1.5 font-mono text-[11.5px] uppercase tracking-[0.08em] text-ink-3 transition-colors duration-150 hover:bg-paper-2 hover:text-ink"
          >
            {lang === "tr" ? "EN" : "TR"}
          </button>
          {address ? (
            <Button variant="secondary" onClick={disconnect} title={t.disconnect}>
              <span className="size-1.5 rounded-full bg-ok" aria-hidden />
              <span className="font-mono text-[13px] font-medium">{shortAddr(address)}</span>
            </Button>
          ) : (
            <Button variant="secondary" onClick={connect} busy={connecting} className="whitespace-nowrap">
              {t.connect}
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
