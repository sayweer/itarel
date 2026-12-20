"use client";

import { useEffect, useRef, type ReactNode } from "react";

/*
  Şifre alanı: ekranı kaplayan bir harf ızgarası. Her hücre anlamsız bir onaltılık rakam gösterir;
  tıklanan yerden bir halka yayılır ve halkanın geçtiği hücreler bir anlığına gerçek metni gösterir.
  Halka geçtikten sonra alan yeniden karışır. Kimse tıklamazsa birkaç saniyede bir kendi halkasını
  yollar. "Hareketi azalt" açıksa ortası açık tek bir kare çizilir.
*/
const HEX = "0123456789abcdef";
const SPEED = 0.42; // piksel / ms
const BAND = 170;

export function CipherField({ message, children, className = "" }: { message: string; children: ReactNode; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mono = getComputedStyle(cv).fontFamily;
    const text = `${message}   `;
    let w = 0;
    let h = 0;
    let cell = 30;
    let cols = 0;
    let rows = 0;
    let glyph: string[] = [];
    let solid: boolean[] = [];
    const waves: { x: number; y: number; t: number }[] = [];

    const build = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cell = w < 640 ? 22 : 30;
      cols = Math.ceil(w / cell);
      rows = Math.ceil(h / cell);
      glyph = Array.from({ length: cols * rows }, () => HEX[(Math.random() * 16) | 0]!);
      solid = Array.from({ length: cols * rows }, () => Math.random() < 0.16);
    };

    let raf = 0;
    let visible = false;
    let lastAuto = 0;
    const draw = (now: number) => {
      raf = 0;
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const diag = Math.hypot(w, h);
      while (waves.length && (now - waves[0]!.t) * SPEED > diag + BAND) waves.shift();
      if (!reduced) for (let n = 0; n < 5; n++) glyph[(Math.random() * glyph.length) | 0] = HEX[(Math.random() * 16) | 0]!;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const cx = c * cell + cell / 2;
          const cy = r * cell + cell / 2;
          let lit = reduced && Math.hypot(cx - w / 2, cy - h / 2) < Math.min(w, h) * 0.32;
          for (const wv of waves) {
            const d = Math.hypot(cx - wv.x, cy - wv.y) - (now - wv.t) * SPEED;
            if (d > -BAND && d < 0) lit = true;
            // Halkanın arka kenarı hücreyi yeniden karıştırır.
            else if (d > -BAND - 14 && d <= -BAND) {
              glyph[i] = HEX[(Math.random() * 16) | 0]!;
              solid[i] = Math.random() < 0.16;
            }
          }
          if (lit) {
            ctx.fillStyle = "#d53e0f";
            ctx.fillRect(c * cell, r * cell, cell - 1, cell - 1);
            ctx.fillStyle = "#ffffff";
            ctx.font = `800 ${cell * 0.56}px ${mono}`;
            ctx.fillText(text[(c + r * 9) % text.length]!, cx, cy + 1);
          } else {
            if (solid[i]) {
              ctx.fillStyle = "#f5f0e8";
              ctx.fillRect(c * cell, r * cell, cell - 1, cell - 1);
            }
            ctx.fillStyle = solid[i] ? "#0e0e10" : "#55514a";
            ctx.font = `600 ${cell * 0.52}px ${mono}`;
            ctx.fillText(glyph[i]!, cx, cy + 1);
          }
        }
      }
      if (reduced) return;
      if (now - lastAuto > 4200) {
        lastAuto = now;
        waves.push({ x: Math.random() * w, y: Math.random() * h, t: now });
      }
      if (visible) raf = requestAnimationFrame(draw);
    };
    const start = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    build();
    start();
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) start();
    });
    io.observe(cv);
    const ro = new ResizeObserver(() => {
      build();
      start();
    });
    ro.observe(cv);
    const onDown = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      lastAuto = performance.now();
      waves.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() });
      start();
    };
    cv.addEventListener("pointerdown", onDown);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      cv.removeEventListener("pointerdown", onDown);
    };
  }, [message]);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full cursor-crosshair font-mono" />
      {children}
    </div>
  );
}
