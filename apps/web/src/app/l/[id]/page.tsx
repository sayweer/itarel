import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand";
import { Guardian } from "@/components/guardian";
import { OpenCounter } from "@/components/open-counter";
import { OpenPanel } from "@/components/open-panel";
import { Shell, ShellSkeleton } from "@/components/shell";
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
        <div className="max-w-xl pt-14">
          <Guardian className="mb-10 h-auto w-28" />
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
      <article className="mx-auto max-w-[820px] pt-6 sm:pt-12">
        <div className="rise overflow-hidden rounded-[32px] border border-rule bg-paper-2 shadow-[0_60px_120px_-70px_rgb(213_62_15/0.7)]">
          <header className="ground ground-orange relative overflow-hidden px-6 pt-7 pb-9 sm:px-10 sm:pt-9 sm:pb-12">
            <div className="relative z-10 sm:pr-48">
              <p className="eyebrow flex items-center gap-2">
                <LogoMark className="h-5 w-auto" />
                {t.lockedLabel}
              </p>
              <h1 className="mt-5 font-serif text-[clamp(2.4rem,6vw,4.25rem)] leading-[0.95] break-words text-balance">
                {policy.note || t.noNoteTitle}
              </h1>
              <dl className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs">
                <div className="flex gap-1.5">
                  <dt className="sr-only">{t.created}</dt>
                  <dd>{formatDate(policy.createdAt, lang, false)}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{t.by}</dt>
                  <dd title={policy.creator}>{shortAddr(policy.creator)}</dd>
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
            </div>
            {/* Fedai, bandın alt kenarının arkasından içeriği bekler. */}
            <Guardian className="pointer-events-none absolute right-8 -bottom-14 hidden h-auto w-44 sm:block" />
          </header>

          <div className="p-6 sm:p-10">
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
                  <p className="rounded-[16px] border border-rule bg-field px-4 py-3.5 text-lg leading-snug font-semibold tracking-[-0.01em]">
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
            <div className="mt-8 border-t border-rule pt-8">
              <OpenPanel lang={lang} policyId={policy.id} creator={policy.creator} />
            </div>
          </div>
        </div>

        <p className="mt-6 flex gap-2 text-sm text-ink-3">
          <span className="pt-0.5 font-mono text-xs text-ok" aria-hidden>
            {threshold}/{servers}
          </span>
          {t.trust(threshold, servers)}
        </p>
        <div className="mt-12 flex flex-wrap gap-x-8 gap-y-3">
          <Link href="/?tour=1" className="eyebrow transition-colors hover:text-ink">
            {t.whatIs}
          </Link>
          <Link href="/app" className="eyebrow transition-colors hover:text-ink">
            {t.makeYourOwn} →
          </Link>
        </div>
      </article>
    </Shell>
  );
}
