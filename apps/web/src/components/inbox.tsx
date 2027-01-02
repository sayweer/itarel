"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";

// Açılma bildirimi: "son ziyaret" bu tarayıcıda tutulur; sayılar sunucudaki olay
// dizininden gelir (/api/links). Sistem bildirimi yalnızca kullanıcı açtıysa ve sekme
// açıkken (arka planda da olsa) gösterilir; sekme kapalıyken bildirim gönderilmez.

const SEEN = (a: string) => `itarel:seen:${a}`;
const NOTIFY = "itarel:notify";
const SEEN_EVENT = "itarel:seen";
const VISIBLE_MS = 60_000;
const HIDDEN_MS = 120_000;

export function lastSeen(address: string): number {
  return Number(localStorage.getItem(SEEN(address)) ?? 0) || 0;
}

/**
 * `at`: gösterilen en yeni açılışın zamanı. Cihazın saati yazılmaz: dizin zincirin gerisinden
 * gelir, o arada olan ve henüz gösterilmeyen bir açılış "görüldü" sayılırdı.
 */
export function markSeen(address: string, at: number) {
  localStorage.setItem(SEEN(address), String(at));
  window.dispatchEvent(new Event(SEEN_EVENT));
}

export const notifyEnabled = () =>
  typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(NOTIFY) === "1";

export function setNotify(on: boolean) {
  localStorage.setItem(NOTIFY, on ? "1" : "0");
}

/** Son ziyaretten beri gelen açılış sayısı; `enabled` kapalıyken sorgulamaz. */
export function useNewOpens(address: string | null, lang: Lang, enabled = true): number {
  const [count, setCount] = useState(0);
  const router = useRouter();

  useEffect(() => {
    if (!address || !enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let prev: number | null = null;

    const tick = async () => {
      clearTimeout(timer);
      const hidden = document.visibilityState === "hidden";
      const notify = notifyEnabled();
      if (!hidden || notify) {
        const r = await fetch(`/api/links?owner=${address}&since=${lastSeen(address)}`, { cache: "no-store" })
          .then((res) => res.json() as Promise<{ enabled?: boolean; count?: number }>)
          .catch(() => null);
        if (!alive) return;
        // Bu kurulumda dizin yoksa sormaya devam etme.
        if (r?.enabled === false) return;
        if (typeof r?.count === "number") {
          if (prev !== null && r.count > prev && hidden && notify) show(lang, r.count, () => router.push("/links"));
          prev = r.count;
          setCount(r.count);
        }
      }
      timer = setTimeout(tick, document.visibilityState === "hidden" ? HIDDEN_MS : VISIBLE_MS);
    };

    const onSeen = () => {
      prev = 0;
      setCount(0);
    };
    const onVisible = () => document.visibilityState === "visible" && void tick();
    void tick();
    window.addEventListener(SEEN_EVENT, onSeen);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(SEEN_EVENT, onSeen);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [address, lang, enabled, router]);

  return address && enabled ? count : 0;
}

function show(lang: Lang, n: number, open: () => void) {
  const t = dicts[lang];
  // Android Chrome'da `new Notification` hata atar (service worker ister); yoklama durmasın.
  try {
    const note = new Notification(t.notifyTitle, { body: t.notifyBody(n), tag: "itarel-opens" });
    note.onclick = () => {
      window.focus();
      open();
    };
  } catch {
    // Bildirim gösterilemiyor; rozet yine güncellenir.
  }
}
