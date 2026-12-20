"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";

/*
  Turun gezintisi, olabildiğince az yer kaplar. Geniş ekranda sağ kenarda bölüm cetveli durur; çentiğe
  tıklamak o bölüme götürür. Açılış ekranı geçilince köşede tek bir düğme belirir (link oluştur):
  ziyaretçi turun neresinde olursa olsun çalışma alanına geçebilir. Son bölümde aynı çağrı sayfanın
  kendisinde olduğu için düğme çekilir. Bölümler sayfadaki `[data-chapter]` öğeleridir, sıraları
  adlarla (`land.chapters`) aynıdır.
*/
export function ChapterDock({ lang, onLeave }: { lang: Lang; onLeave: () => void }) {
  const t = dicts[lang];
  const names = t.land.chapters;
  const [active, setActive] = useState(0);
  const [afloat, setAfloat] = useState(false);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const vh = window.innerHeight;
      const chapters = document.querySelectorAll("[data-chapter]");
      let a = 0;
      chapters.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= vh * 0.5) a = i;
      });
      setActive(a);
      const last = chapters[chapters.length - 1];
      setAfloat(window.scrollY > vh * 0.6 && (!last || last.getBoundingClientRect().top > vh * 0.75));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const jump = (i: number) => {
    const el = document.querySelectorAll("[data-chapter]")[i];
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + 1 });
  };

  return (
    <>
      <nav aria-label={t.navHow} className="fixed top-1/2 right-5 z-40 hidden -translate-y-1/2 text-white mix-blend-difference xl:block">
        <ol className="flex flex-col items-end">
          {names.map((name, i) => (
            <li key={name}>
              <button type="button" onClick={() => jump(i)} aria-label={t.land.dockJump(i + 1, name)} aria-current={i === active ? "step" : undefined} className="group flex h-7 items-center gap-2 text-[12.5px] font-bold">
                <span className="whitespace-nowrap opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">{name}</span>
                <span className={`block h-0.5 bg-current transition-[width,opacity] duration-300 ${i === active ? "w-8" : "w-3 opacity-50 group-hover:w-5 group-hover:opacity-100"}`} />
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <Link
        href="/app#lock"
        onClick={onLeave}
        aria-hidden={!afloat}
        tabIndex={afloat ? undefined : -1}
        className={`fixed right-4 bottom-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-orange px-5 text-[15px] font-bold whitespace-nowrap text-white shadow-[0_12px_36px_rgb(0_0_0/0.5)] transition-[opacity,translate,background-color,scale] duration-300 ease-out-expo hover:bg-orange-deep active:scale-[0.97] sm:right-6 sm:bottom-6 ${afloat ? "" : "pointer-events-none translate-y-6 opacity-0"}`}
      >
        {t.land.dockLock}
        <span aria-hidden>↗</span>
      </Link>
    </>
  );
}
