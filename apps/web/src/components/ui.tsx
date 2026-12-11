"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "quiet" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-seal text-seal-ink hover:bg-seal-hover shadow-[0_0_0_1px_rgb(255_255_255/0.06)_inset,0_8px_24px_-12px_rgb(227_16_15/0.7)]",
  secondary: "border border-rule-strong bg-paper-2 text-ink hover:bg-[#18160f] hover:border-ink-3/60",
  quiet: "text-ink-2 hover:text-ink hover:bg-paper-2",
  danger: "border border-seal/50 text-seal-text hover:bg-seal-soft",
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
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-150 ease-out-quart active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${variants[variant]} ${className}`}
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

/** itarel işareti: kırmızı bir mühür, ortasında anahtar deliği. */
export function SealMark({ className = "", color = "var(--seal)" }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <path
        fill={color}
        fillRule="evenodd"
        d="M16 1.5l3.1 2.3 3.8-.6 1.6 3.5 3.5 1.6-.6 3.8 2.3 3.1-2.3 3.1.6 3.8-3.5 1.6-1.6 3.5-3.8-.6L16 30.5l-3.1-2.3-3.8.6-1.6-3.5-3.5-1.6.6-3.8L2.3 16l2.3-3.1-.6-3.8 3.5-1.6 1.6-3.5 3.8.6zM16 9.5a3.5 3.5 0 0 0-1.6 6.6L13.5 22h5l-.9-5.9A3.5 3.5 0 0 0 16 9.5z"
      />
    </svg>
  );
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
    <p role="alert" className="rise text-sm text-seal-text">
      {children}
    </p>
  );
}
