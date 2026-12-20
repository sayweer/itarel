"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { LogoMark } from "./brand";
import { Spinner } from "./ui";

/*
  Tur boyunca ekranda kalan çerçeve. Altta bir çubuk: hangi bölümdesin, turun ne kadarı geçti ve iki
  çıkış (link oluştur, cüzdanı bağla); ziyaretçi turun neresinde olursa olsun çalışma alanına geçebilir.
  Geniş ekranda sağ kenarda bölüm cetveli durur; çentiğe tıklamak o bölüme götürür. Bölümler sayfadaki
  `[data-chapter]` öğeleridir, sıraları adlarla (`land.chapters`) aynıdır.
*/
export function ChapterDock({ lang, address, connecting, onEnter, onLeave }: { lang: Lang; address: string | null; connecting: boolean; onEnter: () => void; onLeave: () => void }) {
  const t = dicts[lang];
  const names = t.land.chapters;
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const mid = window.innerHeight * 0.5;
      let a = 0;
      document.querySelectorAll("[data-chapter]").forEach((el, i) => {
        if (el.getBoundingClientRect().top <= mid) a = i;
      });
      setActive(a);
      const span = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(span > 0 ? Math.min(1, window.scrollY / span) : 0);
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
  const two = (n: number) => String(n).padStart(2, "0");

  return (
    <>
      <nav aria-label={t.navHow} className="fixed top-1/2 right-5 z-40 hidden -translate-y-1/2 text-white mix-blend-difference xl:block">
        <ol className="flex flex-col items-end">
          {names.map((name, i) => (
            <li key={name}>
              <button type="button" onClick={() => jump(i)} aria-label={t.land.dockJump(i + 1, name)} aria-current={i === active ? "step" : undefined} className="group flex h-7 items-center gap-2 font-mono text-[11px] font-bold">
                <span className="whitespace-nowrap opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">{name}</span>
                <span className={`transition-opacity duration-200 ${i === active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>{two(i + 1)}</span>
                <span className={`block h-0.5 bg-current transition-[width,opacity] duration-300 ${i === active ? "w-8" : "w-3 opacity-50 group-hover:w-5 group-hover:opacity-100"}`} />
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 sm:bottom-5">
        <div className="relative flex max-w-full items-center gap-2 overflow-hidden rounded-full border-2 border-white/20 bg-black p-1.5 pl-3 text-white shadow-[0_10px_40px_rgb(0_0_0/0.45)] sm:gap-3 sm:pl-4">
          <LogoMark className="h-7 w-auto shrink-0 text-orange" />
          <p className="flex items-baseline gap-2 font-mono text-[12.5px] font-bold whitespace-nowrap" aria-live="off">
            <span>
              {two(active + 1)}
              <span className="text-white/40"> / {two(names.length)}</span>
            </span>
            <span className="hidden w-[9.5rem] truncate font-sans text-[14px] sm:inline">{names[active]}</span>
          </p>
          <Link href="/app#lock" onClick={onLeave} className="inline-flex h-10 items-center rounded-full border-2 border-white/30 px-3.5 text-[13.5px] font-bold whitespace-nowrap transition-[background-color,color,border-color,transform] duration-150 hover:border-white hover:bg-white hover:text-black active:scale-[0.97] sm:px-5 sm:text-[14.5px]">
            {t.land.dockLock}
          </Link>
          <button type="button" onClick={onEnter} disabled={connecting} className="inline-flex h-10 items-center gap-2 rounded-full bg-orange px-3.5 text-[13.5px] font-bold whitespace-nowrap text-white transition-[background-color,transform] duration-150 hover:bg-orange-deep active:scale-[0.97] disabled:opacity-70 sm:px-5 sm:text-[14.5px]">
            {connecting && <Spinner />}
            {address ? t.tour.gateContinue : t.tour.gateConnect}
          </button>
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-orange" style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
    </>
  );
}
