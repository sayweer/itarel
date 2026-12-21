"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { MARK_PATH } from "./brand";
import { useFilm } from "./film/provider";
import { storyOk, useStory } from "./film/story";

/*
  Fikir perdesi: ekrana sabitlenir. Solda sırayla beliren üç kısa cümle, sağda binlerce parçacık.
  Cümleler ziyaretçinin kapıdaki seçimini taşır (film/story.ts): ikincisi cüzdanının girip girmediğini,
  üçüncüsü koyduğu kuralı söyler.
  Film oynuyorsa (film/door.ts) parçacıklar üç boyutlu fedainin kendisidir: ilk cümlede gürültüye
  dağılır, ikincide toplanmaya başlar, üçüncüde tamamlanır ve kapı aydınlanır; bu bileşen yalnızca
  metni çizer. Film yoksa aşağıdaki iki boyutlu tuval aynı hikâyeyi anlatır: dağınık noktalar marka
  işaretini kurar, imleç yaklaşınca kaçar. "Hareketi azalt" açıksa perde sabitlenmez: üç cümle alt alta
  durur, işaret kurulu çizilir.
*/
interface Dot {
  /** Evdeki yer: işaretin içinde, 0..1. */
  hx: number;
  hy: number;
  /** Dağınıkken yer, 0..1. */
  sx: number;
  sy: number;
  /** İmleçten kaçış. */
  ox: number;
  oy: number;
  delay: number;
  seed: number;
}

const ease = (t: number) => 1 - (1 - t) ** 3;

export function Act({ lang }: { lang: Lang }) {
  const tl = dicts[lang].land;
  const mode = useFilm();
  const story = useStory();
  const lines = tl.manifesto(story.min, story.bal, storyOk(story));
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  /** Hangi cümle ekranda: 0, 1, 2. */
  const [said, setSaid] = useState(0);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.max(0, Math.min(1, -r.top / (r.height - vh)));
      progress.current = p;
      setSaid(p < 0.3 ? 0 : p < 0.68 ? 1 : 2);
      if (veil.current) {
        const hi = vh * 0.16;
        const lo = -vh * 0.04;
        const op = Math.max(0, Math.min(1, (r.top - lo) / (hi - lo)));
        veil.current.style.opacity = op.toFixed(3);
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (mode !== "2d" || !cv || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // İşareti küçük bir tuvale boyayıp dolu piksellerden parçacık evleri çıkar.
    const W = 128;
    const H = 121;
    const off = document.createElement("canvas");
    off.width = W;
    off.height = H;
    const octx = off.getContext("2d")!;
    octx.scale(W / 256, H / 242);
    octx.fill(new Path2D(MARK_PATH), "evenodd");
    const px = octx.getImageData(0, 0, W, H).data;
    const dots: Dot[] = [];
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        if (px[(y * W + x) * 4 + 3]! < 128) continue;
        dots.push({ hx: x / W, hy: y / H, sx: Math.random(), sy: Math.random(), ox: 0, oy: 0, delay: Math.random() * 0.45, seed: Math.random() * 6.28 });
      }
    }

    let w = 0;
    let h = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const pointer = { x: -999, y: -999 };
    let raf = 0;
    let visible = true;
    const draw = (now: number) => {
      raf = 0;
      const p = reduced ? 1 : progress.current;
      ctx.clearRect(0, 0, w, h);
      // İşaret, tuvalin ortasında, kısa kenarın %78'i.
      const mh = Math.min(h, w * (242 / 256)) * 0.78;
      const mw = mh * (256 / 242);
      const mx = (w - mw) / 2;
      const my = (h - mh) / 2;
      const size = Math.max(1.6, mw / 150);
      for (const d of dots) {
        const k = ease(Math.max(0, Math.min(1, (p - d.delay) / 0.5)));
        // Dağınıkken hafifçe titrer; yerine oturdukça durulur.
        const wob = (1 - k) * 14;
        const x = (d.sx * w) * (1 - k) + (mx + d.hx * mw) * k + Math.sin(now / 900 + d.seed) * wob;
        const y = (d.sy * h) * (1 - k) + (my + d.hy * mh) * k + Math.cos(now / 1100 + d.seed) * wob;
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const dist = Math.hypot(dx, dy);
        const push = dist < 110 ? (1 - dist / 110) * 46 : 0;
        d.ox += ((dist ? (dx / dist) * push : 0) - d.ox) * 0.14;
        d.oy += ((dist ? (dy / dist) * push : 0) - d.oy) * 0.14;
        ctx.fillStyle = k > 0.98 ? "#f26b3f" : k > 0.5 ? "#f5f0e8" : "#6f6a62";
        ctx.fillRect(x + d.ox, y + d.oy, size, size);
      }
      if (!reduced && visible) raf = requestAnimationFrame(draw);
    };
    const start = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    start();
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) start();
    });
    io.observe(cv);
    const ro = new ResizeObserver(() => {
      resize();
      start();
    });
    ro.observe(cv);
    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [mode]);

  const film = mode !== "2d";

  return (
    <section ref={root} id="story" data-chapter data-shot="noise" className="relative h-[230svh] motion-reduce:h-auto">
      <div className={`sticky top-0 flex h-svh overflow-hidden motion-reduce:static motion-reduce:h-auto motion-reduce:py-[14svh] ${film ? "items-start pt-[14svh] lg:items-center lg:pt-0" : "items-center"}`}>
        {film && <div ref={veil} aria-hidden className="pointer-events-none absolute inset-0 -z-[1] bg-[#0e0e10]" style={{ opacity: 1 }} />}
        {mode === "2d" && <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full opacity-35 lg:left-[42%] lg:w-[58%] lg:opacity-100" />}
        <div className="relative mx-auto w-full max-w-[1440px] px-5 md:px-20">
          <div className="relative h-[3.2em] text-[clamp(2.25rem,6.4vw,6.25rem)] leading-[0.95] font-extrabold tracking-[-0.05em] motion-reduce:h-auto motion-reduce:space-y-[0.45em] motion-reduce:text-[clamp(1.875rem,4.2vw,3.75rem)] lg:max-w-[52%]">
            {lines.map((line, i) => (
              <p key={i} className={`say absolute inset-x-0 top-0 max-w-[11ch] text-balance motion-reduce:static motion-reduce:max-w-none motion-reduce:translate-y-0! lg:top-1/2 lg:-translate-y-1/2 ${i === said ? "on" : i < said ? "past" : ""}`}>
                {line.split(" ").map((word, w) => (
                  <span key={w} className="inline-block overflow-hidden pb-[0.12em] align-top">
                    <span className="say-word inline-block" style={{ transitionDelay: `${w * 55}ms` }}>
                      {word}&nbsp;
                    </span>
                  </span>
                ))}
              </p>
            ))}
          </div>
          <ol aria-hidden className="mt-6 flex gap-2 motion-reduce:hidden lg:mt-10">
            {lines.map((_, i) => (
              <li key={i} className={`h-1 rounded-full transition-[width,background-color] duration-500 ${i === said ? "w-12 bg-orange" : "w-4 bg-rule-strong"}`} />
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
