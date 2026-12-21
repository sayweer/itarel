import type { Metadata } from "next";
import { Suspense } from "react";
import { How } from "@/components/how";
import styles from "@/components/how/how.module.css";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "How it works" };

/** Kapı nöbeti: canlı şifreleme, üç şeritli sahne, deneme raporu ve teknik özet. */
export default function Page() {
  return (
    <div className={styles.page}>
      <Suspense fallback={<ShellSkeleton />}>
        <HowPage />
      </Suspense>
    </div>
  );
}

async function HowPage() {
  const lang = await currentLang();
  return (
    <Shell lang={lang} bleed>
      <How lang={lang} />
    </Shell>
  );
}
