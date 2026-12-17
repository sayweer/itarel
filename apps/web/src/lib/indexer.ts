import "server-only";
import type { PolicyView } from "@itarel/sdk";
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import { itarelConfig } from "./config";
import { reader } from "./server";
import { store } from "./store";

// Engine olaylarının Redis'teki dizini. Doğruluğun kaynağı zincirdir: buradaki her kayıt
// bir `created` / `opened` / `removed` olayından türetilir; dizin silinse yeniden kurulur
// (RPC'nin tuttuğu ~7 günlük pencere kadar geriye).

export const K = {
  cursor: "idx:cursor",
  /** Dizinin kapsadığı ilk an (ms): ilk senkronda RPC penceresinin başı. */
  start: "idx:start",
  /** hash: site adımı → sayı (lib/track) */
  funnel: "funnel",
  lock: "idx:lock",
  /** hash: creator, at, note, removed */
  link: (id: string) => `link:${id}`,
  /** zset: politika kimliği → oluşturulma (ms) */
  links: (owner: string) => `links:${owner}`,
  /** zset: açan adres → son açılış (ms); yazarın kendi açışı sayılmaz */
  openers: (id: string) => `openers:${id}`,
  /** zset: "kimlik|açan" → açılış (ms); yazarın bildirim akışı */
  inbox: (owner: string) => `inbox:${owner}`,
  /** hash: created, opened (UTC gün) */
  day: (d: string) => `day:${d}`,
  total: "total",
  /** HyperLogLog: tekil cüzdanlar */
  creators: "wallets:creators",
  openersAll: "wallets:openers",
  activeOn: (d: string) => `wallets:${d}`,
};

