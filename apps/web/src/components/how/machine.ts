import { useSyncExternalStore } from "react";
import { RULES, WALLETS } from "../film/story";
import type { Mark } from "./copy";
import { HowFault, load, toHex, type Fault, type Kit } from "./crypto";

export type Beat = "lock" | "knock" | "open" | "norule" | "break";
export type Caller = "author" | "w12" | "w100" | "w250";
export type GuardMode = "honest" | "silent" | "lying";
export type Fx = "seal" | "knockNo" | "knockYes" | "open" | "norule" | "bench";
export type SlipTarget = "team" | "copy" | "onePiece" | "down" | "liar" | "tamper";
export type GuardPose = "rest" | "give" | "away" | "peek";
export type PieceState = "empty" | "ok" | "bad" | "used" | "spare";
export type StampKind = "opened" | "noRule" | "benchOpen" | "held" | null;
export type StatusTone = "neutral" | "open" | "denied" | "norule";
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
  readonly fx: { readonly name: Fx; readonly n: number } | null;
  readonly busy: boolean;
  readonly touched: boolean;
  readonly paused: boolean;
  readonly log: readonly LogEntry[];
}

export const BEATS: readonly Beat[] = ["lock", "knock", "open", "norule", "break"];
export const CALLERS: readonly Caller[] = ["w12", "w100", "w250", "author"];
export const MIN: number = RULES.includes(100) ? 100 : RULES[1];
export const BAL = {
  w12: WALLETS[0],
  w100: WALLETS[1],
  w250: WALLETS[2],
} as const;
export const ADDR: Record<Caller, string> = {
  author: "GA3F…W7PD",
  w12: "GD4R…9T1A",
  w100: "GC9K…M4VL",
  w250: "GB7M…K2QX",
};
export const FX_MS: Record<Fx, number> = {
  seal: 1900,
  knockNo: 1500,
  knockYes: 1700,
  open: 2600,
  norule: 2400,
  bench: 900,
};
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
  fx: null,
  busy: false,
  touched: false,
  paused: false,
  log: [],
};

let state: Machine = initial;
let kit: Kit | null = null;
let fxSeq = 0;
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

