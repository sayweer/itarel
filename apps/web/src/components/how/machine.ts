import { useSyncExternalStore } from "react";
import { RULES, WALLETS } from "../film/story";
import type { Mark } from "./copy";
import { HowFault, load, toHex, type Fault, type Kit } from "./crypto";

export type Beat = "lock" | "knock" | "open" | "norule" | "break";
export type Caller = "author" | "w12" | "w100" | "w250";
export type GuardMode = "honest" | "silent" | "lying";
export type SlipTarget = "team" | "copy" | "onePiece" | "down" | "liar" | "tamper";
export type LogKey =
  | "seal"
  | "create"
  | "checkNo"
  | "request"
  | "requestAgain"
  | "requestAuthor"
  | "reply"
  | "share"
  | "decrypt"
  | "fail"
  | "noRule";

export interface LogEntry {
  readonly mark: Mark;
  readonly key: LogKey;
  readonly args: readonly (string | number | boolean)[];
}

export interface SealedData {
  readonly header: Uint8Array;
  readonly sealed: Uint8Array;
  readonly plain: number;
  readonly ms: number;
}

export interface BenchState {
  readonly guards: readonly [GuardMode, GuardMode, GuardMode];
  readonly tamper: boolean;
  readonly valid: readonly [boolean | null, boolean | null, boolean | null];
  readonly result: "all" | "down" | "liar" | "one" | "none" | "tamper";
  readonly text: string | null;
  readonly used: readonly number[];
  readonly fault: Fault | null;
}

export interface DoneFlags {
  readonly onePiece: boolean;
  readonly down: boolean;
  readonly liar: boolean;
  readonly tamper: boolean;
  readonly team: boolean;
  readonly copy: boolean;
}

export interface Machine {
  readonly engine: "cold" | "loading" | "ready" | "failed";
  readonly beat: Beat;
  readonly draft: string | null;
  readonly sealed: SealedData | null;
  readonly caller: Caller;
  readonly verdict: { readonly caller: Caller; readonly ok: boolean; readonly counted: boolean } | null;
  readonly grants: readonly Caller[];
  readonly opens: number;
  readonly read: { readonly by: Caller; readonly text: string; readonly ms: number } | null;
  readonly team: { readonly text: string; readonly ms: number } | null;
  readonly bench: BenchState | null;
  readonly done: DoneFlags;
  readonly busy: boolean;
  readonly log: readonly LogEntry[];
}

export const CALLERS: readonly Caller[] = ["w12", "w100", "w250", "author"];
export const MIN: number = RULES.includes(100) ? 100 : RULES[1];
export const BAL = {
  w12: WALLETS[0],
  w100: WALLETS[1],
  w250: WALLETS[2],
} as const;
export const MAX_BYTES = 158;

const STATIC_BARS: readonly number[] = [
  2, 1, 3, 1, 2, 2, 1, 3, 2, 1, 1, 3, 2, 1, 2, 3, 1, 2, 1, 2, 3, 1, 2, 1,
];

const enc = new TextEncoder();

export const initial: Machine = {
  engine: "cold",
  beat: "lock",
  draft: null,
  sealed: null,
  caller: "w12",
  verdict: null,
  grants: [],
  opens: 0,
  read: null,
  team: null,
  bench: null,
  done: {
    onePiece: false,
    down: false,
    liar: false,
    tamper: false,
    team: false,
    copy: false,
  },
  busy: false,
  log: [],
};

let state: Machine = initial;
let kit: Kit | null = null;
let bootP: Promise<Kit | null> | null = null;
const benchMemo = new Map<string, { bench: BenchState; entries: LogEntry[] }>();
const subs = new Set<() => void>();

function emit(next: Machine) {
  state = next;
  subs.forEach((fn) => fn());
}

function patch(p: Partial<Machine>) {
  emit({ ...state, ...p });
}

export const getMachine = () => state;
export const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

export function useMachine(): Machine {
  return useSyncExternalStore(subscribe, getMachine, () => initial);
}

export const utf8Length = (s: string) => enc.encode(s).length;

function appendLog(prev: readonly LogEntry[], entries: readonly LogEntry[]): readonly LogEntry[] {
  return [...prev, ...entries].slice(-80);
}

async function ensureKit(): Promise<Kit | null> {
  if (kit) return kit;
  if (state.engine === "failed") return null;
  if (bootP) return bootP;
  patch({ engine: "loading" });
  bootP = load()
    .then((loaded) => {
      kit = loaded;
      patch({ engine: "ready" });
      return loaded;
    })
    .catch(() => {
      bootP = null;
      patch({ engine: "failed", busy: false });
      return null;
    });
  return bootP;
}

function isCallerOk(c: Caller): boolean {
  return c === "author" || BAL[c] >= MIN;
}

