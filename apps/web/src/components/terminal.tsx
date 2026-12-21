"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { toCipher } from "./journey";

/*
  Deneme terminali: akışın tarayıcıda oynayan bir kum havuzu. Ziyaretçi `lock`, `open --as alice` gibi
  komutlar yazar; üstteki dosya görünümü aynı duruma bakar (düz metin, şifreli, açılmış). Bölüm ekrana
  girince kısa bir gösteri kendiliğinden yazılır; ziyaretçi klavyeye ya da bir komut düğmesine dokunduğu
  an gösteri durur. Ağa hiçbir şey gitmez.
*/
const WALLETS: Record<string, number> = { alice: 250, bob: 12 };
const CHIPS = ["lock", "open --as bob", "open --as alice", "cat shares/k1", "cat secret.txt", "reset"];
const DEMO = ["lock", "open --as bob", "open --as alice"];
const STEP = 420;
const SHARE_DATA = {
  k1: { server: 1, hash: "9f4a8c12e7b043d1…62c9" },
  k2: { server: 2, hash: "3b8e1f04a9c271d8…04e1" },
  k3: { server: 3, hash: "d40c6a91b25f803a…9a7e" },
} as const;

type ShareId = keyof typeof SHARE_DATA;
type Tab = "secret" | "rule" | ShareId;
type Line = { k: "in" | "out" | "ok" | "no"; s: string };

