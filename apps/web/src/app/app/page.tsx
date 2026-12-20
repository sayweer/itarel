import type { Metadata } from "next";
import { Suspense } from "react";
import { LinkGuide } from "@/components/link-guide";
import { CreateForm } from "@/components/create-form";
import { Shell, ShellSkeleton } from "@/components/shell";
import { currentLang } from "@/lib/server";

export const metadata: Metadata = { title: "Create a link" };

export default function Page() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Workspace />
    </Suspense>
  );
}

async function Workspace() {
  const lang = await currentLang();
  return (
    <Shell lang={lang}>
      <div id="lock" className="mx-auto max-w-6xl scroll-mt-24 pt-4 sm:pt-9">
        <CreateForm lang={lang} />
        <LinkGuide lang={lang} />
      </div>
    </Shell>
  );
}
