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
const CHIPS = ["lock", "open --as bob", "open --as alice", "cat secret.txt", "reset"];
const DEMO = ["lock", "open --as bob", "open --as alice"];
const STEP = 420;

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
  const [lines, setLines] = useState<Line[]>([{ k: "out", s: tm.help }]);
  const [locked, setLocked] = useState(false);
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState("");
  const [tab, setTab] = useState<"secret" | "rule">("secret");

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
      setLocked(false);
      setOpened(false);
      setTab("secret");
      return emit([{ k: "out", s: tm.reset }]);
    }
    if (cmd === "ls") return emit([{ k: "out", s: isLocked ? "secret.enc  rule.json  shares/k1  shares/k2  shares/k3" : "secret.txt" }]);
    if (cmd.startsWith("cat")) {
      if (cmd.includes("rule")) return emit([isLocked ? { k: "out", s: '{ "holds": "USDC", "min": 100 }' } : { k: "no", s: tm.noRule }]);
      return emit([{ k: "out", s: isLocked ? cipher : sample }]);
    }
    if (cmd.startsWith("lock")) {
      if (isLocked) return emit([{ k: "no", s: tm.already }]);
      return emit([...tm.locking.map((s): Line => ({ k: "out", s })), { k: "ok", s: tm.locked }], () => {
        lockedRef.current = true;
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
        () => setOpened(yes),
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
  const body = tab === "rule" ? (locked ? '{\n  "any": [\n    { "holds": "USDC", "min": 100 }\n  ]\n}' : `// ${tm.noRule}`) : opened || !locked ? sample : cipher;
  const files: { name: string; tab?: "secret" | "rule"; on: boolean }[] = [
    { name: file, tab: "secret", on: true },
    { name: "rule.json", tab: "rule", on: locked },
    { name: "shares/k1", on: locked },
    { name: "shares/k2", on: locked },
    { name: "shares/k3", on: locked },
  ];
  const tone = { in: "text-white", out: "text-white/60", ok: "text-sun", no: "text-pink" } as const;

  return (
    <section ref={root} data-chapter className="ground ground-cream bg-paper text-ink">
      <div className="mx-auto w-full max-w-[1440px] px-5 py-20 sm:py-28 md:px-20">
        <h2 className="display max-w-[16ch]">{tl.termTitle}</h2>
        <p className="mt-5 max-w-[52ch] text-[1.1875rem] leading-relaxed text-ink-2">{tl.termLede}</p>

        <div className="mt-10 overflow-hidden rounded-[28px] border-2 border-black bg-black text-white shadow-[10px_10px_0_var(--orange)]">
          <div className="flex items-center gap-2 border-b-2 border-white/15 px-4 py-3">
            <span className="size-3 rounded-full bg-orange" />
            <span className="size-3 rounded-full bg-sun" />
            <span className="size-3 rounded-full bg-lilac" />
            <div className="ml-3 flex gap-1 font-mono text-[12.5px] font-bold">
              {(["secret", "rule"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setTab(k)} disabled={k === "rule" && !locked} className={`rounded-full px-3 py-1 transition-colors disabled:opacity-30 ${tab === k ? "bg-white text-black" : "text-white/60 hover:text-white"}`}>
                  {k === "secret" ? file : "rule.json"}
                </button>
              ))}
            </div>
            <span className={`ml-auto rounded-full px-3 py-1 text-[12px] font-bold ${opened ? "bg-sun text-black" : locked ? "bg-orange text-white" : "bg-white/10 text-white/60"}`}>
              {opened ? t.tour.opened : locked ? t.tour.sealed : "plain"}
            </span>
          </div>

          <div className="grid md:grid-cols-[210px_minmax(0,1fr)]">
            <div className="hidden border-r-2 border-white/15 p-4 font-mono text-[13px] md:block">
              <p className="mb-2 text-white/40">{tm.files}</p>
              <ul className="space-y-1">
                {files.map((f) => (
                  <li key={f.name} className={`transition-[opacity,transform] duration-500 ${f.on ? "opacity-100" : "translate-x-2 opacity-0"}`}>
                    <button type="button" disabled={!f.tab || !f.on} onClick={() => f.tab && setTab(f.tab)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left ${f.tab === tab ? "bg-white/10 text-white" : "text-white/60"}`}>
                      <span className={`size-2 rounded-full ${f.name.startsWith("shares") ? "bg-sun" : f.tab === "rule" ? "bg-lilac" : "bg-orange"}`} />
                      {f.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0">
              <pre className="h-36 overflow-hidden border-b-2 border-white/15 p-4 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap sm:h-40 sm:text-[14px]">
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
