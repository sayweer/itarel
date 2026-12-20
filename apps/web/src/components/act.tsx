"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { MARK_PATH } from "./brand";
import { NOISE, noiseAt } from "./film/beats";
import { useFilm } from "./film/provider";

/*
  Açılış perdesi: ekrana sabitlenir. Solda kaydırdıkça kelime kelime aydınlanan metin, sağda binlerce
  parçacık. Film oynuyorsa (film/door.ts) parçacıklar üç boyutlu fedainin kendisidir: önce gürültüye
  dağılır, metin aydınlandıkça yeniden toplanır; bu bileşen yalnızca metni ve göstergeleri çizer. Film
  yoksa aşağıdaki iki boyutlu tuval aynı hikâyeyi anlatır: dağınık noktalar marka işaretini kurar, imleç
  yaklaşınca kaçar. "Hareketi azalt" açıksa işaret kurulu çizilir.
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
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const progress = useRef(0);
  /** Göstergeler ve aydınlanan kelimeler için, yüzde olarak. */
  const [pct, setPct] = useState(0);
  const words = tl.manifesto.split(" ");

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, -r.top / (r.height - window.innerHeight)));
      progress.current = p;
      setPct(Math.round(p * 100));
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

  // Metin, perdenin ilk %80'inde aydınlanır; son kısım kurulu işarete kalır.
  const lit = Math.ceil((Math.min(pct, 80) / 80) * words.length);
  // Gösterge: filmde parçacıkların gerçek dağınıklığı, iki boyutta ilerlemenin tersi.
  const film = mode !== "2d";
  const noise = film ? Math.round(noiseAt(pct / 100) * 100) : Math.max(0, 100 - Math.round(pct * 1.1));
  const open = film ? pct >= NOISE.formed * 100 : noise === 0;

  return (
    <section ref={root} data-chapter data-shot="noise" className="relative h-[280svh]">
      <div className={`sticky top-0 flex h-svh overflow-hidden ${film ? "items-start pt-24 lg:items-center lg:pt-0" : "items-center"}`}>
        {mode === "2d" && <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full opacity-35 lg:left-[42%] lg:w-[58%] lg:opacity-100" />}
        <dl aria-hidden className="absolute top-6 right-5 grid grid-cols-[auto_auto] gap-x-3 rounded-xl bg-paper/70 px-3 py-2 font-mono text-[12.5px] text-ink-3 backdrop-blur md:right-20">
          <dt className="text-right">{tl.hudNoise}</dt>
          <dd className="text-ink tabular-nums">{noise}%</dd>
          <dt className="text-right">{tl.hudDoor}</dt>
          <dd className={open ? "text-seal-text" : "text-ink"}>{open ? tl.hudOpen : tl.hudShut}</dd>
        </dl>
        <p className="relative mx-auto w-full max-w-[1440px] px-5 text-[clamp(1.75rem,4.4vw,4rem)] leading-[1.08] font-extrabold tracking-[-0.04em] md:px-20">
          <span className="block max-w-[17ch] lg:max-w-[15ch]">
            {words.map((word, i) => (
              <span key={i} className={`lit-word ${i < lit ? "on" : ""}`}>
                {word}{" "}
              </span>
            ))}
          </span>
        </p>
      </div>
    </section>
  );
}