function nextFx(name: Fx): { readonly name: Fx; readonly n: number } {
  fxSeq += 1;
  return { name, n: fxSeq };
}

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

  touch() {
    if (!state.touched) patch({ touched: true });
  },

  pause(paused: boolean) {
    patch({ paused });
  },

  fxEnd(n: number) {
    if (state.fx && state.fx.n === n) patch({ fx: null });
  },

  type(text: string) {
    if (state.beat !== "lock") return;
    if (state.sealed) {
      benchMemo.clear();
      patch({
        draft: text,
        sealed: null,
        verdict: null,
        grants: [],
        opens: 0,
        read: null,
        team: null,
        bench: null,
        fx: null,
        touched: true,
      });
    } else {
      patch({ draft: text, touched: true });
    }
  },

  async lock(sample: string, opts?: { silent?: boolean }) {
    const text = state.draft ?? sample;
    const len = utf8Length(text);
    if (len === 0 || len > MAX_BYTES) return false;
    patch({ busy: true, touched: true });
    const k = await ensureKit();
    if (!k) return false;
    benchMemo.clear();
    const { sealed, entries } = computeSeal(k, text);
    emit({
      ...state,
      busy: false,
      beat: opts?.silent ? state.beat : "lock",
      sealed,
      caller: "w12",
      verdict: null,
      grants: [],
      opens: 0,
      read: null,
      team: null,
      bench: null,
      fx: opts?.silent ? null : nextFx("seal"),
      log: appendLog(state.log, entries),
    });
    return true;
  },

  pick(caller: Caller) {
    if (!state.sealed) return;
    patch({ caller, touched: true });
  },

  async knock(sample: string) {
    if (!state.sealed) {
      const ok = await act.lock(sample, { silent: true });
      if (!ok || !state.sealed) return;
    }
    const c = state.caller;
    const ok = isCallerOk(c);
    const hadGrant = state.grants.includes(c);
    const counted = ok && c !== "author" && !hadGrant;
    const grants = ok && !hadGrant ? [...state.grants, c] : state.grants;
    const opens = counted ? state.opens + 1 : state.opens;
    const hasNonAuthorGrant = grants.some((g) => g !== "author");
    const nextCaller: Caller = !ok && !hasNonAuthorGrant ? "w250" : c;
    const entry: LogEntry = !ok
      ? { mark: "staged", key: "checkNo", args: [BAL[c as Exclude<Caller, "author">], MIN] }
      : c === "author"
        ? { mark: "staged", key: "requestAuthor", args: [] }
        : counted
          ? { mark: "staged", key: "request", args: [opens] }
          : { mark: "staged", key: "requestAgain", args: [] };

    emit({
      ...state,
      beat: "knock",
      caller: nextCaller,
      verdict: { caller: c, ok, counted },
      grants,
      opens,
      read: null,
      fx: nextFx(ok ? "knockYes" : "knockNo"),
      touched: true,
      log: appendLog(state.log, [entry]),
    });
  },

  async open(sample: string) {
    const k = await ensureKit();
    if (!k) return;
    let s = state;
    if (!s.sealed) {
      benchMemo.clear();
      const { sealed, entries } = computeSeal(k, s.draft ?? sample);
      s = {
        ...s,
        sealed,
        verdict: null,
        grants: [],
        opens: 0,
        read: null,
        team: null,
        bench: null,
        log: appendLog(s.log, entries),
      };
    }
    const sealed = s.sealed!;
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
      fx: nextFx("open"),
      touched: true,
      log: appendLog(log, entries),
    });
  },

  async skipRule(sample: string) {
    const k = await ensureKit();
    if (!k) return;
    let s = state;
    if (!s.sealed) {
      benchMemo.clear();
      const { sealed, entries } = computeSeal(k, s.draft ?? sample);
      s = {
        ...s,
        sealed,
        verdict: null,
        grants: [],
        opens: 0,
        read: null,
        team: null,
        bench: null,
        log: appendLog(s.log, entries),
      };
    }
    const sealed = s.sealed!;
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
      fx: nextFx("norule"),
      touched: true,
      log: appendLog(s.log, entries),
    });
  },

  async runBench(
    guards: readonly [GuardMode, GuardMode, GuardMode],
    tamper: boolean,
    sample: string,
  ) {
    const k = await ensureKit();
    if (!k) return;
    let s = state;
    if (!s.sealed) {
      benchMemo.clear();
      const { sealed, entries } = computeSeal(k, s.draft ?? sample);
      s = {
        ...s,
        sealed,
        verdict: null,
        grants: [],
        opens: 0,
        read: null,
        team: null,
        bench: null,
        log: appendLog(s.log, entries),
      };
    }
    const { bench, entries } = computeBench(k, s.sealed!, guards, tamper);
    emit({
      ...s,
      beat: "break",
      bench,
      done: withBenchDone(s.done, bench),
      fx: nextFx("bench"),
      touched: true,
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

  async go(beat: Beat, sample: string) {
    patch({ touched: true });
    if (beat === "lock") {
      patch({ beat: "lock", fx: null });
      return;
    }
    const k = await ensureKit();
    if (!k) {
      patch({ beat, fx: null });
      return;
    }
    let s = state;
    if (!s.sealed) {
      benchMemo.clear();
      const { sealed, entries } = computeSeal(k, s.draft ?? sample);
      s = {
        ...s,
        sealed,
        caller: "w12",
        verdict: null,
        grants: [],
        opens: 0,
        read: null,
        team: null,
        bench: null,
        log: appendLog(s.log, entries),
      };
    }
    if (beat === "open" && s.grants.length === 0) {
      const opens = s.opens + 1;
      s = {
        ...s,
        caller: "w250",
        grants: ["w250"],
        opens,
        verdict: { caller: "w250", ok: true, counted: true },
        log: appendLog(s.log, [{ mark: "staged", key: "request", args: [opens] }]),
      };
    }
    if (beat === "break" && !s.bench) {
      const { bench, entries } = computeBench(k, s.sealed!, ["honest", "honest", "honest"], false);
      s = {
        ...s,
        bench,
        done: withBenchDone(s.done, bench),
        log: appendLog(s.log, entries),
      };
    }
    emit({ ...s, beat, fx: null });
  },

  async next(sample: string) {
    const s = state;
    if (s.beat === "lock") {
      if (!s.sealed) await act.lock(sample);
      else {
        patch({ beat: "knock", caller: "w12" });
        await act.knock(sample);
      }
      return;
    }
    if (s.beat === "knock") {
      if (!s.grants.includes(s.caller)) await act.knock(sample);
      else await act.open(sample);
      return;
    }
    if (s.beat === "open") {
      if (!s.read) await act.open(sample);
      else await act.skipRule(sample);
      return;
    }
    if (s.beat === "norule") {
      if (!s.team) await act.skipRule(sample);
      else await act.go("break", sample);
    }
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
      paused: state.paused,
    });
  },
};