const SYNC_EVERY_S = 20;
const PAGE = 500;
/** Olay yoksa RPC istek başına sınırlı bir aralık tarar; ilk senkron birkaç tur sürebilir. */
const MAX_PAGES = 16;
const INBOX_KEEP = 200;

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** İmlecin gösterdiği ledger (TOID'nin üst 32 biti). */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-")[0]!) >> 32n);

interface Ev {
  kind: "created" | "opened" | "removed";
  id: string;
  who: string;
  at: number;
}

function parse(e: rpc.Api.EventResponse): Ev | null {
  const kind = scValToNative(e.topic[0]!) as unknown;
  if (kind !== "created" && kind !== "opened" && kind !== "removed") return null;
  const id = Buffer.from(scValToNative(e.topic[1]!) as Uint8Array).toString("hex");
  const v = (scValToNative(e.value) ?? {}) as { creator?: string; caller?: string };
  return { kind, id, who: v.creator ?? v.caller ?? "", at: Date.parse(e.ledgerClosedAt) };
}

/**
 * Son kalınan yerden yeni olayları okur ve dizine işler. Kilit aynı zamanda frendir:
 * en fazla SYNC_EVERY_S saniyede bir çalışır; o arada gelen istekler mevcut dizini okur.
 * Her sayfa tek bir MULTI ile yazılır, imleç de içinde: yarıda kalan senkron çift saymaz.
 */
export async function syncEvents(): Promise<void> {
  if (!store || !itarelConfig.engineId) return;
  if ((await store.set(K.lock, 1, { nx: true, ex: SYNC_EVERY_S })) !== "OK") return;
  const server = reader().rpc;
  const filters = [{ type: "contract" as const, contractIds: [itarelConfig.engineId] }];
  let cursor = await store.get<string>(K.cursor);

  for (let page = 0; page < MAX_PAGES; page++) {
    let res: rpc.Api.GetEventsResponse;
    try {
      res = cursor
        ? await server.getEvents({ filters, cursor, limit: PAGE })
        : await fromOldest(server);
    } catch (e) {
      // İmleç RPC'nin penceresinden düştüyse (7 günden uzun ziyaretsiz kalındıysa) baştan.
      if (!cursor) throw e;
      console.warn("indexer: imleç geçersiz, pencerenin başından devam", e);
      cursor = null;
      continue;
    }
    const events = res.events.map(parse).filter((e): e is Ev => e !== null);
    const caughtUp = res.events.length < PAGE && ledgerOf(res.cursor) >= res.latestLedger;
    if (events.length === 0) {
      await store.set(K.cursor, res.cursor);
      cursor = res.cursor;
      if (caughtUp) break;
      continue;
    }
    const { creators, backfill } = await creatorsOf(events);

    const tx = store.multi();
    // Pencereden önce oluşmuş ama şimdi açılan politikalar da yazarın listesine girsin.
    for (const p of backfill) {
      tx.hset(K.link(p.id), { creator: p.creator, at: p.createdAt * 1000, note: p.note });
      tx.zadd(K.links(p.creator), { score: p.createdAt * 1000, member: p.id });
    }
    for (const e of events) {
      const d = utcDay(e.at);
      if (e.kind === "created") {
        tx.hset(K.link(e.id), { creator: e.who, at: e.at });
        tx.zadd(K.links(e.who), { score: e.at, member: e.id });
        tx.pfadd(K.creators, e.who);
        tx.pfadd(K.activeOn(d), e.who);
        tx.hincrby(K.day(d), "created", 1);
        tx.hincrby(K.total, "created", 1);
      } else if (e.kind === "opened") {
        const creator = creators.get(e.id);
        // Yazar her zaman açabilir; kendi açışı ne sayılır ne bildirilir.
        if (!creator || creator === e.who) continue;
        tx.zadd(K.openers(e.id), { score: e.at, member: e.who });
        tx.hset(K.link(e.id), { lastOpen: e.at });
        tx.zadd(K.inbox(creator), { score: e.at, member: `${e.id}|${e.who}` });
        tx.zremrangebyrank(K.inbox(creator), 0, -(INBOX_KEEP + 1));
        tx.pfadd(K.openersAll, e.who);
        tx.pfadd(K.activeOn(d), e.who);
        tx.hincrby(K.day(d), "opened", 1);
        tx.hincrby(K.total, "opened", 1);
      } else {
        tx.hset(K.link(e.id), { removed: 1 });
      }
    }
    tx.set(K.cursor, res.cursor);
    await tx.exec();
    cursor = res.cursor;
    if (caughtUp) break;
  }
}

/** İmleç yoksa: RPC'nin tuttuğu en eski ledger'dan (biraz içeriden) başla, başlangıcı yaz. */
async function fromOldest(server: rpc.Server): Promise<rpc.Api.GetEventsResponse> {
  const h = await server.getHealth();
  const filters = [{ type: "contract" as const, contractIds: [itarelConfig.engineId] }];
  const res = await server.getEvents({ filters, startLedger: h.oldestLedger + 60, limit: PAGE });
  // RPC bu alanı döndürür ama SDK tipinde yok.
  const oldestAt = Number((h as { oldestLedgerCloseTime?: string }).oldestLedgerCloseTime) * 1000;
  await store!.set(K.start, oldestAt || Date.now(), { nx: true });
  return res;
}

/**
 * Açılış olaylarındaki politikaların yazarları: önce dizinden, yoksa zincirden. Zincirden
 * okunanlar dizinde hiç yoktur; çağıran onları da yazar (backfill).
 */
async function creatorsOf(events: Ev[]): Promise<{ creators: Map<string, string>; backfill: PolicyView[] }> {
  const creators = new Map<string, string>();
  const backfill: PolicyView[] = [];
  for (const e of events) if (e.kind === "created") creators.set(e.id, e.who);
  const unknown = [...new Set(events.filter((e) => e.kind === "opened" && !creators.has(e.id)).map((e) => e.id))];
  if (unknown.length === 0) return { creators, backfill };
  const known = await Promise.all(unknown.map((id) => store!.hget<string>(K.link(id), "creator")));
  await Promise.all(
    unknown.map(async (id, i) => {
      const c = known[i];
      if (c) return void creators.set(id, c);
      const p = await reader().getPolicy(id).catch(() => null);
      if (!p) return;
      creators.set(id, p.creator);
      backfill.push(p);
    }),
  );
  return { creators, backfill };
}

export interface LinkRow {
  id: string;
  note: string;
  at: number;
  removed: boolean;
  /** Açan tekil cüzdan sayısı (yazar hariç). */
  openers: number;
  lastOpen: number | null;
}
export interface OpenRow {
  id: string;
  who: string;
  at: number;
}

const LIST_MAX = 30;

/** JSON çözümü kapalıyken HGETALL düz dizi döner: [alan, değer, alan, değer…]. */
function hash(raw: unknown): Record<string, string> {
  if (!Array.isArray(raw)) return (raw ?? {}) as Record<string, string>;
  const out: Record<string, string> = {};
  for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
  return out;
}

/** Yazarın son linkleri ve son açılışlar. Not zincirden bir kez okunup saklanır (değişmez). */
export async function linksOf(owner: string): Promise<{ links: LinkRow[]; opens: OpenRow[] }> {
  const s = store!;
  const ids = await s.zrange<string[]>(K.links(owner), 0, LIST_MAX - 1, { rev: true });
  const p = s.pipeline();
  for (const id of ids) {
    p.hgetall(K.link(id));
    p.zcard(K.openers(id));
  }
  p.zrange(K.inbox(owner), 0, LIST_MAX - 1, { rev: true, withScores: true });
  const r = (await p.exec()) as unknown[];

  const links: LinkRow[] = await Promise.all(
    ids.map(async (id, i) => {
      const h = hash(r[i * 2]);
      let note = h.note;
      if (note === undefined) {
        const pol = await reader().getPolicy(id).catch(() => null);
        note = pol?.note ?? "";
        if (pol) await s.hset(K.link(id), { note, ...(pol.removed ? { removed: 1 } : {}) });
      }
      return {
        id,
        note,
        at: Number(h.at),
        removed: h.removed === "1",
        openers: Number(r[i * 2 + 1] ?? 0),
        lastOpen: h.lastOpen ? Number(h.lastOpen) : null,
      };
    }),
  );
  const flat = (r[ids.length * 2] ?? []) as string[];
  const opens: OpenRow[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [id, who] = flat[i]!.split("|");
    opens.push({ id: id!, who: who!, at: Number(flat[i + 1]) });
  }
  return { links, opens };
}

/** Rozet için: `since` (ms) sonrasındaki açılış sayısı. Tek komut. */
export async function newOpens(owner: string, since: number): Promise<number> {
  return store!.zcount(K.inbox(owner), `(${since}`, "+inf");
}

export interface Stats {
  since: number | null;
  created: number;
  opened: number;
  wallets: number;
  creators: number;
  openers: number;
  days: { day: string; created: number; opened: number; active: number }[];
  funnel: Record<string, number>;
}

/** Herkese açık istatistik: zincir olaylarından türeyen sayılar ve site hunisi. */
export async function stats(days = 14): Promise<Stats> {
  const s = store!;
  const today = Date.now();
  const list = Array.from({ length: days }, (_, i) => utcDay(today - (days - 1 - i) * 86_400_000));
  const p = s.pipeline();
  p.get(K.start);
  p.hgetall(K.total);
  p.pfcount(K.creators, K.openersAll);
  p.pfcount(K.creators);
  p.pfcount(K.openersAll);
  p.hgetall(K.funnel);
  for (const d of list) {
    p.hgetall(K.day(d));
    p.pfcount(K.activeOn(d));
  }
  const r = (await p.exec()) as unknown[];
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const total = hash(r[1]);
  const funnel = Object.fromEntries(Object.entries(hash(r[5])).map(([k, v]) => [k, n(v)]));
  return {
    since: r[0] ? n(r[0]) : null,
    created: n(total.created),
    opened: n(total.opened),
    wallets: n(r[2]),
    creators: n(r[3]),
    openers: n(r[4]),
    days: list.map((day, i) => {
      const h = hash(r[6 + i * 2]);
      return { day, created: n(h.created), opened: n(h.opened), active: n(r[7 + i * 2]) };
    }),
    funnel,
  };
}
