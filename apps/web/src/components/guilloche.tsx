/**
 * Hero arkası: logodaki giyoş çerçeveyi andıran, iç içe geçmiş ince sinüs demetleri.
 * Dönem 1440'ı tam böldüğü için iki kat genişlikte çizilip yarısı kadar kaydırılınca dikişsiz döner.
 */
const W = 1440;
const H = 640;

function bundle(count: number, cy: number, amp: number, waves: number, phase: number, spread: number) {
  const paths: string[] = [];
  for (let k = 0; k < count; k++) {
    const p = phase + (k / count) * Math.PI * 2;
    const a = amp * (0.55 + 0.45 * Math.sin(k * 0.7));
    let d = "";
    for (let x = 0; x <= W * 2; x += 32) {
      const t = (x / W) * Math.PI * 2;
      const y = cy + a * Math.sin(t * waves + p) + spread * Math.sin(t * 2 + p * 0.5);
      d += `${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)}`;
    }
    paths.push(d);
  }
  return paths;
}

const BACK = bundle(18, 330, 120, 2, 0, 40);
const FRONT = bundle(14, 300, 90, 3, 1.3, 60);

export function GuillocheField({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none overflow-hidden ${className}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="h-full w-full">
        <g className="wave-drift-rev" fill="none" stroke="var(--navy-2)" strokeWidth="0.8" strokeOpacity="0.45">
          {BACK.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
        <g className="wave-drift" fill="none" stroke="var(--seal)" strokeWidth="0.7" strokeOpacity="0.32">
          {FRONT.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </svg>
    </div>
  );
}
