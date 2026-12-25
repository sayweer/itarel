import { useRef, type PointerEvent } from "react";
import { Guardian } from "./guardian";
import { Lockup } from "./brand";
import type { Lang } from "@/lib/i18n";
import styles from "./pass-printer.module.css";

export type PrintState = "ready" | "open" | "denied" | "expired" | "removed";

const labels = {
  tr: { ready: "HAZIR", open: "AÇILDI", denied: "YETERSİZ", expired: "SÜRE DOLDU", removed: "KALDIRILDI" },
  en: { ready: "READY", open: "OPEN", denied: "TOO LOW", expired: "EXPIRED", removed: "REMOVED" },
};

type Props = {
  lang: Lang;
  state: PrintState;
  print: number;
  copy: boolean;
  visitor: "A" | "B" | null;
  visitorBalance: number | null;
  month: number;
  step: number;
  onCopy: () => void;
  onPrint: () => void;
};

/** Sabit bir demo bileti. Gerçek mesaj ve cüzdan bilgileri bu sahneye gelmez. */
export function PassPrinter({
  lang,
  state,
  print,
  copy,
  visitor,
  visitorBalance,
  month,
  step,
  onCopy,
  onPrint,
}: Props) {
  const tr = lang === "tr";
  const open = state === "open";
  const when = tr ? "CUM 18:00" : "FRI 18:00";
  const inactive = state === "expired" || state === "removed";
  const artRef = useRef<HTMLDivElement>(null);
  const pull = useRef<{ id: number; start: number } | null>(null);
  const dragged = useRef(false);
  const printLabel = tr ? "Örnek bileti yeniden bas" : "Reprint sample ticket";

  const oledSub =
    state === "expired"
      ? tr ? "6+ AY DOLDU" : "6+ MO EXPIRED"
      : state === "removed"
        ? tr ? "KİLİT İPTAL" : "LINK REVOKED"
        : step === 3 && month > 0
          ? tr ? `${6 - month} AY KALDI` : `${6 - month} MO LEFT`
          : visitor && visitorBalance !== null
            ? `${visitor} · ${visitorBalance} FERN`
            : "≥ 100 FERN";

  function handleSceneMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || pull.current) return;
    const art = artRef.current;
    if (!art) return;
    const r = event.currentTarget.getBoundingClientRect();
    const mx = ((event.clientX - r.left) / r.width) * 2 - 1;
    const my = ((event.clientY - r.top) / r.height) * 2 - 1;
    art.style.setProperty("--mx", mx.toFixed(3));
    art.style.setProperty("--my", my.toFixed(3));
  }

  function handleSceneLeave() {
    const art = artRef.current;
    if (!art) return;
    art.style.removeProperty("--mx");
    art.style.removeProperty("--my");
  }

  function finishPull(event: PointerEvent<HTMLButtonElement>) {
    if (pull.current?.id !== event.pointerId) return;
    const distance = event.clientY - pull.current.start;
    const slip = event.currentTarget;
    dragged.current = Math.abs(distance) > 6;
    pull.current = null;
    slip.style.removeProperty("--pull");
    if (event.type === "pointerup" && distance >= slip.offsetHeight * 0.17) onCopy();
  }

  return (
    <div
      className={styles.scene}
      data-state={state}
      data-pull-hint={open && !copy ? "true" : undefined}
      onPointerMove={handleSceneMove}
      onPointerLeave={handleSceneLeave}
    >
      <div ref={artRef} className={styles.art}>
        <svg viewBox="0 0 560 440" className={styles.frame} aria-hidden fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          {/* Masa üstündeki kablo ve jetonlar */}
          <path d="M-380 153Q-203 115-32 153C87 167 33 6 117 20s-49 148 96 101" strokeWidth="15" />
          <path d="M-380 151Q-203 113-32 151C87 165 33 4 117 18s-49 148 96 101" stroke="#4d494e" strokeWidth="5" />
          <g className={styles.coinWrap}>
            <g className={styles.coin}>
              <ellipse cx="456" cy="91" rx="39" ry="33" fill="#121214" />
              <ellipse cx="456" cy="83" rx="39" ry="33" fill="var(--sun)" />
              <ellipse cx="456" cy="83" rx="30" ry="25" strokeWidth="2" />
              <path d="M441 86l30-13m-30 21 30-13m-28-1c0-12 12-14 19-11m8 18c-2 11-13 12-20 10" strokeWidth="3" />
              <path d="M432 76q4-9 14-12" stroke="white" />
            </g>
          </g>
          <g className={styles.sparkles}>
            <path className={styles.sparkA} d="M82 200q0 26 23 27-22 3-23 31-3-30-24-31 22-1 24-27Z" fill="var(--cream)" strokeWidth="3" />
            <path className={styles.sparkB} d="M474 272q1 22 19 22-18 1-19 24-2-22-19-24 17-1 19-22Z" fill="var(--cream)" strokeWidth="3" />
          </g>
          <path d="M94 183l5 11m-15-4 11-2m339 164 4 14m-11-5 16-4M368 48l9-21m8 34 22-10m-58-4-4-14" />
          <g className={styles.noteHint}>
            <path d="M78 325q-17 54 77 42m-15-11 17 11-16 11" strokeWidth="3" />
            <text x="78" y="307" className={styles.hand} textAnchor="middle" transform="rotate(-9 78 307)">
              {open && !copy ? (tr ? "çek!" : "pull!") : (tr ? "sahiplere" : "holders")}
            </text>
          </g>
        </svg>

        <div key={print} className={`${styles.device} ${print > 0 ? styles.kicked : ""}`}>
          <svg viewBox="0 0 560 440" className={styles.frame} aria-hidden stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
            <defs>
              <pattern id="oled-scan" width="4" height="4" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="4" y2="0" stroke="white" strokeWidth="0.6" opacity="0.06" />
              </pattern>
            </defs>
            <path d="M143 132q0-33 32-33h212q37 0 37 34l17 106q6 45-32 45H158q-36 0-33-37Z" fill="currentColor" />
            <path d="M137 109q0-32 35-32h213q31 0 34 31l15 116v24q0 26-30 26H154q-32 0-32-26v-22Z" fill="#a8a4a1" />
            <path d="M137 108q3-32 35-32h213q31 0 34 32l15 111q3 29-27 29H149q-31 0-27-29Z" fill="#f5f0e8" />
            <path d="M142 122q2-39 30-39h211q29 0 31 35" fill="none" stroke="white" strokeWidth="6" />
            <path d="M127 223h302" strokeWidth="2" stroke="#868078" />
            <path d="M141 204h273" strokeWidth="2" stroke="#c3bfb7" />
            {[147, 408].map((x) => (
              <g key={x}>
                <circle cx={x} cy="227" r="5" fill="#aca9a4" strokeWidth="2" />
                <path d={`M${x - 3} 230l6-6`} strokeWidth="2" />
              </g>
            ))}
            <rect x="157" y="110" width="185" height="82" rx="16" fill="#b2afa6" strokeWidth="3" />
            <rect x="161" y="115" width="177" height="73" rx="13" fill="#17171a" />
            <rect x="161" y="115" width="177" height="73" rx="13" fill="url(#oled-scan)" stroke="none" />
            <path d="M166 157v-26q0-11 14-11h110Z" stroke="none" fill="white" opacity=".06" />
            <g className={styles.display}>
              <text x="228" y="148">{labels[lang][state]}</text>
              <text x="228" y="168" className={styles.rule}>{oledSub}</text>
            </g>
            <circle cx="379" cy="147" r="21" fill="currentColor" />
            <g className={styles.light}>
              <circle cx="379" cy="142" r="21" fill="var(--led)" />
              <path d="M367 139q2-9 13-10" fill="none" stroke="white" strokeWidth="3" />
            </g>
            <path d="M357 179h44m-44 9h44" />
            <path d="M174 264h216" stroke="#797670" />
            <rect x="166" y="217" width="226" height="20" rx="10" fill="#0e0e10" />
            <path d="M176 222H382" stroke="#5a5754" strokeWidth="2" />
          </svg>
          <Lockup className={styles.mark} />
          <Guardian className={styles.eyes} />
          <button type="button" className={styles.press} aria-label={printLabel} title={printLabel} onClick={onPrint} />
          <div className={styles.feed}>
            <button
              key={`${print}-${state}`}
              type="button"
              className={styles.slip}
              aria-label={tr ? "Örnek biletin kopyasını al" : "Copy sample ticket"}
              disabled={!open || copy}
              onClick={(event) => {
                if (!dragged.current || event.detail === 0) onCopy();
              }}
              onPointerDown={(event) => {
                if (!open || copy || !event.isPrimary || event.button !== 0) return;
                dragged.current = false;
                event.currentTarget.setPointerCapture(event.pointerId);
                pull.current = { id: event.pointerId, start: event.clientY };
              }}
              onPointerMove={(event) => {
                if (pull.current?.id !== event.pointerId) return;
                const slip = event.currentTarget;
                const dy = Math.min(slip.offsetHeight * 0.28, Math.max(0, event.clientY - pull.current.start));
                slip.style.setProperty("--pull", `${dy}px`);
              }}
              onPointerUp={finishPull}
              onLostPointerCapture={finishPull}
              onPointerCancel={finishPull}
            >
              <span className={styles.paper}>
                {visitor && (
                  <span className={styles.walletChip}>
                    {tr ? `CÜZDAN ${visitor}` : `WALLET ${visitor}`}
                    {visitorBalance !== null ? ` · ${visitorBalance}` : ""}
                  </span>
                )}
                <span className={styles.ticketTitle}>{tr ? "2. sezon" : "Season 2"}</span>
                <span className={styles.small}>{tr ? "FERN SAHİPLERİNE" : "FOR FERN HOLDERS"}</span>
                <span className={styles.code}>{open ? when : "••• ••:••"}</span>
                <span className={styles.barcode} />
                {inactive && <span key={state} className={styles.stamp}>{labels[lang][state]}</span>}
              </span>
            </button>
          </div>
        </div>
        {copy && (
          <div className={styles.copy} data-saved-alert={inactive ? "true" : undefined} aria-hidden>
            <span className={styles.small}>{tr ? "KOPYA" : "COPY"}</span>
            <span className={styles.code}>{when}</span>
            <span className={styles.barcode} />
          </div>
        )}
      </div>
    </div>
  );
}
