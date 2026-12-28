// Sitedeki adımların anonim sayacı (huni). Çerez ya da kimlik yok: tarayıcı yalnızca
// adımın adını gönderir, sunucu toplam sayıyı artırır. Bazı adımlar oturumda bir kez sayılır.

export const STEPS = [
  "home_view",
  "demo_start",
  "demo_done",
  "tour_view",
  "tour_gate",
  "tour_skip",
  "wallet_connect",
  "lock_done",
  "open_done",
  "open_denied",
  "turn_click",
] as const;
export type Step = (typeof STEPS)[number];

const ONCE: ReadonlySet<Step> = new Set(["home_view", "demo_start", "demo_done", "tour_view", "tour_gate", "wallet_connect"]);

export function track(step: Step) {
  try {
    if (ONCE.has(step)) {
      const k = `itarel:step:${step}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, "1");
    }
    const body = JSON.stringify({ step });
    if (!navigator.sendBeacon?.("/api/track", body)) {
      void fetch("/api/track", { method: "POST", body, keepalive: true }).catch(() => undefined);
    }
  } catch {
    // Sayaç hiçbir akışı bozmamalı.
  }
}
