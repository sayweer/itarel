"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "quiet" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-seal text-seal-ink hover:bg-[color-mix(in_oklch,var(--seal)_88%,black)] shadow-[0_1px_0_rgb(0_0_0/0.08)]",
  secondary: "border border-rule-strong bg-field text-ink hover:border-ink-3",
  quiet: "text-ink-2 hover:text-ink hover:bg-paper-2",
  danger: "border border-seal/40 text-seal hover:bg-seal-soft",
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
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-[0.9375rem] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out-quart active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${className}`}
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

export function SealMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <circle cx="16" cy="16" r="15" fill="var(--seal)" />
      <path
        d="M11 14.5v-2a5 5 0 0 1 10 0v2"
        fill="none"
        stroke="var(--seal-ink)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect x="9" y="14.5" width="14" height="10" rx="2" fill="var(--seal-ink)" />
    </svg>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rise text-sm text-seal">
      {children}
    </p>
  );
}
