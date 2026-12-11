"use client";

// Link sayfası ağa (RPC) ulaşamazsa çıplak hata sayfası yerine yeniden deneme sunar.
// Dil sunucudan okunamadığı için iki dil birlikte gösterilir.
export default function LinkError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 pt-24">
      <h1 className="font-serif text-5xl leading-[0.95]">Couldn&apos;t reach the network</h1>
      <p className="mt-3 text-lg text-ink-2">
        The link may be fine; the Stellar network didn&apos;t answer. Try again in a moment.
      </p>
      <p className="mt-2 text-ink-3">Ağa ulaşılamadı. Link sağlam olabilir; biraz sonra yeniden dene.</p>
      <button
        type="button"
        onClick={reset}
        className="mt-8 inline-flex min-h-11 items-center rounded-full bg-seal px-6 text-[0.9375rem] font-bold text-seal-ink hover:bg-seal-hover"
      >
        Try again · Yeniden dene
      </button>
    </main>
  );
}
