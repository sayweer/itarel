import { useSyncExternalStore } from "react";

/*
  Ziyaretçinin ana sayfada verdiği kararlar: kapının kuralı (en az kaç FERN) ve denediği cüzdan.
  FERN, sayfadaki örnek topluluğun hayali token'ıdır. Hem üç boyutlu film hem de üstündeki bileşenler aynı kaydı okur; bu dosya three.js'i içeri almaz.
*/
export const RULES = [10, 100, 200] as const;
export const WALLETS = [12, 100, 250] as const;

export interface Story {
  /** Kapının kuralı: en az bu kadar FERN. */
  min: number;
  /** Ziyaretçinin seçtiği cüzdanın bakiyesi; henüz seçmediyse null. */
  bal: number | null;
  /** Telefondaki deneme: bekliyor · fedai bakıyor · sonuç belli. */
  attempt: "idle" | "checking" | "done";
}

const initial: Story = { min: 100, bal: null, attempt: "idle" };
let story = initial;
const subs = new Set<() => void>();
const set = (patch: Partial<Story>) => {
  story = { ...story, ...patch };
  subs.forEach((fn) => fn());
};
let timer: ReturnType<typeof setTimeout> | undefined;

export const getStory = () => story;
/** Seçim yapılmadıysa hikâye kuralı tutan cüzdanla anlatılır. */
export const storyBal = (s: Story) => s.bal ?? 250;
export const storyOk = (s: Story) => storyBal(s) >= s.min;

/** Kural ya da cüzdan değişince telefondaki sonuç geçersizleşir; yeniden denenir. */
const fresh = (patch: Partial<Story>) => {
  clearTimeout(timer);
  set({ ...patch, attempt: "idle" });
};
export const setRule = (min: number) => fresh({ min });
export const setWallet = (bal: number) => fresh({ bal });
export const resetAttempt = () => {
  if (story.attempt !== "idle") fresh({});
};
/** Telefonda "Aç": fedai kısa bir an bakar, sonra sonuç belli olur. */
export function tryOpen() {
  if (story.attempt !== "idle") return;
  set({ attempt: "checking" });
  timer = setTimeout(() => set({ attempt: "done" }), 750);
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => void subs.delete(fn);
};
export const useStory = () => useSyncExternalStore(subscribe, getStory, () => initial);

/** Filmin sayfaya bildirdiği ekran ölçüleri (CSS pikseli, görünüm alanına göre): telefondaki davetiye
    bandının içine oturan kart biçimli dörtgenin köşeleri (sol üst, sağ üst, sağ alt, sol alt; x, y). */
export const filmRects: { band: number[] | null } = { band: null };
