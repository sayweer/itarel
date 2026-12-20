"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { BlobRefInfo, Cond, Rule } from "@itarel/sdk";
import { Asset, StrKey } from "@stellar/stellar-sdk";
import { client, errorKey, signTx, signUploadChallenge, uploadBlob } from "@/lib/browser";
import { blobEnabled, itarelConfig, MAX_BLOB_BYTES } from "@/lib/config";
import { formatBytes, parseAmount } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { LogoMark } from "./brand";
import { Guardian } from "./guardian";
import { Button, CopyButton, ErrorLine, Stamp } from "./ui";
import styles from "./composer.module.css";
import { useWallet } from "./wallet";

type CondType = Cond["type"];
interface Draft {
  id: number;
  type: CondType;
  addresses: string;
  token: string;
  min: string;
  contract: string;
  role: string;
  date: string;
}

const MAX_CLAUSES = 4;
const MAX_CONDS = 4;
const MAX_INLINE = 4096;
/** Mühürlü içerikteki sabit ek yük: nonce + etiket + biçim başlığı. */
const SEAL_OVERHEAD = 12 + 16 + 6;

let nextId = 1;
const draft = (type: CondType = "anyOf"): Draft => ({
  id: nextId++,
  type,
  addresses: "",
  token: "",
  min: "",
  contract: "",
  role: "",
  date: "",
});

const isAccountOrContract = (s: string) => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s);

/** datetime-local alanının beklediği yerel saat biçimi: 2026-12-24T18:30 */
function localInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const WEEK = 7 * 24 * 60 * 60_000;

/** Hazır kurallar: boş bir formdan çok, düzenlenecek bir başlangıç verir. */
const TEMPLATES: Record<Template, () => Draft[][]> = {
  wallets: () => [[draft("anyOf")]],
  holders: () => [
    [{ ...draft("balance"), token: Asset.native().contractId(itarelConfig.networkPassphrase), min: "100" }],
  ],
  capsule: () => [[{ ...draft("timeAfter"), date: localInput(Date.now() + WEEK) }]],
  expiring: () => [[draft("anyOf"), { ...draft("timeBefore"), date: localInput(Date.now() + WEEK) }]],
};
type Template = "wallets" | "holders" | "capsule" | "expiring";
/** Şablon kartlarının çizgi simgeleri (32 birim): iki kişi, jeton, kum saati, işaretli takvim. */
const TEMPLATE_ICON: Record<Template, string> = {
  wallets: "M12 14a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 26c0-4.4 3.6-8 8-8s8 3.6 8 8M22 6.5a4 4 0 0 1 0 7.5M24 18.5c2.4 1.3 4 4 4 7.5",
  holders: "M16 28a12 12 0 1 0 0-24 12 12 0 0 0 0 24zM16 21a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  capsule: "M9 4h14M9 28h14M10 4v5c0 3 6 5 6 7s-6 4-6 7v5M22 4v5c0 3-6 5-6 7s6 4 6 7v5",
  expiring: "M6 8h20v18H6zM6 14h20M11 4v6M21 4v6M12 20l3 3 5-6",
};

type Phase = "idle" | "encrypt" | "sign" | "confirm" | "upload";

