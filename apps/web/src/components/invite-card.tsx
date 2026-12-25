"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { CARD_HOLD } from "./film/beats";
import { filmRects, useStory } from "./film/story";
import { Guardian } from "./guardian";

/*
  Son perde: telefondaki davetiye ekrandan çıkıp bir karta dönüşür ve tur ürüne bağlanır. Kart, filmin
  bildirdiği dörtgenin (telefondaki turuncu bant, film/story.ts `filmRects`) tam üstünde, onunla aynı
  perspektifte belirir; köşeleri oradan ekranın ortasındaki yerine süzülür. O sırada kamera telefonda
  bekler (film/beats.ts `CARD_HOLD`), sonra kart kaynağını dondurur: kadraj dönerken yolu eğrilmez. `flight`
  (0 → 1) kaydırmayla sürülür, geri kaydırınca kart telefona döner. Yerine oturunca ziyaretçinindir:
  sürükleyip çevirebilir, başlığını yazabilir, ne göndereceğini dört örnekten seçebilir. Düğme oluşturma
  ekranını aynı başlık ve kuralla açar (create-form.tsx `tpl`, `min`, `days`, `note`). İlk örnek ziyaretçinin
  kapıda seçtiği eşiği taşır. "Hareketi azalt" açıksa kart uçmaz, yerinde durur; çevirme düğmesi yine çalışır.
*/
const SKIN = ["ground ground-orange", "bg-lilac text-black", "bg-sun text-black", "bg-blue text-white"] as const;
const MARK = ["text-cream", "text-black", "text-black", "text-white"] as const;
/** Kalkış ve konuş yumuşak, yol hızlı. */
const ease = (v: number) => v * v * (3 - 2 * v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** w × h boyundaki kutuyu (sol üst köşesi başlangıç) verilen dörtgene oturtan dönüşüm. Köşeler: sol üst,
    sağ üst, sağ alt, sol alt. */
function warp(w: number, h: number, q: number[]) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q as [number, number, number, number, number, number, number, number];
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-6;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const k = (dx1 * dy3 - dx3 * dy1) / den;
  const m = [(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1];
  return `matrix3d(${m.map((v) => +v.toFixed(6)).join(",")})`;
}

export function InviteCard({ lang, flight, live }: { lang: Lang; flight: RefObject<number>; live: boolean }) {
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
    /** Uçuşun kaynağı: bandın köşeleri, ölçüldükleri ekran boyuyla. */
    let src: { q: number[]; at: string } | null = null;
    const q = new Array<number>(8);
    const frame = (now: number) => {
      raf = seen ? requestAnimationFrame(frame) : 0;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      cur = still ? 1 : cur + (flight.current - cur) * (1 - Math.exp(-dt * 9));
      const e = ease(cur);
      // Kaynak: kamera telefonda beklerken bandın canlı yeri; kamera dönmeye başlayınca son ölçüm tutulur.
      const rest = box.getBoundingClientRect();
      const at = `${window.innerWidth}x${window.innerHeight}`;
      const band = filmRects.band;
      if (band && (flight.current <= CARD_HOLD || src?.at !== at)) src = { q: band.slice(), at };
      if (cur > 0.9995) mover.style.transform = "none";
      else {
        // Film yoksa kart aşağıdan, küçük gelir.
        const from = src?.at === at ? src.q : null;
        const lift = Math.sin(e * Math.PI) * rest.height * 0.1;
        for (let i = 0; i < 4; i++) {
          const rx = i === 1 || i === 2 ? rest.width : 0;
          const ry = i > 1 ? rest.height : 0;
          q[i * 2] = lerp(from ? from[i * 2]! - rest.x : rest.width * 0.3 + rx * 0.4, rx, e);
          q[i * 2 + 1] = lerp(from ? from[i * 2 + 1]! - rest.y : window.innerHeight * 0.82 - rest.y + ry * 0.4, ry, e) - lift;
        }
        mover.style.transform = warp(rest.width, rest.height, q);
      }
      mover.style.opacity = Math.min(1, cur / 0.04).toFixed(3);
      mover.style.visibility = cur < 0.004 ? "hidden" : "visible";
      // Dönüş: sürüklerken eli izler, bırakınca en yakın yüze yaylanır; boştayken hafifçe salınır.
      const k = still ? 1 : 1 - Math.exp(-dt * (r.drag ? 30 : 7));
      r.x += (r.tx - r.x) * k;
      r.y += (r.ty - r.y) * k;
      const idle = r.drag || still ? 0 : e;
      const rx = r.x + Math.sin(now / 1700) * 2.5 * idle;
      const ry = r.y + Math.sin(now / 2300) * 5 * idle;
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
  /** `land.card.kinds` sırasıyla: erken haber, kayıt, ekip notu, oylama taslağı. */
  const preset = [`tpl=holders&min=${min}`, "tpl=holders", "tpl=wallets", "tpl=holders&days=7"][kind]!;
  const href = `/app?${preset}&note=${encodeURIComponent(name.trim())}#lock`;
  const faceBox = "absolute inset-0 overflow-hidden rounded-[clamp(20px,2.4vw,30px)] shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)] [backface-visibility:hidden] transition-colors duration-500";

  return (
    <div data-card inert={!live} className="flex flex-col items-center gap-5 [@media(max-height:560px)]:flex-row [@media(max-height:560px)]:gap-8">
      <div ref={slot} className="aspect-[1.54] w-[min(86vw,440px)] lg:w-[clamp(420px,34vw,500px)] shrink-0 [@media(max-height:560px)]:w-[min(44vw,62svh)]">
        <div ref={fly} className="size-full origin-top-left will-change-transform [perspective:1400px] motion-reduce:visible! motion-reduce:transform-none! motion-reduce:opacity-100!" style={{ opacity: 0, visibility: "hidden" }}>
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
          {c.kinds.map((label, i) => (
            <button key={label} type="button" aria-pressed={i === kind} onClick={() => pick(i)} className={`h-10 rounded-full px-4 text-[14px] font-bold whitespace-nowrap transition-[background-color,color,scale] duration-150 active:scale-95 ${i === kind ? "bg-ink text-paper" : "bg-paper-2 text-ink-2 hover:text-ink"}`}>
              {label}
            </button>
          ))}
          <button type="button" onClick={flip} aria-label={c.flip} title={c.flip} className="grid size-10 place-items-center rounded-full bg-paper-2 text-ink-2 transition-[color,scale] duration-150 hover:text-ink active:scale-95">
            <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
            </svg>
          </button>
        </div>
        <p className="text-center text-[13px] font-semibold text-ink-3 [@media(max-height:700px)]:hidden">{c.hint}</p>
        <Link href={href} className="inline-flex h-14 items-center gap-2 rounded-full bg-seal px-8 text-[1.0625rem] font-bold whitespace-nowrap text-seal-ink transition-[background-color,color,scale] duration-150 hover:bg-white hover:text-black active:scale-[0.97]">
          {c.cta}
          <span aria-hidden>↗</span>
        </Link>
      </div>
    </div>
  );
}
