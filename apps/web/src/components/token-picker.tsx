"use client";

import { useEffect, useId, useRef, useState } from "react";
import { client, errorKey, signTx } from "@/lib/browser";
import { isTestnet } from "@/lib/config";
import { shortAddr } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { loadAsset, loadContract, parseTokenQuery, searchTokens, walletTokens, XLM, XLM_CHOICE, type TokenChoice, type TokenHit } from "@/lib/tokens";
import styles from "./composer.module.css";
import { Button, ErrorLine, Spinner } from "./ui";
import { useWallet } from "./wallet";

const EXPLORER = `https://stellar.expert/explorer/${isTestnet ? "testnet" : "public"}`;
const TYPING_MS = 400;

/**
 * Topluluğun token'ını seçtirir: cüzdandaki token'lardan, koddan ya da yapıştırılan adresten.
 * `purpose` "authorized" ise ihraççının cüzdanları gerçekten onaylayıp onaylamadığı da söylenir.
 */
export function TokenPicker({
  lang,
  value,
  onChange,
  invalid,
  purpose,
}: {
  lang: Lang;
  value: TokenChoice | null;
  onChange: (t: TokenChoice | null) => void;
  invalid: boolean;
  purpose: "balance" | "authorized";
}) {
  const t = dicts[lang].token;
  const { address } = useWallet();
  const id = useId();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "none" | "failed">("idle");
  const [hits, setHits] = useState<TokenHit[]>([]);
  const [mine, setMine] = useState<{ owner: string; tokens: TokenHit[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Yalnızca son isteğin yanıtı işlenir. */
  const turn = useRef(0);

  useEffect(() => {
    if (!address) return;
    let alive = true;
    walletTokens(address)
      .then((tokens) => alive && setMine({ owner: address, tokens }))
      .catch((e) => console.error("wallet tokens", e));
    return () => {
      alive = false;
    };
  }, [address]);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function run(work: () => Promise<TokenChoice | null>) {
    const me = ++turn.current;
    setState("busy");
    try {
      const found = await work();
      if (me !== turn.current) return;
      setState(found ? "idle" : "none");
      if (found) {
        setQuery("");
        setHits([]);
        onChange(found);
      }
    } catch (e) {
      console.error("token", e);
      if (me === turn.current) setState("failed");
    }
  }

  async function look(text: string) {
    clearTimeout(timer.current);
    const q = parseTokenQuery(text);
    if (!q) {
      turn.current++;
      setHits([]);
      setState(text.trim() ? "none" : "idle");
      return;
    }
    if (q.type === "native") return run(async () => XLM_CHOICE);
    if (q.type === "contract") return run(() => loadContract(q.id));
    if (q.type === "asset") return run(() => loadAsset(q.code, q.issuer));
    const me = ++turn.current;
    setState("busy");
    try {
      const found = await searchTokens(q.code);
      if (me !== turn.current) return;
      setHits(found);
      setState(found.length ? "idle" : "none");
    } catch (e) {
      console.error("token search", e);
      if (me === turn.current) setState("failed");
    }
  }

  if (value) return <Chosen lang={lang} token={value} purpose={purpose} onChange={onChange} />;

  const owned = mine && mine.owner === address ? mine.tokens.slice(0, 6) : [];
  const num = new Intl.NumberFormat(lang);
  return (
    <div className={styles.picker}>
      {owned.length > 0 && (
        <div>
          <p id={`${id}-mine`} className="text-sm font-bold">{t.mine}</p>
          <div role="group" aria-labelledby={`${id}-mine`} className="mt-2 flex flex-wrap gap-2">
            {owned.map((h) => (
              <button
                key={`${h.code}:${h.issuer}`}
                type="button"
                className={styles.owned}
                aria-label={t.pick(h.code, shortAddr(h.issuer))}
                onClick={() => void run(() => loadAsset(h.code, h.issuer))}
              >
                {h.code}
                <span>{num.format(Math.floor(Number(h.balance)))}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <label htmlFor={`${id}-q`} className="text-sm font-bold">{t.label}</label>
        <div className="relative mt-1.5">
          <input
            id={`${id}-q`}
            type="search"
            value={query}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-hint`}
            placeholder={t.search}
            className="field pr-11"
            onChange={(e) => {
              const text = e.target.value;
              setQuery(text);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => void look(text), TYPING_MS);
            }}
            // Enter formu göndermesin, aramayı başlatsın.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void look(query);
            }}
          />
          {state === "busy" && <span className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-ink-3"><Spinner /></span>}
        </div>
        <p id={`${id}-hint`} role="status" className="mt-2 text-sm text-ink-3">
          {state === "busy" ? t.searching : state === "none" ? t.none : state === "failed" ? t.failed : hits.length ? t.copycats : address ? t.hint : `${t.hint} ${t.connect}`}
        </p>
      </div>
      {hits.length > 0 && (
        <ul className={styles.hits}>
          {hits.map((h) => (
            <li key={h.issuer}>
              <button type="button" aria-label={t.pick(h.code, h.domain ?? shortAddr(h.issuer))} onClick={() => void run(() => loadAsset(h.code, h.issuer))}>
                <strong>{h.code}</strong>
                <span className="truncate">{h.domain ?? shortAddr(h.issuer)}</span>
                {h.holders !== null && <span>{t.wallets(num.format(h.holders))}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {invalid && <ErrorLine>{t.missing}</ErrorLine>}
    </div>
  );
}

function Chosen({ lang, token, purpose, onChange }: { lang: Lang; token: TokenChoice; purpose: "balance" | "authorized"; onChange: (t: TokenChoice | null) => void }) {
  const all = dicts[lang];
  const t = all.token;
  const { address, connect } = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);

  async function create() {
    if (!token.issuer || busy) return;
    const who = address ?? (await connect());
    if (!who) return;
    setBusy(true);
    setError(null);
    try {
      const c = await client();
      const signed = await signTx(await c.buildAssetContractTx(who, token.code, token.issuer), { networkPassphrase: c.cfg.networkPassphrase, address: who });
      await c.submitDirect(signed);
      onChange({ ...token, ready: true });
    } catch (e) {
      console.error("asset contract", e);
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }

  const warning = purpose === "authorized" && token.approves === false ? t.open(token.code) : token.contract === XLM ? t.xlm : null;
  return (
    <div>
      <p className="text-sm font-bold">{t.label}</p>
      <div className={styles.chosen}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xl leading-tight font-extrabold tracking-[-0.03em]">{token.code}</p>
          <p className="mt-0.5 text-sm text-ink-3">
            {token.holders !== null && <span className="block">{t.wallets(new Intl.NumberFormat(lang).format(token.holders))}</span>}
            {(token.issuer || token.contract !== XLM) && (
              <a
                href={token.issuer ? `${EXPLORER}/asset/${token.code}-${token.issuer}` : `${EXPLORER}/contract/${token.contract}`}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-rule-strong underline-offset-4 hover:text-ink"
              >
                {token.issuer ? `${t.issuer} ${shortAddr(token.issuer)}` : shortAddr(token.contract)}
                {token.domain && ` (${token.domain})`}
              </a>
            )}
          </p>
        </div>
        <Button type="button" onClick={() => onChange(null)} disabled={busy}>{t.change}</Button>
      </div>
      {!token.ready ? (
        <div className={styles.warning} role="status">
          <p>{t.notReady(token.code)}</p>
          <Button type="button" variant="primary" busy={busy} onClick={() => void create()} className="mt-3">
            {busy ? t.creating : t.create}
          </Button>
          {error && <div className="mt-2"><ErrorLine>{all.errors[error]}</ErrorLine></div>}
        </div>
      ) : (
        warning && <p className={styles.warning} role="status">{warning}</p>
      )}
    </div>
  );
}