export interface RosterItem {
  readonly id: "author" | "low" | "high" | "one" | "team";
  readonly tone: "ok" | "no" | "sun" | "idle";
}

export interface PrimaryAction {
  readonly kind:
    | "lock"
    | "knock12"
    | "knockCaller"
    | "open"
    | "noRule"
    | "toBreak"
    | "make";
  readonly walletBal?: number;
  readonly isAuthor?: boolean;
}

export type StatusKind =
  | { readonly k: "idle" }
  | { readonly k: "loading" }
  | { readonly k: "failed" }
  | { readonly k: "locked"; readonly plain: number; readonly sealed: number }
  | { readonly k: "refused"; readonly bal: number; readonly min: number }
  | { readonly k: "granted"; readonly n: number }
  | { readonly k: "grantedAgain"; readonly n: number }
  | { readonly k: "grantedAuthor" }
  | { readonly k: "opened" }
  | { readonly k: "noRule"; readonly n: number }
  | { readonly k: "benchAll" }
  | { readonly k: "benchDown" }
  | { readonly k: "benchLiar" }
  | { readonly k: "benchOne" }
  | { readonly k: "benchNone" }
  | { readonly k: "benchTamper" };

export interface View {
  readonly stepIndex: number;
  readonly ticketLook: "draft" | "sealed" | "open";
  readonly ticketDimmed: boolean;
  readonly ticketText: string;
  readonly ticketHex: readonly [string, string, string];
  readonly bars: readonly number[];
  readonly stamp: StampKind;
  readonly stampInServers: boolean;
  readonly tray: readonly [PieceState, PieceState, PieceState];
  readonly locksClosed: boolean;
  readonly gateLine:
    | { readonly k: "none" }
    | { readonly k: "idle" }
    | { readonly k: "low"; readonly bal: number; readonly min: number }
    | { readonly k: "enough"; readonly bal: number; readonly min: number }
    | { readonly k: "author" };
  readonly gateTone: "idle" | "ok" | "no";
  readonly showOpens: boolean;
  readonly guardPoses: readonly [GuardPose, GuardPose, GuardPose];
  readonly guardPieces: readonly [PieceState, PieceState, PieceState];
  readonly guardBubble: "none" | "idle" | "gave" | "two";
  readonly showNoRuleNotes: boolean;
  readonly peekText: string | null;
  readonly roster: readonly RosterItem[];
  readonly statusTone: StatusTone;
  readonly status: StatusKind;
  readonly primary: PrimaryAction;
  readonly hexHeader: string;
  readonly hexBody: string;
  readonly headerBytes: Uint8Array | null;
  readonly bodyBytes: number;
  readonly canKnockCaller: boolean;
}

