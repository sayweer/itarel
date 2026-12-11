"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { itarelConfig } from "@/lib/config";
import {
  activateAccount,
  cleanupBlob,
  client,
  errorKey,
  fetchBlob,
  AUTH_UNSUPPORTED,
  SPONSOR_FAILED,
  relaySponsored,
  relaySubmit,
  signAuthEntry,
  signTx,
  sponsorAddress,
} from "@/lib/browser";
import { formatBytes } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { Button, CopyButton, ErrorLine, Stamp } from "./ui";
import { useWallet } from "./wallet";

type Phase = "idle" | "check" | "activate" | "sign" | "keys";
interface Revealed {
  kind: "text" | "file";
  name: string;
  mime: string;
  data: Uint8Array;
}

export function OpenPanel({ lang, policyId, creator }: { lang: Lang; policyId: string; creator: string }) {
  const t = dicts[lang];
  const router = useRouter();
  const { address, connect } = useWallet();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<ErrorKey | null>(null);
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [sponsor, setSponsor] = useState<string | null>(null);
  // Cüzdan yetki imzalayamıyorsa işlem imzalanır; cüzdan o zaman (sponsorun ödeyeceği) ücreti gösterir.
  const [txFallback, setTxFallback] = useState(false);
  // Sponsor isteği gönderemedi: okuyucu ücreti kendi cüzdanından ödüyor.
  const [selfPay, setSelfPay] = useState(false);
  const sponsorP = useRef<Promise<string | null> | null>(null);
  const isCreator = address === creator;

  // Cüzdan değişince önceki cüzdana ait hata ve yedek yol kararı geçersizdir.
  const [seenAddress, setSeenAddress] = useState(address);
  if (seenAddress !== address) {
    setSeenAddress(address);
    setError(null);
    setTxFallback(false);
    setSelfPay(false);
  }

  useEffect(() => {
    sponsorP.current = sponsorAddress();
    void sponsorP.current.then(setSponsor);
    // Ücretsiz barındırmada boşta kalan anahtar sunucuları uyur; sayfa açılır açılmaz
    // uyandır ki "Aç"a basıldığında hazır olsunlar.
    void client()
      .then((c) => c.servers())
      .then((list) => {
        // Sabit bir kurul varsa yalnızca onu uyandır: Registry herkese açık, ziyaretçinin
        // adresi rastgele kayıtlı sunuculara gitmesin.
        const pinned = itarelConfig.committee ?? [];
        for (const s of list.filter((x) => pinned.length === 0 || pinned.includes(x.keyId))) void fetch(`${s.url}/v1/info`, { cache: "no-store" }).catch(() => undefined);
      })
      .catch(() => undefined);
  }, []);

  async function open() {
    setError(null);
    let who = address;
    if (!who) {
      who = await connect();
      if (!who) return;
    }
    setPhase("check");
    try {
      const c = await client();
      // Sayfa açılır açılmaz basıldıysa sponsor adresi henüz gelmemiş olabilir: bekle.
      const sponsor = await (sponsorP.current ?? sponsorAddress());
      // Okuyucu kendi ödüyorsa doğrudan; değilse sponsor. Yazar her zaman doğrudan öder.
      const useRelay = sponsor !== null && who !== creator;
      const signing = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A) => {
        setPhase("sign");
        const r = await f(...a);
        setPhase("keys");
        return r;
      };
      // Sponsorlu açmada okuyucu yalnızca yetki imzalar: cüzdan ücret göstermez, bakiye aramaz.
      // Cüzdan bunu desteklemiyorsa işlem imzalanır ve sponsor ücreti fee-bump ile öder.
      const attempt = (via: "auth" | "feeBump" | "direct") =>
        c.open({
          policyId,
          caller: who,
          sign: signing(signTx),
          submit: via === "feeBump" ? relaySubmit : undefined,
          sponsored:
            via === "auth"
              ? { sponsor: sponsor!, signAuthEntry: signing(signAuthEntry), submit: relaySponsored }
              : undefined,
          fetchBlob,
        });
      const codeOf = (e: unknown) => (e as { code?: unknown }).code;
      const sponsored = async () => {
        if (txFallback) return attempt("feeBump");
        try {
          return await attempt("auth");
        } catch (e) {
          if (codeOf(e) !== AUTH_UNSUPPORTED) throw e;
          setTxFallback(true);
          setPhase("check");
          return attempt("feeBump");
        }
      };
      const run = async () => {
        if (!useRelay || selfPay) return attempt("direct");
        try {
          return await sponsored();
        } catch (e) {
          // Sponsor gönderemediyse (kota, bakiye, yoğunluk) açma engellenmesin: okuyucu
          // ücreti kendi öder. Kural sağlanmıyorsa doğrudan yol bunu açıkça söyler.
          const code = codeOf(e);
          if (typeof code !== "string" || !SPONSOR_FAILED.has(code)) throw e;
          setSelfPay(true);
          setPhase("check");
          return attempt("direct");
        }
      };
      let result;
      try {
        result = await run();
      } catch (e) {
        // Ağda hesabı yoksa ve sponsor varsa: hesabı 0 XLM ile açtır, sonra yeniden dene.
        if ((e as { code?: string }).code !== "no_account" || !useRelay) throw e;
        setPhase("activate");
        await activateAccount(who, policyId);
        setPhase("check");
        result = await run();
      }
      const { content } = result;
      setRevealed(content);
      window.dispatchEvent(new CustomEvent("itarel:opened"));
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setPhase("idle");
    }
  }

  const removeControl = isCreator && (
    <RemoveControl lang={lang} policyId={policyId} onRemoved={() => router.refresh()} />
  );
  if (revealed) {
    return (
      <div className="space-y-4">
        <Reveal lang={lang} content={revealed} />
        {removeControl}
      </div>
    );
  }

  const busy = phase !== "idle";
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button variant="primary" onClick={open} busy={busy} className="h-12 px-7 text-[1rem] sm:min-w-48">
          {busy ? t.openBusy[phase as Exclude<Phase, "idle">] : address ? t.open : t.connect}
        </Button>
        <div className="min-h-5 text-sm">
          {error ? (
            <ErrorLine>{t.errors[error]}</ErrorLine>
          ) : (
            sponsor &&
            !isCreator && (
              <span className="text-ink-3">
                {selfPay && busy
                  ? t.openSelfPay
                  : (txFallback && phase === "sign") || phase === "activate"
                    ? t.openFeeShown
                    : t.openSponsored}
              </span>
            )
          )}
        </div>
      </div>
      {removeControl}
    </div>
  );
}

