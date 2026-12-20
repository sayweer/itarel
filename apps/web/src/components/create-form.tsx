"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { BlobRefInfo, Cond, Rule } from "@itarel/sdk";
import { Asset, StrKey } from "@stellar/stellar-sdk";
import { client, errorKey, signTx, signUploadChallenge, uploadBlob } from "@/lib/browser";
import { blobEnabled, itarelConfig, MAX_BLOB_BYTES } from "@/lib/config";
import { formatBytes, parseAmount, shortAddr } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { track } from "@/lib/track";
import { LinkTicket } from "./link-ticket";
import { Patrol } from "./patrol";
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

const XLM = Asset.native().contractId(itarelConfig.networkPassphrase);
const WEEK = 7 * 24 * 60 * 60_000;

/** Hazır kurallar: boş bir formdan çok, düzenlenecek bir başlangıç verir. */
const TEMPLATES: Record<Template, () => Draft[][]> = {
  wallets: () => [[draft("anyOf")]],
  holders: () => [
    [{ ...draft("balance"), token: XLM, min: "100" }],
  ],
  capsule: () => [[{ ...draft("timeAfter"), date: localInput(Date.now() + WEEK) }]],
  expiring: () => [[draft("anyOf"), { ...draft("timeBefore"), date: localInput(Date.now() + WEEK) }]],
};
type Template = "wallets" | "holders" | "capsule" | "expiring";
/** Turdaki karttan gelen başlangıç: `?tpl=holders&min=200&note=Kulis`. Tanımadığı sorguda null döner. */
function fromTour(q: URLSearchParams): { tpl: Template; rule: Draft[][]; note: string } | null {
  const tpl = q.get("tpl");
  if (!tpl || !Object.hasOwn(TEMPLATES, tpl)) return null;
  const rule = TEMPLATES[tpl as Template]();
  const min = q.get("min");
  if (tpl === "holders" && min && /^\d{1,6}$/.test(min)) rule[0]![0]!.min = min;
  return { tpl: tpl as Template, rule, note: (q.get("note") ?? "").slice(0, 80) };
}
const noSubscribe = () => () => {};
const SHAPE: Record<Template, string> = {
  wallets: "anyOf",
  holders: "balance",
  capsule: "timeAfter",
  expiring: "anyOf,timeBefore",
};

