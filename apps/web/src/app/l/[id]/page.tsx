import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { OpenCounter } from "@/components/open-counter";
import { OpenPanel } from "@/components/open-panel";
import { Shell, ShellSkeleton } from "@/components/shell";
import { SealMark } from "@/components/ui";
import { isPolicyId } from "@/lib/config";
import { describeCond, formatBytes, formatDate, ruleSummary, shortAddr } from "@/lib/format";
import { dicts } from "@/lib/i18n";
import { currentLang, reader, tokenMeta } from "@/lib/server";

export async function generateMetadata({ params }: PageProps<"/l/[id]">): Promise<Metadata> {
  await connection();
  const { id } = await params;
  const policy = isPolicyId(id) ? await reader().getPolicy(id).catch(() => null) : null;
  if (!policy || policy.removed) return { title: "Locked secret", robots: { index: false } };
  const tokens = await tokenMeta(policy);
  return {
    title: policy.note || "Locked secret",
    description: `Opens for wallets that ${ruleSummary(policy.rule, "en", tokens)}.`,
    robots: { index: false },
  };
}

export default function Page({ params }: PageProps<"/l/[id]">) {
  return (
    <Suspense fallback={<ShellSkeleton variant="link" />}>
      <LinkPage params={params} />
    </Suspense>
  );
}

async function LinkPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const [{ id }, lang] = await Promise.all([params, currentLang()]);
  const t = dicts[lang];
  const policy = isPolicyId(id) ? await reader().getPolicy(id) : null;

  if (!policy || policy.removed) {
    return (
      <Shell lang={lang}>
        <div className="max-w-xl pt-16">
          <h1 className="font-serif text-5xl tracking-tight">{policy ? t.removedTitle : t.notFoundTitle}</h1>
          <p className="mt-3 text-lg text-ink-2">{policy ? t.removedBody : t.notFoundBody}</p>
          <Link href="/" className="mt-8 inline-flex min-h-10 items-center rounded-lg bg-seal px-4 font-medium text-seal-ink">
            {t.makeYourOwn}
          </Link>
        </div>
      </Shell>
    );
  }

  const tokens = await tokenMeta(policy);
  // Başlık: "ITR1" ‖ eşik ‖ sunucu sayısı ‖ …
  const threshold = policy.header[4] ?? 0;
  const servers = policy.header[5] ?? 0;
  const kind =
    policy.content.type === "blob"
      ? t.kindFile(formatBytes(policy.content.size, lang))
      : t.kindText;

  return (
    <Shell lang={lang}>
      <article className="mx-auto max-w-2xl pt-8 sm:pt-14">
        <p className="rise flex items-center gap-2 text-sm text-ink-3">
          <SealMark className="size-4" />
          {t.lockedLabel}
        </p>
        <h1 className="rise mt-3 font-serif text-4xl leading-[1.08] tracking-tight break-words text-balance sm:text-5xl [animation-delay:40ms]">
          {policy.note || t.noNoteTitle}
        </h1>

        <dl className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-3">
          <div className="flex gap-1.5">
            <dt className="sr-only">{t.created}</dt>
            <dd>{formatDate(policy.createdAt, lang, false)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>{t.by}</dt>
            <dd className="font-mono text-ink-2" title={policy.creator}>
              {shortAddr(policy.creator)}
            </dd>
          </div>
          <div>
            <dd>{kind}</dd>
          </div>
          <div>
            <dd className="text-ink-2">
              <OpenCounter lang={lang} policyId={policy.id} initial={policy.opens} />
            </dd>
          </div>
        </dl>

        <section className="rise mt-8 rounded-2xl border border-rule bg-paper-2/60 [animation-delay:80ms]">
          <div className="p-5 sm:p-6">
            <h2 className="text-sm font-medium text-ink-2">{t.opensFor}</h2>
            <div className="mt-3 space-y-2">
              {policy.rule.map((clause, ci) => (
                <div key={ci}>
                  {ci > 0 && (
                    <p className="my-2 text-xs uppercase tracking-wider text-ink-3">{t.clauseOr}</p>
                  )}
                  <p className="text-lg leading-snug">
                    {clause.map((c, i) => (
                      <span key={i}>
                        {i > 0 && <span className="text-ink-3"> {t.condAnd} </span>}
                        {describeCond(c, lang, tokens)}
                      </span>
                    ))}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-ink-3">{t.creatorCan}</p>
          </div>
          <div className="border-t border-rule p-5 sm:p-6">
            <OpenPanel lang={lang} policyId={policy.id} creator={policy.creator} />
          </div>
        </section>

        <p className="mt-6 text-sm text-ink-3">{t.trust(threshold, servers)}</p>
        <Link href="/" className="mt-10 inline-block text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-ink">
          {t.makeYourOwn} →
        </Link>
      </article>
    </Shell>
  );
}