function Reveal({ lang, content }: { lang: Lang; content: Revealed }) {
  const t = dicts[lang];
  const text = useMemo(
    () => (content.kind === "text" ? new TextDecoder().decode(content.data) : ""),
    [content],
  );
  // URL efektin içinde kurulup aynı efektte iptal edilir; aksi halde efekt yeniden
  // çalıştığında (ör. StrictMode) iptal edilmiş bir URL kullanılırdı.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (content.kind !== "file") return;
    const u = URL.createObjectURL(new Blob([content.data as BlobPart], { type: "application/octet-stream" }));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [content]);

  if (content.kind === "text") {
    return (
      <div className="rise relative overflow-hidden rounded-[20px] border border-ok/30 bg-field">
        <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
          <span className="eyebrow flex items-center gap-2 text-ok-ink">
            <span className="size-1.5 rounded-full bg-ok" aria-hidden />
            {t.revealedText}
          </span>
          <CopyButton text={text} label={t.copy} done={t.copied} />
        </div>
        <Stamp
          rim="OPENED · RULE MET · ITAREL · "
          center="✓"
          className="stamp-slam pointer-events-none absolute right-3 bottom-3 size-20 opacity-50"
        />
        <p className="relative px-4 py-5 text-[1.0625rem] leading-relaxed break-words whitespace-pre-wrap">{text}</p>
      </div>
    );
  }
  return (
    <div className="rise flex flex-col gap-3 rounded-[20px] border border-ok/30 bg-field p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="eyebrow mb-1 flex items-center gap-2 text-ok-ink">
          <span className="size-1.5 rounded-full bg-ok" aria-hidden />
          {t.tabFile}
        </p>
        <p className="truncate font-semibold">{safeName(content.name) || "itarel-file"}</p>
        <p className="text-sm text-ink-3">{formatBytes(content.data.length, lang)}</p>
      </div>
      {/* İçerik türü ne olursa olsun indirme olarak sunulur; tarayıcıda çalıştırılmaz. */}
      <a
        href={url ?? undefined}
        aria-disabled={!url}
        download={safeName(content.name) || "itarel-file"}
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-seal px-6 text-[0.9375rem] font-bold text-seal-ink transition-colors hover:bg-seal-hover"
      >
        {t.download}
      </a>
    </div>
  );
}

/** Dosya adından denetim ve yön değiştirme karakterlerini atar (uzantıyı gizleme hilesi). */
const safeName = (name: string) => name.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();

function RemoveControl({ lang, policyId, onRemoved }: { lang: Lang; policyId: string; onRemoved: () => void }) {
  const t = dicts[lang];
  const { address } = useWallet();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);

  async function remove() {
    if (!address) return;
    setBusy(true);
    setError(null);
    try {
      const c = await client();
      const xdr = await c.buildRemoveTx(address, policyId);
      const signed = await signTx(xdr, { networkPassphrase: c.cfg.networkPassphrase, address });
      await c.submitDirect(signed);
      // Dosya silinemediyse bir kez daha dene; sır zincirde zaten kaldırıldı.
      if (!(await cleanupBlob(policyId))) await cleanupBlob(policyId);
      onRemoved();
    } catch (e) {
      console.error(e);
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-rule pt-4">
      {confirming ? (
        <div className="rise space-y-3">
          <p className="text-sm text-ink-2">{t.removeConfirm}</p>
          <div className="flex gap-2">
            <Button variant="danger" onClick={remove} busy={busy}>
              {t.removeYes}
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)} disabled={busy}>
              {t.removeNo}
            </Button>
          </div>
          <ErrorLine>{error && t.errors[error]}</ErrorLine>
        </div>
      ) : (
        <Button variant="quiet" onClick={() => setConfirming(true)} className="-ml-3 text-danger">
          {t.removeBtn}
        </Button>
      )}
    </div>
  );
}
