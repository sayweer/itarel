"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { filmRects, useStory } from "./film/story";
import { Guardian } from "./guardian";

/*
  Son perde: telefondaki davetiye ekrandan çıkıp bir karta dönüşür ve tur ürüne bağlanır. Kart, filmin
  bildirdiği yerden (telefondaki turuncu bant, film/story.ts `filmRects`) ekranın ortasına uçar; `flight`
  (0 → 1) kaydırmayla sürülür, geri kaydırınca kart telefona döner. Yerine oturunca ziyaretçinindir:
  sürükleyip çevirebilir, başlığını yazabilir, kuralını dört hazır kuraldan seçebilir. Düğme oluşturma
  ekranını aynı başlık ve kuralla açar (create-form.tsx `tpl`, `note`, `min`). İlk kural ziyaretçinin
  kapıda seçtiği eşiği taşır. "Hareketi azalt" açıksa kart uçmaz, yerinde durur; çevirme düğmesi yine çalışır.
*/
export const CARD_KINDS = ["holders", "wallets", "capsule", "expiring"] as const;
const SKIN = ["ground ground-orange", "bg-lilac text-black", "bg-sun text-black", "bg-blue text-white"] as const;
const MARK = ["text-cream", "text-black", "text-black", "text-white"] as const;
const ease = (v: number) => 1 - (1 - v) ** 3;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function InviteCard({ lang, flight, live, onLeave }: { lang: Lang; flight: RefObject<number>; live: boolean; onLeave: () => void }) {
  const t = dicts[lang];
  const c = t.land.card;
  const { min } = useStory();
  const [kind, setKind] = useState(0);
  /** Ziyaretçi başlığı kendi yazdıysa o; yazmadıysa seçili kuralın örnek başlığı. */
  const [custom, setCustom] = useState<string | null>(null);
  const name = custom ?? c.names[kind]!;
  const slot = useRef<HTMLDivElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  /** Kartın dönüşü (derece): `to` hedef, döngü ona yaylanır. */
  const turn = useRef({ x: 0, y: 0, tx: 0, ty: 0, drag: false, sx: 0, sy: 0, bx: 0, by: 0 });

  useEffect(() => {
    const box = slot.current;
    const mover = fly.current;
    const face = card.current;
    if (!box || !mover || !face) return;
    const r = turn.current;
    /** "Hareketi azalt": kart uçmaz ve salınmaz, hedef açıya doğrudan geçer. */
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let seen = false;
    let cur = flight.current;
    let prev = performance.now();
    const frame = (now: number) => {
      raf = seen ? requestAnimationFrame(frame) : 0;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      cur = still ? 1 : cur + (flight.current - cur) * (1 - Math.exp(-dt * 9));
      const e = ease(cur);
      // Uçuş: bandın o anki yerinden kartın kendi yerine. Film yoksa kart aşağıdan, küçük gelir.
      const rest = box.getBoundingClientRect();
      const from = filmRects.band ?? { x: rest.x + rest.width * 0.3, y: window.innerHeight * 0.82, w: rest.width * 0.4, h: rest.height * 0.4 };
      const tx = lerp(from.x + from.w / 2 - (rest.x + rest.width / 2), 0, e);
      const ty = lerp(from.y + from.h / 2 - (rest.y + rest.height / 2), 0, e);
      mover.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${lerp(Math.max(0.05, from.w / rest.width), 1, e).toFixed(4)})`;
      mover.style.opacity = Math.min(1, cur / 0.1).toFixed(3);
      mover.style.visibility = cur < 0.004 ? "hidden" : "visible";
      // Dönüş: sürüklerken eli izler, bırakınca en yakın yüze yaylanır; boştayken hafifçe salınır.
      const k = still ? 1 : 1 - Math.exp(-dt * (r.drag ? 30 : 7));
      r.x += (r.tx - r.x) * k;
      r.y += (r.ty - r.y) * k;
      const idle = r.drag || still ? 0 : e;
      const rx = r.x + Math.sin(now / 1700) * 2.5 * idle;
      const ry = r.y + Math.sin(now / 2300) * 5 * idle - (1 - e) * 24;
      face.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    };
    const io = new IntersectionObserver(([en]) => {
      seen = !!en?.isIntersecting;
      if (seen && !raf) {
        prev = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(box);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [flight]);

  const down = (e: React.PointerEvent) => {
    if (e.target instanceof Element && e.target.closest("textarea, button, a")) return;
    const r = turn.current;
    r.drag = true;
    r.sx = e.clientX;
    r.sy = e.clientY;
    r.bx = r.tx;
    r.by = r.ty;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const r = turn.current;
    if (!r.drag) return;
    r.ty = r.by + (e.clientX - r.sx) * 0.55;
    r.tx = Math.max(-28, Math.min(28, r.bx - (e.clientY - r.sy) * 0.3));
  };
  const up = () => {
    const r = turn.current;
    if (!r.drag) return;
    r.drag = false;
    r.tx = 0;
    r.ty = Math.round(r.ty / 180) * 180;
  };
  const flip = () => {
    turn.current.ty += 180;
  };
  const pick = (i: number) => {
    if (i === kind) return;
    setKind(i);
    // Kural değişince kart bir tur atıp ön yüzüne döner: yeni kural ve rengi orada görünür.
    turn.current.ty = (Math.round(turn.current.ty / 360) + 1) * 360;
  };

  const rule = c.rules(min)[kind]!;
  const href = `/app?tpl=${CARD_KINDS[kind]}&note=${encodeURIComponent(name.trim())}${kind === 0 ? `&min=${min}` : ""}#lock`;
  const faceBox = "absolute inset-0 overflow-hidden rounded-[clamp(20px,2.4vw,30px)] shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)] [backface-visibility:hidden] transition-colors duration-500";

  return (
    <div data-card inert={!live} className="flex flex-col items-center gap-5 [@media(max-height:560px)]:flex-row [@media(max-height:560px)]:gap-8">
      <div ref={slot} className="aspect-[1.54] w-[min(86vw,440px)] lg:w-[clamp(420px,34vw,500px)] shrink-0 [perspective:1400px] [@media(max-height:560px)]:w-[min(44vw,62svh)]">
        <div ref={fly} className="size-full will-change-transform motion-reduce:visible! motion-reduce:transform-none! motion-reduce:opacity-100!" style={{ opacity: 0, visibility: "hidden" }}>
          <div ref={card} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="relative size-full cursor-grab touch-pan-y select-none [transform-style:preserve-3d] active:cursor-grabbing">
            {/* Ön yüz: telefondaki bandın büyümüş hâli. */}
            <div className={`${faceBox} ${SKIN[kind]} flex flex-col p-[6%]`}>
              <span className="font-mono text-[clamp(0.6875rem,1vw,0.8125rem)] font-semibold opacity-80">itarel.xyz/l/7Qk2…</span>
              <label className="mt-[3%] block">
                <span className="sr-only">{c.name}</span>
                <textarea
                  value={name}
                  rows={2}
                  maxLength={44}
                  spellCheck={false}
                  onChange={(e) => setCustom(e.target.value.replace(/\n/g, " "))}
                  className="block w-[72%] resize-none rounded-lg bg-transparent text-[clamp(1.375rem,2.7vw,2.375rem)] leading-[1.02] font-extrabold tracking-[-0.035em] text-current outline-offset-4 placeholder:text-current/50 hover:bg-black/10 focus:bg-black/10"
                  placeholder={c.name}
                />
              </label>
              <span className="relative z-10 mt-auto flex w-fit max-w-[64%] items-center gap-2 rounded-full bg-black px-[0.9em] py-[0.45em] text-[clamp(0.75rem,1.05vw,0.9375rem)] leading-tight font-bold text-white">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-sun" />
                {rule}
              </span>
              <Guardian className={`pointer-events-none absolute right-[4%] -bottom-[9%] h-[58%] w-auto ${MARK[kind]}`} />
            </div>
            {/* Arka yüz */}
            <div className={`${faceBox} flex flex-col justify-between border-2 border-rule-strong bg-paper-2 p-[7%] text-ink [transform:rotateY(180deg)]`}>
              <p className="max-w-[20ch] text-[clamp(1.0625rem,1.9vw,1.625rem)] leading-[1.15] font-extrabold tracking-[-0.025em]">{c.back}</p>
              <p className="flex items-center justify-between gap-4 font-mono text-[clamp(0.6875rem,1vw,0.8125rem)] font-semibold text-ink-3">
                <span>{c.rule}</span>
                <span className="text-right text-sun">{rule}</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className={`flex flex-col items-center gap-4 transition-[opacity,translate] duration-500 ease-out-expo motion-reduce:translate-y-0! motion-reduce:opacity-100! ${live ? "" : "translate-y-4 opacity-0"}`}>
        <div role="group" aria-label={c.rule} className="flex max-w-[min(92vw,42rem)] flex-wrap justify-center gap-1.5">
          {CARD_KINDS.map((k, i) => (
            <button key={k} type="button" aria-pressed={i === kind} onClick={() => pick(i)} className={`h-10 rounded-full px-4 text-[14px] font-bold whitespace-nowrap transition-[background-color,color,scale] duration-150 active:scale-95 ${i === kind ? "bg-ink text-paper" : "bg-paper-2 text-ink-2 hover:text-ink"}`}>
              {t.templates[k].label}
            </button>
          ))}
          <button type="button" onClick={flip} aria-label={c.flip} title={c.flip} className="grid size-10 place-items-center rounded-full bg-paper-2 text-ink-2 transition-[color,scale] duration-150 hover:text-ink active:scale-95">
            <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
            </svg>
          </button>
        </div>
        <p className="text-center text-[13px] font-semibold text-ink-3 [@media(max-height:700px)]:hidden">{c.hint}</p>
        <Link href={href} onClick={onLeave} className="inline-flex h-14 items-center gap-2 rounded-full bg-seal px-8 text-[1.0625rem] font-bold whitespace-nowrap text-seal-ink transition-[background-color,color,scale] duration-150 hover:bg-white hover:text-black active:scale-[0.97]">
          {c.cta}
          <span aria-hidden>↗</span>
        </Link>
      </div>
    </div>
  );
}
