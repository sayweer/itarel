import type { Lang } from "@/lib/i18n";
import { MARK_PATH } from "./brand";
import styles from "./link-guide.module.css";

function Mark({ x, y }: { x: number; y: number }) {
  return <path transform={`translate(${x} ${y}) scale(.19)`} d={MARK_PATH} fill="currentColor" fillRule="evenodd" stroke="none" />;
}

function Lock({ open }: { open: boolean }) {
  return (
    <g>
      <path className={styles.latch} data-open={open} d="M-11 2v-8c0-20 22-20 22-1v9" />
      <rect x="-16" y="1" width="32" height="24" rx="5" fill="var(--slate)" />
      <path d="M0 11v5" strokeWidth="4" />
    </g>
  );
}

export function GuideSketch({ step, changed, lang }: { step: number; changed: boolean; lang: Lang }) {
  const tr = lang === "tr";
  const accent = "var(--accent)";
  return (
    <svg viewBox="0 0 420 238" className={styles.drawing} aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      {step === 0 && (
        <g>
          <g transform="rotate(-5 173 120)">
            <path d="M67 36q96-3 211 1l3 105c-18 2-15 26 0 25v39l-212-2-1-38c17-4 15-24-2-24Z" fill="var(--slate)" />
            <path d="M80 154h188" strokeDasharray="6 7" />
            <g color={accent}><Mark x={208} y={54} /></g>
            <text x="89" y="81">{tr ? "Kulis" : "Backstage"}</text>
            <text x="89" y="108" className={styles.mono}>≥ 100 XLM</text>
            <path d="M89 120q51 2 101-2" stroke={accent} />
            <text x="91" y="192" className={styles.mono}>{changed ? "B • 4471" : "••••••••"}</text>
            <g transform="translate(236 179) scale(.66)" color={accent}><Lock open={changed} /></g>
          </g>
          <g color={accent}>
            <text x="350" y="43" textAnchor="middle">{tr ? "açık" : "public"}</text>
            <path className={styles.trace} pathLength={1} d="M350 54q-7 32-58 33m12-10-12 10 14 6" />
            <text x="353" y="209" textAnchor="middle">{changed ? (tr ? "açıldı!" : "open!") : (tr ? "gizli" : "hidden")}</text>
            <path d="M358 177q-9-30-60-19l9-10m-9 10 13 5" />
          </g>
        </g>
      )}
      {step === 1 && (
        <g>
          {[0, 1].map((i) => {
            const active = changed === Boolean(i);
            return (
              <g key={i} transform={`translate(${i ? 321 : 99} 126)`} color={active ? accent : "var(--cream)"}>
                <path d="M-63-26v-12q0-10 10-12l84-10q12 0 12 13v13" />
                <rect x="-64" y="-34" width="128" height="90" rx="12" fill="var(--slate)" />
                <path d="M64-3H43c-19 0-19 27 0 27h21M44 10h2" />
                <g transform="translate(-14 7)"><Lock open={active} /></g>
                <text textAnchor="middle" y="89" className={styles.mono}>{i ? "B" : "A"} · {active ? "100" : "0"} XLM</text>
              </g>
            );
          })}
          <path d="M139 53q64-56 139-1m-4-15 4 15-16 1" stroke={accent} strokeDasharray="6 5" />
          <g className={styles.coin} color={accent}>
            <circle r="23" fill="var(--slate)" /><circle r="17" />
            <path d="M-9 3 9-6M-9 8 9-1" />
          </g>
        </g>
      )}
      {step === 2 && (
        <g>
          <g transform="rotate(-6 113 115)" className={styles.original}>
            <rect x="43" y="56" width="125" height="143" rx="10" fill="var(--slate)" />
            <Mark x={81} y={72} />
            <path d="M64 138h82m-82 15h53" />
            <text x="105" y="182" textAnchor="middle" className={styles.mono}>4471</text>
          </g>
          <g color={accent}>
            <path d="M149 42q64-49 125-1m-4-15 4 15-15 1" />
            <g transform="rotate(7 311 128)">
              <rect x="257" y="48" width="125" height="143" rx="10" />
              <rect x="246" y="59" width="125" height="143" rx="10" fill="var(--slate)" />
              <Mark x={284} y={73} />
              <path d="M268 138h79m-79 15h51" />
              <text x="308" y="182" textAnchor="middle" className={styles.mono}>4471</text>
            </g>
            {changed && <path className={styles.trace} pathLength={1} strokeWidth="5" d="M39 59q57 64 133 142m-5-151L42 214" />}
            <text x="304" y="231" textAnchor="middle">{tr ? "kopya" : "copy"}</text>
          </g>
        </g>
      )}
      {step === 3 && (
        <g>
          <g transform="rotate(-5 163 111)">
            <rect x="65" y="39" width="185" height="159" rx="12" fill="var(--slate)" />
            <path d="M66 81q80 4 182 0M110 24v31m98-31v31" />
            <text x="157" y="155" textAnchor="middle" className={styles.months}>~6</text>
            <text x="157" y="184" textAnchor="middle">{tr ? "ay" : "months"}</text>
          </g>
          <g color={accent}>
            <path className={styles.trace} pathLength={1} d="M265 58q56-5 66 36m-12-11 12 11 6-15" />
            <g transform="translate(329 133) scale(1.22)"><Lock open={!changed} /></g>
            <text x="327" y="199" textAnchor="middle">{changed ? (tr ? "süre doldu" : "expired") : (tr ? "aktif" : "active")}</text>
            <path d="M57 219h302" opacity=".3" />
            <path d="M57 219h302" pathLength={1} className={styles.timeline} strokeWidth="5" />
          </g>
        </g>
      )}
    </svg>
  );
}
