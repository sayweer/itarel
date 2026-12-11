"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { Cond, Rule } from "@itarel/sdk";
import { StrKey } from "@stellar/stellar-sdk";
import { client, errorKey, signTx, uploadBlob } from "@/lib/browser";
import { blobEnabled, MAX_BLOB_BYTES } from "@/lib/config";
import { formatBytes, parseAmount } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { Button, CopyButton, ErrorLine } from "./ui";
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

type Phase = "idle" | "encrypt" | "sign" | "confirm" | "upload";

export function CreateForm({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const { address, connect } = useWallet();
  const [kind, setKind] = useState<"text" | "file">("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [clauses, setClauses] = useState<Draft[][]>([[draft()]]);
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ErrorKey | null>(null);
  const [invalid, setInvalid] = useState<Set<number>>(new Set());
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

  async function submit() {
    setError(null);
    let who = address;
    if (!who) {
      who = await connect();
      if (!who) return;
    }
    if (phase !== "idle") return;
    let data: Uint8Array | null;
    try {
      data = kind === "text" ? new TextEncoder().encode(text.trim()) : file ? new Uint8Array(await file.arrayBuffer()) : null;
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
        uploadBlob: async (ref, bytes) => {
          setPhase("upload");
          await uploadBlob(who, ref, bytes);
        },
      });
      setDone(res.policyId);
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setPhase("idle");
    }
  }

  if (done) {
    const link = `${window.location.origin}/l/${done}`;
    return (
      <section ref={doneRef} className="rise scroll-mt-6 rounded-2xl border border-rule bg-field p-6 sm:p-8">
        <h2 className="font-serif text-4xl tracking-tight">{t.doneTitle}</h2>
        <p className="mt-2 text-ink-2">{t.doneBody}</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <input readOnly value={link} className="field font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={link} label={t.copy} done={t.copied} />
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            href={`/l/${done}`}
            className="inline-flex min-h-10 items-center rounded-lg bg-seal px-4 font-medium text-seal-ink"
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

  const busy = phase !== "idle";
  const tab = (k: "text" | "file", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={kind === k}
      onClick={() => setKind(k)}
      className={`rounded-md px-3 py-1.5 text-sm transition-colors duration-150 ${
        kind === k ? "bg-field text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)]" : "text-ink-3 hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <form
      className="rounded-2xl border border-rule bg-paper-2/60"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {/* Ne */}
      <fieldset className="p-5 sm:p-6" disabled={busy}>
        <div className="flex items-center justify-between gap-3">
          <legend className="text-sm font-medium text-ink-2">{t.formWhat}</legend>
          <div role="tablist" className="flex rounded-lg bg-rule/60 p-0.5">
            {tab("text", t.tabText)}
            {tab("file", t.tabFile)}
          </div>
        </div>
        {kind === "text" ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t.textPlaceholder}
            rows={5}
            className="field mt-3 resize-y"
            aria-label={t.tabText}
          />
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
              className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-rule-strong bg-field px-4 text-center transition-colors duration-150 hover:border-ink-3"
            >
              {file ? (
                <>
                  <span className="font-medium break-all">{file.name}</span>
                  <span className="text-sm text-ink-3">{formatBytes(file.size, lang)}</span>
                </>
              ) : (
                <span className="font-medium">{t.fileDrop}</span>
              )}
            </label>
            <p className="mt-2 text-sm text-ink-3">
              {blobEnabled ? t.fileHint(formatBytes(MAX_BLOB_BYTES, lang)) : t.fileHintSmall}
            </p>
          </div>
        )}
      </fieldset>

      {/* Kim */}
      <fieldset className="border-t border-rule p-5 sm:p-6" disabled={busy}>
        <legend className="sr-only">{t.formWho}</legend>
        <p aria-hidden className="text-sm font-medium text-ink-2">
          {t.formWho}
        </p>
        <div className="mt-3 space-y-3">
          {clauses.map((clause, ci) => (
            <div key={clause[0]?.id ?? ci}>
              {ci > 0 && (
                <div className="my-3 flex items-center gap-3 text-xs uppercase tracking-wider text-ink-3">
                  <span className="h-px flex-1 bg-rule" />
                  {t.clauseOr}
                  <span className="h-px flex-1 bg-rule" />
                </div>
              )}
              <div className="space-y-2 rounded-xl border border-rule bg-field p-3">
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
                    className="rounded-md px-1 text-sm text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-ink"
                  >
                    + {t.addCond}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {clauses.length < MAX_CLAUSES ? (
            <Button type="button" variant="quiet" onClick={addClause} className="-ml-2">
              + {t.addClause}
            </Button>
          ) : (
            <span />
          )}
          <p className="text-sm text-ink-3">{t.creatorAlways}</p>
        </div>
      </fieldset>

      {/* Not */}
      <fieldset className="border-t border-rule p-5 sm:p-6" disabled={busy}>
        <label htmlFor={`${ids}-note`} className="text-sm font-medium text-ink-2">
          {t.formNote}
        </label>
        <input
          id={`${ids}-note`}
          value={note}
          maxLength={280}
          // Sözleşme sınırı 280 bayttır, karakter değil (ş, ğ gibi harfler iki bayt).
          onChange={(e) => {
            if (new TextEncoder().encode(e.target.value).length <= 280) setNote(e.target.value);
          }}
          placeholder={t.notePlaceholder}
          className="field mt-2"
        />
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-rule p-5 sm:flex-row sm:items-center sm:p-6">
        <Button type="submit" variant="primary" busy={busy} className="sm:min-w-52">
          {busy ? t.lockBusy[phase as Exclude<Phase, "idle">] : address ? t.lock : t.connect}
        </Button>
        <div className="min-h-5 text-sm">
          {error ? <ErrorLine>{t.errors[error]}</ErrorLine> : <span className="text-ink-3">{t.feeNote}</span>}
        </div>
      </div>
    </form>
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
        {!first && <span className="w-6 text-xs uppercase tracking-wider text-ink-3">{t.condAnd}</span>}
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
            className="rounded-md px-2 py-2 text-sm text-ink-3 hover:text-seal"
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
            className="field font-mono text-sm"
            aria-invalid={inv}
            spellCheck={false}
          />
          <input
            value={d.min}
            onChange={(e) => onChange({ min: e.target.value })}
            placeholder={t.minPlaceholder}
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
            className="field font-mono text-sm"
            aria-invalid={inv}
            spellCheck={false}
          />
          <input
            value={d.role}
            onChange={(e) => onChange({ role: e.target.value })}
            placeholder={t.rolePlaceholder}
            className="field"
            aria-invalid={inv}
          />
        </div>
      )}
      {(d.type === "timeAfter" || d.type === "timeBefore") && (
        <input
          type="datetime-local"
          value={d.date}
          onChange={(e) => onChange({ date: e.target.value })}
          className="field"
          aria-invalid={inv}
        />
      )}
    </div>
  );
}
