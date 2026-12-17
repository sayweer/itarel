"use client";

import Link from "next/link";
import { dicts, type Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";
import { Button } from "./ui";
import { useWallet } from "./wallet";

/** Çalışma alanının kapısı: cüzdan bağlı değilken formun üstünde durur. Bağlanınca kaybolur. */
export function ConnectStrip({ lang }: { lang: Lang }) {
  const tt = dicts[lang].tour;
  const { address, ready, connecting, connect } = useWallet();
  if (!ready || address) return null;
  return (
    <section className="ground ground-orange rise relative mt-8 overflow-hidden rounded-[28px] px-6 py-7 sm:px-10 sm:py-9">
      <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-center">
        <div className="max-w-[52ch] md:pr-40">
          <h2 className="text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold leading-tight tracking-[-0.025em]">{tt.gateTitle}</h2>
          <p className="mt-2 leading-relaxed">{tt.gateBody}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:ml-auto">
          <Button variant="primary" onClick={() => void connect()} busy={connecting} className="h-12 px-7 text-[1rem]">
            {tt.gateConnect}
          </Button>
          <Link href="/?tour=1" className="inline-flex h-12 items-center rounded-full px-5 font-bold transition-colors hover:bg-paper-3">
            {tt.gateReplay}
          </Link>
        </div>
      </div>
      <Guardian className="pointer-events-none absolute -right-6 -bottom-16 hidden h-auto w-56 opacity-95 md:block lg:right-[34%]" />
    </section>
  );
}
