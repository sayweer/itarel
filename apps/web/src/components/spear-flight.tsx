"use client";

import { useEffect, useRef } from "react";
import { clamp01, lerp, smooth } from "./film/beats";
import { prepareWriting } from "./spear-writing";
import s from "./vault-architecture.module.css";

type Point = { x: number; y: number };
const at = (x: number, y: number) => ({ x, y });
const xy = ({ x, y }: Point) => `${x} ${y}`;
const blend = (a: Point, b: Point, t: number) => at(lerp(a.x, b.x, t), lerp(a.y, b.y, t));
const ratio = (a: number, b: number, v: number) => clamp01((v - a) / Math.max(1, b - a));

// One length drives both the ink and its point. Reversing the scroll retraces the same curve.
function stroke(el: SVGPathElement, d: string) {
  el.setAttribute("d", d);
  const length = el.getTotalLength();
  el.style.strokeDasharray = String(length);
  let sample: { pos: DOMPoint; angle: number } | undefined;
  let previous = -1;
  return (p: number) => {
    if (p === previous && sample) return sample;
    previous = p;
    el.style.strokeDashoffset = String((1 - p) * length);
    el.style.opacity = p ? "1" : "0";
    const pos = el.getPointAtLength(p * length);
    const prev = el.getPointAtLength(Math.max(0, p * length - 5));
    const next = el.getPointAtLength(Math.min(length, p * length + 5));
    sample = { pos, angle: Math.atan2(next.y - prev.y, next.x - prev.x) * 180 / Math.PI };
    return sample;
  };
}

