import { FIXTURE } from "./fixture";

export type Fault = "short" | "tampered" | "badShare" | "commitment" | "other";

export class HowFault extends Error {
  readonly fault: Fault;
  constructor(fault: Fault, message: string) {
    super(message);
    this.name = "HowFault";
    this.fault = fault;
  }
}

export interface Kit {
  seal(text: string): { header: Uint8Array; sealed: Uint8Array; ms: number };
  check(i: 0 | 1 | 2, lying: boolean): boolean;
  open(
    header: Uint8Array,
    sealed: Uint8Array,
    use: readonly number[],
    lying: readonly boolean[],
  ): { text: string; ms: number };
  dispose(): void;
}

const unhex = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
};

export const toHex = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
};

const cat = (parts: readonly Uint8Array[]): Uint8Array => {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
};

function mapFault(err: unknown): HowFault {
  const msg = err instanceof Error ? err.message : String(err);
  const low = msg.toLocaleLowerCase("tr");
  if (low.includes("yetersiz pay")) return new HowFault("short", msg);
  if (low.includes("şifre çözme başarısız")) return new HowFault("tampered", msg);
  if (low.includes("sunucu anahtarı doğrulanamadı") || low.includes("geçersiz eğri noktası")) {
    return new HowFault("badShare", msg);
  }
  if (low.includes("taahhütle uyuşmuyor")) return new HowFault("commitment", msg);
  return new HowFault("other", msg);
}

const enc = new TextEncoder();
const dec = new TextDecoder();

let kitPromise: Promise<Kit> | undefined;

export function load(): Promise<Kit> {
  if (kitPromise) return kitPromise;
  kitPromise = (async () => {
    const wasm = await import("@itarel/crypto");
    await wasm.default({ module_or_path: "/itarel_bg.wasm" });
    const engine = unhex(FIXTURE.engineHex);
    const policy = unhex(FIXTURE.policyHex);
    const mpks = FIXTURE.servers.map((s) => unhex(s.mpk));
    const mpksAll = cat(mpks);
    const c1s = FIXTURE.servers.map((s) => unhex(s.c1));
    const c2s = FIXTURE.servers.map((s) => unhex(s.c2));
    const session = wasm.Session.fromBytes(unhex(FIXTURE.sessionHex));

    const corrupt = (bytes: Uint8Array): Uint8Array => {
      const copy = bytes.slice();
      copy[20] = copy[20]! ^ 1;
      return copy;
    };

    const kit: Kit = {
      seal(text: string) {
        const t0 = performance.now();
        const bytes = enc.encode(text);
        const res = wasm.encrypt(
          FIXTURE.passphrase,
          engine,
          policy,
          mpksAll,
          FIXTURE.threshold,
          0,
          "",
          "text/plain;charset=utf-8",
          bytes,
        );
        try {
          const header = Uint8Array.from(res.header);
          const sealed = Uint8Array.from(res.sealed);
          const ms = performance.now() - t0;
          return { header, sealed, ms };
        } finally {
          res.free();
        }
      },
      check(i: 0 | 1 | 2, lying: boolean) {
        const c2 = lying ? corrupt(c2s[i]!) : c2s[i]!;
        return session.checkShare(FIXTURE.passphrase, engine, policy, mpks[i]!, c1s[i]!, c2);
      },
      open(header, sealed, use, lying) {
        const t0 = performance.now();
        const pickedMpks = cat(use.map((idx) => mpks[idx]!));
        const pickedC1s = cat(use.map((idx) => c1s[idx]!));
        const pickedC2s = cat(use.map((idx, pos) => (lying[pos] ? corrupt(c2s[idx]!) : c2s[idx]!)));
        try {
          const content = session.decrypt(
            FIXTURE.passphrase,
            engine,
            policy,
            header,
            sealed,
            Uint8Array.from(use),
            pickedMpks,
            pickedC1s,
            pickedC2s,
          );
          try {
            const text = dec.decode(Uint8Array.from(content.data));
            const ms = performance.now() - t0;
            return { text, ms };
          } finally {
            content.free();
          }
        } catch (err) {
          throw mapFault(err);
        }
      },
      dispose() {
        session.free();
        kitPromise = undefined;
      },
    };
    return kit;
  })().catch((err) => {
    kitPromise = undefined;
    throw err;
  });
  return kitPromise;
}