function TemplateArt({ type }: { type: Template }) {
  return (
    <svg aria-hidden viewBox="0 0 48 44" fill="currentColor" stroke="var(--black)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      {type === "wallets" && (
        <g transform="rotate(-10 24 22)">
          <rect x="5" y="9" width="36" height="27" rx="5" />
          <path fill="var(--cream)" d="M9 15V9L33 4l2 11Z" />
          <rect x="5" y="14" width="37" height="24" rx="5" />
          <path fill="var(--cream)" d="M43 21H33a5 5 0 0 0 0 10h10Z" />
          <path d="M34 26h1" strokeWidth="3" />
        </g>
      )}
      {type === "holders" && (
        <g transform="rotate(18 24 22)">
          <circle cx="21" cy="22" r="17" />
          <circle cx="26" cy="21" r="17" />
          <circle cx="26" cy="21" r="12" fill="none" />
          <path d="m26 12 2.5 6.5L35 21l-6.5 2.5L26 30l-2.5-6.5L17 21l6.5-2.5Z" fill="var(--cream)" />
        </g>
      )}
      {type === "capsule" && (
        <g transform="rotate(-12 24 22)">
          <path d="M11 6h26c0 12-10 12-10 16s10 4 10 16H11c0-12 10-12 10-16S11 18 11 6Z" fill="var(--cream)" />
          <path d="M16 12h16l-8 8Zm-2 23 10-8 10 8Z" stroke="none" />
          <rect x="8" y="3" width="32" height="5" rx="2.5" />
          <rect x="8" y="36" width="32" height="5" rx="2.5" />
        </g>
      )}
      {type === "expiring" && (
        <g transform="rotate(10 24 22)">
          <rect x="6" y="7" width="36" height="32" rx="5" fill="var(--cream)" />
          <path d="M6 16v-5q0-4 5-4h26q5 0 5 4v5Z" />
          <path d="M15 4v6m18-6v6M18 27l4 4 9-9" fill="none" strokeWidth="3.5" />
        </g>
      )}
    </svg>
  );
}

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
  const [preset, setPreset] = useState<Template>("wallets");
  const [done, setDone] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const savedRules = useRef<Partial<Record<Template, Draft[][]>>>({});
  const [checking, setChecking] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [writing, setWriting] = useState(false);
  const [picking, setPicking] = useState(false);
  const contentError = error === "empty" || error === "too_big" || error === "blob_failed";
  const doneRef = useRef<HTMLElement>(null);
  const ids = useId();

  // Turdaki davetiye kartından gelen ziyaretçi için başlık ve kural hazır gelir. Sorgu yalnızca tarayıcıda
  // okunur (sunucuda boştur); ilk okunduğunda form bir kez ona göre kurulur.
  const query = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const [seeded, setSeeded] = useState("");
  if (query !== seeded) {
    setSeeded(query);
    const seed = fromTour(new URLSearchParams(query));
    if (seed) {
      setClauses(seed.rule);
      setPreset(seed.tpl);
      setNote(seed.note);
    }
  }

  useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [done]);

  useEffect(() => {
    if (checking || !error) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, [checking, error]);

  function selectTemplate(next: Template) {
    if (preset === next) return;
    savedRules.current[preset] = clauses;
    setClauses(savedRules.current[next] ?? TEMPLATES[next]());
    setPreset(next);
    setInvalid(new Set());
    setError(null);
  }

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
    const decimals = new Map<string, number>([[XLM, 7]]);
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
              const info = await (await client()).tokenInfo(token);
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
    const size = kind === "text" ? (text.trim() ? new TextEncoder().encode(text).length : 0) : file?.size;
    if (!size) return setError("empty");
    const name = kind === "file" && file ? file.name.slice(0, 200) : "";
    const mime = kind === "file" && file ? file.type || "application/octet-stream" : "text/plain;charset=utf-8";
    const sealedSize = size + name.length * 3 + mime.length + SEAL_OVERHEAD;
    if ((!blobEnabled && sealedSize > MAX_INLINE) || sealedSize > MAX_BLOB_BYTES) return setError("too_big");

    setChecking(true);
    try {
      const rule = await buildRule();
      if (!rule) return;
      // Bağlan düğmesi yalnızca bağlantı kurar. Kilitleme için ayrı bir kullanıcı eylemi gerekir.
      if (!address) {
        await connect();
        return;
      }
      const who = address;
      let data: Uint8Array;
      try {
        data = kind === "text" ? new TextEncoder().encode(text) : new Uint8Array(await file!.arrayBuffer());
      } catch {
        return setError("blob_failed");
      }
      setChecking(false);
      setPhase("encrypt");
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
      setChecking(false);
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

  const custom = clauses.length !== 1 || clauses[0]!.map((d) => d.type).join(",") !== SHAPE[preset];
  const busy = phase !== "idle" || connecting || checking;
  const pose = kind === "file"
    ? (picking || dragging || file ? "away" : "watch")
    : (writing || phase !== "idle" ? "cover" : "watch");
  const tr = lang === "tr";
  const tab = (k: "text" | "file", label: string) => (
    <button
      type="button"
      role="tab"
      data-kind={k}
      aria-selected={kind === k}
      tabIndex={kind === k ? 0 : -1}
      onClick={() => { setKind(k); setPicking(false); setError(null); }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
        <path d={k === "text" ? "M4 4h16v13H9l-5 4zM8 9h8m-8 4h5" : "M6 2h8l5 5v15H6zM14 2v6h5"} />
      </svg>
      {label}
    </button>
  );

  return (
    <form
      ref={formRef}
      className={styles.workspace}
      data-tone={custom ? "custom" : preset}
      onChange={() => setError(null)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className={styles.headline}>
        {tr ? "Link oluştur" : "Create a link"}<span className="text-seal-text">.</span>
      </h1>
      <Patrol away={pose !== "watch"} />
      <div className={styles.editor}>
        <fieldset className={styles.content} disabled={busy}>
          <legend className="sr-only">{t.formWhat}</legend>
          <div className={styles.contentBar}>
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
                setError(null);
                setPicking(false);
                setKind(next);
                e.currentTarget.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
              }}
            >
              {tab("text", t.tabText)}
              {tab("file", t.tabFile)}
            </div>
            <span className="font-mono text-xs text-ink-3">
              {kind === "text" ? formatBytes(new TextEncoder().encode(text).length, lang) : file && formatBytes(file.size, lang)}
            </span>
          </div>
          {kind === "text" ? (
            <div className={styles.message}>
              <textarea
                value={text}
                onFocus={() => setWriting(true)}
                onBlur={() => setWriting(false)}
                onChange={(e) => setText(e.target.value)}
                placeholder={tr ? "Gizli mesajını buraya yaz…" : "Write your secret message…"}
                rows={3}
                aria-label={t.tabText}
                aria-invalid={contentError || undefined}
                spellCheck={false}
              />
              <div className="flex items-center gap-2 px-5 pb-4 text-xs text-ink-3">
                <svg aria-hidden width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="3" y="8" width="14" height="10" rx="3" /><path d="M6 8V6a4 4 0 0 1 8 0v2M10 12v3" />
                </svg>
                {tr ? "Cihazında şifrelenir" : "Encrypted on your device"}
              </div>
            </div>
          ) : (
            <div className="p-4">
              <input
                id={`${ids}-file`}
                type="file"
                aria-invalid={contentError || undefined}
                className="sr-only"
                onClick={(e) => {
                  setPicking(true);
                  // React, dosya seçicinin cancel olayını input üzerinde sunmuyor.
                  e.currentTarget.oncancel = () => setPicking(false);
                }}
                onChange={(e) => {
                  setPicking(false);
                  if (e.target.files?.[0]) setFile(e.target.files[0]);
                  e.target.value = "";
                }}
              />
              <label
                htmlFor={`${ids}-file`}
                className={styles.drop}
                data-dragging={dragging}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!busy) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (busy || !e.dataTransfer.files[0]) return;
                  setFile(e.dataTransfer.files[0]);
                  setError(null);
                }}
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
                    <span className="text-sm text-ink-3 pointer-coarse:hidden">{tr ? "veya buraya sürükle" : "or drag it here"}</span>
                  </>
                )}
              </label>
              {file && (
                <button type="button" className="min-h-11 text-sm font-bold text-seal-text" onClick={() => { setFile(null); setError(null); }}>
                  {tr ? "Dosyayı kaldır" : "Remove file"}
                </button>
              )}
              <p className="mt-2 text-sm text-ink-3">
                {blobEnabled ? t.fileHint(formatBytes(MAX_BLOB_BYTES, lang)) : t.fileHintSmall}
              </p>
            </div>
          )}
          {contentError && <div className="mt-2"><ErrorLine>{t.errors[error]}</ErrorLine></div>}
        </fieldset>

        <div className="mt-5">
          <label htmlFor={`${ids}-note`} className="flex flex-wrap items-center gap-x-2 text-sm font-bold">
            <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="10" cy="10" r="8" /><ellipse cx="10" cy="10" rx="3.5" ry="8" /><path d="M2 10h16" />
            </svg>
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
          <p id={`${ids}-public`} className="sr-only">{t.notePlaceholder}.</p>
        </div>

        <fieldset disabled={busy}>
          <legend className="sr-only">{t.formWho}</legend>
          <div className="flex items-center justify-between gap-2">
            <h2 className={styles.heading}>{t.formWho}?</h2>
            <button className={styles.advanced} type="button" aria-pressed={advanced} onClick={() => setAdvanced(!advanced)}>
              <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M2 6h3m4 0h9M2 14h9m4 0h3"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/>
              </svg>
              {tr ? "Gelişmiş" : "Advanced"}
            </button>
          </div>
          <div className={styles.templates} role="group" aria-label={t.templatesLabel}>
            {(Object.keys(TEMPLATES) as Template[]).map((k) => {
              const on = preset === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => selectTemplate(k)}
                >
                  <TemplateArt type={k} />
                  <span>{k === "expiring" ? (tr ? "Süreli erişim" : "Time limit") : t.templates[k].label}</span>
                </button>
              );
            })}
          </div>
          <div className={`${styles.conditions} mt-4 space-y-3`}>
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
                      advanced={advanced}
                      custom={custom}
                      invalid={invalid.has(d.id)}
                      onChange={(p) => {
                        if (invalid.has(d.id)) setInvalid((prev) => {
                          const next = new Set(prev);
                          next.delete(d.id);
                          return next;
                        });
                        update(ci, di, p);
                      }}
                      onRemove={clauses.length > 1 || clause.length > 1 ? () => removeCond(ci, di) : undefined}
                    />
                  ))}
                  {advanced && clause.length < MAX_CONDS && (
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
            {advanced && clauses.length < MAX_CLAUSES && (
              <Button type="button" variant="quiet" onClick={addClause} className="-ml-3">
                + {t.addClause}
              </Button>
            )}
            <p className="mt-2 text-sm text-ink-3">{t.creatorAlways}</p>
          </div>
        </fieldset>
      </div>
      <div className={styles.review} id="preview">
        <LinkTicket
          lang={lang}
          pose={pose}
          kind={kind}
          note={note}
          hasContent={kind === "text" ? !!text.trim() : !!file?.size}
          rules={clauses.map((clause) => clause.map((d) => describe(d, lang)))}
          tone={custom ? "custom" : preset}
        />
        <div className={styles.actions}>
          <Button type="submit" variant="primary" busy={busy} className="h-14 w-full text-base">
            {phase !== "idle" ? t.lockBusy[phase] : address ? t.lock : tr ? "Cüzdan bağla ve devam et" : "Connect wallet to continue"}
            {!busy && <span aria-hidden>↗</span>}
          </Button>
          {error && !contentError && <div className="mt-3"><ErrorLine>{t.errors[error]}</ErrorLine></div>}
          <p className="mt-3 text-sm leading-relaxed text-ink-3">{t.feeNote}</p>
        </div>
      </div>
    </form>
  );
}

