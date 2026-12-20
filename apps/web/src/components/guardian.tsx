"use client";

import { useEffect, useRef } from "react";
import { MARK_PATH } from "./brand";

/*
  Fedai: marka işaretindeki yaratık kapıda durur. Gözleri imleci izler, arada bir göz kırpar.
  İşaret yolu yedi parçadan oluşur: 0-1 baş halkası, 2-3 gözler, 4-6 gövde halkaları.
  "Hareketi azalt" açıksa gözler kıpırdamaz.
*/
const PARTS = MARK_PATH.split(/(?=M)/);
const HEAD = PARTS.slice(0, 2).join("");
const EYES = PARTS.slice(2, 4).join("");
const BODY = PARTS.slice(4).join("");

/** Gözlerin en fazla kayacağı mesafe (işaret birimi, 256 genişlik). */
const REACH_X = 7;
const REACH_Y = 5;

/** Kart ve devriye için ortak pelerin silüeti (256 × 242). */
export function GuardianCloak() {
  return (
    <>
      <path d="M54 101C-46 233 37 234 128 234S302 233 202 101Z" />
      <path d="M128 8C75 8 43 85 49 128C53 160 100 184 128 192C156 184 203 160 207 128C213 85 181 8 128 8Z" />
    </>
  );
}

export function Guardian({ className = "", resting = false }: { className?: string; resting?: boolean }) {
  const eyes = useRef<SVGGElement>(null);

  useEffect(() => {
    const g = eyes.current;
    const svg = g?.ownerSVGElement;
    if (!g || !svg || resting || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let raf = 0;
    const step = () => {
      x += (tx - x) * 0.14;
      y += (ty - y) * 0.14;
      g.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      // Hedefe varınca döngü durur; yeni bir hareket onu yeniden başlatır.
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      if (r.width === 0) return;
      // Gözlerin bakış merkezi: başın ortası (işaretin üstten ~%40'ı).
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height * 0.4);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / (r.width * 1.5));
      tx = (dx / d) * REACH_X * k;
      ty = (dy / d) * REACH_Y * k;
      if (!raf) raf = requestAnimationFrame(step);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
      g.removeAttribute("transform");
    };
  }, [resting]);

  return (
    <svg viewBox="0 0 256 242" className={className} aria-hidden focusable="false">
      <path fill="currentColor" fillRule="evenodd" d={HEAD} />
      <g ref={eyes}>
        <path className="blink" fill="currentColor" d={EYES} />
      </g>
      <path fill="currentColor" fillRule="evenodd" d={BODY} />
    </svg>
  );
}