function computeSeal(k: Kit, text: string): { sealed: SealedData; entries: LogEntry[] } {
  const plain = utf8Length(text);
  const res = k.seal(text);
  const sealed: SealedData = {
    header: res.header,
    sealed: res.sealed,
    plain,
    ms: res.ms,
  };
  const entries: LogEntry[] = [
    { mark: "real", key: "seal", args: [plain, res.sealed.length, res.header.length, res.ms.toFixed(1)] },
    { mark: "staged", key: "create", args: [] },
  ];
  return { sealed, entries };
}

function computeBench(
  k: Kit,
  sealed: SealedData,
  guards: readonly [GuardMode, GuardMode, GuardMode],
  tamper: boolean,
): { bench: BenchState; entries: LogEntry[] } {
  const key = `${toHex(sealed.sealed.slice(0, 8))}:${guards.join(",")}:${tamper ? 1 : 0}`;
  const cached = benchMemo.get(key);
  if (cached) return cached;

  const entries: LogEntry[] = [];
  const valid: [boolean | null, boolean | null, boolean | null] = [null, null, null];
  const okIndices: number[] = [];

  for (let i = 0; i < 3; i++) {
    const mode = guards[i]!;
    if (mode === "silent") {
      valid[i] = null;
      continue;
    }
    const lying = mode === "lying";
    entries.push({ mark: "recorded", key: "reply", args: [i + 1] });
    const ok = k.check(i as 0 | 1 | 2, lying);
    valid[i] = ok;
    entries.push({ mark: "real", key: "share", args: [i + 1, ok] });
    if (ok) okIndices.push(i);
  }

  let text: string | null = null;
  let fault: Fault | null = null;
  let used: number[] = [];
  let result: BenchState["result"] = "all";

  if (okIndices.length >= 2) {
    used = okIndices.slice(0, 2);
    const body = tamper ? sealed.sealed.slice() : sealed.sealed;
    if (tamper) body[15] = body[15]! ^ 1;
    try {
      const opened = k.open(sealed.header, body, used, [false, false]);
      text = opened.text;
      entries.push({ mark: "real", key: "decrypt", args: [used[0]! + 1, used[1]! + 1, opened.ms.toFixed(1)] });
    } catch (err) {
      fault = err instanceof HowFault ? err.fault : "other";
      entries.push({ mark: "real", key: "fail", args: [fault] });
    }
  } else if (okIndices.length === 1) {
    used = [okIndices[0]!];
    try {
      const opened = k.open(sealed.header, sealed.sealed, used, [false]);
      text = opened.text;
    } catch (err) {
      fault = err instanceof HowFault ? err.fault : "other";
      entries.push({ mark: "real", key: "fail", args: [fault] });
    }
  } else {
    fault = "short";
  }

  const hasLiar = guards.includes("lying");
  const hasSilent = guards.includes("silent");

  if (tamper && okIndices.length >= 2) result = "tamper";
  else if (okIndices.length === 1) result = "one";
  else if (okIndices.length === 0) result = "none";
  else if (hasLiar) result = "liar";
  else if (hasSilent) result = "down";
  else result = "all";

  const out = {
    bench: { guards, tamper, valid, result, text, used, fault },
    entries,
  };
  benchMemo.set(key, out);
  return out;
}

function withBenchDone(prev: DoneFlags, bench: BenchState): DoneFlags {
  return {
    ...prev,
    onePiece: prev.onePiece || bench.result === "one",
    down: prev.down || bench.result === "down",
    liar: prev.liar || bench.result === "liar",
    tamper: prev.tamper || bench.result === "tamper",
  };
}

