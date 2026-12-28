"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { shortAddr } from "@/lib/format";
import { dicts, LANG_COOKIE, type Lang } from "@/lib/i18n";
import { Lockup } from "./brand";
import { useNewOpens } from "./inbox";
import { Spinner } from "./ui";
import { useWallet } from "./wallet";

export function Header({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const { address, connecting, connect } = useWallet();
  // Linklerim sayfası kendi verisini yeniler ve görüldü işaretler; rozet orada sormaz.
  const path = usePathname();
  const onLinks = path === "/links";
  // Ana sayfa ve denemeler cüzdan istemez; orada "Cüzdan bağla" yerine çalışma alanına geçit durur.
  const noWallet = path === "/" || path.startsWith("/demo/");
  const fresh = useNewOpens(address, lang, !onLinks);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const mono = "font-mono text-[13px] uppercase tracking-[0.06em]";
  return (
    <header className="sticky top-0 z-30 bg-paper/80 backdrop-blur-md">
      <div className="mx-auto flex h-[84px] w-full max-w-[1440px] items-center gap-2 px-3 min-[360px]:gap-3 min-[360px]:px-5 lg:gap-5 lg:px-20">
        <Link href="/" className="flex items-center gap-3 rounded-md" aria-label="itarel">
          <Lockup className="h-6 w-auto min-[360px]:h-8 lg:h-10" />
        </Link>
        {/* Hap biçimli gezinti: bulunulan sayfa dolu hapla işaretlenir. */}
        <nav aria-label="itarel" className="hidden items-center gap-1 rounded-full bg-paper-2 p-1.5 lg:flex">
          {[
            ["/demo/escrow", t.navEscrow],
            ["/demo/vote", t.navVote],
            ["/app", t.navLock],
            ...(address ? [["/links", t.navLinks]] : []),
            ["/how", t.navHow],
          ].map(([href, label]) => {
            const on = href === path;
            return (
              <Link
                key={href}
                href={href!}
                aria-current={on ? "page" : undefined}
                className={`rounded-full px-4 py-2 text-[15px] font-bold whitespace-nowrap transition-colors ${on ? "bg-ink text-paper" : "text-ink-3 hover:text-ink"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LangSwitch lang={lang} />
          {address ? (
            <Link
              href="/links"
              aria-label={`${t.navLinks}: ${shortAddr(address)}${fresh ? `, ${t.newOpens(fresh)}` : ""}`}
              className={`${mono} inline-flex h-11 items-center gap-2 rounded-full bg-paper-3 px-4 text-ink transition-colors hover:bg-rule`}
            >
              <span className="size-1.5 rounded-full bg-ok" aria-hidden />
              {shortAddr(address)}
              {fresh > 0 && (
                <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full bg-seal px-1.5 text-[11px] font-bold text-seal-ink">
                  {fresh > 99 ? "99+" : fresh}
                </span>
              )}
            </Link>
          ) : noWallet ? (
            <Link href="/app" className="inline-flex h-11 items-center rounded-full bg-paper-3 px-5 text-[15px] font-bold whitespace-nowrap text-ink transition-colors hover:bg-rule">
              {t.navOpen}
            </Link>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              aria-busy={connecting || undefined}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-seal px-3 text-sm min-[360px]:px-5 min-[360px]:text-[15px] font-bold whitespace-nowrap text-seal-ink transition-[background-color,transform] duration-150 hover:bg-seal-hover active:scale-[0.97] disabled:opacity-60"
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

/** Dil düğmesi: çerezi yazar, sunucu bileşenlerini yeni dille yeniden çizer. */
export function LangSwitch({ lang, className = "bg-paper-3 text-ink-3 hover:text-ink" }: { lang: Lang; className?: string }) {
  const router = useRouter();
  // Safari, tarayıcıdan yazılan çerezleri 7 günde siler. Her ziyarette yeniden yazılır:
  // süre "son ziyaretten" sayılır, dil ve tur tercihi düzenli gelen kullanıcıda kalır.
  useEffect(() => {
    const v = document.cookie.split("; ").find((c) => c.startsWith(`${LANG_COOKIE}=`));
    if (v) document.cookie = `${v}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        const next = lang === "tr" ? "en" : "tr";
        document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
        router.refresh();
      }}
      lang={lang === "tr" ? "en" : "tr"}
      aria-label={dicts[lang].switchLang}
      className={`grid size-11 place-items-center rounded-full font-mono text-[13px] uppercase tracking-[0.06em] transition-colors ${className}`}
    >
      {lang === "tr" ? "EN" : "TR"}
    </button>
  );
}
