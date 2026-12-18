"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { connectWallet, disconnectWallet, onTapRequest, savedAddress, type TapRequest } from "@/lib/browser";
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

  useEffect(() => {
    // Yerel depodan geri yükleme yalnızca istemcide; ilk çizim sunucuyla aynı kalsın.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAddress(savedAddress());
    setReady(true);
    return onTapRequest(setTap);
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      const a = await connectWallet();
      setAddress(a);
      if (a) track("wallet_connect");
      return a;
    } catch (e) {
      // Pencereyi kapatmak da buraya düşer; gerçek hatalar en azından konsolda görünsün.
      console.error("wallet connect", e);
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
    </Ctx.Provider>
  );
}

/** Web cüzdanının imza penceresi engellenmesin diye taze bir dokunuş ister. */
function TapSheet({ lang, req }: { lang: Lang; req: TapRequest }) {
  const t = dicts[lang];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && req.cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [req]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center">
      <div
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
