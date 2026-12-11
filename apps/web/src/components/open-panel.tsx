"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  activateAccount,
  cleanupBlob,
  client,
  errorKey,
  fetchBlob,
  relaySubmit,
  signTx,
  sponsorAvailable,
} from "@/lib/browser";
import { formatBytes } from "@/lib/format";
import { dicts, type ErrorKey, type Lang } from "@/lib/i18n";
import { Button, CopyButton, ErrorLine } from "./ui";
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
  const [sponsored, setSponsored] = useState(false);
  const isCreator = address === creator;

  useEffect(() => {
    void sponsorAvailable().then(setSponsored);
    // Ücretsiz barındırmada boşta kalan anahtar sunucuları uyur; sayfa açılır açılmaz
    // uyandır ki "Aç"a basıldığında hazır olsunlar.
    void client()
      .then((c) => c.servers())
      .then((list) => {
        for (const s of list) void fetch(`${s.url}/v1/info`, { cache: "no-store" }).catch(() => undefined);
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
      // Okuyucu kendi ödüyorsa doğrudan; değilse sponsor. Yazar her zaman doğrudan öder.
      const useRelay = sponsored && who !== creator;
      const run = () =>
        c.open({
          policyId,
          caller: who,
          sign: async (xdr, opts) => {
            setPhase("sign");
            const s = await signTx(xdr, opts);
            setPhase("keys");
            return s;
          },
          submit: useRelay ? relaySubmit : undefined,
          fetchBlob,
        });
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

  if (revealed) return <Reveal lang={lang} content={revealed} />;

  const busy = phase !== "idle";
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button variant="primary" onClick={open} busy={busy} className="sm:min-w-44">
          {busy ? t.openBusy[phase as Exclude<Phase, "idle">] : address ? t.open : t.connect}
        </Button>
        <div className="min-h-5 text-sm">
          {error ? (
            <ErrorLine>{t.errors[error]}</ErrorLine>
          ) : (
            sponsored && !isCreator && <span className="text-ink-3">{t.openSponsored}</span>
          )}
        </div>
      </div>
      {isCreator && <RemoveControl lang={lang} policyId={policyId} onRemoved={() => router.refresh()} />}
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
      <div className="rise rounded-xl border border-rule-strong bg-field">
        <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
          <span className="text-sm text-ink-3">{t.revealedText}</span>
          <CopyButton text={text} label={t.copy} done={t.copied} />
        </div>
        <p className="px-4 py-4 text-[1.0625rem] leading-relaxed break-words whitespace-pre-wrap">{text}</p>
      </div>
    );
  }
  return (
    <div className="rise flex flex-col gap-3 rounded-xl border border-rule-strong bg-field p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{content.name || "file"}</p>
        <p className="text-sm text-ink-3">{formatBytes(content.data.length, lang)}</p>
      </div>
      {/* İçerik türü ne olursa olsun indirme olarak sunulur; tarayıcıda çalıştırılmaz. */}
      <a
        href={url ?? undefined}
        aria-disabled={!url}
        download={content.name || "itarel-file"}
        className="inline-flex min-h-10 items-center justify-center rounded-lg bg-seal px-4 font-medium text-seal-ink"
      >
        {t.download}
      </a>
    </div>
  );
}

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
      await cleanupBlob(policyId);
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
        <Button variant="quiet" onClick={() => setConfirming(true)} className="-ml-2 text-seal">
          {t.removeBtn}
        </Button>
      )}
    </div>
  );
}
