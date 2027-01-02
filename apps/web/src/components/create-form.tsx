"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { MAX_INLINE, sealedSize, type BlobRefInfo } from "@itarel/sdk";
import { client, errorKey, signTx, signUploadChallenge, uploadBlob } from "@/lib/browser";
import { blobEnabled, isPolicyId, MAX_BLOB_BYTES } from "@/lib/config";
import { AUDIENCES, audienceDraft, audienceOf, DAY, draft, fromRule, localInput, toRule, type Draft } from "@/lib/draft";
import { formatBytes, tokensInRule } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { loadContract, type TokenChoice } from "@/lib/tokens";
import { track } from "@/lib/track";
import { LinkTicket } from "./link-ticket";
import { Patrol } from "./patrol";
import { describeDraft, RuleEditor } from "./rule-editor";
import { SharePanel } from "./share-panel";
import { Button, ErrorLine } from "./ui";
import styles from "./composer.module.css";
import { useWallet } from "./wallet";

/** Hazır başlangıç: ana sayfadaki karttan `?tpl=holders&min=100&days=7&note=…` gelir. */
function fromQuery(q: URLSearchParams): { clauses: Draft[][]; note: string } | null {
  const tpl = AUDIENCES.find((a) => a === q.get("tpl"));
  if (!tpl) return null;
  const main = audienceDraft(tpl);
  const min = q.get("min");
  if (tpl === "holders" && min && /^\d{1,6}$/.test(min)) main.min = min;
  const days = Number(q.get("days"));
  const until = Number.isInteger(days) && days > 0 && days <= 180 ? [draft("timeBefore", { date: localInput(Date.now() + days * DAY) })] : [];
  return { clauses: [[main, ...until]], note: (q.get("note") ?? "").slice(0, 80) };
}
const noSubscribe = () => () => {};

type Phase = "idle" | "encrypt" | "sign" | "confirm" | "upload";

export function CreateForm({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const { address, connect, connecting } = useWallet();
  const [kind, setKind] = useState<"text" | "file">("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [clauses, setClauses] = useState<Draft[][]>(() => [[audienceDraft("holders")]]);
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ErrorKey | null>(null);
  const [invalid, setInvalid] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<string | null>(null);
  /** "Aynı kuralla yeni link": kuralı kopyalanan linkin başlığı; kural okunamadıysa null. */
  const [reused, setReused] = useState<{ note: string | null } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [checking, setChecking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [writing, setWriting] = useState(false);
  const [picking, setPicking] = useState(false);
  const contentError = error === "empty" || error === "too_big" || error === "blob_failed";
  const doneRef = useRef<HTMLElement>(null);
  const ids = useId();

  // Ana sayfadaki karttan gelen ziyaretçi için başlık ve kural hazır gelir. Sorgu yalnızca tarayıcıda
  // okunur (sunucuda boştur); ilk okunduğunda form bir kez ona göre kurulur.
  const query = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const [seeded, setSeeded] = useState("");
  if (query !== seeded) {
    setSeeded(query);
    const seed = fromQuery(new URLSearchParams(query));
    if (seed) {
      setClauses(seed.clauses);
      setNote(seed.note);
    }
  }

  // `?from=<link>`: o linkin kuralı zincirden okunup forma yazılır.
  const from = new URLSearchParams(query).get("from") ?? "";
  useEffect(() => {
    if (!isPolicyId(from)) return;
    let alive = true;
    void (async () => {
      const policy = await (await client()).getPolicy(from);
      // Kaldırılan linkin kuralı da silinmiş olabilir; boş kural forma yazılmaz.
      if (!policy?.rule.length) throw new Error("no rule");
      const assets: Record<string, TokenChoice> = {};
      await Promise.all(tokensInRule(policy.rule).map(async (id) => {
        const token = await loadContract(id);
        if (token) assets[id] = token;
      }));
      if (!alive) return;
      const next = fromRule(policy.rule, assets, lang);
      // Kuralın hiçbir yolu formda kurulamıyorsa (ör. uygulama kontratı) "aynı kural" denmez.
      if (!next.length) throw new Error("rule does not fit the form");
      setClauses(next);
      setReused({ note: policy.note || dicts[lang].noNote });
    })().catch((e) => {
      console.error("reuse rule", e);
      if (alive) setReused({ note: null });
    });
    return () => {
      alive = false;
    };
  }, [from, lang]);

  useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [done]);

  useEffect(() => {
    if (checking || !error) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, [checking, error]);

  const changeRule = (next: (c: Draft[][]) => Draft[][]) => {
    setClauses(next);
    setInvalid(new Set());
    setError(null);
  };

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
    const sealed = sealedSize({ kind, name, mime, size });
    if (sealed > (blobEnabled ? MAX_BLOB_BYTES : MAX_INLINE)) return setError("too_big");

    const { rule, invalid: bad } = toRule(clauses, lang);
    setInvalid(bad);
    if (bad.size) return setError("rule_invalid");
    if (rule.length === 0) return setError("rule_empty");

    setChecking(true);
    try {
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
        // Paylaşılan link: oluşturan her zaman açabilmeli ve kaldırabilmeli.
        strict: false,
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
    return (
      <SharePanel
        ref={doneRef}
        lang={lang}
        policyId={done}
        note={note.trim()}
        clauses={clauses}
        onAgain={() => {
          setDone(null);
          setText("");
          setFile(null);
          setNote("");
          setReused(null);
        }}
      />
    );
  }

  const tone = audienceOf(clauses) ?? "custom";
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
      data-tone={tone}
      onChange={() => setError(null)}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h1 className={styles.headline}>
        {tr ? "Sahiplerine özel bir link." : "A link for your holders."}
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
                placeholder={tr ? "Yalnızca topluluğunun okuyacağı mesaj" : "What only your community should read"}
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
            placeholder={tr ? "Örn. 2. sezona ilk bakış" : "e.g. Season 2, first look"}
            aria-describedby={`${ids}-public`}
            className="field mt-2"
          />
          <p id={`${ids}-public`} className="mt-2 text-sm text-ink-3">{t.notePlaceholder}.</p>
        </div>

        {reused && (
          <p role="status" className={styles.reused}>
            {reused.note === null ? t.panel.reuseFailed : t.panel.reused(reused.note)}
          </p>
        )}
        <RuleEditor lang={lang} clauses={clauses} onChange={changeRule} invalid={invalid} disabled={busy} />
      </div>
      <div className={styles.review} id="preview">
        <LinkTicket
          lang={lang}
          pose={pose}
          kind={kind}
          note={note}
          hasContent={kind === "text" ? !!text.trim() : !!file?.size}
          rules={clauses.map((clause) => clause.map((d) => describeDraft(d, lang)))}
          tone={tone}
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
