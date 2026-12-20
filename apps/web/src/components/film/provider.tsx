"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { toCipher } from "../journey";
import type { Guest } from "./door";
import type { Film } from "./index";
import type { Copy } from "./paint";

/*
  Filmi sayfaya bağlar. Sayfanın arkasına ekranı kaplayan sabit bir tuval koyar; three.js ve sahneler
  ancak tarayıcı WebGL2 destekliyorsa ve ziyaretçi "hareketi azalt" dememişse, ayrı bir parça olarak
  yüklenir. Bölümler `useFilm()` ile hangi kipte olduklarını öğrenir:
    "pending"  henüz karar verilmedi (sunucu çıktısı ve ilk an)
    "3d"       film oynuyor; bölümler saydamlaşır, kendi iki boyutlu çizimlerini kurmaz
    "2d"       film yok; bölümler eski çizimlerine (door-scene, act tuvali, CSS cihazlar) döner
*/
export type FilmMode = "pending" | "3d" | "2d";
const Ctx = createContext<FilmMode>("2d");
export const useFilm = () => useContext(Ctx);

/** Ziyaretçinin kapıya gönderdiği cüzdan: sahne yazar, açılıştaki düğmeler okur. `knock` filmi dürter. */
let guest: Guest | null = null;
let knocker: ((choice: number | string) => void) | null = null;
const subs = new Set<() => void>();
const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => void subs.delete(fn);
};
const onGuest = (g: Guest) => {
  guest = g;
  subs.forEach((fn) => fn());
};
export const useGuest = () => useSyncExternalStore(subscribe, () => guest, () => null);
export const knock = (choice: number | string) => knocker?.(choice);

export function FilmProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [mode, setMode] = useState<FilmMode>("pending");
  const canvas = useRef<HTMLCanvasElement>(null);
  const film = useRef<Film | null>(null);
  const t = dicts[lang];
  const copy = useMemo<Copy>(
    () => ({
      note: t.land.flowNote,
      sample: t.tour.sample,
      cipher: toCipher(t.tour.sample),
      title: t.land.devForm.title,
      secret: t.land.devForm.secret,
      rule: t.land.devForm.rule,
      ruleText: t.land.devRule,
      lock: t.land.devForm.lock,
      check: t.land.devCheck,
      open: t.land.devOpen,
      checking: t.land.tryWait,
      opened: t.tour.opened,
      shut: t.land.devShut,
    }),
    [t],
  );
  const latest = useRef(copy);
  useEffect(() => {
    latest.current = copy;
    film.current?.setCopy(copy);
    film.current?.setLang(lang);
  }, [copy, lang]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let dead = false;
    let made: Film | undefined;
    void (async () => {
      try {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced || !document.createElement("canvas").getContext("webgl2")) throw new Error("no film");
        const css = getComputedStyle(document.body);
        const fonts = {
          sans: `${css.getPropertyValue("--font-schibsted").trim() || "system-ui"}, system-ui, sans-serif`,
          mono: `${css.getPropertyValue("--font-jetbrains").trim() || "ui-monospace"}, ui-monospace, monospace`,
        };
        // Tuvale yazı çizilmeden önce kullanılan kesimler yüklenmiş olmalı; yoksa ilk kare yedek yazı tipiyle boyanır.
        const [{ createFilm }] = await Promise.all([
          import("./index"),
          ...[`700 32px ${fonts.sans}`, `800 32px ${fonts.sans}`, `600 32px ${fonts.mono}`, `700 32px ${fonts.mono}`].map((f) => document.fonts.load(f)),
        ]);
        if (dead) return;
        made = createFilm(cv, { copy: latest.current, fonts, lang, onGuest });
        film.current = made;
        knocker = made.knock;
        setMode("3d");
      } catch {
        if (!dead) setMode("2d");
      }
    })();
    return () => {
      dead = true;
      made?.dispose();
      film.current = null;
      knocker = null;
      guest = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Ctx value={mode}>
      {mode !== "2d" && <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 -z-10 h-lvh w-full opacity-0 transition-opacity duration-1000" />}
      {children}
    </Ctx>
  );
}
