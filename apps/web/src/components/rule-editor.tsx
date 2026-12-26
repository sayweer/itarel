"use client";

import { useState } from "react";
import { AUDIENCES, audienceDraft, audienceOf, DAY, draft, localInput, MAX_CLAUSES, MAX_CONDS, MAX_WALLETS, walletList, type Audience, type CondType, type Draft } from "@/lib/draft";
import { shortAddr } from "@/lib/format";
import { dicts, type Lang } from "@/lib/i18n";
import styles from "./composer.module.css";
import { TokenPicker } from "./token-picker";
import { Button, ErrorLine } from "./ui";

type Time = "timeAfter" | "timeBefore";
/** Zaman anahtarı açılınca gelen tarih: başlangıç yarın, bitiş bir hafta sonra. */
const timeDraft = (type: Time) => draft(type, { date: localInput(Date.now() + (type === "timeAfter" ? DAY : 7 * DAY)) });

/**
 * Kim, ne zaman açabilir. Yalın hâli iki soru sorar: hangi kitle, hangi tarihler. Gelişmiş hâli
 * sözleşmenin tüm kurallarını (rol, ihraççı onayı, "veya" yolları) açar.
 */
export function RuleEditor({
  lang,
  clauses,
  onChange,
  invalid,
  disabled,
}: {
  lang: Lang;
  clauses: Draft[][];
  onChange: (next: (c: Draft[][]) => Draft[][]) => void;
  invalid: Set<number>;
  disabled: boolean;
}) {
  const t = dicts[lang];
  const audience = audienceOf(clauses);
  const [asked, setAdvanced] = useState(false);
  // Yalın görünümün gösteremeyeceği bir kural varsa (ör. rol) düzenleyici her zaman tam açılır.
  const advanced = asked || !audience;
  /** Kitle değiştirilince yazılanlar kaybolmasın. */
  const [saved, setSaved] = useState<Partial<Record<Audience, Draft>>>({});

  const update = (ci: number, id: number, patch: Partial<Draft>) =>
    onChange((cs) => cs.map((c, i) => (i !== ci ? c : c.map((d) => (d.id === id ? { ...d, ...patch } : d)))));
  const remove = (id: number) => onChange((cs) => cs.map((c) => c.filter((d) => d.id !== id)).filter((c) => c.length > 0));

  function choose(next: Audience) {
    if (audience === next) return;
    const main = clauses[0]?.[0];
    if (audience && main) setSaved((s) => ({ ...s, [audience]: main }));
    onChange((cs) => [[saved[next] ?? audienceDraft(next), ...(audience ? cs[0]!.slice(1) : [])]]);
    setAdvanced(false);
  }
  const toggleTime = (type: Time, on: boolean) =>
    onChange(([c = []]) => {
      const rest = c.filter((d) => d.type !== type);
      if (!on) return [rest];
      const added = timeDraft(type);
      // Sıra sabit: kitle, başlangıç, bitiş.
      return [type === "timeAfter" ? [rest[0]!, added, ...rest.slice(1)] : [...rest, added]];
    });

  const row = (ci: number, d: Draft) => ({ lang, d, invalid: invalid.has(d.id), onChange: (p: Partial<Draft>) => update(ci, d.id, p) });

  return (
    <fieldset disabled={disabled}>
      <legend className="sr-only">{t.formWho}</legend>
      <div className="flex items-center justify-between gap-2">
        <h2 className={styles.heading}>{t.formWho}</h2>
        <button className={styles.advanced} type="button" aria-pressed={advanced} disabled={!audience} onClick={() => setAdvanced(!asked)}>
          <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M2 6h3m4 0h9M2 14h9m4 0h3"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/>
          </svg>
          {lang === "tr" ? "Gelişmiş" : "Advanced"}
        </button>
      </div>
      <div className={styles.templates} role="group" aria-label={t.templatesLabel}>
        {AUDIENCES.map((k) => (
          <button key={k} type="button" aria-pressed={audience === k} onClick={() => choose(k)}>
            <AudienceArt type={k} />
            <span>
              <strong>{t.templates[k].label}</strong>
              <small>{t.templates[k].hint}</small>
            </span>
          </button>
        ))}
      </div>

      {!advanced && audience ? (
        <div className={`${styles.conditions} space-y-5`}>
          <div key={audience}>
            <CondFields {...row(0, clauses[0]![0]!)} />
          </div>
          <div>
            <h3 className="text-sm font-bold">{t.when.title}</h3>
            <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
              {(["timeAfter", "timeBefore"] as const).map((type) => {
                const d = clauses[0]!.find((x) => x.type === type);
                return (
                  <div key={type} className={styles.when} data-on={!!d}>
                    <label>
                      <input type="checkbox" role="switch" checked={!!d} onChange={(e) => toggleTime(type, e.target.checked)} />
                      <i aria-hidden />
                      {type === "timeAfter" ? t.when.from : t.when.until}
                    </label>
                    {d && <CondFields {...row(0, d)} />}
                  </div>
                );
              })}
            </div>
            {clauses[0]!.length === 1 && <p className="mt-2 text-sm text-ink-3">{t.when.always}</p>}
          </div>
        </div>
      ) : (
        <div className={`${styles.conditions} space-y-3`}>
          {clauses.map((clause, ci) => (
            <div key={clause[0]?.id ?? ci}>
              {ci > 0 && (
                <div className="eyebrow my-3 flex items-center gap-3">
                  <span className="h-px flex-1 bg-rule" />
                  {t.clauseOr}
                  <span className="h-px flex-1 bg-rule" />
                </div>
              )}
              <div className="space-y-4">
                {clause.map((d, di) => (
                  <div key={d.id} className="grid gap-2">
                    <div className="flex items-center gap-2">
                      {di > 0 && <span className="eyebrow w-8 shrink-0 text-center">{t.condAnd}</span>}
                      <select
                        value={d.type}
                        onChange={(e) => update(ci, d.id, { type: e.target.value as CondType })}
                        className="field flex-1 py-2"
                        aria-label={t.formWho}
                      >
                        {(Object.keys(t.condTypes) as CondType[]).map((ty) => (
                          <option key={ty} value={ty}>{t.condTypes[ty]}</option>
                        ))}
                      </select>
                      {(clauses.length > 1 || clause.length > 1) && (
                        <button
                          type="button"
                          onClick={() => remove(d.id)}
                          className="grid size-11 shrink-0 place-items-center rounded-full text-sm text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
                          aria-label={t.removeCond}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <CondFields {...row(ci, d)} />
                  </div>
                ))}
                {clause.length < MAX_CONDS && (
                  <button
                    type="button"
                    onClick={() => onChange((cs) => cs.map((c, i) => (i === ci ? [...c, timeDraft("timeBefore")] : c)))}
                    className="min-h-11 rounded-md px-1 text-sm font-bold text-ink-2 transition-colors hover:text-ink"
                  >
                    + {t.addCond}
                  </button>
                )}
              </div>
            </div>
          ))}
          {clauses.length < MAX_CLAUSES && (
            <Button type="button" variant="quiet" onClick={() => onChange((cs) => [...cs, [draft("anyOf")]])} className="-ml-3">
              + {t.addClause}
            </Button>
          )}
        </div>
      )}
      <p className="mt-4 text-sm text-ink-3">{t.creatorAlways}</p>
    </fieldset>
  );
}

function CondFields({ lang, d, invalid, onChange }: { lang: Lang; d: Draft; invalid: boolean; onChange: (p: Partial<Draft>) => void }) {
  const t = dicts[lang];
  const tr = lang === "tr";
  const inv = invalid || undefined;
  switch (d.type) {
    case "balance":
      return (
        <div className="grid gap-4">
          <TokenPicker lang={lang} value={d.asset} onChange={(asset) => onChange({ asset })} invalid={invalid && !d.asset?.ready} purpose="balance" />
          {d.asset && (
            <label className="grid gap-1.5 text-sm font-bold">
              {t.minPlaceholder}
              <span className="relative">
                <input
                  value={d.min}
                  onChange={(e) => onChange({ min: e.target.value })}
                  inputMode="decimal"
                  autoComplete="off"
                  className="field pr-24 tabular-nums"
                  aria-invalid={(invalid && d.asset.ready) || undefined}
                />
                <span aria-hidden className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-ink-3">{d.asset.code}</span>
              </span>
              {invalid && d.asset.ready && <ErrorLine>{tr ? "Sıfırdan büyük bir miktar yaz, binlik ayırıcı kullanma." : "Enter an amount above zero, without thousands separators."}</ErrorLine>}
            </label>
          )}
        </div>
      );
    case "authorized":
      return <TokenPicker lang={lang} value={d.asset} onChange={(asset) => onChange({ asset })} invalid={invalid && !d.asset?.ready} purpose="authorized" />;
    case "anyOf":
      return (
        <label className="grid gap-1.5 text-sm font-bold">
          {t.templates.wallets.label}
          <textarea
            value={d.addresses}
            onChange={(e) => onChange({ addresses: e.target.value })}
            placeholder={t.addressesPlaceholder}
            rows={3}
            className="field font-mono text-sm font-normal"
            aria-invalid={inv}
            spellCheck={false}
          />
          {invalid && <ErrorLine>{tr ? `1–${MAX_WALLETS} geçerli Stellar adresi gir. Başka yollar da eklediysen sınır düşer.` : `Enter 1–${MAX_WALLETS} valid Stellar addresses. Adding other paths lowers the limit.`}</ErrorLine>}
        </label>
      );
    case "role":
      return (
        <div className="grid gap-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <input value={d.contract} onChange={(e) => onChange({ contract: e.target.value })} placeholder={t.contractPlaceholder} aria-label={t.contractPlaceholder} className="field font-mono text-sm" aria-invalid={inv} spellCheck={false} />
            <input value={d.role} onChange={(e) => onChange({ role: e.target.value })} placeholder={t.rolePlaceholder} aria-label={t.rolePlaceholder} className="field" aria-invalid={inv} />
          </div>
          {invalid && <ErrorLine>{tr ? "Sözleşme adresini ve rol adını kontrol et." : "Check the contract address and role name."}</ErrorLine>}
        </div>
      );
    default:
      return (
        <div className="grid gap-2">
          <input type="datetime-local" aria-label={t.condTypes[d.type]} value={d.date} onChange={(e) => onChange({ date: e.target.value })} className="field" aria-invalid={inv} />
          {invalid && (
            <ErrorLine>
              {d.type === "timeAfter"
                ? tr ? "Geçerli bir başlangıç seç. Başlangıç, bitişten önce olmalı." : "Choose a valid start before the end time."
                : tr ? "Bitiş, şu andan ve başlangıçtan sonra olmalı." : "Choose an end after both the start and now."}
            </ErrorLine>
          )}
        </div>
      );
  }
}

/** Önizleme kartındaki tek satırlık kural. */
export function describeDraft(d: Draft, lang: Lang): string {
  const t = dicts[lang];
  const tr = lang === "tr";
  switch (d.type) {
    case "anyOf": {
      const n = walletList(d.addresses).length;
      if (!n) return tr ? "Yazacağın cüzdanlar" : "Wallets you list";
      return tr ? `Listedeki ${n} cüzdan` : n === 1 ? "1 listed wallet" : `${n} listed wallets`;
    }
    case "balance": {
      if (!d.asset) return tr ? "Token'ını tutanlar" : "Holds your token";
      const min = d.min.trim() || "1";
      return tr ? `En az ${min} ${d.asset.code} tutanlar` : `Holds at least ${min} ${d.asset.code}`;
    }
    case "authorized":
      return d.asset ? (tr ? `${d.asset.code} ihraççısının onayladığı` : `Approved by the ${d.asset.code} issuer`) : t.condTypes.authorized;
    case "role":
      return d.role.trim() ? (tr ? `${shortAddr(d.contract.trim())} sözleşmesinde ${d.role.trim()}` : `${d.role.trim()} in ${shortAddr(d.contract.trim())}`) : t.condTypes.role;
    default: {
      const ms = Date.parse(d.date);
      if (Number.isNaN(ms)) return t.condTypes[d.type];
      const date = new Date(ms).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
      if (tr) return `${date} ${d.type === "timeAfter" ? "sonrası" : "öncesi"}`;
      return `${d.type === "timeAfter" ? "after" : "before"} ${date}`;
    }
  }
}

function AudienceArt({ type }: { type: Audience }) {
  return (
    <svg aria-hidden viewBox="0 0 48 44" fill="currentColor" stroke="var(--black)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      {type === "wallets" ? (
        <g transform="rotate(-10 24 22)">
          <rect x="5" y="9" width="36" height="27" rx="5" />
          <path fill="var(--cream)" d="M9 15V9L33 4l2 11Z" />
          <rect x="5" y="14" width="37" height="24" rx="5" />
          <path fill="var(--cream)" d="M43 21H33a5 5 0 0 0 0 10h10Z" />
          <path d="M34 26h1" strokeWidth="3" />
        </g>
      ) : (
        <g transform="rotate(18 24 22)">
          <circle cx="21" cy="22" r="17" />
          <circle cx="26" cy="21" r="17" />
          <circle cx="26" cy="21" r="12" fill="none" />
          <path d="m26 12 2.5 6.5L35 21l-6.5 2.5L26 30l-2.5-6.5L17 21l6.5-2.5Z" fill="var(--cream)" />
        </g>
      )}
    </svg>
  );
}