function describe(d: Draft, lang: Lang): string {
  const t = dicts[lang];
  const tr = lang === "tr";
  const label = t.condTypes[d.type];
  const token = d.token.trim();
  switch (d.type) {
    case "anyOf": {
      const list = [...new Set(d.addresses.split(/[\s,]+/).filter(Boolean))];
      if (!list.length) return tr ? "Seçeceğin cüzdanlar" : "Wallets you select";
      return list.length === 1 ? shortAddr(list[0]!) : tr ? `Seçilen ${list.length} cüzdan` : `${list.length} selected wallets`;
    }
    case "balance":
      if (!token || !d.min.trim()) return label;
      return `${tr ? "En az" : "At least"} ${d.min.trim()} ${token === XLM ? "XLM" : shortAddr(token)}`;
    case "authorized":
      return token ? `${label} · ${shortAddr(token)}` : label;
    case "role":
      return d.role.trim() ? `${label} · ${d.role.trim()} · ${shortAddr(d.contract.trim())}` : label;
    case "timeAfter":
    case "timeBefore": {
      const ms = Date.parse(d.date);
      if (Number.isNaN(ms)) return label;
      const date = new Date(ms).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
      if (tr) return `${date} ${d.type === "timeAfter" ? "sonrası" : "öncesi"}`;
      return `${d.type === "timeAfter" ? "After" : "Before"} ${date}`;
    }
  }
}

