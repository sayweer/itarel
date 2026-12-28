"use client";

import type { ReactNode } from "react";
import { Spinner } from "../ui";

export const REPO = "https://github.com/sayweer/itarel";

/** Hazırlık adımları: biten işaretli, süren dönüyor. Sıra gerçek bir sıradır. */
export function Progress({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol aria-live="polite" className="grid gap-3 text-[1.0625rem] font-semibold">
      {steps.map((step, i) => (
        <li key={step} className={`flex items-center gap-3 transition-colors ${i > at ? "text-ink-3" : "text-ink"}`}>
          <span aria-hidden className="grid size-5 shrink-0 place-items-center">
            {i < at ? "✓" : i === at ? <Spinner /> : <span className="size-1.5 rounded-full bg-current" />}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}

export function DemoHead({ title, lede }: { title: string; lede: string }) {
  return (
    <section className="pt-6 sm:pt-10">
      <h1 className="font-serif max-w-[17ch] [word-spacing:0.08em] text-[clamp(2.5rem,5.6vw,4.75rem)] leading-[0.98] text-balance">{title}</h1>
      <p className="mt-5 max-w-[60ch] text-[1.125rem] leading-relaxed text-ink-2">{lede}</p>
    </section>
  );
}

export function DemoNote({ children, href, link }: { children: ReactNode; href: string; link: string }) {
  return (
    <p className="mt-12 max-w-[68ch] border-t border-rule pt-6 leading-relaxed text-ink-3">
      {children}{" "}
      <a href={href} target="_blank" rel="noreferrer" className="font-bold text-ink underline decoration-seal decoration-2 underline-offset-4 hover:text-seal-text">
        {link}
      </a>
    </p>
  );
}
