"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { client, errorKey, signTx } from "@/lib/browser";
import { ruleAudience, shortAddr, timeAgo, tokensInRule, type TokenMeta } from "@/lib/format";
import { audienceLabel, dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { Guardian } from "./guardian";
import { lastSeen, markSeen, notifyEnabled, setNotify } from "./inbox";
import { Button, CopyButton, ErrorLine } from "./ui";
import { useWallet } from "./wallet";

interface LinkRow {
  id: string;
  note: string;
  at: number;
  removed: boolean;
  openers: number;
  lastOpen: number | null;
}
interface OpenRow {
  id: string;
  who: string;
  at: number;
}
type Data =
  | { owner: string; since: number; enabled: false }
  | { owner: string; since: number; enabled: true; links: LinkRow[]; opens: OpenRow[]; reached: number; week: number };

const REFRESH_MS = 60_000;

export function MyLinks({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const { address, ready, connecting, connect, disconnect } = useWallet();
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    if (!address) return;
    let alive = true;
    // Bu ziyaret boyunca "yeni" işaretleri, sayfa açılmadan önceki son ziyarete göre kalır.
    const since = lastSeen(address);
    const load = async () => {
      const r = await fetch(`/api/links?owner=${address}`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
      if (!alive || !r) return;
      setData({ ...r, owner: address, since });
      if (r.enabled && r.opens[0]) markSeen(address, r.opens[0].at);
    };
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [address]);

  if (!ready) return <div className="h-64" aria-hidden />;

  if (!address) {
    return (
      <section className="ground ground-orange rise relative mt-8 overflow-hidden rounded-[28px] px-6 py-8 sm:px-10">
        <div className="relative z-10 max-w-[44ch]">
          <p className="text-[1.125rem] leading-relaxed">{t.linksConnect}</p>
          <Button variant="primary" onClick={() => void connect()} busy={connecting} className="mt-6 h-12 px-7 text-[1rem]">
            {t.connect}
          </Button>
        </div>
        <Guardian className="pointer-events-none absolute -right-4 -bottom-14 hidden h-auto w-44 sm:block" />
      </section>
    );
  }

  const current = data?.owner === address ? data : null;
  return (
    <>
      {!current ? (
        <div aria-hidden className="mt-8 h-48 animate-pulse rounded-[28px] bg-paper-2" />
      ) : !current.enabled ? (
        <p className="card mt-8 p-6 text-ink-2">{t.linksOff}</p>
      ) : (
        <Overview lang={lang} data={current} />
      )}
      <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-rule pt-6">
        {current?.enabled && <NotifyToggle lang={lang} />}
        <Button variant="quiet" onClick={() => void disconnect()} className="-ml-3 sm:ml-auto">
          {t.disconnect} · {shortAddr(address)}
        </Button>
      </div>
    </>
  );
}

function Overview({ lang, data }: { lang: Lang; data: Extract<Data, { enabled: true }> }) {
  const t = dicts[lang];
  const { links, opens, since, reached, week } = data;
  const notes = new Map(links.map((l) => [l.id, l.note || t.noNote]));
  const fresh = opens.filter((o) => o.at > since);
  const freshBy = new Map<string, number>();
  for (const o of fresh) freshBy.set(o.id, (freshBy.get(o.id) ?? 0) + 1);

  // Kayıtların zincirde ne zamana kadar yaşayacağı doğrudan RPC'den okunur (dizinde yok).
  const [expiries, setExpiries] = useState<Record<string, number>>({});
  const live = links.filter((l) => !l.removed).map((l) => l.id).join(",");
  useEffect(() => {
    if (!live) return;
    let alive = true;
    void client()
      .then((c) => c.expiries(live.split(",")))
      .then((e) => alive && setExpiries(e))
      .catch((e) => console.error(e));
    return () => {
      alive = false;
    };
  }, [live]);

  // Kural dizinde tutulmaz; her linkin kime ait olduğu zincirdeki kaydından okunur.
  const [audiences, setAudiences] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!live) return;
    let alive = true;
    void (async () => {
      const c = await client();
      const policies = (await Promise.all(live.split(",").map((id) => c.getPolicy(id).catch(() => null)))).filter((p) => p !== null);
      const ids = [...new Set(policies.flatMap((p) => tokensInRule(p.rule)))];
      const metas = await Promise.all(ids.map((id) => c.tokenInfo(id).catch(() => null)));
      const tokens: TokenMeta = Object.fromEntries(ids.flatMap((id, i) => (metas[i] ? [[id, metas[i]]] : [])));
      if (alive) setAudiences(Object.fromEntries(policies.map((p) => [p.id, audienceLabel(ruleAudience(p.rule, tokens), lang)])));
    })().catch((e) => console.error(e));
    return () => {
      alive = false;
    };
  }, [live, lang]);

  if (links.length === 0 && opens.length === 0) {
    return (
      <div className="card mt-8 flex flex-col items-start gap-5 p-7">
        <p className="text-[1.125rem] text-ink-2">{t.linksEmpty}</p>
        <Link
          href="/app"
          className="inline-flex min-h-11 items-center rounded-full bg-seal px-6 font-bold text-seal-ink transition-colors hover:bg-seal-hover"
        >
          {t.turnCta}
        </Link>
        <p className="text-sm text-ink-3">{t.linksWindow}</p>
      </div>
    );
  }

  const num = new Intl.NumberFormat(lang);
  return (
    <>
      <dl className="mt-8 flex flex-wrap gap-x-12 gap-y-5">
        {(
          [
            [t.panel.wallets, reached],
            [t.panel.week, week],
            [t.panel.live, links.filter((l) => !l.removed).length],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-ink-3">{label}</dt>
            <dd className="text-[clamp(2.5rem,5vw,3.75rem)] leading-none font-extrabold tracking-[-0.045em] tabular-nums">{num.format(value)}</dd>
          </div>
        ))}
      </dl>
      {opens.length > 0 && (
        <section
          aria-live="polite"
          className={`rise mt-8 rounded-[28px] p-6 sm:p-8 ${fresh.length ? "ground ground-orange" : "border border-rule bg-paper-2"}`}
        >
          <h2 className="text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold leading-tight tracking-[-0.025em]">
            {fresh.length ? t.newOpens(fresh.length) : t.noNewOpens}
          </h2>
          {fresh.length > 0 && <p className="mt-1">{t.newOpensSince}</p>}
          <ul className="mt-5 space-y-2">
            {opens.slice(0, 8).map((o) => {
              const isNew = o.at > since;
              return (
                <li key={`${o.id}|${o.who}`} className="flex items-baseline gap-3">
                  <span
                    aria-hidden
                    className={`size-1.5 shrink-0 translate-y-[-2px] rounded-full ${isNew ? "bg-ink" : "bg-ink-3"}`}
                  />
                  <Link href={`/l/${o.id}`} className={`min-w-0 flex-1 truncate hover:underline ${isNew ? "font-semibold" : "text-ink-2"}`}>
                    {t.openedRow(shortAddr(o.who), notes.get(o.id) ?? shortAddr(o.id))}
                  </Link>
                  <span className="shrink-0 font-mono text-xs">{timeAgo(o.at, lang)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ul className="mt-6 grid gap-4 md:grid-cols-2">
        {links.map((l) => (
          <LinkCard
            key={l.id}
            lang={lang}
            link={l}
            audience={audiences[l.id]}
            fresh={freshBy.get(l.id) ?? 0}
            expiresAt={expiries[l.id]}
            onExtended={(at) => setExpiries((e) => ({ ...e, [l.id]: at }))}
          />
        ))}
      </ul>
      <p className="mt-6 max-w-[64ch] text-sm text-ink-3">{t.linksWindow}</p>
    </>
  );
}

/** Kalan süre bu kadar günün altına inince uzatma önerilir. */
const EXTEND_BELOW_DAYS = 60;
const DAY_MS = 86_400_000;

function LinkCard({
  lang,
  link,
  audience,
  fresh,
  expiresAt,
  onExtended,
}: {
  lang: Lang;
  link: LinkRow;
  audience?: string;
  fresh: number;
  expiresAt?: number;
  onExtended: (at: number) => void;
}) {
  const t = dicts[lang];
  const { address } = useWallet();
  const url = typeof window === "undefined" ? `/l/${link.id}` : `${window.location.origin}/l/${link.id}`;
  const [now] = useState(() => Date.now());
  const daysLeft = expiresAt === undefined ? null : Math.floor((expiresAt - now) / DAY_MS);
  const [extending, setExtending] = useState(false);
  const [extended, setExtended] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);

  async function extend() {
    if (!address || extending) return;
    setExtending(true);
    setError(null);
    try {
      const c = await client();
      const signed = await signTx(await c.buildExtendTx(address, link.id), {
        networkPassphrase: c.cfg.networkPassphrase,
        address,
      });
      await c.submitDirect(signed);
      const at = (await c.expiries([link.id]))[link.id];
      if (at) onExtended(at);
      setExtended(true);
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setExtending(false);
    }
  }
  return (
    <li className={`card flex flex-col p-6 ${link.removed ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-ink-3">
          {new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(link.at)}
        </span>
        {fresh > 0 && (
          <span className="rounded-full bg-seal px-2.5 py-0.5 text-xs font-bold text-seal-ink">{t.newBadge(fresh)}</span>
        )}
        {link.removed && (
          <span className="rounded-full border border-rule-strong px-2.5 py-0.5 text-xs text-ink-3">{t.removedTag}</span>
        )}
      </div>
      <h3 className="mt-3 font-serif text-[1.5rem] leading-[1.1] break-words">{link.note || t.noNote}</h3>
      {/* Etiket zincirden sonradan gelir; satır yüksekliği baştan ayrılır. */}
      <p className="mt-1.5 min-h-6 font-semibold text-seal-text">{!link.removed && audience}</p>
      <p className="mt-1 text-sm text-ink-2">
        {t.openersCount(link.openers)}
        {link.lastOpen && <span className="text-ink-3"> · {t.lastOpenAt(timeAgo(link.lastOpen, lang))}</span>}
      </p>
      {daysLeft !== null && !link.removed && (
        <p className={`mt-1 text-sm ${daysLeft < EXTEND_BELOW_DAYS && !extended ? "text-danger" : "text-ink-3"}`} aria-live="polite">
          {extended ? `${t.extended} ` : ""}
          {t.livesFor(daysLeft)}
        </p>
      )}
      {error && <ErrorLine>{t.errors[error]}</ErrorLine>}
      <div className="mt-5 flex flex-wrap gap-2 pt-1 sm:mt-auto sm:pt-5">
        <Link
          href={`/l/${link.id}`}
          className="inline-flex min-h-11 items-center rounded-full bg-paper-3 px-4 text-sm font-semibold transition-colors hover:bg-rule"
        >
          {t.viewLink}
        </Link>
        {!link.removed && <CopyButton text={url} label={t.copy} done={t.copied} />}
        {!link.removed && (
          <Link
            href={`/app?from=${link.id}#lock`}
            className="inline-flex min-h-11 items-center rounded-full border border-rule-strong px-4 text-sm font-semibold transition-colors hover:bg-rule"
          >
            {t.panel.again}
          </Link>
        )}
        {!link.removed && daysLeft !== null && daysLeft < EXTEND_BELOW_DAYS && !extended && (
          <Button variant="secondary" busy={extending} onClick={() => void extend()} title={t.extendHint}>
            {extending ? t.lockBusy.sign : t.extend}
          </Button>
        )}
      </div>
    </li>
  );
}

/** Sistem bildirimi: izin tarayıcıdan istenir, tercih bu tarayıcıda saklanır. */
function NotifyToggle({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const [state, setState] = useState<"unsupported" | "blocked" | "off" | "on" | null>(null);

  useEffect(() => {
    // Notification API ve izin yalnızca tarayıcıda okunabilir.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(
      typeof Notification === "undefined"
        ? "unsupported"
        : Notification.permission === "denied"
          ? "blocked"
          : notifyEnabled()
            ? "on"
            : "off",
    );
  }, []);

  if (state === null || state === "unsupported") return null;
  if (state === "blocked") return <p className="text-sm text-ink-3">{t.notifyBlocked}</p>;
  if (state === "on") {
    return (
      <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
        <span className="size-1.5 rounded-full bg-ok" aria-hidden />
        {t.notifyActive}
        <button
          type="button"
          onClick={() => {
            setNotify(false);
            setState("off");
          }}
          className="font-semibold text-ink underline-offset-4 hover:underline"
        >
          {t.notifyOff}
        </button>
      </p>
    );
  }
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        const p = await Notification.requestPermission();
        if (p === "granted") {
          setNotify(true);
          setState("on");
        } else if (p === "denied") setState("blocked");
      }}
    >
      {t.notifyOn}
    </Button>
  );
}
