"use client";

import { useCallback, useEffect, useRef } from "react";

/*
  Olay ufku: merkezde küçük bir beyaz cüce, çevresinde eğik bir yığılma diski döner. Diskin arka
  yarısı yıldızın arkasında, ön yarısı önünde çizilir. Yakın parçacıklar
  Kepler'e göre daha hızlı döner, bize yaklaşan taraf biraz daha parlak görünür.
  Ekran dışındayken, sekme gizliyken ve "hareketi azalt" açıkken çizim durur (ya da tek kare çizilir).
*/

type Loop = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, anchor?: Anchor) => void;
type Ref<T> = React.RefObject<T | null>;

/**
 * Tuvali boyutlandırır, görünür olduğu sürece her karede `draw` çağırır. `anchor` verilirse o
 * öğenin tuvale göre merkezi ve yarı genişliği her karede ölçülüp `draw`a geçirilir (gizliyse çizilmez).
 */
function useCanvasLoop(ref: Ref<HTMLCanvasElement>, draw: Loop, anchor?: Ref<HTMLElement>) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let visible = true;
    const start = performance.now();
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (still) frame(start + 4000);
    };
    const frame = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      let a: Anchor | undefined;
      if (anchor) {
        const r = anchor.current?.getBoundingClientRect();
        if (!r || r.width === 0) return;
        const c = canvas.getBoundingClientRect();
        a = { x: r.left - c.left + r.width / 2, y: r.top - c.top + r.height / 2, unit: r.width / 2 };
      }
      draw(ctx, w, h, (now - start) / 1000, a);
    };
    const tick = (now: number) => {
      frame(now);
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!still && visible && document.visibilityState === "visible") raf = requestAnimationFrame(tick);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e?.isIntersecting ?? true;
      run();
    });
    io.observe(canvas);
    document.addEventListener("visibilitychange", run);
    resize();
    run();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, [ref, draw, anchor]);
}

interface Particle {
  a: number;
  r: number;
  size: number;
  glow: number;
  hue: number;
}

const TILT = 0.24;
/** Diskin iç kenarı ve genişliği (birim: alanın yarı genişliği). */
const INNER = 0.36;
const SPREAD = 1.55;
/** Beyaz cücenin yarıçapı. */
const STAR = 0.075;
const PARTICLES: Particle[] = (() => {
  // Sabit tohumlu üreteç: sunucu ve istemci aynı diski görür, her yüklemede aynı görünür.
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 2600 }, () => {
    const u = rnd();
    return { a: rnd() * Math.PI * 2, r: INNER + Math.pow(u, 1.6) * SPREAD, size: 0.4 + rnd() * 1.1, glow: 0.35 + rnd() * 0.65, hue: rnd() };
  });
})();

/** Diskin bir yarısını çizer. `half`: "back" yıldızın arkasında (üst yarı), "front" önünde (alt yarı). */
function drawDisk(ctx: CanvasRenderingContext2D, w: number, cx: number, cy: number, unit: number, t: number, half: "back" | "front") {
  // Işık bandı: diskin yumuşak parıltısı. Yalnızca bu yarının (üst/alt) bölgesine çizilir.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, half === "back" ? 0 : cy, w, cy);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.scale(1, TILT);
  const band = ctx.createRadialGradient(0, 0, unit * INNER, 0, 0, unit * (INNER + SPREAD));
  band.addColorStop(0, "rgba(245,243,238,0)");
  band.addColorStop(0.07, "rgba(245,243,238,0.2)");
  band.addColorStop(0.22, "rgba(143,176,236,0.11)");
  band.addColorStop(0.55, "rgba(59,108,196,0.05)");
  band.addColorStop(1, "rgba(59,108,196,0)");
  ctx.fillStyle = band;
  ctx.globalAlpha = half === "front" ? 0.5 : 1;
  ctx.beginPath();
  ctx.arc(0, 0, unit * (INNER + SPREAD), 0, Math.PI * 2);
  ctx.arc(0, 0, unit * INNER, 0, Math.PI * 2, true);
  ctx.fill();
  ctx.restore();
  ctx.globalCompositeOperation = "lighter";
  for (const p of PARTICLES) {
    const a = p.a + t * (0.05 / Math.pow(p.r, 1.5));
    const sin = Math.sin(a);
    if ((half === "back") !== sin < 0) continue;
    const cos = Math.cos(a);
    const r = p.r * unit;
    const x = cx + r * cos;
    const y = cy + r * sin * TILT;
    // Yakın halka sıcak (krem), dış halka soğuk (mavi); yaklaşan taraf (cos > 0) daha parlak.
    const heat = Math.max(0, 1 - (p.r - INNER) / SPREAD);
    const alpha = Math.min(1, p.glow * (0.3 + 0.9 * heat) * (0.7 + 0.4 * cos));
    const blue = p.hue < 0.55 || heat < 0.4;
    ctx.fillStyle = blue ? `rgba(143,176,236,${alpha})` : `rgba(245,243,238,${alpha})`;
    ctx.fillRect(x, y, p.size, p.size);
  }
  // Beyaz cüce: arka yarıdan sonra çizilir, diskin uzak tarafını örter; ön yarı onun önünden geçer.
  if (half === "back") drawStar(ctx, cx, cy, unit, t);
  ctx.globalCompositeOperation = "source-over";
}