export function CreateForm({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const { address, connect, connecting } = useWallet();
  const [kind, setKind] = useState<"text" | "file">("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [clauses, setClauses] = useState<Draft[][]>(TEMPLATES.wallets);
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ErrorKey | null>(null);
  const [invalid, setInvalid] = useState<Set<number>>(new Set());
  const [preset, setPreset] = useState<Template | null>("wallets");
  const [done, setDone] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLElement>(null);
  const ids = useId();

  useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [done]);

  const update = (ci: number, di: number, patch: Partial<Draft>) =>
    setClauses((cs) => cs.map((c, i) => (i !== ci ? c : c.map((d, j) => (j !== di ? d : { ...d, ...patch })))));
  const addCond = (ci: number) =>
    setClauses((cs) => cs.map((c, i) => (i === ci && c.length < MAX_CONDS ? [...c, draft("timeBefore")] : c)));
  const removeCond = (ci: number, di: number) =>
    setClauses((cs) =>
      cs.map((c, i) => (i === ci ? c.filter((_, j) => j !== di) : c)).filter((c) => c.length > 0),
    );
  const addClause = () => setClauses((cs) => (cs.length < MAX_CLAUSES ? [...cs, [draft()]] : cs));

  async function buildRule(): Promise<Rule | null> {
    const bad = new Set<number>();
    const c = await client();
    const decimals = new Map<string, number>();
    const rule: Rule = [];
    for (const clause of clauses) {
      const out: Cond[] = [];
      for (const d of clause) {
        const fail = () => {
          bad.add(d.id);
          return null;
        };
        switch (d.type) {
          case "anyOf": {
            const list = [...new Set(d.addresses.split(/[\s,]+/).filter(Boolean))];
            if (list.length === 0 || list.length > 32 || !list.every(isAccountOrContract)) fail();
            else out.push({ type: "anyOf", addresses: list });
            break;
          }
          case "balance": {
            if (!StrKey.isValidContract(d.token.trim())) {
              fail();
              break;
            }
            const token = d.token.trim();
            if (!decimals.has(token)) {
              const info = await c.tokenInfo(token);
              if (!info) {
                fail();
                break;
              }
              decimals.set(token, info.decimals);
            }
            const min = parseAmount(d.min, decimals.get(token)!, lang);
            // Üst sınır sözleşmedeki i128'dir.
            if (min === null || min <= 0n || min >= 2n ** 127n) fail();
            else out.push({ type: "balance", token, min });
            break;
          }
          case "authorized":
            if (!StrKey.isValidContract(d.token.trim())) fail();
            else out.push({ type: "authorized", token: d.token.trim() });
            break;
          case "role":
            if (!StrKey.isValidContract(d.contract.trim()) || !/^[A-Za-z0-9_]{1,32}$/.test(d.role.trim())) fail();
            else out.push({ type: "role", contract: d.contract.trim(), role: d.role.trim() });
            break;
          case "timeAfter":
          case "timeBefore": {
            const ms = Date.parse(d.date);
            // Geçmişte biten bir "şu tarihe kadar" kuralı, kimsenin açamayacağı bir link üretir.
            if (!d.date || Number.isNaN(ms) || ms <= 0 || (d.type === "timeBefore" && ms <= Date.now())) fail();
            else out.push({ type: d.type, at: Math.floor(ms / 1000) });
            break;
          }
        }
      }
      // Aynı yolda "şundan sonra" ile "şuna kadar" çakışıyorsa o yol hiç açılmaz.
      const at = (type: "timeAfter" | "timeBefore") => out.flatMap((c) => (c.type === type ? [c.at] : []));
      if (Math.max(...at("timeAfter")) >= Math.min(...at("timeBefore"))) {
        for (const d of clause) if (d.type === "timeAfter" || d.type === "timeBefore") bad.add(d.id);
      }
      if (out.length) rule.push(out);
    }
    setInvalid(bad);
    if (bad.size) {
      setError("rule_invalid");
      return null;
    }
    if (rule.length === 0) {
      setError("rule_empty");
      return null;
    }
    return rule;
  }

  // Zincire yazılmış ama dosyası henüz yüklenememiş sır: yalnızca yükleme yeniden denenir.
  const [stuck, setStuck] = useState<{ who: string; ref: BlobRefInfo; bytes: Uint8Array } | null>(null);
  // `phase` render anındaki değerdir; çift tıklamayı o yakalayamaz.
  const running = useRef(false);

  // İmza sonrası sayfadan çıkmak, parası ödenmiş ama dosyası eksik bir sır bırakabilir.
  const guard = phase === "confirm" || phase === "upload" || stuck !== null;
  useEffect(() => {
    if (!guard) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [guard]);

  async function retryUpload() {
    if (!stuck || running.current) return;
    running.current = true;
    setError(null);
    try {
      setPhase("sign");
      const challenge = await signUploadChallenge(stuck.who, stuck.ref.policyId);
      setPhase("upload");
      await uploadBlob(stuck.ref, stuck.bytes, challenge);
      setStuck(null);
      setDone(stuck.ref.policyId);
      track("lock_done");
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setPhase("idle");
      running.current = false;
    }
  }

  async function submit() {
    if (running.current) return;
    running.current = true;
    try {
      await lockNow();
    } finally {
      running.current = false;
    }
  }

  async function lockNow() {
    setError(null);
    let who = address;
    if (!who) {
      who = await connect();
      if (!who) return;
    }
    let data: Uint8Array | null;
    try {
      // Metin olduğu gibi kilitlenir; baştaki ve sondaki boşluk da sırrın parçası olabilir.
      data = kind === "text" ? (text.trim() ? new TextEncoder().encode(text) : null) : file ? new Uint8Array(await file.arrayBuffer()) : null;
    } catch {
      return setError("blob_failed");
    }
    if (!data || data.length === 0) return setError("empty");
    const name = kind === "file" && file ? file.name.slice(0, 200) : "";
    const mime = kind === "file" && file ? file.type || "application/octet-stream" : "text/plain;charset=utf-8";
    const sealedSize = data.length + name.length * 3 + mime.length + SEAL_OVERHEAD;
    if ((!blobEnabled && sealedSize > MAX_INLINE) || sealedSize > MAX_BLOB_BYTES) return setError("too_big");

    setPhase("encrypt");
    try {
      const rule = await buildRule();
      if (!rule) return;
      const c = await client();
      let challenge = "";
      const res = await c.lock({
        creator: who,
        content: { kind, name, mime, data },
        rule,
        note: note.trim(),
        sign: async (xdr, opts) => {
          setPhase("sign");
          const signed = await signTx(xdr, opts);
          setPhase("confirm");
          return signed;
        },
        // Yükleme onayı `create`ten önce alınır: sonradan reddedilirse ödeme boşa gitmesin.
        authorizeUpload: async (ref) => {
          setPhase("sign");
          challenge = await signUploadChallenge(who, ref.policyId);
        },
        uploadBlob: async (ref, bytes) => {
          setPhase("upload");
          try {
            await uploadBlob(ref, bytes, challenge);
          } catch (e) {
            setStuck({ who, ref, bytes });
            throw e;
          }
        },
      });
      setDone(res.policyId);
      track("lock_done");
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setPhase("idle");
    }
  }

  if (stuck) {
    return (
      <section className="card mx-auto max-w-3xl p-7 sm:p-10" aria-live="polite">
        <h2 className="font-serif text-4xl leading-[0.95] sm:text-5xl">{t.stuckTitle}</h2>
        <p className="mt-3 max-w-[52ch] text-ink-2">{t.stuckBody}</p>
        <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-center">
          <Button variant="primary" busy={phase !== "idle"} onClick={() => void retryUpload()} className="h-12 px-7">
            {phase === "idle" ? t.stuckRetry : t.lockBusy[phase]}
          </Button>
          {error && <ErrorLine>{t.errors[error]}</ErrorLine>}
        </div>
      </section>
    );
  }

  if (done) {
    const link = `${window.location.origin}/l/${done}`;
    return (
      <section
        ref={doneRef}
        className="ground ground-orange rise relative mx-auto max-w-3xl scroll-mt-28 overflow-hidden rounded-[28px] p-7 sm:p-10"
      >
        <Stamp
          rim={t.stampSealed}
          center="itarel"
          tone="ok"
          className="stamp-slam pointer-events-none absolute -top-3 -right-3 size-28 opacity-80 sm:size-32"
        />
        <p className="eyebrow flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-seal" aria-hidden />
          {t.lockedLabel}
        </p>
        <h2 className="mt-4 max-w-[16ch] font-serif text-5xl leading-[0.95] sm:text-6xl">{t.doneTitle}</h2>
        <p className="mt-3 max-w-[48ch] text-ink-2">{t.doneBody}</p>
        <div className="mt-7 flex flex-col gap-2 sm:flex-row">
          <input readOnly value={link} aria-label={t.viewLink} className="field font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={link} label={t.copy} done={t.copied} />
          {typeof navigator.share === "function" && (
            <Button
              variant="secondary"
              // Paylaşım penceresini kapatmak hata sayılmaz.
              onClick={() => void navigator.share({ title: note.trim() || "itarel", url: link }).catch(() => undefined)}
            >
              {t.share}
            </Button>
          )}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            href={`/l/${done}`}
            className="inline-flex min-h-11 items-center rounded-full bg-seal px-6 text-[0.9375rem] font-bold text-seal-ink transition-colors duration-150 hover:bg-seal-hover"
          >
            {t.viewLink}
          </Link>
          <Button
            variant="quiet"
            onClick={() => {
              setDone(null);
              setText("");
              setFile(null);
              setNote("");
            }}
          >
            {t.lockAnother}
          </Button>
        </div>
      </section>
    );
  }

  const busy = phase !== "idle" || connecting;
  const tr = lang === "tr";
  const tab = (k: "text" | "file", label: string) => (
    <button
      type="button"
      role="tab"
      data-kind={k}
      aria-selected={kind === k}
      tabIndex={kind === k ? 0 : -1}
      onClick={() => setKind(k)}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
        <path d={k === "text" ? "M4 4h16v13H9l-5 4zM8 9h8m-8 4h5" : "M6 2h8l5 5v15H6zM14 2v6h5"} />
      </svg>
      {label}
    </button>
  );

  return (
    <form
      className={styles.workspace}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className={styles.editor}>
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-serif text-[clamp(2.1rem,4.5vw,3.5rem)] leading-none">
            {tr ? "Link oluştur" : "Create a link"}<span className="text-seal-text">.</span>
          </h1>
          <a href="#preview" className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-seal-text lg:hidden">
            {tr ? "Önizle" : "Preview"} ↓
          </a>
        </div>
        <p className="mt-3 leading-relaxed text-ink-2">{t.appLede}</p>
        <fieldset disabled={busy}>
          <legend className="sr-only">{t.formWhat}</legend>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={styles.heading}><span>01</span>{tr ? "İçerik" : "Content"}</h2>
            <div
              role="tablist"
              aria-label={t.formWhat}
              className={styles.tabs}
              data-file={kind === "file"}
              // İki sekme: oklar öbürüne geçer, Home ilkine, End sonuncuya; seçim odakla birlikte taşınır.
              onKeyDown={(e) => {
                const next =
                  e.key === "Home" ? "text" : e.key === "End" ? "file" : e.key === "ArrowLeft" || e.key === "ArrowRight" ? (kind === "text" ? "file" : "text") : null;
                if (!next) return;
                e.preventDefault();
                setKind(next);
                e.currentTarget.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
              }}
            >
              {tab("text", t.tabText)}
              {tab("file", t.tabFile)}
            </div>
          </div>
          {kind === "text" ? (
            <div className={styles.message}>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={tr ? "Gizli mesajını buraya yaz…" : "Write your secret message…"}
                rows={4}
                aria-label={t.tabText}
                spellCheck={false}
              />
              <div className="flex items-center gap-2 px-5 pb-4 text-xs text-ink-3">
                <svg aria-hidden width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="3" y="8" width="14" height="10" rx="3" /><path d="M6 8V6a4 4 0 0 1 8 0v2M10 12v3" />
                </svg>
                {tr ? "Cihazında şifrelenir" : "Encrypted on your device"}
                <span className="ml-auto font-mono">{formatBytes(new TextEncoder().encode(text).length, lang)}</span>
              </div>
            </div>
          ) : (
            <div className="mt-3">
              <input
                ref={fileInput}
                id={`${ids}-file`}
                type="file"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <label
                htmlFor={`${ids}-file`}
                className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-rule-strong bg-field px-4 text-center transition-colors duration-150 hover:border-ink-3"
              >
                {file ? (
                  <>
                    <span className="font-medium break-all">{file.name}</span>
                    <span className="text-sm text-ink-3">{formatBytes(file.size, lang)}</span>
                  </>
                ) : (
                  <>
                    <span className="font-mono text-lg text-ink-3" aria-hidden>+</span>
                    <span className="font-semibold">{t.fileDrop}</span>
                  </>
                )}
              </label>
              <p className="mt-2 text-sm text-ink-3">
                {blobEnabled ? t.fileHint(formatBytes(MAX_BLOB_BYTES, lang)) : t.fileHintSmall}
              </p>
            </div>
          )}
        </fieldset>

        <div className="mt-5">
          <label htmlFor={`${ids}-note`} className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
            {t.formNote}
            <span className="font-normal text-ink-3">{tr ? "(isteğe bağlı)" : "(optional)"}</span>
            <span className="ml-auto font-mono text-xs font-normal text-ink-3">{new TextEncoder().encode(note).length}/280 B</span>
          </label>
          <input
            id={`${ids}-note`}
            value={note}
            disabled={busy}
            onChange={(e) => {
              let value = "";
              const encoder = new TextEncoder();
              for (const char of e.target.value) {
                if (encoder.encode(value + char).length > 280) break;
                value += char;
              }
              setNote(value);
            }}
            placeholder={tr ? "Örn. Cumartesi kulis daveti" : "e.g. Saturday backstage pass"}
            aria-describedby={`${ids}-public`}
            className="field mt-2"
          />
          <p id={`${ids}-public`} className="mt-2 text-sm text-ink-3">{t.notePlaceholder}.</p>
        </div>

        <fieldset className="border-t border-rule-strong pt-6" disabled={busy}>
          <legend className="sr-only">{t.formWho}</legend>
          <h2 className={styles.heading}><span>02</span>{t.formWho}?</h2>
          <div className={styles.templates} role="group" aria-label={t.templatesLabel}>
            {(Object.keys(TEMPLATES) as Template[]).map((k) => {
              const on = preset === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setClauses(TEMPLATES[k]());
                    setPreset(k);
                    setInvalid(new Set());
                    setError(null);
                  }}
                >
                  <svg viewBox="0 0 32 32" aria-hidden className="size-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d={TEMPLATE_ICON[k]} />
                  </svg>
                  <span className="block max-w-[11ch]">{t.templates[k].label}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 space-y-3">
            {clauses.map((clause, ci) => (
              <div key={clause[0]?.id ?? ci}>
                {ci > 0 && (
                  <div className="eyebrow my-3 flex items-center gap-3">
                    <span className="h-px flex-1 bg-rule" />
                    {t.clauseOr}
                    <span className="h-px flex-1 bg-rule" />
                  </div>
                )}
                <div className="space-y-2.5">
                  {clause.map((d, di) => (
                    <CondRow
                      key={d.id}
                      lang={lang}
                      d={d}
                      first={di === 0}
                      invalid={invalid.has(d.id)}
                      onChange={(p) => update(ci, di, p)}
                      onRemove={clauses.length > 1 || clause.length > 1 ? () => removeCond(ci, di) : undefined}
                    />
                  ))}
                  {clause.length < MAX_CONDS && (
                    <button
                      type="button"
                      onClick={() => addCond(ci)}
                      className="min-h-11 rounded-md px-1 text-sm font-bold text-ink-2 transition-colors hover:text-ink"
                    >
                      + {t.addCond}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {clauses.length < MAX_CLAUSES ? (
              <Button type="button" variant="quiet" onClick={addClause} className="-ml-3">
                + {t.addClause}
              </Button>
            ) : (
              <span />
            )}
            <p className="text-sm text-ink-3">{t.creatorAlways}</p>
          </div>
        </fieldset>
      </div>
      <div className={styles.review} id="preview">
        <Preview lang={lang} kind={kind} file={file} note={note} clauses={clauses} />
        <Button type="submit" variant="primary" busy={busy} className="mt-6 h-14 w-full text-base">
          {phase !== "idle" ? t.lockBusy[phase] : address ? t.lock : t.connect}
          {!busy && <span aria-hidden>↗</span>}
        </Button>
        {error && <div className="mt-3"><ErrorLine>{t.errors[error]}</ErrorLine></div>}
        <p className="mt-3 text-sm leading-relaxed text-ink-3">{t.feeNote}</p>
      </div>
    </form>
  );
}

/** Okuyucunun link sayfasında göreceği kart, yazdıkça güncellenir. Kural metni taslaktan özetlenir. */
function Preview({ lang, kind, file, note, clauses }: { lang: Lang; kind: "text" | "file"; file: File | null; note: string; clauses: Draft[][] }) {
  const t = dicts[lang];
  const short = (s: string) => (s.trim().length > 12 ? `${s.trim().slice(0, 4)}…${s.trim().slice(-4)}` : s.trim());
  const describe = (d: Draft): string | null => {
    const label = t.condTypes[d.type];
    switch (d.type) {
      case "anyOf": {
        const list = d.addresses.split(/[\s,]+/).filter(Boolean);
        return list.length ? `${label}: ${short(list[0]!)}${list.length > 1 ? ` +${list.length - 1}` : ""}` : null;
      }
      case "balance":
        return d.token.trim() ? `${label}: ${d.min.trim() || "?"} · ${short(d.token)}` : null;
      case "authorized":
        return d.token.trim() ? `${label}: ${short(d.token)}` : null;
      case "role":
        return d.role.trim() ? `${label}: ${d.role.trim()} · ${short(d.contract)}` : null;
      case "timeAfter":
      case "timeBefore": {
        const ms = Date.parse(d.date);
        return Number.isNaN(ms) ? null : `${label}: ${new Date(ms).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })}`;
      }
    }
  };
  const lines = clauses.map((c) => c.map(describe).filter((x): x is string => x !== null)).filter((c) => c.length > 0);
  // SDK'daki varsayılan kurul ile aynı hesap: sabit kurul varsa o, yoksa ilk üç sunucu; eşik çoğunluk.
  const servers = itarelConfig.committee?.length || 3;
  const kindLabel = kind === "file" ? (file ? t.kindFile(formatBytes(file.size, lang)) : t.tabFile) : t.kindText;
  return (
    <aside aria-label={t.previewLabel}>
      <p className="eyebrow mb-3 px-1">{t.previewLabel}</p>
      <div className="overflow-hidden rounded-[28px] border border-rule bg-paper-2">
        <div className="ground ground-orange relative overflow-hidden px-7 pt-7 pb-9">
          <div className="relative z-10 pr-20">
            <p className="eyebrow flex items-center gap-2">
              <LogoMark className="h-5 w-auto" />
              {t.lockedLabel}
            </p>
            <h3 className={`mt-4 font-serif text-[clamp(1.75rem,3vw,2.25rem)] leading-[1.02] break-words ${note.trim() ? "" : "opacity-80"}`}>
              {note.trim() || t.previewNote}
            </h3>
            <p className="mt-3 font-mono text-xs">{kindLabel}</p>
          </div>
          <Guardian className="pointer-events-none absolute right-5 -bottom-9 h-auto w-24" />
        </div>
        <div className="p-7">
          <p className="eyebrow">{t.opensFor}</p>
          <div className="mt-3 space-y-2">
            {lines.length === 0 ? (
              <p className="rounded-[16px] border border-dashed border-rule-strong px-4 py-3 text-ink-3">{t.previewRule}</p>
            ) : (
              lines.map((c, i) => (
                <div key={i}>
                  {i > 0 && <p className="eyebrow my-2 text-center">{t.clauseOr}</p>}
                  <p className="rounded-[16px] border border-rule bg-field px-4 py-3 font-semibold leading-snug break-words">
                    {c.map((x, j) => (
                      <span key={j}>
                        {j > 0 && <span className="font-mono text-xs font-medium uppercase text-ink-3"> {t.condAnd} </span>}
                        {x}
                      </span>
                    ))}
                  </p>
                </div>
              ))
            )}
          </div>
          <div className="mt-7 flex items-center gap-3">
            <span aria-hidden className="inline-flex h-11 items-center rounded-full bg-seal px-6 font-bold text-seal-ink opacity-90">
              {t.open}
            </span>
            <span className="text-sm text-ink-3">{t.trust(Math.floor(servers / 2) + 1, servers)}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}

function CondRow({
  lang,
  d,
  first,
  invalid,
  onChange,
  onRemove,
}: {
  lang: Lang;
  d: Draft;
  first: boolean;
  invalid: boolean;
  onChange: (p: Partial<Draft>) => void;
  onRemove?: () => void;
}) {
  const t = dicts[lang];
  const types = Object.keys(t.condTypes) as CondType[];
  const inv = invalid || undefined;
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        {!first && <span className="eyebrow w-8 shrink-0 text-center">{t.condAnd}</span>}
        <select
          value={d.type}
          onChange={(e) => onChange({ type: e.target.value as CondType })}
          className="field flex-1 py-2"
          aria-label={t.formWho}
        >
          {types.map((ty) => (
            <option key={ty} value={ty}>
              {t.condTypes[ty]}
            </option>
          ))}
        </select>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="grid size-9 shrink-0 place-items-center rounded-full text-sm text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
            aria-label={t.removeCond}
          >
            ✕
          </button>
        )}
      </div>
      {d.type === "anyOf" && (
        <textarea
          value={d.addresses}
          onChange={(e) => onChange({ addresses: e.target.value })}
          placeholder={t.addressesPlaceholder}
          aria-label={t.addressesPlaceholder}
          rows={3}
          className="field font-mono text-sm"
          aria-invalid={inv}
          spellCheck={false}
        />
      )}
      {d.type === "balance" && (
        <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
          <input
            value={d.token}
            onChange={(e) => onChange({ token: e.target.value })}
            placeholder={t.tokenPlaceholder}
            aria-label={t.tokenPlaceholder}
            className="field font-mono text-sm"
            aria-invalid={inv}
            spellCheck={false}
          />
          <input
            value={d.min}
            onChange={(e) => onChange({ min: e.target.value })}
            placeholder={t.minPlaceholder}
            aria-label={t.minPlaceholder}
            inputMode="decimal"
            className="field tabular-nums"
            aria-invalid={inv}
          />
        </div>
      )}
      {d.type === "authorized" && (
        <input
          value={d.token}
          onChange={(e) => onChange({ token: e.target.value })}
          placeholder={t.tokenPlaceholder}
          aria-label={t.tokenPlaceholder}
          className="field font-mono text-sm"
          aria-invalid={inv}
          spellCheck={false}
        />
      )}
      {d.type === "role" && (
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
          <input
            value={d.contract}
            onChange={(e) => onChange({ contract: e.target.value })}
            placeholder={t.contractPlaceholder}
            aria-label={t.contractPlaceholder}
            className="field font-mono text-sm"
            aria-invalid={inv}
            spellCheck={false}
          />
          <input
            value={d.role}
            onChange={(e) => onChange({ role: e.target.value })}
            placeholder={t.rolePlaceholder}
            aria-label={t.rolePlaceholder}
            className="field"
            aria-invalid={inv}
          />
        </div>
      )}
      {(d.type === "timeAfter" || d.type === "timeBefore") && (
        <input
          type="datetime-local"
          aria-label={t.condTypes[d.type]}
          value={d.date}
          onChange={(e) => onChange({ date: e.target.value })}
          className="field"
          aria-invalid={inv}
        />
      )}
    </div>
  );
}