function CondRow({
  lang,
  d,
  first,
  advanced,
  custom,
  invalid,
  onChange,
  onRemove,
}: {
  lang: Lang;
  d: Draft;
  first: boolean;
  advanced: boolean;
  custom: boolean;
  invalid: boolean;
  onChange: (p: Partial<Draft>) => void;
  onRemove?: () => void;
}) {
  const t = dicts[lang];
  const types = Object.keys(t.condTypes) as CondType[];
  const inv = invalid || undefined;
  const tr = lang === "tr";
  const hints: Record<CondType, string> = {
    anyOf: tr ? "1–32 geçerli Stellar adresi gir." : "Enter 1–32 valid Stellar addresses.",
    balance: tr ? "Token adresini ve en az miktarı kontrol et." : "Check the token address and minimum amount.",
    authorized: tr ? "Geçerli bir token sözleşmesi gir." : "Enter a valid token contract.",
    role: tr ? "Sözleşme adresini ve rol adını kontrol et." : "Check the contract address and role name.",
    timeBefore: tr ? "Bitiş, şu andan ve başlangıçtan sonra olmalı." : "End after both the start time and now.",
    timeAfter: tr ? "Geçerli bir başlangıç seç. Başlangıç, bitişten önce olmalı." : "Choose a valid start before the end time.",
  };
  return (
    <div className="grid gap-2">
      {advanced ? (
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
      ) : (custom || d.type === "timeAfter" || d.type === "timeBefore") && (
        <p className="text-sm font-bold text-ink-2">
          {!first && <span className="mr-2 text-ink-3">{t.condAnd}</span>}
          {t.condTypes[d.type]}
        </p>
      )}
      {d.type === "anyOf" && (
        <textarea
          value={d.addresses}
          onChange={(e) => onChange({ addresses: e.target.value })}
          placeholder={t.addressesPlaceholder}
          aria-label={t.addressesPlaceholder}
          rows={2}
          className="field font-mono text-sm"
          aria-invalid={inv}
          spellCheck={false}
        />
      )}
      {d.type === "balance" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1.5 text-sm font-bold">
              Token
              <select
                className="field"
                value={d.token === XLM ? "xlm" : "custom"}
                onChange={(e) => onChange({ token: e.target.value === "xlm" ? XLM : "" })}
              >
                <option value="xlm">XLM</option>
                <option value="custom">{tr ? "Diğer" : "Other"}</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-bold">
              {t.minPlaceholder}
              <input
                value={d.min}
                onChange={(e) => onChange({ min: e.target.value })}
                placeholder={t.minPlaceholder}
                inputMode="decimal"
                className="field tabular-nums"
                aria-invalid={inv}
              />
            </label>
          </div>
          {d.token !== XLM && (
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
        </>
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
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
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
      {invalid && <ErrorLine>{hints[d.type]}</ErrorLine>}
    </div>
  );
}
