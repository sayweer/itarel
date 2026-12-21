/*
  Filmin kaydırma eşikleri. Hem üç boyutlu sahne (film/index.ts) hem de üstündeki metinler
  (story-flow.tsx, devices.tsx) aynı sayılara bakar; bu dosya three.js'i içeri almaz.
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

/*
  İki ekran: kamera kapaktaki işaretten geri çekilir (reveal), kapak açılır, sır yazılır, kilitlenir,
  link uçar, telefon yükselir; ziyaretçi telefonda açmayı dener (dokunmazsa `auto`da kendiliğinden
  denenir); son perdede davetiye telefondan çıkıp ekranın ortasında bir karta dönüşür (card).
*/
export const DEV = { reveal: [0, 0.07], open: [0.06, 0.19], type: [0.2, 0.34], linked: 0.37, link: [0.4, 0.53], phone: [0.4, 0.52], pocket: 0.55, auto: 0.67, card: [0.75, 0.87] } as const;
/** 0 yazılıyor · 1 kilitlendi, link çıktı · 2 telefon geldi, açmayı dene · 3 kart */
export const devPhase = (p: number) => (p > DEV.card[0] ? 3 : p > DEV.pocket ? 2 : p > DEV.linked ? 1 : 0);
export const devTyped = (p: number, len: number) => Math.round(clamp01((p - DEV.type[0]) / (DEV.type[1] - DEV.type[0])) * len);

/** Kart perdesinin bu kadarı boyunca kamera telefonda bekler: kart telefondan ayrılırken kadraj kıpırdamaz. */
export const CARD_HOLD = 0.45;
/** Davetiye kartının en boy oranı; telefondaki bant ve sayfadaki kart aynı oranı kullanır. */
export const CARD_ASPECT = 1.54;