/** Küçük, sıcak-beyaz bir çekirdek ve çok hafif nefes alan soğuk mavi bir hale. */
function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, unit: number, t: number) {
  const breathe = 1 + 0.04 * Math.sin(t * 1.2);
  ctx.globalCompositeOperation = "lighter";
  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, unit * 0.75 * breathe);
  halo.addColorStop(0, "rgba(143,176,236,0.32)");
  halo.addColorStop(0.25, "rgba(59,108,196,0.12)");
  halo.addColorStop(1, "rgba(59,108,196,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(cx - unit, cy - unit, unit * 2, unit * 2);
  ctx.globalCompositeOperation = "source-over";
  const r = unit * STAR;
  const core = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 0, cx, cy, r);
  core.addColorStop(0, "#ffffff");
  core.addColorStop(0.6, "#f5f3ee");
  core.addColorStop(1, "#c4d5f5");
  ctx.fillStyle = core;
  ctx.shadowColor = "rgba(196,213,245,0.9)";
  ctx.shadowBlur = r * 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

interface Anchor {
  x: number;
  y: number;
  unit: number;
}

const drawBack: Loop = (ctx, w, _h, t, a) => a && drawDisk(ctx, w, a.x, a.y, a.unit, t, "back");
const drawFront: Loop = (ctx, w, _h, t, a) => a && drawDisk(ctx, w, a.x, a.y, a.unit, t, "front");

/**
 * Beyaz cüce ve diski. `className` diskin oturduğu boş alanı belirler (merkezi ve yarı genişliği her
 * karede ölçülür). Disk, hero boyunca uzanan iki tuvale çizilir: arka yarı yıldızın arkasında, ön yarı
 * önünde. Tuvaller ekran genişliğinde olduğundan disk sayfayı yana taşırmaz. En yakın konumlu ata
 * (hero) tuvallerin kutusudur.
 */
export function Horizon({ className = "" }: { className?: string }) {
  const target = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  useCanvasLoop(back, drawBack, target);
  useCanvasLoop(front, drawFront, target);
  const bleed = "pointer-events-none absolute inset-y-0 left-[calc(50%-50vw)] h-full w-screen";
  return (
    <>
      <canvas ref={back} aria-hidden className={`${bleed} -z-10`} />
      <div ref={target} aria-hidden className={className} />
      <canvas ref={front} aria-hidden className={`${bleed} z-[5]`} />
    </>
  );
}

const STARS = (() => {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 110 }, () => ({ x: rnd(), y: rnd(), z: 0.2 + rnd() * 0.8, tw: rnd() * Math.PI * 2 }));
})();

/**
 * Yıldız tozu: hedef noktaya (ufka) doğru çok yavaş süzülen, hıza göre kuyruklu küçük noktalar.
 * `toward`: hedefin tuvaldeki göreli konumu.
 */
export function Starfield({ className = "", toward = [0.78, 0.42] }: { className?: string; toward?: [number, number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tx, ty] = toward;
  const draw = useCallback<Loop>((ctx, w, h, t) => {
    for (const s of STARS) {
      // Yıldız, hedefe olan yolunun bir kısmını döngüsel olarak kat eder.
      const k = (t * 0.012 * s.z + s.tw) % 1;
      const x = (s.x + (tx - s.x) * k * 0.6) * w;
      const y = (s.y + (ty - s.y) * k * 0.6) * h;
      const fade = Math.sin(k * Math.PI);
      const a = (0.15 + 0.5 * s.z) * fade * (0.7 + 0.3 * Math.sin(t * 2 + s.tw));
      const dx = (tx - s.x) * w;
      const dy = (ty - s.y) * h;
      const len = Math.hypot(dx, dy) || 1;
      const tail = 1 + s.z * 5;
      ctx.strokeStyle = `rgba(245,243,238,${a})`;
      ctx.lineWidth = s.z * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (dx / len) * tail, y - (dy / len) * tail);
      ctx.stroke();
    }
  }, [tx, ty]);
  useCanvasLoop(ref, draw);
  return <canvas ref={ref} aria-hidden className={`pointer-events-none ${className}`} />;
}
