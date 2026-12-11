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
    <header className="mx-auto flex w-full max-w-6xl items-center gap-3 px-5 py-5 sm:px-8">
      <Link href="/" className="flex items-center gap-2.5 rounded-md" aria-label="itarel">
        <SealMark className="size-7" />
        <span className="font-serif text-2xl leading-none tracking-tight">{t.brand}</span>
      </Link>
      {isTestnet && (
        <span className="hidden rounded-full border border-rule-strong px-2 py-0.5 font-mono sm:inline text-[0.6875rem] uppercase tracking-wider text-ink-3">
          {t.testnet}
        </span>
      )}
      <div className="ml-auto flex items-center gap-1.5">
        <Button variant="quiet" onClick={switchLang} lang={lang === "tr" ? "en" : "tr"} aria-label={t.switchLang}>
          <span className="font-mono text-sm">{lang === "tr" ? "EN" : "TR"}</span>
        </Button>
        {address ? (
          <Button variant="secondary" onClick={disconnect} title={t.disconnect}>
            <span className="size-1.5 rounded-full bg-ok" aria-hidden />
            <span className="font-mono text-sm">{shortAddr(address)}</span>
          </Button>
        ) : (
          <Button variant="secondary" onClick={connect} busy={connecting} className="whitespace-nowrap">
            {t.connect}
          </Button>
        )}
      </div>
    </header>
  );
}
