/*
  Filmin kaydırma eşikleri. Hem üç boyutlu sahne (film/index.ts) hem de üstündeki metinler
  (act.tsx, devices.tsx) aynı sayılara bakar; bu dosya three.js'i içeri almaz.
*/
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Gürültü perdesi: yaratık önce dağılır (0 → 1), sonra metin aydınlandıkça toplanır (1 → 0). */
export const NOISE = { burst: 0.1, formed: 0.8 } as const;
export const noiseAt = (p: number) => (p < NOISE.burst ? smooth(0, NOISE.burst, p) : 1 - smooth(NOISE.burst, NOISE.formed, p));

/** İki ekran: kapak açılır, sır yazılır, kilitlenir, link uçar, telefon yükselir, açılır. */
export const DEV = { open: [0, 0.22], type: [0.24, 0.42], linked: 0.46, link: [0.5, 0.68], phone: [0.5, 0.66], opened: 0.88 } as const;
/** 0 yazılıyor · 1 kilitlendi, link çıktı · 2 link telefona vardı · 3 telefonda açıldı */
export const devPhase = (p: number) => (p > DEV.opened ? 3 : p > DEV.link[1] ? 2 : p > DEV.linked ? 1 : 0);
export const devTyped = (p: number, len: number) => Math.round(clamp01((p - DEV.type[0]) / (DEV.type[1] - DEV.type[0])) * len);
