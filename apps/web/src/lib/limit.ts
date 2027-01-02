import "server-only";
import { store } from "./store";

/**
 * Bellek içi kayan pencere sınırlayıcı. Vercel'de her sunucu örneği ayrı sayar ve
 * örnekler yeniden başlayınca sıfırlanır; kalıcı ve ortak sınır için KV gerekir.
 * Sponsor harcamasının asıl tavanı yine de işlem başına ücret sınırı ve simülasyondur.
 */
export function limiter(perWindow: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= perWindow) {
      hits.set(key, list);
      return true;
    }
    list.push(now);
    hits.set(key, list);
    if (hits.size > 50_000) {
      // Süresi dolanları at; herkesi sıfırlama.
      for (const [k, v] of hits) if (v.every((t) => now - t >= windowMs)) hits.delete(k);
    }
    return false;
  };
}

const COUNT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n`;

/** Yalnızca var olan sayaçtan düşer: pencere bu arada döndüyse DECR süresiz bir -1 kaydı bırakırdı. */
const UNCOUNT = `
if tonumber(redis.call('GET', KEYS[1]) or '0') > 0 then return redis.call('DECR', KEYS[1]) end
return 0`;

/**
 * Sponsorun parasını koruyan sınırlar için: Redis bağlıysa sayaç bütün sunucu örneklerinde
 * ortaktır ve yeniden başlatmada sıfırlanmaz (sabit pencere). Redis yoksa ya da yanıt
 * vermiyorsa bellek içi sınırlayıcıya düşer.
 *
 * `refund`, sayılan ama karşılığı harcanmayan bir hakkı geri verir (ör. ağ işlemi kabul
 * etmedi). Yalnızca Redis sayacında çalışır; bellek içi yedekte hak geri verilmez.
 */
export function sharedLimiter(name: string, perWindow: number, windowMs: number) {
  const local = limiter(perWindow, windowMs);
  const bucket = (key: string) => `rl:${name}:${key}:${Math.floor(Date.now() / windowMs)}`;
  const hit = async (key: string): Promise<boolean> => {
    if (!store) return local(key);
    try {
      const n = await store.eval(COUNT, [bucket(key)], [String(Math.ceil(windowMs / 1000))]);
      return Number(n) > perWindow;
    } catch (e) {
      console.error("limit", e);
      return local(key);
    }
  };
  hit.refund = async (key: string): Promise<void> => {
    await store?.eval(UNCOUNT, [bucket(key)], []).catch((e) => console.error("limit", e));
  };
  return hit;
}

/**
 * JSON gövdeyi boyut sınırıyla okur; sınırı aşan ya da bozuk gövde için null. Başlık yalan
 * söyleyebilir, o yüzden okunan metnin uzunluğu da denetlenir.
 */
export async function jsonBody<T>(request: Request, maxBytes = 20_000): Promise<T | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  const text = await request.text().catch(() => "");
  if (!text || text.length > maxBytes) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
}

/**
 * Vercel'in eklediği istemci adresi; yerelde "local". IPv6'da tek kullanıcıya /64 verilir:
 * adres döndürerek sınırı aşmak mümkün olmasın diye ilk dört öbeğe göre gruplanır.
 */
export function clientIp(request: Request): string {
  const ip =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ??
    "local";
  if (!ip.includes(":") || ip.includes("::ffff:")) return ip;
  // "::" kısaltmasını aç, sonra ilk dört öbeği (ağ öneki) al.
  const [head = "", tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

export function envInt(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
