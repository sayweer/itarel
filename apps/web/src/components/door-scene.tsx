"use client";

import { useEffect, useRef, useState } from "react";
import { dicts, type Lang } from "@/lib/i18n";
import { MARK_PATH } from "./brand";
import { getStory, useStory } from "./film/story";

/*
  Kapı sahnesi: ürünün tek cümlelik özeti, hareketli. Yaratıklar soldan sıraya girer, her birinin
  başının üstünde bakiyesi yazar. Kapıdaki fedai ziyaretçinin seçtiği kurala bakar (film/story.ts): tutan içeri girer,
  gerisi geri döner. İmleç yaklaşınca yaratıklar zıplar. "Hareketi azalt" açıksa tek, anlatan bir kare çizilir.
*/

const BALANCES = [250, 12, 480, 100, 0, 35, 1200, 64, 150, 8, 310, 90] as const;

type State = "walk" | "judge" | "enter" | "leave";
interface Creature {
  x: number;
  balance: number;
  state: State;
  /** Durumun içinde geçen süre (sn). */
  t: number;
  phase: number;
  hop: number;
}

const WHITE = "#ffffff";
const BLACK = "#0e0e10";
const CREAM = "#f5f0e8";
const SHADE = "#bc360c";

export function DoorScene({ lang }: { lang: Lang }) {
  const tl = dicts[lang].land;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tally, setTally] = useState({ in: 0, out: 0 });
  const { min } = useStory();

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const mark = new Path2D(MARK_PATH);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const font = getComputedStyle(cv).fontFamily;

    let w = 0;
    let h = 0;
    /** Yaratık boyu (px); sahne ölçüsü buna göre kurulur. */
    let size = 64;
    let doorX = 0;
    let ground = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      size = w < 480 ? 46 : 60;
      doorX = w * 0.62;
      ground = h - (w < 480 ? 40 : 64);
    };
    resize();

    const gap = () => size * 1.4;
    const stopX = () => doorX - size * 1.25;
    let crowd: Creature[] = [];
    let next = 0;
    let spawnIn = 0;
    let door = 0;
    const pointer = { x: -999, on: false };
    const spawn = (x: number): Creature => ({
      x,
      balance: BALANCES[next++ % BALANCES.length]!,
      state: "walk",
      t: 0,
      phase: Math.random() * 6,
      hop: 0,
    });
    // Sahne boş açılmasın: sıra baştan dolu.
    for (let x = stopX() - gap(); x > -size; x -= gap() * 1.25) crowd.push(spawn(x));

    const drawCreature = (c: Creature, color: string, lane: number, alpha: number, scale: number) => {
      const s = (size / 242) * scale;
      const moving = c.state !== "judge";
      const bob = moving ? Math.abs(Math.sin(c.phase)) * size * 0.07 : 0;
      const y = ground + lane - bob - c.hop;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = SHADE;
      ctx.beginPath();
      ctx.ellipse(c.x, ground + lane + 3, size * 0.34 * scale, size * 0.07 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(c.x, y);
      ctx.rotate(moving ? Math.sin(c.phase) * 0.05 : 0);
      if (c.state === "leave") ctx.scale(-1, 1);
      ctx.scale(s, s);
      ctx.translate(-128, -242);
      ctx.fillStyle = color;
      ctx.fill(mark, "evenodd");
      ctx.restore();
      return y - size * scale;
    };

    const pill = (x: number, y: number, text: string, bg: string, fg: string, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${w < 480 ? 10 : 12}px ${font}`;
      const tw = ctx.measureText(text).width + 14;
      const ph = w < 480 ? 18 : 21;
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(x - tw / 2, y - ph, tw, ph, ph / 2);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y - ph / 2 + 0.5);
      ctx.restore();
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const dw = size * 1.5;
      const dh = size * 2.35;
      // Kapı: siyah kasa, içi açıldıkça kreme döner.
      ctx.fillStyle = BLACK;
      ctx.beginPath();
      ctx.roundRect(doorX - dw / 2 - 6, ground - dh - 6, dw + 12, dh + 6, [dw / 2 + 6, dw / 2 + 6, 0, 0]);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(doorX - dw / 2, ground - dh, dw, dh, [dw / 2, dw / 2, 0, 0]);
      ctx.clip();
      ctx.fillStyle = CREAM;
      ctx.fillRect(doorX - dw / 2, ground - dh, dw, dh);
      // Kanat sağa doğru çekilir.
      ctx.fillStyle = "#1c1c20";
      ctx.fillRect(doorX - dw / 2 + dw * door, ground - dh, dw, dh);
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.arc(doorX - dw / 2 + dw * door + dw * 0.16, ground - dh * 0.42, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, ground + 1, w, 2);

      // Fedai: kapının sağında, iri.
      const judging = crowd.find((c) => c.state === "judge");
      const bouncer: Creature = { x: doorX + dw / 2 + size * 0.95, balance: 0, state: "judge", t: 0, phase: 0, hop: judging ? Math.sin(judging.t * 14) * 2 : 0 };
      drawCreature(bouncer, WHITE, 0, 1, 1.55);

      // Geri dönenler önde, alt şeritte çizilir.
      for (const lane of [0, 1]) {
        for (const c of crowd) {
          if ((c.state === "leave" ? 1 : 0) !== lane) continue;
          const leaving = c.state === "leave";
          const alpha = c.state === "enter" ? Math.max(0, 1 - c.t / 0.7) : leaving ? Math.min(1, (c.x + size) / size) : Math.min(1, (c.x + size) / size);
          const top = drawCreature(c, leaving ? BLACK : WHITE, leaving ? size * 0.34 : 0, alpha, leaving ? 1.08 : 1);
          pill(c.x, top - 8, String(c.balance), leaving ? BLACK : WHITE, leaving ? WHITE : SHADE, alpha);
          const ok = c.balance >= getStory().min;
          const verdict = (c.state === "judge" && c.t > 0.3) || (c.state !== "walk" && c.state !== "judge" && c.t < 0.5);
          if (verdict) {
            const r = size * 0.2;
            const cx = c.x + size * 0.48;
            const cy = top + size * 0.1;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = ok ? WHITE : BLACK;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = ok ? SHADE : WHITE;
            ctx.lineWidth = 2.5;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            if (ok) {
              ctx.moveTo(cx - r * 0.45, cy);
              ctx.lineTo(cx - r * 0.1, cy + r * 0.35);
              ctx.lineTo(cx + r * 0.5, cy - r * 0.35);
            } else {
              ctx.moveTo(cx - r * 0.35, cy - r * 0.35);
              ctx.lineTo(cx + r * 0.35, cy + r * 0.35);
              ctx.moveTo(cx + r * 0.35, cy - r * 0.35);
              ctx.lineTo(cx - r * 0.35, cy + r * 0.35);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    };

    const step = (dt: number) => {
      const speed = size * 1.5;
      const queue = crowd.filter((c) => c.state === "walk" || c.state === "judge");
      for (const c of crowd) {
        c.t += dt;
        const near = pointer.on && Math.abs(pointer.x - c.x) < size * 0.6;
        c.hop += ((near ? size * 0.3 : 0) - c.hop) * Math.min(1, dt * 12);
        if (c.state === "walk") {
          const ahead = queue[queue.indexOf(c) - 1];
          const limit = Math.min(stopX(), ahead ? ahead.x - gap() : Infinity);
          if (c.x < limit) {
            c.x = Math.min(limit, c.x + speed * dt);
            c.phase += dt * 10;
          }
          if (c.x >= stopX()) {
            c.state = "judge";
            c.t = 0;
          }
        } else if (c.state === "judge" && c.t > 0.75) {
          const ok = c.balance >= getStory().min;
          c.state = ok ? "enter" : "leave";
          c.t = 0;
          setTally((n) => (ok ? { ...n, in: n.in + 1 } : { ...n, out: n.out + 1 }));
        } else if (c.state === "enter") {
          c.x += speed * dt;
          c.phase += dt * 10;
        } else if (c.state === "leave") {
          c.x -= speed * 1.25 * dt;
          c.phase += dt * 12;
        }
      }
      const entering = crowd.some((c) => c.state === "enter" && c.t < 0.6);
      door += ((entering ? 1 : 0) - door) * Math.min(1, dt * 9);
      crowd = crowd.filter((c) => !(c.state === "enter" && c.t > 0.7) && !(c.state === "leave" && c.x < -size));
      spawnIn -= dt;
      const last = queue[queue.length - 1];
      if (spawnIn <= 0 && (!last || last.x > gap() * 0.4)) {
        crowd.push(spawn(-size));
        spawnIn = 0.55 + Math.random() * 0.5;
      }
    };

    let raf = 0;
    let prev = 0;
    let visible = true;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000 || 0);
      prev = now;
      step(dt);
      draw();
      raf = visible && document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
    };
    const start = () => {
      if (reduced || raf) return;
      prev = performance.now();
      raf = requestAnimationFrame(frame);
    };
    if (reduced) {
      // Tek kare: biri kapıda onaylanmış, biri geri dönüyor.
      const first = crowd[0];
      if (first) Object.assign(first, { x: stopX(), state: "judge", t: 0.5, balance: 250 });
      crowd.push({ ...spawn(stopX() - gap() * 2.4), state: "leave", balance: 12, t: 0.2 });
      draw();
    } else start();

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) draw();
    });
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) start();
    });
    io.observe(cv);
    const onVis = () => document.visibilityState === "visible" && visible && start();
    document.addEventListener("visibilitychange", onVis);
    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.on = e.clientY > r.top && e.clientY < r.bottom;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div className="relative">
      <div className="ground ground-orange overflow-hidden rounded-[40px]">
        <canvas ref={canvas} role="img" aria-label={tl.sceneAlt(min)} className="block h-[300px] w-full font-mono sm:h-[380px]" />
      </div>
      {/* Yüzen rozetler: kural ve sayaç. */}
      <p className="float absolute -top-4 left-4 flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-2xl border-2 border-rule-strong bg-paper-2 px-4 py-2.5 text-[13.5px] font-bold text-ink shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)] sm:-left-6">
        <span aria-hidden className="live-dot size-2 shrink-0 rounded-full bg-orange" />
        {tl.sceneRule(min)}
      </p>
      <p aria-hidden className="float absolute -bottom-5 right-4 flex gap-4 rounded-2xl border-2 border-rule-strong bg-paper-2 px-4 py-2.5 text-[13.5px] font-bold text-ink shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)] [animation-delay:-2.5s] sm:-right-5">
        <span>
          <span className="text-sun tabular-nums">{tally.in}</span> {tl.sceneIn}
        </span>
        <span>
          <span className="text-pink tabular-nums">{tally.out}</span> {tl.sceneOut}
        </span>
      </p>
    </div>
  );
}