export function Terminal({ lang }: { lang: Lang }) {
  const t = dicts[lang];
  const tl = t.land;
  const tm = tl.term;
  const sample = t.tour.sample;
  const cipher = useMemo(() => toCipher(sample), [sample]);
  const root = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const touched = useRef(false);
  const busy = useRef(false);
  const lockedRef = useRef(false);
  const openedRef = useRef(false);
  const [lines, setLines] = useState<Line[]>([{ k: "out", s: tm.help }]);
  const [locked, setLocked] = useState(false);
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState("");
  const [tab, setTab] = useState<Tab>("secret");

  const shareState = (id: ShareId, isOpened: boolean) => {
    if (!isOpened) return tm.shareSealed;
    return id === "k3" ? tm.shareStandby : tm.shareReleased;
  };

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  /** Satırları aralıklı yazar; biterken `then` çalışır. Dönen değer toplam süre. */
  const emit = (seq: Line[], then?: () => void) => {
    busy.current = true;
    seq.forEach((l, i) => later(() => setLines((ls) => [...ls, l]), (i + 1) * STEP));
    later(() => {
      busy.current = false;
      then?.();
    }, seq.length * STEP + 60);
    return seq.length * STEP + 60;
  };

  const run = (raw: string) => {
    const shown = raw.trim();
    const cmd = shown.toLowerCase().replace(/\s+/g, " ");
    if (!cmd || busy.current) return 0;
    setLines((ls) => [...ls, { k: "in", s: shown }]);
    const isLocked = lockedRef.current;
    if (cmd === "help") return emit([{ k: "out", s: tm.help }]);
    if (cmd === "clear") {
      setLines([]);
      return 0;
    }
    if (cmd === "reset") {
      lockedRef.current = false;
      openedRef.current = false;
      setLocked(false);
      setOpened(false);
      setTab("secret");
      return emit([{ k: "out", s: tm.reset }]);
    }
    if (cmd === "ls") return emit([{ k: "out", s: isLocked ? "secret.enc  rule.json  shares/k1  shares/k2  shares/k3" : "secret.txt" }]);
    if (cmd.startsWith("cat")) {
      const shareMatch = cmd.match(/\b(?:shares\/)?(k[123])\b/);
      if (shareMatch) {
        const shareId = shareMatch[1] as ShareId;
        if (!isLocked) return emit([{ k: "no", s: tm.notLocked }]);
        setTab(shareId);
        const state = shareState(shareId, openedRef.current);
        return emit([{ k: openedRef.current && shareId !== "k3" ? "ok" : "out", s: tm.shareLine(`shares/${shareId}`, state) }]);
      }
      if (cmd.includes("rule")) return emit([isLocked ? { k: "out", s: '{ "holds": "XLM", "min": 100 }' } : { k: "no", s: tm.noRule }]);
      return emit([{ k: "out", s: isLocked ? cipher : sample }]);
    }
    if (cmd.startsWith("lock")) {
      if (isLocked) return emit([{ k: "no", s: tm.already }]);
      return emit([...tm.locking.map((s): Line => ({ k: "out", s })), { k: "ok", s: tm.locked }], () => {
        lockedRef.current = true;
        openedRef.current = false;
        setLocked(true);
        setOpened(false);
      });
    }
    if (cmd.startsWith("open")) {
      if (!isLocked) return emit([{ k: "no", s: tm.notLocked }]);
      const who = cmd.includes("bob") ? "bob" : "alice";
      const bal = WALLETS[who]!;
      const yes = bal >= 100;
      setTab("secret");
      return emit(
        [{ k: "out", s: tm.asking(who, bal) }, yes ? { k: "ok", s: tm.granted } : { k: "no", s: tm.refused }, ...(yes ? [{ k: "out", s: sample } as Line] : [])],
        () => {
          openedRef.current = yes;
          setOpened(yes);
        },
      );
    }
    return emit([{ k: "no", s: tm.unknown(shown) }]);
  };

  /** Ziyaretçinin ilk dokunuşu: gösteriyi durdur. */
  const takeOver = () => {
    if (touched.current) return;
    touched.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    busy.current = false;
    setValue("");
  };

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const play = (i: number) => {
      const cmd = DEMO[i];
      if (!cmd || touched.current) return;
      Array.from(cmd).forEach((_, c) => later(() => setValue(cmd.slice(0, c + 1)), 500 + c * 60));
      later(() => {
        setValue("");
        const took = run(cmd);
        later(() => play(i + 1), took + 900);
      }, 500 + cmd.length * 60 + 350);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        play(0);
      },
      { threshold: 0.45 },
    );
    io.observe(el);
    const pending = timers.current;
    return () => {
      io.disconnect();
      pending.forEach(clearTimeout);
    };
    // Gösteri bir kez kurulur; `run` yalnızca ref'lere ve kararlı metinlere dokunur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines]);

  const file = locked ? "secret.enc" : "secret.txt";
  const body =
    tab === "rule"
      ? locked
        ? '{\n  "any": [\n    { "holds": "XLM", "min": 100 }\n  ]\n}'
        : `// ${tm.noRule}`
      : tab === "k1" || tab === "k2" || tab === "k3"
        ? JSON.stringify(
            {
              server: tl.keyServer(SHARE_DATA[tab].server),
              threshold: "2-of-3 (BLS12-381)",
              share: SHARE_DATA[tab].hash,
              status: shareState(tab, opened),
            },
            null,
            2,
          )
        : opened || !locked
          ? sample
          : cipher;
  const files: { name: string; tab: Tab; on: boolean }[] = [
    { name: file, tab: "secret", on: true },
    { name: "rule.json", tab: "rule", on: locked },
    { name: "shares/k1", tab: "k1", on: locked },
    { name: "shares/k2", tab: "k2", on: locked },
    { name: "shares/k3", tab: "k3", on: locked },
  ];
  const tone = { in: "text-white", out: "text-white/60", ok: "text-sun", no: "text-pink" } as const;

  return (
    <section ref={root} id="sandbox" className="ground-cream scroll-mt-[84px] bg-cream text-ink">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-20 sm:py-28 md:px-20">
        <h2 className="display max-w-[16ch]">{tl.termTitle}</h2>
        <p className="mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.termLede}</p>

        <div className="mt-10 overflow-hidden rounded-[28px] border-2 border-black bg-black text-white shadow-[10px_10px_0_var(--orange)]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 border-b-2 border-white/15 px-4 py-3 sm:flex-nowrap">
            <span className="size-3 shrink-0 rounded-full bg-orange" />
            <span className="size-3 shrink-0 rounded-full bg-sun" />
            <span className="size-3 shrink-0 rounded-full bg-lilac" />
            <span className={`ml-auto shrink-0 rounded-full px-3 py-1 text-[12px] font-bold sm:order-last ${opened ? "bg-sun text-black" : locked ? "bg-orange text-white" : "bg-white/10 text-white/75"}`}>
              {opened ? t.tour.opened : locked ? t.tour.sealed : tm.plain}
            </span>
            <div className="flex w-full min-w-0 gap-1 overflow-x-auto font-mono text-[12.5px] font-bold sm:ml-2 sm:w-auto sm:flex-1">
              {(["secret", "rule", ...(locked ? (["k1", "k2", "k3"] as const) : [])] as Tab[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  disabled={k === "rule" && !locked}
                  className={`shrink-0 rounded-full px-3 py-1 transition-colors disabled:opacity-45 ${tab === k ? "bg-white text-black" : "text-white/75 hover:text-white"}`}
                >
                  {k === "secret" ? file : k === "rule" ? "rule.json" : k}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-[210px_minmax(0,1fr)]">
            <div className="hidden border-r-2 border-white/15 p-4 font-mono text-[13px] md:block">
              <p className="mb-2 text-white/40">{tm.files}</p>
              <ul className="space-y-1">
                {files.map((f) => (
                  <li key={f.name} className={`transition-[opacity,transform] duration-500 ${f.on ? "opacity-100" : "translate-x-2 opacity-0"}`}>
                    <button
                      type="button"
                      disabled={!f.on}
                      onClick={() => setTab(f.tab)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none ${f.tab === tab ? "bg-white/10 text-white" : "text-white/70"}`}
                    >
                      <span className={`size-2 rounded-full ${f.name.startsWith("shares") ? "bg-sun" : f.tab === "rule" ? "bg-lilac" : "bg-orange"}`} />
                      {f.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0">
              <pre className="h-36 overflow-y-auto border-b-2 border-white/15 p-4 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap sm:h-40 sm:text-[14px]">
                {body.split("\n").map((l, i) => (
                  <span key={i} className="flex gap-4">
                    <span className="w-4 shrink-0 text-right text-white/30 select-none">{i + 1}</span>
                    <span className={tab === "secret" && locked && !opened ? "text-white/55" : "text-white"}>{l}</span>
                  </span>
                ))}
              </pre>

              <div ref={log} className="h-52 overflow-y-auto p-4 font-mono text-[13px] leading-relaxed sm:h-60 sm:text-[14px]" aria-live="polite">
                {lines.map((l, i) => (
                  <p key={i} className={`break-words ${tone[l.k]}`}>
                    {l.k === "in" && <span className="text-orange">~/itarel › </span>}
                    {l.s}
                  </p>
                ))}
                <form
                  className="flex items-center"
                  onSubmit={(e) => {
                    e.preventDefault();
                    takeOver();
                    run(value);
                    setValue("");
                  }}
                >
                  <label htmlFor="term-in" className="shrink-0 text-orange">
                    ~/itarel ›&nbsp;
                  </label>
                  <input
                    id="term-in"
                    value={value}
                    onChange={(e) => {
                      takeOver();
                      setValue(e.target.value);
                    }}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 bg-transparent text-white caret-orange outline-none"
                  />
                </form>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t-2 border-white/15 px-4 py-3">
            <span className="hand mr-1 text-[1.375rem] text-sun">{tl.termTry}</span>
            {CHIPS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  takeOver();
                  run(c);
                }}
                className="rounded-full border-2 border-white/25 px-3 py-1 font-mono text-[12.5px] font-bold text-white transition-[background-color,color,border-color,transform] duration-150 hover:border-white hover:bg-white hover:text-black active:scale-[0.96]"
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
