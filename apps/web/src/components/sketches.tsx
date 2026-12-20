import type { ReactNode } from "react";
import type { Dict } from "@/lib/i18n";

/*
  Hikâyenin el çizimi şemaları. Şekiller düz çizilir, `#rough` süzgeci onları titrek kalem çizgisine
  çevirir. Her çizgi `pathLength=1` taşır; şema görünür olunca (`.on`) sırayla çizilir (globals.css).
  Çizgiler mürekkep rengi, önemli parça turuncu.
*/

type Labels = Dict["land"]["sk"];

/** Sayfada bir kez: bütün şemaların paylaştığı titreme süzgeci. */
export function SketchDefs() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <filter id="rough" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
      </filter>
    </svg>
  );
}

/** Bir çizgi. Çizilme sırası şemadaki sırasıdır (globals.css, `.sk :nth-child`). */
function L({ d, accent, dash }: { d: string; accent?: boolean; dash?: boolean }) {
  return (
    <path
      d={d}
      pathLength={1}
      className={`sk-line ${accent ? "sk-accent" : ""} ${dash ? "sk-dash" : ""}`}
    />
  );
}

function T({ x, y, children, accent, size = 26, anchor = "middle" }: { x: number; y: number; children: ReactNode; accent?: boolean; size?: number; anchor?: "start" | "middle" | "end" }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={size} className={`sk-text hand ${accent ? "sk-accent" : ""}`}>
      {children}
    </text>
  );
}

function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 520 400" role="img" aria-label={label} className="sk h-auto w-full">
      <g filter="url(#rough)" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
}

const box = (x: number, y: number, w: number, h: number, r = 8) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}`;
const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
const arrow = (x1: number, y1: number, x2: number, y2: number) => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const h = (da: number) => `${(x2 - 14 * Math.cos(a + da)).toFixed(1)} ${(y2 - 14 * Math.sin(a + da)).toFixed(1)}`;
  return `M${x1} ${y1}L${x2} ${y2}M${h(0.5)}L${x2} ${y2}L${h(-0.5)}`;
};
const padlock = (cx: number, cy: number, open = false) =>
  `${box(cx - 26, cy, 52, 42, 7)}M${cx - 15} ${cy}v-12a15 15 0 0 1 30 0${open ? "" : "v12"}`;
const server = (x: number, y: number, w = 120, h = 80) => `${box(x, y, w, h)}M${x + 16} ${y + 28}h${w - 50}M${x + 16} ${y + 52}h${w - 50}`;

/** 1 · Not tarayıcıda şifrelenir. */
export function SketchEncrypt({ s, label }: { s: Labels; label: string }) {
  return (
    <Frame label={label}>
      <L d={box(40, 100, 150, 190)} />
      <L d="M64 142h100M64 176h100M64 210h76M64 244h92" />
      <T x={115} y={326}>{s.note}</T>
      <L d={arrow(208, 196, 302, 196)} accent />
      <T x={255} y={176} accent>{s.encrypt}</T>
      <L d={box(322, 100, 158, 190)} />
      <L d="M346 142l12 10 12-10 12 10 12-10 12 10 12-10 12 10M346 176l12 10 12-10 12 10 12-10 12 10" />
      <L d={padlock(401, 224)} accent />
      <T x={401} y={326}>{s.browser}</T>
    </Frame>
  );
}

/** 2 · Anahtar üç sunucuya bölünür; ikisi yeter. */
export function SketchSplit({ s, label }: { s: Labels; label: string }) {
  return (
    <Frame label={label}>
      <L d={`${circle(260, 58, 24)}M260 82v62M260 112h20M260 132h14`} />
      <T x={300} y={64} anchor="start">{s.key}</T>
      <L d={arrow(244, 150, 110, 232)} accent />
      <L d={arrow(260, 156, 260, 232)} accent />
      <L d={arrow(276, 150, 410, 232)} dash />
      <L d={server(50, 240)} accent />
      <L d={server(200, 240)} accent />
      <L d={server(350, 240)} />
      <L d={circle(144, 268, 4) + circle(294, 268, 4) + circle(444, 268, 4)} />
      <T x={260} y={364} accent>{s.twoOfThree}</T>
    </Frame>
  );
}

/** 3 · Kural sözleşmede durur. */
export function SketchRule({ s, label, clauses }: { s: Labels; label: string; clauses: readonly [string, string] }) {
  return (
    <Frame label={label}>
      <L d={box(120, 40, 280, 300, 14)} />
      <T x={150} y={84} anchor="start">{s.rule}</T>
      <L d={box(150, 104, 220, 58)} accent />
      <T x={260} y={142} size={24}>{clauses[0]}</T>
      <L d="M150 190h78M292 190h78" dash />
      <T x={260} y={198} accent>{s.or}</T>
      <L d={box(150, 218, 220, 58)} accent />
      <T x={260} y={256} size={24}>{clauses[1]}</T>
      <L d="M150 306h90" />
      <T x={260} y={376}>{s.soroban}</T>
    </Frame>
  );
}

/** 4 · Cüzdan bir kez imzalar; ücreti itarel öder. */
export function SketchSign({ s, label }: { s: Labels; label: string }) {
  return (
    <Frame label={label}>
      <L d={`${box(40, 120, 180, 130, 16)}M40 160h180M160 198h60v-26h-60a13 13 0 0 0 0 26`} />
      <L d="M52 300c18-34 30 26 46-6s24 30 40 0 26 22 44-8 22 12 40 0" accent />
      <T x={130} y={356} accent>{s.sign}</T>
      <L d={arrow(238, 186, 336, 186)} />
      <T x={287} y={166}>{s.fee}</T>
      <L d="M352 300V150a58 58 0 0 1 116 0v150z" />
      <L d={circle(446, 226, 5)} accent />
      <L d="M330 300h160" />
    </Frame>
  );
}

/** 5 · İki sunucu payını verir, tarayıcı açar. */
export function SketchOpen({ s, label }: { s: Labels; label: string }) {
  return (
    <Frame label={label}>
      <L d={server(30, 30, 116, 74)} accent />
      <L d={server(30, 150, 116, 74)} accent />
      <L d={server(30, 270, 116, 74)} dash />
      <T x={160} y={24} anchor="start" size={22}>{s.ask}</T>
      <T x={206} y={96} accent anchor="start">{s.yes}</T>
      <L d={arrow(156, 76, 300, 168)} accent />
      <L d={arrow(156, 188, 300, 208)} accent />
      <L d={`${box(310, 110, 180, 180, 12)}M310 144h180`} />
      <L d={circle(328, 127, 3) + circle(342, 127, 3)} />
      <L d={padlock(400, 196, true)} accent />
      <L d="M344 262h112" />
      <T x={400} y={326}>{s.opens}</T>
    </Frame>
  );
}
