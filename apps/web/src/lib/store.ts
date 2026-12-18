import "server-only";
import { Redis } from "@upstash/redis";

/**
 * Upstash Redis. Vercel Marketplace KV_REST_API_* değişkenlerini, Upstash'in kendisi
 * UPSTASH_REDIS_REST_* değişkenlerini ekler; fromEnv ikisini de okur. Yoksa null:
 * link listesi, açılma bildirimi ve istatistikler kapalıdır, gerisi çalışır.
 * Değerler JSON diye çözülmez: yalnızca rakam ve tek "e" içeren bir hex kimlik sayıya dönerdi.
 */
export const store: Redis | null =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
    ? // Varsayılan beş yeniden deneme, Redis yanıt vermediğinde isteği saniyelerce bekletir.
      Redis.fromEnv({ automaticDeserialization: false, retry: { retries: 1, backoff: () => 150 } })
    : null;
