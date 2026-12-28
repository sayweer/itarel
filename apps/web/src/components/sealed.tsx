import type { CSSProperties, ReactNode } from "react";
import s from "./sealed.module.css";

const TONES = ["var(--lilac)", "var(--sun)", "var(--blue)", "var(--pink)", "#f5f0e8", "var(--navy)", "#0e0e10"];

/** Örnek görseller için sabit baytlar: sunucuda ve tarayıcıda aynı çıkar. */
export function sampleBytes(seed: number, n = 96): Uint8Array {
  let x = seed;
  return Uint8Array.from({ length: n }, () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x >>> 24;
  });
}

/**
 * Kilitli bir içeriğin görünüşü: karoların rengi ve biçimi şifreli baytlardan gelir. `children`
 * yalnızca açılınca çizilir; kilitliyken içerik sayfada da yoktur.
 */
export function Sealed({
  bytes,
  open,
  label,
  cols = 12,
  rows = 8,
  className = "",
  children,
}: {
  bytes: Uint8Array;
  open: boolean;
  /** Ekran okuyucuya kilitliyken söylenen. */
  label: string;
  cols?: number;
  rows?: number;
  className?: string;
  children?: ReactNode;
}) {
  // Baştaki sabit başlık bütün kilitlerde aynıdır; desen sondaki şifreli gövdeden alınır.
  const body = bytes.slice(-cols * rows);
  return (
    <div className={`${s.frame} ${className}`} data-open={open} style={{ aspectRatio: `${cols} / ${rows}` }}>
      {open ? <div className={s.inside}>{children}</div> : <span className="sr-only">{label}</span>}
      <div aria-hidden className={s.quilt} style={{ gridTemplate: `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)` }}>
        {Array.from({ length: cols * rows }, (_, i) => {
          const b = body[i % body.length] ?? 0;
          const far = Math.hypot((i % cols) - (cols - 1) / 2, Math.floor(i / cols) - (rows - 1) / 2);
          return <i key={i} data-s={(b >> 3) % 6} style={{ "--t": TONES[b % TONES.length], "--d": `${Math.round(far * 45)}ms` } as CSSProperties} />;
        })}
      </div>
    </div>
  );
}
