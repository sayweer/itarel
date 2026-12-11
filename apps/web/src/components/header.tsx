"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { shortAddr } from "@/lib/format";
import { dicts, LANG_COOKIE, type Lang } from "@/lib/i18n";
import { SealMark, Spinner } from "./ui";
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

  const mono = "font-mono text-[13px] uppercase tracking-[0.06em]";
  return (
    <header className="sticky top-0 z-30 bg-paper/75 backdrop-blur-md">
      <div className="mx-auto flex h-[84px] w-full max-w-[1440px] items-center gap-6 px-5 md:px-20">
        <Link href="/" className="flex items-center gap-3 rounded-md" aria-label="itarel">
          <SealMark className="h-10 w-auto" priority />
          <span className="text-[22px] font-extrabold tracking-[-0.02em]">{t.brand}</span>
        </Link>
        <nav aria-label="itarel" className="ml-auto hidden items-center gap-1 md:flex">
          {[
            ["/#how", t.navHow],
            ["/#lock", t.navLock],
            ["/#trust", t.navTrust],
          ].map(([href, label]) => (
            <Link key={href} href={href} className={`${mono} rounded-full px-3.5 py-2 text-ink-3 transition-colors hover:text-ink`}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 md:ml-2">
          <button
            type="button"
            onClick={switchLang}
            lang={lang === "tr" ? "en" : "tr"}
            aria-label={t.switchLang}
            className={`${mono} grid size-11 place-items-center rounded-full bg-paper-3 text-ink-3 transition-colors hover:text-ink`}
          >
            {lang === "tr" ? "EN" : "TR"}
          </button>
          {address ? (
            <button
              type="button"
              onClick={disconnect}
              title={t.disconnect}
              className={`${mono} inline-flex h-11 items-center gap-2 rounded-full bg-paper-3 px-4 text-ink transition-colors hover:bg-[#222]`}
            >
              <span className="size-1.5 rounded-full bg-ok" aria-hidden />
              {shortAddr(address)}
            </button>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              aria-busy={connecting || undefined}
              className={`${mono} inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full bg-seal px-5 text-seal-ink transition-[background-color,transform] duration-150 hover:bg-seal-hover active:scale-[0.97] disabled:opacity-60`}
            >
              {connecting && <Spinner />}
              {t.connect}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