export function deriveBars(header: Uint8Array | null): readonly number[] {
  if (!header || header.length < 24) return STATIC_BARS;
  const out: number[] = [];
  for (let i = 0; i < 24; i++) {
    out.push((header[198 + i]! % 3) + 1);
  }
  return out;
}

function splitHexRows(hex: string): readonly [string, string, string] {
  return [
    hex.slice(0, 20),
    hex.slice(20, 40),
    hex.slice(40, 60),
  ];
}

export function view(m: Machine, sample: string): View {
  const draft = m.draft ?? sample;
  const sealed = m.sealed;
  const hexHeader = sealed ? toHex(sealed.header) : "";
  const hexBody = sealed ? toHex(sealed.sealed) : "";
  const stepIndex = BEATS.indexOf(m.beat) + 1;

  let ticketLook: View["ticketLook"] = "draft";
  let ticketText = draft;
  let ticketDimmed = false;
  let stamp: StampKind = null;
  let stampInServers = false;

  if (!sealed) {
    ticketLook = "draft";
    ticketText = draft;
  } else if (m.beat === "open" && m.read) {
    ticketLook = "open";
    ticketText = m.read.text;
    stamp = "opened";
  } else if (m.beat === "norule") {
    ticketLook = "sealed";
    ticketDimmed = true;
    if (m.team) {
      stamp = "noRule";
      stampInServers = true;
    }
  } else if (m.beat === "break" && m.bench) {
    if (m.bench.text !== null) {
      ticketLook = "open";
      ticketText = m.bench.text;
      stamp = "benchOpen";
    } else {
      ticketLook = "sealed";
      stamp = "held";
    }
  } else {
    ticketLook = "sealed";
  }

  let tray: [PieceState, PieceState, PieceState] = ["empty", "empty", "empty"];
  let guardPoses: [GuardPose, GuardPose, GuardPose] = ["rest", "rest", "rest"];
  let guardPieces: [PieceState, PieceState, PieceState] = ["ok", "ok", "ok"];
  let guardBubble: View["guardBubble"] = sealed ? "idle" : "none";

  if (m.beat === "open" && m.read) {
    tray = ["used", "used", "spare"];
    guardPoses = ["give", "give", "give"];
    guardPieces = ["used", "used", "spare"];
    guardBubble = "gave";
  } else if (m.beat === "norule" && m.team) {
    tray = ["empty", "empty", "empty"];
    guardPoses = ["peek", "peek", "rest"];
    guardPieces = ["used", "used", "ok"];
    guardBubble = "two";
  } else if (m.beat === "break" && m.bench) {
    const { guards, valid, used } = m.bench;
    guardPoses = [
      guards[0] === "silent" ? "away" : "give",
      guards[1] === "silent" ? "away" : "give",
      guards[2] === "silent" ? "away" : "give",
    ];
    guardPieces = [0, 1, 2].map((i) => {
      if (guards[i] === "silent") return "empty";
      if (guards[i] === "lying" || valid[i] === false) return "bad";
      if (used.includes(i)) return "used";
      return "spare";
    }) as [PieceState, PieceState, PieceState];
    tray = [0, 1, 2].map((i) => {
      if (guards[i] === "silent") return "empty";
      if (valid[i] === false) return "bad";
      if (used.includes(i)) return "used";
      return "spare";
    }) as [PieceState, PieceState, PieceState];
    guardBubble = "gave";
  }

  let gateLine: View["gateLine"] = { k: "none" };
  let gateTone: View["gateTone"] = "idle";
  if (sealed) {
    if (!m.verdict) {
      gateLine = { k: "idle" };
      gateTone = "idle";
    } else if (!m.verdict.ok) {
      const bal = BAL[m.verdict.caller as Exclude<Caller, "author">];
      gateLine = { k: "low", bal, min: MIN };
      gateTone = "no";
    } else if (m.verdict.caller === "author") {
      gateLine = { k: "author" };
      gateTone = "ok";
    } else {
      const bal = BAL[m.verdict.caller];
      gateLine = { k: "enough", bal, min: MIN };
      gateTone = "ok";
    }
  }

  const roster: RosterItem[] = [
    { id: "author", tone: "ok" },
    { id: "low", tone: sealed ? "no" : "idle" },
    { id: "high", tone: sealed ? "ok" : "idle" },
    { id: "one", tone: sealed ? "no" : "idle" },
    { id: "team", tone: sealed ? "sun" : "idle" },
  ];

  let status: StatusKind = { k: "idle" };
  let statusTone: StatusTone = "neutral";
  if (m.engine === "failed") {
    status = { k: "failed" };
    statusTone = "denied";
  } else if (m.engine === "loading" && !sealed) {
    status = { k: "loading" };
  } else if (m.beat === "break" && m.bench) {
    if (m.bench.result === "all") {
      status = { k: "benchAll" };
      statusTone = "open";
    } else if (m.bench.result === "down") {
      status = { k: "benchDown" };
      statusTone = "open";
    } else if (m.bench.result === "liar") {
      status = { k: "benchLiar" };
      statusTone = "open";
    } else if (m.bench.result === "one") {
      status = { k: "benchOne" };
      statusTone = "denied";
    } else if (m.bench.result === "none") {
      status = { k: "benchNone" };
      statusTone = "denied";
    } else {
      status = { k: "benchTamper" };
      statusTone = "denied";
    }
  } else if (m.beat === "norule" && m.team) {
    status = { k: "noRule", n: m.opens };
    statusTone = "norule";
  } else if (m.beat === "open" && m.read) {
    status = { k: "opened" };
    statusTone = "open";
  } else if (m.verdict && !m.verdict.ok) {
    status = { k: "refused", bal: BAL[m.verdict.caller as Exclude<Caller, "author">], min: MIN };
    statusTone = "denied";
  } else if (m.verdict && m.verdict.ok) {
    if (m.verdict.caller === "author") {
      status = { k: "grantedAuthor" };
    } else if (m.verdict.counted) {
      status = { k: "granted", n: m.opens };
    } else {
      status = { k: "grantedAgain", n: m.opens };
    }
    statusTone = "open";
  } else if (sealed) {
    status = { k: "locked", plain: sealed.plain, sealed: sealed.sealed.length };
  }

  let primary: PrimaryAction;
  if (m.beat === "lock") {
    primary = sealed ? { kind: "knock12" } : { kind: "lock" };
  } else if (m.beat === "knock") {
    primary = m.grants.includes(m.caller)
      ? { kind: "open" }
      : {
          kind: "knockCaller",
          isAuthor: m.caller === "author",
          walletBal: m.caller === "author" ? undefined : BAL[m.caller],
        };
  } else if (m.beat === "open") {
    primary = m.read ? { kind: "noRule" } : { kind: "open" };
  } else if (m.beat === "norule") {
    primary = m.team ? { kind: "toBreak" } : { kind: "noRule" };
  } else {
    primary = { kind: "make" };
  }

  return {
    stepIndex,
    ticketLook,
    ticketDimmed,
    ticketText,
    ticketHex: splitHexRows(hexBody),
    bars: deriveBars(sealed?.header ?? null),
    stamp,
    stampInServers,
    tray,
    locksClosed: Boolean(sealed),
    gateLine,
    gateTone,
    showOpens: Boolean(sealed),
    guardPoses,
    guardPieces,
    guardBubble,
    showNoRuleNotes: m.beat === "norule" && Boolean(m.team),
    peekText: m.beat === "norule" && m.team ? m.team.text : null,
    roster,
    statusTone,
    status,
    primary,
    hexHeader,
    hexBody,
    headerBytes: sealed?.header ?? null,
    bodyBytes: sealed?.sealed.length ?? 0,
    canKnockCaller: Boolean(sealed),
  };
}
