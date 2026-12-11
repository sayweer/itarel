import "server-only";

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
