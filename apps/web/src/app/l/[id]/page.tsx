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
import { currentLang, policyById, tokenMeta } from "@/lib/server";

export async function generateMetadata({ params }: PageProps<"/l/[id]">): Promise<Metadata> {
  await connection();
  const { id } = await params;
  const policy = isPolicyId(id) ? await policyById(id).catch(() => null) : null;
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
  const policy = isPolicyId(id) ? await policyById(id) : null;

  if (!policy || policy.removed) {
    return (
      <Shell lang={lang}>
        <div className="max-w-xl pt-20">
          <p className="eyebrow flex items-center gap-2">
            <span className="h-px w-6 bg-seal" aria-hidden />
            {policy ? "410" : "404"}
          </p>
          <h1 className="mt-4 font-serif text-5xl leading-[0.95] sm:text-6xl">{policy ? t.removedTitle : t.notFoundTitle}</h1>
          <p className="mt-4 text-lg text-ink-2">{policy ? t.removedBody : t.notFoundBody}</p>
          <Link
            href="/"
            className="mt-8 inline-flex min-h-10 items-center rounded-full bg-seal px-5 text-sm font-semibold text-seal-ink transition-colors hover:bg-seal-hover"
          >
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
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] overflow-hidden">
        <div className="stage-grid absolute inset-0 [mask-image:radial-gradient(60%_60%_at_50%_30%,black,transparent)]" />
        <span className="grid-run grid-run-h top-[288px]" />
        <span className="grid-run grid-run-v left-[50%] [animation-delay:-3s]" />
      </div>
      <article className="mx-auto max-w-2xl pt-10 sm:pt-20">
        <p className="eyebrow rise flex items-center gap-2">
          <SealMark className="size-4" />
          {t.lockedLabel}
        </p>
        <h1 className="rise mt-4 font-serif text-[clamp(2.4rem,6vw,3.75rem)] leading-[0.98] break-words text-balance [animation-delay:60ms]">
          {policy.note || t.noNoteTitle}
        </h1>

        <dl className="rise mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-ink-3 [animation-delay:120ms]">
          <div className="flex gap-1.5">
            <dt className="sr-only">{t.created}</dt>
            <dd>{formatDate(policy.createdAt, lang, false)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>{t.by}</dt>
            <dd className="text-ink-2" title={policy.creator}>
              {shortAddr(policy.creator)}
            </dd>
          </div>
          <div>
            <dd>{kind}</dd>
          </div>
          <div>
            <dd className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-0.5 text-ok-ink">
              <span className="live-dot size-1.5 rounded-full bg-ok" aria-hidden />
              <OpenCounter lang={lang} policyId={policy.id} initial={policy.opens} />
            </dd>
          </div>
        </dl>

        <section className="beam rise mt-9 rounded-2xl border border-rule bg-paper-2 shadow-[0_30px_80px_-40px_rgb(0_0_0/0.9)] [animation-delay:180ms]">
          <div className="p-5 sm:p-7">
            <h2 className="eyebrow">{t.opensFor}</h2>
            <div className="mt-3 space-y-2">
              {policy.rule.map((clause, ci) => (
                <div key={ci}>
                  {ci > 0 && (
                    <div className="eyebrow my-3 flex items-center gap-3">
                      <span className="h-px flex-1 bg-rule" />
                      {t.clauseOr}
                      <span className="h-px flex-1 bg-rule" />
                    </div>
                  )}
                  <p className="rounded-xl border border-rule bg-field/60 px-4 py-3 text-lg leading-snug font-semibold tracking-[-0.01em]">
                    {clause.map((c, i) => (
                      <span key={i}>
                        {i > 0 && <span className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-ink-3"> {t.condAnd} </span>}
                        {describeCond(c, lang, tokens)}
                      </span>
                    ))}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-ink-3">{t.creatorCan}</p>
          </div>
          <div className="border-t border-rule p-5 sm:p-7">
            <OpenPanel lang={lang} policyId={policy.id} creator={policy.creator} />
          </div>
        </section>

        <p className="mt-6 flex gap-2 text-sm text-ink-3">
          <span className="font-mono text-xs text-ok pt-0.5" aria-hidden>
            {threshold}/{servers}
          </span>
          {t.trust(threshold, servers)}
        </p>
        <Link href="/" className="eyebrow mt-12 inline-block transition-colors hover:text-ink">
          {t.makeYourOwn} →
        </Link>
      </article>
    </Shell>
  );
}
