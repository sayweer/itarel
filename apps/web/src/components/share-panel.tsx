"use client";

import Link from "next/link";
import { useId, useState, type Ref } from "react";
import { audienceOf, type Draft } from "@/lib/draft";
import { formatDate } from "@/lib/format";
import { dicts, type Lang } from "@/lib/i18n";
import { Button, CopyButton, Stamp } from "./ui";

/** Topluluk kanalına yapıştırılacak duyuru: başlık, kimin açabileceği, varsa tarihler, link. */
export function announcement(lang: Lang, note: string, clauses: Draft[][], link: string): string {
  const t = dicts[lang].sharing;
  const [clause, ...others] = clauses;
  // Kitle dışında bir koşul daha varsa (ör. rol) "şu token'ı tutan herkes" demek yanlış olur.
  const audience = audienceOf(clauses);
  const main = clause?.[0];
  const who =
    audience === "holders" && main?.asset ? t.holders(main.asset.code, main.min.trim()) : audience === "wallets" ? t.wallets : t.other;
  const times = others.length
    ? []
    : clause!.flatMap((d) => {
        const date = () => formatDate(Date.parse(d.date) / 1000, lang);
        return d.type === "timeAfter" ? [t.from(date())] : d.type === "timeBefore" ? [t.until(date())] : [];
      });
  return `${note || t.fallback}\n\n${[who, ...times].join(" ")}\n${t.how}\n${link}`;
}

/** Link hazır: önce kopyalanacak duyuru, sonra linkin kendisi. */
export function SharePanel({
  lang,
  policyId,
  note,
  clauses,
  onAgain,
  ref,
}: {
  lang: Lang;
  policyId: string;
  note: string;
  clauses: Draft[][];
  onAgain: () => void;
  ref?: Ref<HTMLElement>;
}) {
  const t = dicts[lang];
  const s = t.sharing;
  const id = useId();
  const link = `${window.location.origin}/l/${policyId}`;
  const [post, setPost] = useState(() => announcement(lang, note, clauses, link));
  // Paylaşım adresleri linki ayrı alır; metinde ikinci kez görünmesin.
  const body = post.replace(link, "").trim();
  const go = "inline-flex min-h-11 items-center justify-center rounded-full border border-rule-strong bg-paper-3 px-5 text-[0.9375rem] font-bold transition-colors hover:bg-rule";

  return (
    <section ref={ref} className="ground ground-orange rise relative mx-auto max-w-3xl scroll-mt-28 overflow-hidden rounded-[28px] p-6 sm:p-10">
      <Stamp rim={t.stampSealed} center="itarel" tone="ok" className="stamp-slam pointer-events-none absolute -top-3 -right-3 size-28 opacity-80 max-sm:hidden sm:size-32" />
      <h2 className="max-w-[16ch] font-serif text-5xl leading-[0.95] sm:text-6xl">{t.doneTitle}</h2>
      <p className="mt-3 max-w-[48ch] text-ink-2">{t.doneBody}</p>

      <label htmlFor={`${id}-post`} className="mt-8 block font-bold">{s.post}</label>
      <textarea
        id={`${id}-post`}
        value={post}
        onChange={(e) => setPost(e.target.value)}
        aria-describedby={`${id}-hint`}
        rows={7}
        className="field-sizing-content field mt-2 resize-y leading-relaxed break-words"
      />
      <p id={`${id}-hint`} className="mt-2 text-sm">{s.postHint}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <CopyButton text={post} label={s.copyPost} done={t.copied} variant="primary" />
        <a className={go} target="_blank" rel="noreferrer" href={`https://x.com/intent/post?text=${encodeURIComponent(post)}`}>{s.x}</a>
        <a className={go} target="_blank" rel="noreferrer" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(body)}`}>{s.telegram}</a>
      </div>

      <label htmlFor={`${id}-link`} className="mt-8 block font-bold">{s.link}</label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input id={`${id}-link`} readOnly value={link} className="field font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
        <CopyButton text={link} label={t.copy} done={t.copied} />
      </div>

      <div className="mt-8 flex flex-wrap gap-2 border-t border-rule pt-6">
        <Link href={`/l/${policyId}`} className={go}>{t.viewLink}</Link>
        <Button variant="quiet" onClick={onAgain} className="min-h-11">{t.lockAnother}</Button>
      </div>
    </section>
  );
}
