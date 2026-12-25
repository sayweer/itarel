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
/** Bir senkronun en uzun süresi: isteği bekleten çağrı fonksiyon süresini aşmasın. */
const MAX_SYNC_MS = 12_000;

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
 * Bir sayfanın yazımları, yalnızca imleç hâlâ okunduğu yerdeyse uygulanır. Böylece aynı
 * sayfa iki kez işlenemez: kilit süresi dolup ikinci bir senkron başlasa da, istemci yanıtı
 * kaybolan bir isteği yeniden gönderse de sayaçlar bir kez artar.
 */
const APPLY = `
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
for i = 2, #ARGV do redis.call(unpack(cjson.decode(ARGV[i]))) end
return 1`;

type Cmd = (string | number)[];
const DAY_TTL_S = 90 * 86_400;

/**
 * Son kalınan yerden yeni olayları okur ve dizine işler. Kilit aynı zamanda frendir:
 * en fazla SYNC_EVERY_S saniyede bir çalışır; o arada gelen istekler mevcut dizini okur.
 */
export async function syncEvents(): Promise<void> {
  if (!store || !itarelConfig.engineId) return;
  if ((await store.set(K.lock, 1, { nx: true, ex: SYNC_EVERY_S })) !== "OK") return;
  const server = reader().rpc;
  const filters = [{ type: "contract" as const, contractIds: [itarelConfig.engineId] }];
  const started = Date.now();
  let cursor = await store.get<string>(K.cursor);

  for (let page = 0; page < MAX_PAGES && Date.now() - started < MAX_SYNC_MS; page++) {
    let res: rpc.Api.GetEventsResponse;
    try {
      res = cursor
        ? await server.getEvents({ filters, cursor, limit: PAGE })
        : await fromOldest(server);
    } catch (e) {
      if (!cursor) throw e;
      // Yalnızca imleç gerçekten RPC penceresinden düştüyse (7 günden uzun ziyaretsiz
      // kalındıysa) baştan başla. Geçici bir RPC hatasında baştan başlamak, pencere
      // içindeki her olayı yeniden sayardı.
      const { oldestLedger } = await server.getHealth();
      if (ledgerOf(cursor) >= oldestLedger) throw e;
      console.warn("indexer: imleç pencerenin dışında, pencerenin başından devam");
      await store.del(K.cursor);
      cursor = null;
      continue;
    }
    const events = res.events.map(parse).filter((e): e is Ev => e !== null);
    const caughtUp = res.events.length < PAGE && ledgerOf(res.cursor) >= res.latestLedger;
    const { creators, backfill } = events.length ? await creatorsOf(events) : { creators: new Map(), backfill: [] };

    const cmds: Cmd[] = [];
    // Pencereden önce oluşmuş ama şimdi açılan politikalar da yazarın listesine girsin.
    for (const p of backfill) {
      cmds.push(["HSET", K.link(p.id), "creator", p.creator, "at", p.createdAt * 1000, "note", p.note]);
      cmds.push(["ZADD", K.links(p.creator), p.createdAt * 1000, p.id]);
    }
    const days = new Set<string>();
    for (const e of events) {
      const d = utcDay(e.at);
      if (e.kind === "created") {
        days.add(d);
        cmds.push(["HSET", K.link(e.id), "creator", e.who, "at", e.at]);
        cmds.push(["ZADD", K.links(e.who), e.at, e.id]);
        cmds.push(["PFADD", K.creators, e.who]);
        cmds.push(["PFADD", K.activeOn(d), e.who]);
        cmds.push(["HINCRBY", K.day(d), "created", 1]);
        cmds.push(["HINCRBY", K.total, "created", 1]);
      } else if (e.kind === "opened") {
        const creator = creators.get(e.id);
        // Yazar her zaman açabilir; kendi açışı ne sayılır ne bildirilir.
        if (!creator || creator === e.who) continue;
        days.add(d);
        cmds.push(["ZADD", K.openers(e.id), e.at, e.who]);
        cmds.push(["HSET", K.link(e.id), "lastOpen", e.at]);
        cmds.push(["ZADD", K.inbox(creator), e.at, `${e.id}|${e.who}`]);
        cmds.push(["ZREMRANGEBYRANK", K.inbox(creator), 0, -(INBOX_KEEP + 1)]);
        cmds.push(["PFADD", K.openersAll, e.who]);
        cmds.push(["PFADD", K.activeOn(d), e.who]);
        cmds.push(["HINCRBY", K.day(d), "opened", 1]);
        cmds.push(["HINCRBY", K.total, "opened", 1]);
      } else {
        cmds.push(["HSET", K.link(e.id), "removed", 1]);
      }
    }
    // Günlük anahtarlar yalnızca son 14 gün için okunur; sonsuza dek birikmesin.
    for (const d of days) {
      cmds.push(["EXPIRE", K.day(d), DAY_TTL_S]);
      cmds.push(["EXPIRE", K.activeOn(d), DAY_TTL_S]);
    }
    cmds.push(["SET", K.cursor, res.cursor]);
    const applied = await store.eval(APPLY, [K.cursor], [cursor ?? "", ...cmds.map((c) => JSON.stringify(c.map(String)))]);
    // Başka bir senkron bu sayfayı çoktan işlemiş: gerisini ona bırak.
    if (applied !== 1) return;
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
      // RPC hatası yutulmaz: yutulursa bu açılış hiç sayılmadan imleç ilerler. Hata
      // senkronu durdurur, sayfa bir sonraki turda yeniden işlenir.
      const p = await reader().getPolicy(id);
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
export async function linksOf(owner: string): Promise<{ links: LinkRow[]; opens: OpenRow[]; reached: number; week: number }> {
  const s = store!;
  const ids = await s.zrange<string[]>(K.links(owner), 0, LIST_MAX - 1, { rev: true });
  const p = s.pipeline();
  const weekAgo = Date.now() - 7 * 86_400_000;
  for (const id of ids) {
    p.hgetall(K.link(id));
    p.zcard(K.openers(id));
    p.zcount(K.openers(id), weekAgo, "+inf");
  }
  p.zrange(K.inbox(owner), 0, LIST_MAX - 1, { rev: true, withScores: true });
  // Listelenen linkleri açan ayrı cüzdanlar: birkaç link açan bir cüzdan bir kez sayılır.
  if (ids.length) p.zunion(ids.length, ids.map(K.openers));
  const r = (await p.exec()) as unknown[];

  const links: LinkRow[] = await Promise.all(
    ids.map(async (id, i) => {
      const h = hash(r[i * 3]);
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
        openers: Number(r[i * 3 + 1] ?? 0),
        lastOpen: h.lastOpen ? Number(h.lastOpen) : null,
      };
    }),
  );
  const flat = (r[ids.length * 3] ?? []) as string[];
  const opens: OpenRow[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [id, who] = flat[i]!.split("|");
    opens.push({ id: id!, who: who!, at: Number(flat[i + 1]) });
  }
  const wallets = (r[ids.length * 3 + 1] ?? []) as string[];
  // Bildirim akışı (inbox) INBOX_KEEP kayıtta kesildiği için sayı linklerin kendi listesinden toplanır.
  const week = ids.reduce((n, _, i) => n + Number(r[i * 3 + 2] ?? 0), 0);
  return { links, opens, reached: wallets.length, week };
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