export const act = {
  async boot() {
    await ensureKit();
  },

  edit() {
    patch({ beat: "lock" });
  },

  type(text: string) {
    if (state.beat !== "lock" || state.busy) return;
    if (state.sealed) {
      benchMemo.clear();
      emit({ ...initial, draft: text, engine: state.engine, done: state.done, log: state.log });
    } else {
      patch({ draft: text });
    }
  },

  async lock(sample: string) {
    if (state.busy) return;
    if (state.sealed) {
      act.chooseWallet();
      return;
    }
    const text = state.draft ?? sample;
    const len = utf8Length(text);
    if (len === 0 || len > MAX_BYTES) return;
    patch({ busy: true });
    const k = await ensureKit();
    if (!k || !state.busy) return;
    const { sealed, entries } = computeSeal(k, text);
    patch({
      busy: false,
      beat: "knock",
      draft: text,
      sealed,
      log: appendLog(state.log, entries),
    });
  },

  chooseWallet() {
    if (state.sealed) patch({ beat: "knock", verdict: null, read: null });
  },

  pick(caller: Caller) {
    if (state.beat === "knock") patch({ caller, verdict: null });
  },

  knock() {
    if (!state.sealed) return;
    const c = state.caller;
    const ok = isCallerOk(c);
    const counted = ok && c !== "author" && !state.grants.includes(c);
    const grants = ok && !state.grants.includes(c) ? [...state.grants, c] : state.grants;
    const opens = counted ? state.opens + 1 : state.opens;
    const entry: LogEntry = c === "author"
      ? { mark: "staged", key: "requestAuthor", args: [] }
      : !ok
        ? { mark: "staged", key: "checkNo", args: [BAL[c], MIN] }
        : counted
          ? { mark: "staged", key: "request", args: [opens] }
          : { mark: "staged", key: "requestAgain", args: [] };

    patch({
      beat: ok ? "open" : "knock",
      verdict: { caller: c, ok, counted },
      grants,
      opens,
      read: null,
      log: appendLog(state.log, [entry]),
    });
  },

  async open(sample: string) {
    if (!state.sealed) await act.lock(sample);
    const s = state;
    const sealed = s.sealed;
    if (!sealed || !kit) return;
    const k = kit;
    let grants = s.grants;
    let opens = s.opens;
    let caller = s.caller;
    let log = s.log;
    let verdict = s.verdict;
    if (!grants.includes(caller)) {
      const existing = grants[0];
      if (existing) {
        caller = existing;
      } else {
        caller = "w250";
        grants = ["w250"];
        opens = opens + 1;
        verdict = { caller: "w250", ok: true, counted: true };
        log = appendLog(log, [{ mark: "staged", key: "request", args: [opens] }]);
      }
    }

    const entries: LogEntry[] = [];
    for (let i = 0; i < 3; i++) {
      entries.push({ mark: "recorded", key: "reply", args: [i + 1] });
      const ok = k.check(i as 0 | 1 | 2, false);
      entries.push({ mark: "real", key: "share", args: [i + 1, ok] });
    }
    const opened = k.open(sealed.header, sealed.sealed, [0, 1], [false, false]);
    entries.push({ mark: "real", key: "decrypt", args: [1, 2, opened.ms.toFixed(1)] });

    emit({
      ...s,
      beat: "open",
      caller,
      grants,
      opens,
      verdict,
      read: { by: caller, text: opened.text, ms: opened.ms },
      done: { ...s.done, copy: true },
      log: appendLog(log, entries),
    });
  },

  async skipRule(sample: string) {
    if (!state.sealed) await act.lock(sample);
    const s = state;
    const sealed = s.sealed;
    if (!sealed || !kit) return;
    const k = kit;
    const opened = k.open(sealed.header, sealed.sealed, [0, 1], [false, false]);
    const entries: LogEntry[] = [
      { mark: "staged", key: "noRule", args: [s.opens] },
      { mark: "recorded", key: "reply", args: [1] },
      { mark: "recorded", key: "reply", args: [2] },
      { mark: "real", key: "decrypt", args: [1, 2, opened.ms.toFixed(1)] },
    ];

    emit({
      ...s,
      beat: "norule",
      team: { text: opened.text, ms: opened.ms },
      done: { ...s.done, team: true },
      log: appendLog(s.log, entries),
    });
  },

  async runBench(
    guards: readonly [GuardMode, GuardMode, GuardMode],
    tamper: boolean,
    sample: string,
  ) {
    if (!state.sealed) await act.lock(sample);
    const s = state;
    const sealed = s.sealed;
    if (!sealed || !kit) return;
    const k = kit;
    const { bench, entries } = computeBench(k, sealed, guards, tamper);
    emit({
      ...s,
      beat: "break",
      bench,
      done: withBenchDone(s.done, bench),
      log: appendLog(s.log, entries),
    });
  },

  setGuard(i: 0 | 1 | 2, mode: GuardMode, sample: string) {
    const current = state.bench?.guards ?? ["honest", "honest", "honest"];
    const next: [GuardMode, GuardMode, GuardMode] = [current[0], current[1], current[2]];
    next[i] = mode;
    void act.runBench(next, state.bench?.tamper ?? false, sample);
  },

  setTamper(tamper: boolean, sample: string) {
    const current = state.bench?.guards ?? ["honest", "honest", "honest"];
    void act.runBench(current, tamper, sample);
  },

  fixBench(sample: string) {
    void act.runBench(["honest", "honest", "honest"], false, sample);
  },

  async show(target: SlipTarget, sample: string) {
    if (target === "team") {
      await act.skipRule(sample);
      return;
    }
    if (target === "copy") {
      await act.open(sample);
      return;
    }
    if (target === "onePiece") {
      await act.runBench(["honest", "silent", "silent"], false, sample);
      return;
    }
    if (target === "down") {
      await act.runBench(["honest", "honest", "silent"], false, sample);
      return;
    }
    if (target === "liar") {
      await act.runBench(["honest", "lying", "honest"], false, sample);
      return;
    }
    await act.runBench(["honest", "honest", "honest"], true, sample);
  },

  reset() {
    benchMemo.clear();
    emit({
      ...initial,
      engine: kit ? "ready" : state.engine === "failed" ? "failed" : "cold",
    });
  },
};

export function deriveBars(header: Uint8Array | null): readonly number[] {
  if (!header || header.length < 24) return STATIC_BARS;
  const out: number[] = [];
  for (let i = 0; i < 24; i++) {
    out.push((header[198 + i]! % 3) + 1);
  }
  return out;
}
