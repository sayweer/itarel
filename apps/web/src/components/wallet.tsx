"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { connectWallet, disconnectWallet, onTapRequest, savedAddress, switchedAddress, type TapRequest } from "@/lib/browser";
import { track } from "@/lib/track";
import { dicts, type Lang } from "@/lib/i18n";
import { Button } from "./ui";

interface WalletState {
  address: string | null;
  /** Kayıtlı adres yerel depodan okundu mu; okunmadan "bağlı değil" demek ekranı titretir. */
  ready: boolean;
  connecting: boolean;
  connect: () => Promise<string | null>;
  disconnect: () => Promise<void>;
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [tap, setTap] = useState<TapRequest | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Yerel depodan geri yükleme yalnızca istemcide; ilk çizim sunucuyla aynı kalsın.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAddress(savedAddress());
    setReady(true);
    return onTapRequest(setTap);
  }, []);

  // Sekmeye dönüldüğünde cüzdandaki etkin hesap değişmiş mi diye bakılır.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      void switchedAddress().then((a) => a && setAddress(a));
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  // Bağlantı hatası birkaç saniye görünür, sonra kendiliğinden kalkar.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 8000);
    return () => clearTimeout(timer);
  }, [failed]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setFailed(false);
    try {
      const a = await connectWallet();
      setAddress(a);
      if (a) track("wallet_connect");
      return a;
    } catch (e) {
      // Cüzdan seçme penceresini kapatmak da buraya düşer (kit: "The user closed the modal.");
      // o bir hata değildir. Kit bilinmeyen hatalara da -1 kodu verdiği için ileti ayırt eder.
      if (!/closed the modal/i.test(String((e as { message?: unknown })?.message))) {
        console.error("wallet connect", e);
        setFailed(true);
      }
      return null;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await disconnectWallet();
    setAddress(null);
  }, []);

  return (
    <Ctx.Provider value={{ address, ready, connecting, connect, disconnect }}>
      {children}
      {tap && <TapSheet lang={lang} req={tap} />}
      {failed && (
        <div
          role="alert"
          className="rise fixed top-[92px] right-5 z-40 flex max-w-[min(24rem,calc(100vw-2.5rem))] items-start gap-2 rounded-2xl border border-danger/50 bg-paper-2 py-2 pr-2 pl-4 text-sm text-danger md:right-20"
        >
          <p className="py-1.5">{dicts[lang].connectFailed}</p>
          <button
            type="button"
            onClick={() => setFailed(false)}
            aria-label={dicts[lang].dismiss}
            className="grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-danger-soft"
          >
            ✕
          </button>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** Web cüzdanının imza penceresi engellenmesin diye taze bir dokunuş ister. */
function TapSheet({ lang, req }: { lang: Lang; req: TapRequest }) {
  const t = dicts[lang];
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return req.cancel();
      if (e.key !== "Tab") return;
      // Odak tuzağı: Tab sayfaya kaçmaz, ilk ve son düğme arasında döner.
      const items = sheet.current?.querySelectorAll<HTMLElement>("button:not(:disabled)");
      const first = items?.[0];
      const last = items?.[items.length - 1];
      if (!first || !last) return;
      const at = document.activeElement;
      if (!sheet.current?.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey ? at === first : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [req]);

  // Kapanınca odak, açılmadan önce neredeyse oraya döner. İlk çizimde okunur: etki
  // çalıştığında odak çoktan sayfadaki düğmeye (autoFocus) geçmiştir.
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (before instanceof HTMLElement) before.focus();
    },
    [before],
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center">
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tap-title"
        className="rise w-full max-w-sm rounded-2xl border border-rule bg-paper-2 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <h2 id="tap-title" className="text-xl font-extrabold tracking-[-0.02em]">
          {t.tapTitle}
        </h2>
        <p className="mt-2 text-ink-2">{t.tapBody(req.wallet)}</p>
        <div className="mt-6 grid gap-2">
          {/* İmza bu tıklamanın içinde başlar; araya await girerse pencere yine engellenir. */}
          <Button variant="primary" autoFocus onClick={req.go} className="h-12">
            {t.tapGo(req.wallet)}
          </Button>
          <Button variant="quiet" onClick={req.cancel} className="h-11">
            {t.tapCancel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("WalletProvider eksik");
  return v;
}