function choreograph(svg: SVGSVGElement, root: HTMLElement) {
  const bounds = root.getBoundingClientRect();
  const w = bounds.width;
  const h = window.innerHeight;
  const compact = w <= 840;
  const actor = root.querySelector<HTMLElement>("[data-thrower]")!;
  const measure = (selector: string) => {
    const r = root.querySelector(selector)!.getBoundingClientRect();
    return { x: r.x - bounds.x, y: r.y - bounds.y, width: r.width, height: r.height, bottom: r.bottom - bounds.y };
  };
  actor.style.removeProperty("transform");
  const hero = measure("[data-thrower]");
  const terminal = measure("[data-console]");
  const book = measure("[data-book]");
  const title = measure("[data-underline]");
  const cta = measure("[data-underline] > span");
  const pen = svg.querySelector<SVGGElement>("[data-spear]")!;
  const sparks = svg.querySelector<SVGGElement>("[data-sparks]")!;
  const paths = svg.querySelectorAll<SVGPathElement>("[data-trail]");

  // The dot of the i is at (9.5, 10.8) in the shared signature's original viewBox.
  const signature = document.querySelector<SVGPathElement>("#itarel-signature")?.ownerSVGElement;
  const matrix = signature?.getScreenCTM();
  const dot = new DOMPoint(9.5, 10.8).matrixTransform(matrix ?? undefined);
  const target = matrix ? at(dot.x - bounds.x, dot.y - bounds.y) : at(.065 * w, bounds.height);
  svg.setAttribute("height", String(Math.ceil(target.y + Math.min(w * .07, 100))));
  const size = actor.offsetWidth;
  const rest = at(hero.x + hero.width / 2 - .84 * size, hero.y + hero.height / 2 + .6 * size);
  const hand = at(rest.x + .13 * size, rest.y - .04 * size);
  const socket = at(terminal.x + terminal.width * .23, terminal.y);
  const gap = socket.y - hand.y;
  const launch = stroke(paths[0], compact
    ? `M${xy(hand)} c-80 32 -68 ${gap * .6} -16 ${gap * .61} s24 -57 -6 -32 S${socket.x - 22} ${socket.y - 45} ${xy(socket)}`
    : `M${xy(hand)} C${hand.x - .12*w} ${hand.y + gap*.25} ${w*.31} ${hand.y + gap*.94} ${w*.35} ${hand.y + gap*.47}
       C${w*.38} ${hand.y + gap*.08} ${w*.55} ${hand.y + gap*.74} ${w*.39} ${hand.y + gap*.67}
       C${w*.30} ${hand.y + gap*.64} ${socket.x - 18} ${socket.y - gap*.63} ${xy(socket)}`);

  const unplug = at(terminal.x + terminal.width * (compact ? .18 : .7), terminal.bottom);
  const binding = at(book.x + book.width * .2, book.y + (compact ? 5 : book.width * .027));
  const bridge = stroke(paths[1], compact
    ? `M${xy(unplug)} C${unplug.x} ${unplug.y + 60} ${.022*w} ${unplug.y + 10} ${.022*w} ${unplug.y + 100}
       S${.04*w} ${binding.y - 130} ${.02*w} ${binding.y - 90} S${binding.x} ${binding.y - 60} ${xy(binding)}`
    : `M${xy(unplug)} c12 100 ${w*.21} 38 ${w*.19} 109 s${-w*.27} -115 ${-w*.3} 4 Q${binding.x} ${binding.y - 57} ${xy(binding)}`);

  const corner = at(book.x + .895*book.width, book.bottom - book.width * (compact ? .016 : .03));
  const baseline = title.bottom + (compact ? 6 : 10);
  const right = cta.x + cta.width * .99;
  const left = cta.x + .025 * cta.width;
  const sweep = stroke(paths[2], `M${xy(corner)}
    C${corner.x + 20} ${corner.y + 110} ${w*.97} ${title.y - 120} ${w*.95} ${title.y}
    Q${w*.94} ${baseline} ${right} ${baseline}
    C${right - cta.width*.24} ${baseline + 4} ${left + cta.width*.41} ${baseline - 9} ${left} ${baseline+5}`);
  const impact = stroke(paths[3], `M${left} ${baseline+5}
    C${w*.01} ${baseline + 15} ${w*.052} ${baseline + 116} ${w*.145} ${baseline + 86}
    S${w*.165} ${baseline + 23} ${w*.13} ${baseline + 74}
    C${w*.055} ${baseline + 176} ${target.x + .20*w} ${target.y - .26*w} ${xy(target)}`);
  const write = prepareWriting(root, bounds);
  const max = document.documentElement.scrollHeight - h - (bounds.y + window.scrollY);
  const release = hero.y + .55 * hero.height - .57*h;
  const plug = terminal.y - .62*h;
  const read = terminal.bottom - .64*h;
  const open = book.y - .74*h;
  const land = max - Math.min(40, .04*h);
  const underline = Math.min(baseline - .54*h, land - 155);
  const close = Math.min(book.bottom - .53*h, underline - 185);

  return (scroll: number) => {
    const wind = smooth(release - 140, release, scroll);
    const fly = ratio(release, plug, scroll);
    const recoil = Math.sin(Math.PI * smooth(0, .42, fly));
    const angle = -12 + 21 * wind * (1 - smooth(0, .19, fly)) - 20*recoil;
    actor.style.transform = `translateX(${(wind * (1 - smooth(0,.2,fly)) - recoil)*6}%) rotate(${angle}deg)`;
    const first = launch(fly);
    const typing = ratio(plug, read, scroll);
    const carry = ratio(read, open, scroll);
    const second = bridge(carry);
    const writing = ratio(open, close, scroll);
    const nib = write(typing, writing);
    const out = ratio(close, underline, scroll);
    const third = sweep(out);
    const end = ratio(underline, land, scroll);
    const last = impact(end);
    let pos: Point;
    let rotation: number;
    let length: number;
    if (fly < 1) {
      pos = blend(rest, first.pos, wind);
      rotation = lerp(160 - 5 * wind, first.angle, smooth(0, .11, fly));
      length = lerp(size * 1.27, 36, fly) + Math.sin(Math.PI * fly) * size*.62;
    } else if (typing < 1 || (carry === 1 && writing < 1)) {
      const onPaper = typing === 1;
      const t = onPaper ? writing : typing;
      const from = onPaper ? binding : socket;
      const to = onPaper ? corner : unplug;
      pos = blend(blend(from, nib, smooth(0,.05,t)), to, smooth(.94,1,t));
      rotation = 129;
      length = onPaper ? 74 : 44;
    } else if (carry < 1) {
      pos = second.pos;
      rotation = second.angle;
      length = 35 + Math.sin(carry * Math.PI) * (compact ? 45 : 125);
    } else if (out < 1) {
      pos = third.pos;
      rotation = third.angle;
      length = 60 + Math.sin(out * Math.PI) * Math.min(w * .16, 240);
    } else {
      pos = last.pos;
      rotation = last.angle;
      length = lerp(60, Math.min(300, Math.max(115, .21*w)), end);
    }
    pen.setAttribute("transform", `translate(${xy(pos)}) rotate(${rotation}) scale(${length / 260})`);
    const hit = smooth(land - 4, land + 23, scroll);
    sparks.setAttribute("transform", `translate(${xy(target)}) scale(${hit * Math.min(1.5, w/880)})`);
  };
}

