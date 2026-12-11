"use client";

import { useEffect, useState } from "react";
import { Itarel } from "@itarel/sdk";
import { itarelConfig } from "@/lib/config";
import { dicts, type Lang } from "@/lib/i18n";

const POLL_MS = 15_000;

/** Açılış sayacı: zincirden periyodik okunur, kendi açılışında hemen yenilenir. */
export function OpenCounter({ lang, policyId, initial }: { lang: Lang; policyId: string; initial: number }) {
  const [n, setN] = useState(initial);
  const [bump, setBump] = useState(false);

  useEffect(() => {
    const reader = Itarel.connect(itarelConfig);
    let alive = true;
    const refresh = async () => {
      const p = await reader.getPolicy(policyId).catch(() => null);
      if (!alive || !p) return;
      setN((prev) => {
        if (p.opens !== prev) {
          setBump(true);
          setTimeout(() => setBump(false), 400);
        }
        return p.opens;
      });
    };
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), POLL_MS);
    const onOpened = () => setTimeout(refresh, 2500);
    window.addEventListener("itarel:opened", onOpened);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("itarel:opened", onOpened);
    };
  }, [policyId]);

  return (
    <span
      aria-live="polite"
      className={`inline-block tabular-nums transition-transform duration-300 ease-out-quart ${bump ? "scale-110" : ""}`}
    >
      {dicts[lang].opens(n)}
    </span>
  );
}
