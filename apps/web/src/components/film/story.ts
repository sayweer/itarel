import { useSyncExternalStore } from "react";

/*
  Ziyaretçinin turda verdiği kararlar. Açılışta dört farklı kural senaryosu canlı oynanabilir:
  - holders: XLM bakiyesi eşiği
  - wallets: VIP izinli cüzdan listesi
  - capsule: zaman kilidi (19:00 kilitli / 20:00 açık)
  - role:    rol / üyelik (kulis / ekip)
  Hem üç boyutlu film hem de üstündeki bileşenler aynı kaydı okur; bu dosya three.js'i içeri almaz.
*/
export const RULES = [10, 100, 200] as const;
export const WALLETS = [12, 100, 250] as const;
export const SCENARIOS = ["holders", "wallets", "capsule", "role"] as const;
export const ROLES = ["backstage", "crew"] as const;

export type Scenario = (typeof SCENARIOS)[number];
export type RoleKind = (typeof ROLES)[number];

export const SCENARIO_ACCENT: Record<Scenario, string> = {
  holders: "#d53e0f",
  wallets: "#9a80ff",
  capsule: "#e5a91a",
  role: "#3559e0",
};

export interface Story {
  scenario: Scenario;
  /** Kapının kuralı (holders): en az bu kadar XLM. */
  min: number;
  /** Zaman kilidi (capsule): false = 19:00 kilitli, true = 20:00 açık. */
  unlocked: boolean;
  /** Rol kuralı (role): gereken rol. */
  reqRole: RoleKind;
  /** Ziyaretçinin seçtiği cüzdanın bakiyesi; henüz seçmediyse null. */
  bal: number | null;
  /** Telefondaki deneme: bekliyor · fedai bakıyor · sonuç belli. */
  attempt: "idle" | "checking" | "done";
}

let story: Story = {
  scenario: "holders",
  min: 100,
  unlocked: false,
  reqRole: "backstage",
  bal: null,
  attempt: "idle",
};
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
export const setScenario = (scenario: Scenario) => fresh({ scenario });
export const setRule = (min: number) => fresh({ min });
export const setUnlocked = (unlocked: boolean) => fresh({ unlocked });
export const setReqRole = (reqRole: RoleKind) => fresh({ reqRole });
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
const initial: Story = {
  scenario: "holders",
  min: 100,
  unlocked: false,
  reqRole: "backstage",
  bal: null,
  attempt: "idle",
};
export const useStory = () => useSyncExternalStore(subscribe, getStory, () => initial);

/** Filmin sayfaya bildirdiği ekran ölçüleri (CSS pikseli, görünüm alanına göre): telefondaki davetiye
    bandının içine oturan kart biçimli dörtgenin köşeleri (sol üst, sağ üst, sağ alt, sol alt; x, y). */
export const filmRects: { band: number[] | null } = { band: null };