export function SpearFlight() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current!;
    const root = svg.parentElement!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let render: ReturnType<typeof choreograph> | undefined;
    let frame = 0;
    let playhead = 0;
    let previousTime = 0;
    const draw = (time: number) => {
      frame = 0;
      const { top } = root.getBoundingClientRect();
      if (top > window.innerHeight + 100) {
        render = undefined;
        return;
      }
      if (!render) {
        render = choreograph(svg, root);
        playhead = -top;
      } else if (motion.matches) {
        return;
      }
      // Ease discrete mouse wheel steps without intercepting native touch or keyboard scrolling.
      const delta = -top - playhead;
      const dt = Math.min(34, time - previousTime);
      previousTime = time;
      if (Math.abs(delta) < .4 || Math.abs(delta) > window.innerHeight * .6) {
        playhead = -top;
      } else {
        playhead += delta * (1 - Math.exp(-dt / 55));
        frame = requestAnimationFrame(draw);
      }
      render(motion.matches ? Infinity : playhead);
      svg.style.visibility = "visible";
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const layout = () => {
      render = undefined;
      schedule();
    };
    const observer = new ResizeObserver(layout);
    observer.observe(root);
    motion.addEventListener("change", layout);
    window.addEventListener("resize", layout);
    window.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener("change", layout);
      window.removeEventListener("resize", layout);
      window.removeEventListener("scroll", schedule);
    };
  }, []);

  return (
    <svg ref={ref} aria-hidden className={s.flight} width="100%">
      <defs>
        <linearGradient id="shaft" x2="0" y2="1">
          <stop stopColor="#fff1b4"/><stop offset=".3" stopColor="#ff9d33"/>
          <stop offset=".56" stopColor="#ff5a13"/><stop offset="1" stopColor="#972205"/>
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#ff7a24"/><stop offset=".45" stopColor="#ffeac4"/><stop offset="1" stopColor="white"/>
        </linearGradient>
      </defs>
      <g fill="none" stroke="#ff5b20" strokeWidth="3" strokeLinecap="round">
        {[0,1,2,3].map(i => <path key={i} data-trail id={`ink-${i}`}/>)}
        {[0,1,2,3].map(i => <use key={i} href={`#ink-${i}`} transform="translate(1 3)" opacity=".42" strokeWidth=".9"/>)}
      </g>
      <g data-spear>
        <rect x="-249" y="-4" width="211" height="8" rx="2" fill="url(#shaft)"/>
        <path d="M-260 0l17-7v14zM-211-6h42V6h-42z" fill="#c64816"/>
        <path d="M-210 5l7-10m1 10 7-10m1 10 7-10m1 10 7-10m1 10 7-10" stroke="#ffaf4a" strokeWidth="3"/>
        <path d="M-53-3Q-83-37-127-15l19 4-6 11q24-15 61 2" fill="#ff5315"/>
        <path d="M-57-4Q-72-30-104-21" stroke="#ffb52f" strokeWidth="3" fill="none"/>
        <path d="M0 0L-61-18-48 0-61 18Z" fill="#ff5d12" stroke="#ff8424" strokeWidth="2"/>
        <path d="M0 0L-61-18-48 0Z" fill="url(#edge)"/>
        <path d="M-54-6H-62V6H-54Z" fill="#ffe291"/>
      </g>
      <g data-sparks stroke="#ff6823" strokeWidth="3" strokeLinecap="round">
        {Array.from({length: 11}, (_, i) => (
          <path key={i} transform={`rotate(${i * 32 + 6})`} d={`M25 0L${i%3===0 ? 64 : 41} 0`} />
        ))}
      </g>
    </svg>
  );
}
