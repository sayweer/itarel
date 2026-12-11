"use client";

import Image from "next/image";
import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "quiet" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-seal text-seal-ink hover:bg-seal-hover",
  secondary: "border border-rule-strong bg-paper-3 text-ink hover:border-[#3a3a3a] hover:bg-[#222]",
  quiet: "text-ink-2 hover:text-ink hover:bg-paper-3",
  danger: "border border-danger/50 text-danger hover:bg-danger-soft",
};

export function Button({
  variant = "secondary",
  busy,
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-5 text-[0.9375rem] font-bold transition-[background-color,border-color,color,transform] duration-150 ease-out-quart active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${variants[variant]} ${className}`}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner() {
  return (
    <svg className="size-4 animate-spin" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      onClick={async () => {
        // Pano izni yoksa (ör. güvenli olmayan bağlam) sessizce "kopyalandı" deme.
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          return;
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      <span aria-live="polite">{copied ? done : label}</span>
    </Button>
  );
}

/** itarel logosu: giyoşlu oval çerçevede bukalemun. Küçük boyutlar için PNG, Next görüntü optimizasyonuyla. */
export function SealMark({ className = "h-8 w-auto", priority }: { className?: string; priority?: boolean }) {
  return <Image src="/logo-mark.png" alt="" aria-hidden width={204} height={256} className={className} priority={priority} />;
}

/** Kenarında yazı dönen yuvarlak lastik damga: "açıldı" ve "kilitlendi" anları için. */
export function Stamp({ rim, center, tone = "ok", className = "" }: { rim: string; center: string; tone?: "ok" | "seal"; className?: string }) {
  const color = tone === "ok" ? "var(--ok)" : "var(--seal-text)";
  const id = `rim-${tone}`;
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label={`${center}: ${rim}`}>
      <defs>
        <path id={id} d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0" />
      </defs>
      <g fill="none" stroke={color} opacity="0.92">
        <circle cx="60" cy="60" r="56" strokeWidth="3" />
        <circle cx="60" cy="60" r="33" strokeWidth="1.5" />
      </g>
      <text fill={color} fontSize="10.5" fontWeight="700" letterSpacing="2.4" fontFamily="var(--font-mono)">
        <textPath href={`#${id}`}>{rim}</textPath>
      </text>
      <text x="60" y="65" textAnchor="middle" fill={color} fontSize="15" fontWeight="900" fontFamily="var(--font-sans)">
        {center}
      </text>
    </svg>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rise text-sm text-danger">
      {children}
    </p>
  );
}
